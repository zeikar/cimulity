/**
 * The buses: which stops they join, and who takes them, all the way or to change to the subway or a train. A stop is a layer over the road tiles, not a tile type, so the
 * road below one stays a road in every way. Stops join by themselves, there are no lines to draw.
 * Pure: must not import `World` but as a type.
 */

import { CHANGE_WALK, changesOf, joinedAt, railSideOf, wayBetween } from './changes';
import type { Joined, RailSide } from './changes';
import type { CommuteFlow } from './laborMarket';
import type { GameMap } from './Map';
import { distance, splitFlows } from './riders';
import type { Riders, Stop } from './riders';
import { roadNeighbours } from './roadGraph';
import { TileType } from './Tile';
import type { World } from './World';

/** Tiles that people walk to a stop, and from one to work. */
export const BUS_WALK = 4;
/** Steps along the road between two stops that a bus joins directly. */
export const BUS_JOIN = 12;
/** Tiles between the stops of a ride. Without it a row of stops would swallow the commutes that nobody would wait for a bus for. */
export const BUS_RIDE = 6;
/** The part of a commute that takes the bus on empty roads. */
const SHARE_EMPTY = 0.5;
/** The same where the road at one of the two stops is full, because buses stand in the same traffic. */
const SHARE_FULL = 0.25;

/** A road on land: a bridge has no pavement to spare. */
export function canCarryStop(map: GameMap, isWater: (x: number, y: number) => boolean, x: number, y: number): boolean {
  return map.getTile(x, y)?.type === TileType.ROAD && !isWater(x, y);
}

/** The shortest way along the road between two stops. */
export interface BusWay {
  readonly from: number;
  readonly to: number;
  /** Cell indices from the one to the other, both included. */
  readonly cells: readonly number[];
}

export interface BusNetworks {
  /** The network of every stop, a lone one's included. Stops and networks go by cell index, a network by its lowest stop. */
  readonly networks: ReadonlyMap<number, number>;
  /** Every two stops that are joined directly, once. */
  readonly ways: readonly BusWay[];
}

/** Every cell that a bus gets to from this one without a stop between, the nearest first, with the one before it on the way; -1 for `start`. */
function roadsInReach(start: number, neighbours: Int32Array): Map<number, number> {
  const cameFrom = new Map([[start, -1]]);
  let ring = [start];
  for (let step = 0; step < BUS_JOIN; step++) {
    const next: number[] = [];
    for (const cell of ring) {
      for (let i = 4 * cell; i < 4 * cell + 4; i++) {
        const beside = neighbours[i];
        if (beside === -1 || cameFrom.has(beside)) continue;
        cameFrom.set(beside, cell);
        next.push(beside);
      }
    }
    ring = next;
  }
  return cameFrom;
}

/** `neighbours` is the road graph of `roadNeighbours`. */
export function busNetworks(stops: readonly number[], neighbours: Int32Array): BusNetworks {
  const networks = new Map(stops.map((stop) => [stop, stop]));
  const ways: BusWay[] = [];
  for (const stop of stops) {
    const cameFrom = roadsInReach(stop, neighbours);
    for (const other of cameFrom.keys()) {
      // The search from the lower one of the two finds the pair.
      if (other <= stop || !networks.has(other)) continue;
      const cells: number[] = [];
      for (let at = other; at !== -1; at = cameFrom.get(at)!) cells.push(at);
      ways.push({ from: stop, to: other, cells: cells.reverse() });
      const [a, b] = [networks.get(stop)!, networks.get(other)!];
      if (a === b) continue;
      for (const [id, network] of networks) if (network === Math.max(a, b)) networks.set(id, Math.min(a, b));
    }
  }
  return { networks, ways };
}

/** Those of the bus riders who go on by rail, or came by it. */
export interface Changers {
  /** Who rides between two stations of one railway. */
  readonly train: number;
  /** All others. */
  readonly subway: number;
  /** By the bus stop where they change. */
  readonly atStop: ReadonlyMap<number, number>;
  /** Who gets on or off at an entrance or station, by its id in `RailSide`, and how many of these change there. */
  readonly atRail: ReadonlyMap<number, { readonly train: number; readonly subway: number; readonly change: number }>;
}

export const NO_CHANGERS: Changers = { train: 0, subway: 0, atStop: new Map(), atRail: new Map() };

/**
 * One pass for all who take a bus, so that each of them takes the better way of the two and nobody rides twice.
 * `byStop` has the bus stops alone, each with those who change there.
 * `congestion` is that of the roads if nobody rode: with the real one the riders would make room for more riders, and the share would never settle.
 */
export function splitBus(networks: ReadonlyMap<number, number>, rail: RailSide, flows: readonly CommuteFlow[], width: number, congestion: Uint8Array): Riders & { readonly changers: Changers } {
  const stops = [...networks.keys()].map((id): Stop => ({ id, x: id % width, y: Math.floor(id / width), w: 1, h: 1 }));
  const byBus = (a: number, b: number) => SHARE_EMPTY - (SHARE_EMPTY - SHARE_FULL) * Math.max(congestion[a], congestion[b]) / 255;
  const changes = changesOf(stops, rail);
  if (changes.length === 0) return { ...splitFlows(stops, networks, flows, width, { walk: BUS_WALK, ride: BUS_RIDE, share: byBus }), changers: NO_CHANGERS };

  // The id of a station can be that of the cell of a bus stop, so here all on rails goes by its place in `rail.stops`, from -1 down.
  const goalOf = (id: number) => rail.stops[-1 - id];
  const known = new Map<string, ReturnType<typeof wayBetween>>();
  const byId = new Map(stops.map((stop) => [stop.id, stop]));
  /** For a pair with one end on rails. */
  const wayOf = (a: number, b: number) => {
    const [goal, stop] = a < b ? [a, b] : [b, a];
    const key = `${goal},${stop}`;
    let way = known.get(key);
    if (way === undefined) known.set(key, way = wayBetween(byId.get(stop)!, goalOf(goal), changes, networks, rail, byBus));
    return way;
  };
  const share = (a: number, b: number) => {
    if (a >= 0 && b >= 0) return networks.get(a) === networks.get(b) ? byBus(a, b) : 0;
    return a < 0 && b < 0 ? 0 : wayOf(a, b)?.share ?? 0;
  };

  let train = 0, subway = 0;
  const atStop = new Map<number, number>();
  const atRail = new Map<number, { train: number; subway: number; change: number }>();
  const rode = (a: number, b: number, count: number) => {
    if (a >= 0 && b >= 0) return;
    const { change } = wayOf(a, b)!, goal = goalOf(Math.min(a, b));
    const railway = rail.railways.get(change.rail.id);
    const isTrain = railway !== undefined && railway === rail.railways.get(goal.id);
    if (isTrain) train += count;
    else subway += count;
    atStop.set(change.stop.id, (atStop.get(change.stop.id) ?? 0) + count);
    for (const { id } of [change.rail, goal]) {
      const here = atRail.get(id) ?? { train: 0, subway: 0, change: 0 };
      atRail.set(id, { train: here.train + (isTrain ? count : 0), subway: here.subway + (isTrain ? 0 : count), change: here.change + (id === change.rail.id ? count : 0) });
    }
  };

  const all = [...stops, ...rail.stops.map((stop, i) => ({ ...stop, id: -1 - i }))];
  // One network for the split, because `share` knows which stops no way joins.
  const riders = splitFlows(all, new Map(all.map(({ id }) => [id, 0])), flows, width, { walk: BUS_WALK, ride: BUS_RIDE, share, rode });
  const byStop = new Map([...riders.byStop].filter(([id]) => id >= 0));
  for (const [id, count] of atStop) byStop.set(id, (byStop.get(id) ?? 0) + count);
  return { ...riders, byStop, changers: { train, subway, atStop, atRail } };
}

/** What the buses of a city do. */
export interface Buses extends BusNetworks, Riders {
  readonly changers: Changers;
}

/** What a new stop would do for the buses, by the rules of the simulation. */
export interface BusForecast {
  /** 'first': the city has no stop. 'far': none is near enough to join. 'near': those that join are too near to ride to, and it joins no others to each other. */
  readonly kind: 'first' | 'far' | 'near' | 'joined';
  /** How many more people would take the bus, those who change included. */
  readonly more: number;
  /** Where people would change. Null also where that is no reason to build: too near the other stops, or for nobody while another stop of the network stands beside the same place. */
  readonly joins: Joined | null;
}

/** The network of the stop on this tile, or the one that a new stop here would join. */
export interface BusNetwork {
  /** Its other stops. */
  readonly others: readonly number[];
  /** One of them is far enough away to ride there from here. */
  readonly usable: boolean;
  /** Two of its stops are far enough apart to ride between, so buses run and call here too. */
  readonly runs: boolean;
  /** Only its own. */
  readonly ways: readonly BusWay[];
  /** Those of all stops of the city, with one here. */
  readonly networks: BusNetworks['networks'];
}

/** For a tile that can carry a stop. */
export function busNetworkAt(world: World, x: number, y: number): BusNetwork {
  const layer = world.getBusStops();
  const cells = layer.cells(), { width } = layer;
  const cell = y * width + x;
  const { networks, ways } = busNetworks([...new Set([...cells, cell])], roadNeighbours(world.getMap(), world.getStructureMap()));
  const own = networks.get(cell);
  const others = cells.filter((stop) => stop !== cell && networks.get(stop) === own);
  const xs = others.map((stop) => stop % width), ys = others.map((stop) => Math.floor(stop / width));
  const usable = others.some((_, i) => Math.max(Math.abs(xs[i] - x), Math.abs(ys[i] - y)) >= BUS_RIDE);
  const runs = [[...xs, x], [...ys, y]].some((places) => Math.max(...places) - Math.min(...places) >= BUS_RIDE);
  return { others, usable, runs, ways: ways.filter(({ from }) => networks.get(from) === own), networks };
}

/** Where a second stop could stand for one on this tile: near enough to join, far enough away to ride to and without an entrance of the subway. */
export function busSeats(world: World, x: number, y: number): { x: number; y: number }[] {
  const map = world.getMap(), width = map.getWidth(), entrances = world.getEntrances();
  return [...roadsInReach(y * width + x, roadNeighbours(map, world.getStructureMap())).keys()]
    .map((cell) => ({ x: cell % width, y: Math.floor(cell / width) }))
    .filter((cell) => Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) >= BUS_RIDE && canCarryStop(map, (tx, ty) => world.isWater(tx, ty), cell.x, cell.y) && !entrances.has(cell.x, cell.y));
}

/** For a tile that can carry a stop and has none. */
export function busForecast(world: World, x: number, y: number): BusForecast {
  const joins = joinedAt(world, [{ x, y }]);
  if (world.getBusStops().count() === 0) return { kind: 'first', more: 0, joins };
  const { others, usable, networks } = busNetworkAt(world, x, y);
  if (others.length === 0) return { kind: 'far', more: 0, joins };
  const { width } = world.getBusStops();
  const after = splitBus(networks, railSideOf(world), world.getSubwayRiders().drivers, width, world.getTrafficMap().getUnrelieved());
  const more = after.riders - world.getBuses().riders;
  if (more === 0 && !usable) return { kind: 'near', more, joins: null };
  const isFirst = joins !== null && !others.some((cell) => distance(joins.at, { x: cell % width, y: Math.floor(cell / width), w: 1, h: 1 }) <= CHANGE_WALK);
  return { kind: 'joined', more, joins: more > 0 || isFirst ? joins : null };
}
