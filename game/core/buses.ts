/**
 * The buses: which stops they join, and who takes them. A stop is a layer over the road tiles, not a tile type, so the
 * road below one stays a road in every way. Stops join by themselves, there are no lines to draw.
 * Pure: must not import `World` but as a type.
 */

import type { CommuteFlow } from './laborMarket';
import type { GameMap } from './Map';
import { splitFlows } from './riders';
import type { Riders } from './riders';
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

/** `congestion` is that of the roads if nobody rode: with the real one the riders would make room for more riders, and the share would never settle. */
export function splitBus(networks: ReadonlyMap<number, number>, flows: readonly CommuteFlow[], width: number, congestion: Uint8Array): Riders {
  const stops = [...networks.keys()].map((id) => ({ id, x: id % width, y: Math.floor(id / width), w: 1, h: 1 }));
  const share = (a: number, b: number) => SHARE_EMPTY - (SHARE_EMPTY - SHARE_FULL) * Math.max(congestion[a], congestion[b]) / 255;
  return splitFlows(stops, networks, flows, width, { walk: BUS_WALK, ride: BUS_RIDE, share });
}

/** What the buses of a city do. */
export interface Buses extends BusNetworks, Riders {}

/** What a new stop would do for the buses, by the rules of the simulation. */
export interface BusForecast {
  /** 'first': the city has no stop. 'far': none is near enough to join. 'near': those that join are too near to ride to, and it joins no others to each other. */
  readonly kind: 'first' | 'far' | 'near' | 'joined';
  /** How many more people would take the bus. */
  readonly more: number;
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
  if (world.getBusStops().count() === 0) return { kind: 'first', more: 0 };
  const { others, usable, networks } = busNetworkAt(world, x, y);
  if (others.length === 0) return { kind: 'far', more: 0 };
  const after = splitBus(networks, world.getSubwayRiders().drivers, world.getMap().getWidth(), world.getTrafficMap().getUnrelieved());
  const more = after.riders - world.getBuses().riders;
  return { kind: more > 0 || usable ? 'joined' : 'near', more };
}
