/**
 * Where people change between a bus and what runs on rails: a bus stop beside an entrance of the subway or a joined station.
 * Nothing is built or saved for it, it follows from where they stand. Pure: must not import `World` but as a type.
 */

import type { Rect } from './buildingFootprint';
import { CENTRAL_STATION_RADIUS, centralStations } from './downtown';
import { asStop, railLines, railNetworks } from './railway';
import { distance } from './riders';
import type { Stop } from './riders';
import type { Structure } from './StructureMap';
import { SUBWAY_RIDE, SUBWAY_WALK, entranceId, entranceStop, subwayStations } from './subway';
import type { TileLayer } from './TileLayer';
import type { World } from './World';

/** Tiles between a bus stop and the entrance or station that it joins: beside it, whatever street that is on. */
export const CHANGE_WALK = 3;
/** So many more of those who change take the bus than of those who ride it all the way, because most of their way is out of the traffic. */
export const CHANGE_BONUS = 0.25;
/** Both rides together are at most so many times as long as the straight way, or people would ride out and back to a place next door. */
const LONGEST_WAY = 2;

/** A railway goes by the id of a station, which can be 0. */
const SUBWAY = -1;

/** All that a bus stop can join: the entrances, and every station that belongs to the subway or that tracks join to another one. */
export interface RailSide {
  /** By `entranceId` and by the ids of the structures. */
  readonly stops: readonly Stop[];
  /** That of the subway for all that belongs to it, else the railway. */
  readonly networks: ReadonlyMap<number, number>;
  /** The railway of every station that has one, also of those that belong to the subway. */
  readonly railways: ReadonlyMap<number, number>;
}

/** `stations` are the central stations of the city. */
export function railSide(entrances: readonly number[], stations: readonly Structure[], rails: TileLayer): RailSide {
  const railways = railNetworks(railLines(rails, stations));
  const networks = new Map(railways);
  for (const { id } of subwayStations(entrances, stations, rails)) networks.set(id, SUBWAY);
  const stops = [
    ...entrances.map((cell) => ({ ...entranceStop(cell, rails.width), walk: SUBWAY_WALK })),
    ...stations.filter(({ id }) => networks.has(id)).map((station) => ({ ...asStop(station), walk: CENTRAL_STATION_RADIUS })),
  ];
  for (const cell of entrances) networks.set(entranceId(cell), SUBWAY);
  return { stops, networks, railways };
}

export const railSideOf = (world: World): RailSide => railSide(world.getEntrances().cells(), centralStations(world.getStructureMap().iterStructures()), world.getRails());

/** A bus stop, and the entrance or station beside it. */
export interface Change {
  readonly stop: Stop;
  readonly rail: Stop;
}

export const changesOf = (stops: readonly Stop[], rail: RailSide): Change[] =>
  stops.flatMap((stop) => rail.stops.filter((beside) => distance(stop, beside) <= CHANGE_WALK).map((beside) => ({ stop, rail: beside })));

/**
 * The best way with one change between this bus stop and this entrance or station, whichever comes first: the highest share, then the shortest.
 * Null without one. `share` is that of a bus between two stops, by their ids.
 */
export function wayBetween(stop: Stop, goal: Stop, changes: readonly Change[], buses: ReadonlyMap<number, number>, { networks }: RailSide, share: (a: number, b: number) => number): { readonly share: number; readonly change: Change } | null {
  const longest = LONGEST_WAY * distance(stop, goal);
  let best: { share: number; change: Change } | null = null;
  let least = Infinity;
  for (const change of changes) {
    if (buses.get(change.stop.id) !== buses.get(stop.id) || networks.get(change.rail.id) !== networks.get(goal.id)) continue;
    const byBus = distance(stop, change.stop), byRail = distance(change.rail, goal);
    // A shorter ride is walked, on a bus as on rails.
    if (byBus < SUBWAY_RIDE || byRail < SUBWAY_RIDE || byBus + byRail > longest) continue;
    const part = share(stop.id, change.stop.id) + CHANGE_BONUS;
    if (best !== null && (part < best.share || (part === best.share && byBus + byRail >= least))) continue;
    best = { share: part, change };
    least = byBus + byRail;
  }
  return best;
}

/** The entrances and stations where one can change: from there another stop of the network is far enough away to ride to. */
export const changePlaces = ({ stops, networks }: RailSide): Stop[] =>
  stops.filter((stop) => stops.some((other) => networks.get(other.id) === networks.get(stop.id) && distance(stop, other) >= SUBWAY_RIDE));

export const isSubway = ({ networks }: RailSide, { id }: Stop): boolean => networks.get(id) === SUBWAY;

/** The nearest of `places` that a bus stop here joins. */
export function placeBeside(places: readonly Stop[], x: number, y: number): Stop | null {
  const here = { x, y, w: 1, h: 1 };
  const near = places.filter((place) => distance(place, here) <= CHANGE_WALK);
  return near.length === 0 ? null : near.reduce((best, next) => (distance(next, here) < distance(best, here) ? next : best));
}

/** What a bus stop joins, standing or planned. */
export interface Joined {
  readonly line: 'subway' | 'railway';
  /** The entrance or the station. */
  readonly at: Rect;
}

/** That of the first of these tiles where one would join anything. */
export function joinedAt(world: World, tiles: readonly { readonly x: number; readonly y: number }[]): Joined | null {
  const rail = railSideOf(world), places = changePlaces(rail);
  for (const { x, y } of tiles) {
    const at = placeBeside(places, x, y);
    if (at !== null) return { line: isSubway(rail, at) ? 'subway' : 'railway', at };
  }
  return null;
}
