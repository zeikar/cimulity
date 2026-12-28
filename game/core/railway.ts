/**
 * The railway: where tracks lie, which central stations they join, and who takes the train.
 * Tracks are a layer over the tiles, not a tile type, so a road, water or grass below one stays what it is.
 * Pure: must not import `World`.
 */

import { CENTRAL_STATION_RADIUS } from './downtown';
import type { CommuteFlow } from './laborMarket';
import { splitFlows } from './riders';
import type { RideRule, Riders, Stop } from './riders';
import { ORTHOGONAL } from './roadGraph';
import { structureFootprintSize } from './StructureMap';
import type { Structure } from './StructureMap';
import { TileType } from './Tile';
import type { TileLayer } from './TileLayer';

/** Open ground, water (which is GRASS below sea level) and roads carry a track; zoned land and buildings do not. */
export function canCarryTrack(type: TileType): boolean {
  return type === TileType.ROAD || type === TileType.GRASS || type === TileType.DIRT;
}

/** The track cells beside a tile. */
export function tracksBeside(rails: TileLayer, x: number, y: number): number[] {
  return ORTHOGONAL.filter(({ dx, dy }) => rails.has(x + dx, y + dy)).map(({ dx, dy }) => (y + dy) * rails.width + x + dx);
}

const tracksBesideCell = (rails: TileLayer, cell: number) => tracksBeside(rails, cell % rails.width, Math.floor(cell / rails.width));

/** Whether a new track here would leave any tile with more than two tracks beside it. */
export function wouldBranch(rails: TileLayer, x: number, y: number): boolean {
  const beside = tracksBeside(rails, x, y);
  return beside.length > 2 || beside.some((cell) => tracksBesideCell(rails, cell).length >= 2);
}

export interface RailLine {
  /** Cell indices from end to end, or once round a ring. */
  readonly tiles: readonly number[];
  readonly ring: boolean;
  /** Every station that shares an edge with the line, once, at the first tile that touches it; `at` is an index into `tiles`. */
  readonly stops: readonly { readonly station: Structure; readonly at: number }[];
}

/** Every connected piece of track. It is a chain or a ring, because tracks never branch. */
export function railLines(rails: TileLayer, stations: readonly Structure[]): RailLine[] {
  const stationAt = new Map<number, Structure>();
  for (const station of stations) for (const { x, y } of station.footprint) stationAt.set(y * rails.width + x, station);

  const seen = new Set<number>();
  const lines: RailLine[] = [];
  const follow = (start: number, ring: boolean) => {
    const tiles: number[] = [];
    const stops: { station: Structure; at: number }[] = [];
    for (let cell: number | undefined = start; cell !== undefined; cell = tracksBesideCell(rails, cell).find((next) => !seen.has(next))) {
      const x = cell % rails.width;
      const y = Math.floor(cell / rails.width);
      for (const { dx, dy } of ORTHOGONAL) {
        if (x + dx < 0 || x + dx >= rails.width) continue;
        const station = stationAt.get((y + dy) * rails.width + x + dx);
        if (station !== undefined && !stops.some((stop) => stop.station === station)) stops.push({ station, at: tiles.length });
      }
      seen.add(cell);
      tiles.push(cell);
    }
    lines.push({ tiles, ring, stops });
  };

  const cells = rails.cells();
  for (const cell of cells) if (!seen.has(cell) && tracksBesideCell(rails, cell).length < 2) follow(cell, false);
  // Every chain is taken from one of its ends, so what is left has none.
  for (const cell of cells) if (!seen.has(cell)) follow(cell, true);
  return lines;
}

/** The network of every joined station, by station id. A station that no line joins to another one is absent. */
export function railNetworks(lines: readonly RailLine[]): Map<number, number> {
  // A network goes by the id of one of its stations, so an id without a network can stand for a new one.
  const networks = new Map<number, number>();
  for (const { stops } of lines) {
    if (stops.length < 2) continue;
    const ids = stops.map(({ station }) => station.id);
    const met = new Set(ids.map((id) => networks.get(id) ?? id));
    const network = Math.min(...met);
    for (const [id, old] of networks) if (met.has(old)) networks.set(id, network);
    for (const id of ids) networks.set(id, network);
  }
  return networks;
}

/** Whoever lives and works in reach of two joined stations takes the train, however near to each other these are. */
const RIDE: RideRule = { walk: CENTRAL_STATION_RADIUS, ride: 0, share: () => 1 };

export const asStop = ({ id, type, anchor }: Structure): Stop => ({ id, ...anchor, ...structureFootprintSize(type) });

/** Who takes the train on these tracks. `stations` are the central stations of the city. */
export function splitRiders(rails: TileLayer, stations: readonly Structure[], flows: readonly CommuteFlow[]): Riders {
  return splitFlows(stations.map(asStop), railNetworks(railLines(rails, stations)), flows, rails.width, RIDE);
}

/** How many would take the train if one network joined all these stations. */
export function ridersIfJoined(stations: readonly Structure[], flows: readonly CommuteFlow[], width: number): number {
  return splitFlows(stations.map(asStop), new Map(stations.map(({ id }) => [id, 0])), flows, width, RIDE).riders;
}
