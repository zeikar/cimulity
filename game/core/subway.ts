/**
 * The subway: which central stations belong to it, who takes it, and what a new entrance would dig and bring.
 * An entrance is a layer over the road tiles, as a bus stop is. All of them are one network, however far apart, so the
 * tunnels only say what an entrance costs and what the map shows: they follow from the entrances and are saved nowhere.
 * Pure: must not import `World` but as a type.
 */

import { CENTRAL_STATION_RADIUS, centralStations } from './downtown';
import type { CommuteFlow } from './laborMarket';
import { asStop, railLines, railNetworks } from './railway';
import { distance, splitFlows } from './riders';
import type { Riders, Stop } from './riders';
import type { Structure } from './StructureMap';
import type { TileLayer } from './TileLayer';
import type { World } from './World';

/** Tiles that people walk to an entrance, and from one to work. A central station this near to an entrance belongs to the subway. */
export const SUBWAY_WALK = 5;
/** Tiles between the stops of a ride. Without it one entrance beside a lone station would sell rides from its one end to the other. */
export const SUBWAY_RIDE = 6;

/** Entrances go by cell index and stations by structure id, so the ids of the entrances begin below 0. */
export const entranceId = (cell: number): number => -1 - cell;

const entranceStop = (cell: number, width: number): Stop => ({ id: entranceId(cell), x: cell % width, y: Math.floor(cell / width), w: 1, h: 1 });

const tilesBetween = (a: number, b: number, width: number) => distance(entranceStop(a, width), entranceStop(b, width));

/** The entrance nearest to this cell, other than one on it; at equal distance the first. All lists of entrances here are ascending, as `TileLayer` gives them. */
export function nearestEntrance(entrances: readonly number[], cell: number, width: number): { entrance: number; tiles: number } | null {
  let best: { entrance: number; tiles: number } | null = null;
  for (const entrance of entrances) {
    if (entrance === cell) continue;
    const tiles = tilesBetween(entrance, cell, width);
    if (best === null || tiles < best.tiles) best = { entrance, tiles };
  }
  return best;
}

/** The shortest tree over all entrances (Prim, from the first). It is never longer than what was paid for, and whole again after any entrance goes. */
export function tunnels(entrances: readonly number[], width: number): { from: number; to: number }[] {
  const [first, ...others] = entrances;
  const open = new Map(others.map((cell) => [cell, { to: first, tiles: tilesBetween(cell, first, width) }]));
  const dug: { from: number; to: number }[] = [];
  while (open.size > 0) {
    const [from, { to }] = [...open].reduce((best, next) => (next[1].tiles < best[1].tiles ? next : best));
    dug.push({ from, to });
    open.delete(from);
    for (const [cell, { tiles }] of open) {
      const nearer = tilesBetween(cell, from, width);
      if (nearer < tiles) open.set(cell, { to: from, tiles: nearer });
    }
  }
  return dug;
}

/** The cells of a tunnel, both ends included: diagonal first, then straight. Its length less one is what is paid for. */
export function tunnelCells(from: number, to: number, width: number): number[] {
  const [x, y] = [from % width, Math.floor(from / width)];
  const [dx, dy] = [(to % width) - x, Math.floor(to / width) - y];
  const at = (i: number, d: number) => Math.sign(d) * Math.min(i, Math.abs(d));
  return Array.from({ length: Math.max(Math.abs(dx), Math.abs(dy)) + 1 }, (_, i) => (y + at(i, dy)) * width + x + at(i, dx));
}

/** The entrance from which one walks to this station, the nearest; null if all are too far away. */
export function entranceNear(station: Structure, entrances: readonly number[], width: number): number | null {
  const [nearest] = entrances.map((entrance) => ({ entrance, tiles: distance(asStop(station), entranceStop(entrance, width)) })).sort((a, b) => a.tiles - b.tiles);
  return nearest !== undefined && nearest.tiles <= SUBWAY_WALK ? nearest.entrance : null;
}

/** The central stations of the subway: those that one walks to from an entrance, and all that tracks join to one of these. */
export function subwayStations(entrances: readonly number[], stations: readonly Structure[], rails: TileLayer): Structure[] {
  const near = new Set(stations.filter((station) => entranceNear(station, entrances, rails.width) !== null));
  if (near.size === 0) return [];
  const networks = railNetworks(railLines(rails, stations));
  const met = new Set([...near].map(({ id }) => networks.get(id)));
  return stations.filter((station) => near.has(station) || (networks.has(station.id) && met.has(networks.get(station.id))));
}

const stopsOf = (entrances: readonly number[], stations: readonly Structure[], rails: TileLayer): Stop[] => [
  ...entrances.map((cell) => entranceStop(cell, rails.width)),
  ...subwayStations(entrances, stations, rails).map((station) => ({ ...asStop(station), walk: CENTRAL_STATION_RADIUS })),
];

/** Who takes the subway. `stations` are the central stations of the city. */
export function splitSubway(entrances: readonly number[], stations: readonly Structure[], rails: TileLayer, flows: readonly CommuteFlow[]): Riders {
  const stops = stopsOf(entrances, stations, rails);
  return splitFlows(stops, new Map(stops.map(({ id }) => [id, 0])), flows, rails.width, { walk: SUBWAY_WALK, ride: SUBWAY_RIDE, share: () => 1 });
}

/** The subway as an entrance on this tile, standing or planned, would find it. */
export interface SubwayNetwork {
  /** The other entrances. */
  readonly entrances: number;
  readonly stations: number;
  /** One of these stops is far enough away to ride there from here. */
  readonly usable: boolean;
}

const stationsOf = (world: World) => centralStations(world.getStructureMap().iterStructures());

const canRideFrom = (here: Stop, stops: readonly Stop[]) => stops.some((stop) => distance(stop, here) >= SUBWAY_RIDE);

const withEntrance = (world: World, x: number, y: number): number[] => {
  const layer = world.getEntrances();
  return [...new Set([...layer.cells(), y * layer.width + x])].sort((a, b) => a - b);
};

export function subwayAt(world: World, x: number, y: number): SubwayNetwork {
  const { width } = world.getEntrances();
  const entrances = withEntrance(world, x, y);
  const stops = stopsOf(entrances, stationsOf(world), world.getRails());
  return { entrances: entrances.length - 1, stations: stops.length - entrances.length, usable: canRideFrom(entranceStop(y * width + x, width), stops) };
}

/** Whether this station belongs to the subway and people can ride from there. */
export function isOnSubway(world: World, station: Structure): boolean {
  const stops = stopsOf(world.getEntrances().cells(), stationsOf(world), world.getRails());
  const here = stops.find(({ id }) => id === station.id);
  return here !== undefined && canRideFrom(here, stops);
}

/** What a new entrance would do, by the rules of the simulation. */
export interface SubwayForecast {
  /** 'first': the city has none, and nothing far enough away to ride to. 'near': the same, but it has others. */
  readonly kind: 'first' | 'near' | 'joined';
  /** How many more people would take the subway. */
  readonly more: number;
  /** What it digs: to the nearest other entrance. Null for the first one. */
  readonly tunnel: { readonly to: { readonly x: number; readonly y: number }; readonly tiles: number } | null;
}

/** For a tile that can carry an entrance and has none. */
export function subwayForecast(world: World, x: number, y: number): SubwayForecast {
  const layer = world.getEntrances(), { width } = layer;
  const nearest = nearestEntrance(layer.cells(), y * width + x, width);
  const after = splitSubway(withEntrance(world, x, y), stationsOf(world), world.getRails(), world.getRiders().drivers);
  const more = after.riders - world.getSubwayRiders().riders;
  return {
    kind: more > 0 || subwayAt(world, x, y).usable ? 'joined' : nearest === null ? 'first' : 'near',
    more,
    tunnel: nearest && { to: { x: nearest.entrance % width, y: Math.floor(nearest.entrance / width) }, tiles: nearest.tiles },
  };
}
