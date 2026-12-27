/**
 * The railway: where tracks lie, which central stations they join, and who takes the train.
 * Tracks are a layer over the tiles, not a tile type, so a road, water or grass below one stays what it is.
 * Pure: must not import `World`.
 */

import { CENTRAL_STATION_RADIUS } from './downtown';
import type { CommuteFlow } from './laborMarket';
import { ORTHOGONAL } from './roadGraph';
import { structureFootprintSize } from './StructureMap';
import type { Structure } from './StructureMap';
import { TileType } from './Tile';

/** One bit per tile. It takes any tile: `canCarryTrack` and `wouldBranch` are for whoever sets one. */
export class RailMap {
  private readonly tiles: Uint8Array;
  private total = 0;
  private changes = 0;

  constructor(readonly width: number, readonly height: number) {
    this.tiles = new Uint8Array(width * height);
  }

  /** Rises with every change. */
  get revision(): number {
    return this.changes;
  }

  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height && this.tiles[y * this.width + x] === 1;
  }

  set(x: number, y: number, on: boolean): void {
    if (this.has(x, y) === on) return;
    this.tiles[y * this.width + x] = on ? 1 : 0;
    this.total += on ? 1 : -1;
    this.changes++;
  }

  count(): number {
    return this.total;
  }

  /** Cell indices (`y * width + x`), ascending. */
  cells(): number[] {
    const cells: number[] = [];
    this.tiles.forEach((on, cell) => {
      if (on === 1) cells.push(cell);
    });
    return cells;
  }

  clear(): void {
    this.tiles.fill(0);
    this.total = 0;
    this.changes++;
  }
}

/** Open ground, water (which is GRASS below sea level) and roads carry a track; zoned land and buildings do not. */
export function canCarryTrack(type: TileType): boolean {
  return type === TileType.ROAD || type === TileType.GRASS || type === TileType.DIRT;
}

/** The track cells beside a tile. */
export function tracksBeside(rails: RailMap, x: number, y: number): number[] {
  return ORTHOGONAL.filter(({ dx, dy }) => rails.has(x + dx, y + dy)).map(({ dx, dy }) => (y + dy) * rails.width + x + dx);
}

const tracksBesideCell = (rails: RailMap, cell: number) => tracksBeside(rails, cell % rails.width, Math.floor(cell / rails.width));

/** Whether a new track here would leave any tile with more than two tracks beside it. */
export function wouldBranch(rails: RailMap, x: number, y: number): boolean {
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
export function railLines(rails: RailMap, stations: readonly Structure[]): RailLine[] {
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

export interface Riders {
  /** The flows that stay on the road; the very array that came in when nobody takes the train. */
  readonly drivers: readonly CommuteFlow[];
  readonly riders: number;
  /** Riders who get on or off at each station, by its id. */
  readonly byStation: ReadonlyMap<number, number>;
}

/** Chebyshev distance to the nearest footprint cell. */
function distance({ anchor, type }: Structure, x: number, y: number): number {
  const { w, h } = structureFootprintSize(type);
  return Math.max(anchor.x - x, x - (anchor.x + w - 1), anchor.y - y, y - (anchor.y + h - 1), 0);
}

/**
 * A commute takes the train if some pair of stations serves it: both in one network, the one in reach of the home and
 * nearer to it than the other, the other in reach of the job and nearer to it than the first. Each pair is judged
 * alone, so that one more station can never lose a rider.
 */
function split(stations: readonly Structure[], networks: ReadonlyMap<number, number>, flows: readonly CommuteFlow[], width: number): Riders {
  const joined = stations.filter(({ id }) => networks.has(id)).sort((a, b) => a.id - b.id);
  const network = joined.map(({ id }) => networks.get(id));
  const known = new Map<number, number[]>();
  const distances = (node: number) => {
    let list = known.get(node);
    if (list === undefined) {
      list = joined.map((station) => distance(station, node % width, Math.floor(node / width)));
      known.set(node, list);
    }
    return list;
  };

  const drivers: CommuteFlow[] = [];
  const byStation = new Map<number, number>();
  let riders = 0;
  for (const flow of flows) {
    const home = distances(flow.originNode);
    const job = distances(flow.destNode);
    let least = Infinity;
    let pair: number[] = [];
    for (let a = 0; a < joined.length; a++) {
      if (home[a] > CENTRAL_STATION_RADIUS) continue;
      for (let b = 0; b < joined.length; b++) {
        if (a === b || job[b] > CENTRAL_STATION_RADIUS || network[a] !== network[b] || home[a] + job[b] >= least) continue;
        // At equal distance the lower id is nearer, and `joined` is in order of id.
        const homeAtA = home[a] < home[b] || (home[a] === home[b] && a < b);
        const jobAtB = job[b] < job[a] || (job[b] === job[a] && b < a);
        if (!homeAtA || !jobAtB) continue;
        least = home[a] + job[b];
        pair = [a, b];
      }
    }
    if (pair.length === 0) {
      drivers.push(flow);
      continue;
    }
    riders += flow.count;
    for (const k of pair) byStation.set(joined[k].id, (byStation.get(joined[k].id) ?? 0) + flow.count);
  }
  return { drivers: riders === 0 ? flows : drivers, riders, byStation };
}

/** Who takes the train on these tracks. `stations` are the central stations of the city. */
export function splitRiders(rails: RailMap, stations: readonly Structure[], flows: readonly CommuteFlow[]): Riders {
  return split(stations, railNetworks(railLines(rails, stations)), flows, rails.width);
}

/** How many would take the train if one network joined all these stations. */
export function ridersIfJoined(stations: readonly Structure[], flows: readonly CommuteFlow[], width: number): number {
  return split(stations, new Map(stations.map(({ id }) => [id, 0])), flows, width).riders;
}
