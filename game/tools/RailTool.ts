/**
 * Rail tool drag-path rule: one track from where the drag began to where it ends, round everything that cannot carry
 * it. The shortest way, then the one with the fewest bends, then the order of STEPS decides. No tile ever gets a third
 * track beside it, so tracks never branch.
 */

import { quays } from '../core/harbour';
import { RAIL_FROM } from '../core/milestones';
import { canCarryTrack } from '../core/railway';
import { isZoneType } from '../core/Tile';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import type { Refusal } from './ToolActions';

export type TrackWay =
  | { readonly tiles: TileCoord[] }
  /** Why there is none, and the tile that is to blame. */
  | { readonly refusal: Refusal | 'same'; readonly at: TileCoord };

/** North, east, south, west. */
const STEPS = [0, 1, 2, 3] as const;
const UNREACHED = 0xffff;

interface Way {
  cells: number[];
  bends: number;
}

/**
 * Both ends can be a central station (any cell of it) or a loose end of a track, which the way then starts beside, or
 * a tile that can carry a track. The way may touch an old track only with its first and its last tile, and only at a
 * loose end. Pure.
 */
export function trackWay(world: World, start: TileCoord, end: TileCoord): TrackWay {
  if (world.getMilestone() < RAIL_FROM) return { refusal: 'locked', at: start };
  const map = world.getMap();
  for (const at of [start, end]) if (map.getTile(at.x, at.y) === null) return { refusal: 'off-map', at };
  const rails = world.getRails();
  const { width } = rails;
  const size = width * rails.height;
  const same = start.x === end.x && start.y === end.y;
  if (same && rails.has(start.x, start.y)) return { refusal: 'same', at: start };

  const cellOf = ({ x, y }: TileCoord) => y * width + x;
  const tileOf = (cell: number): TileCoord => ({ x: cell % width, y: Math.floor(cell / width) });
  const isTrack = (cell: number) => rails.has(cell % width, Math.floor(cell / width));
  /** The cell one step on, or -1 beyond the edge of the map. */
  const next = (cell: number, step: number): number => {
    if (step === 0) return cell - width < 0 ? -1 : cell - width;
    if (step === 1) return (cell + 1) % width === 0 ? -1 : cell + 1;
    if (step === 2) return cell + width >= size ? -1 : cell + width;
    return cell % width === 0 ? -1 : cell - 1;
  };
  const around = (cell: number) => STEPS.map((step) => next(cell, step)).filter((n) => n !== -1);
  const underQuays = new Set(quays(world).map(cellOf));
  const isOpen = (cell: number) => !isTrack(cell) && !underQuays.has(cell) && canCarryTrack(map.getTile(cell % width, Math.floor(cell / width))!.type);

  /** How many old tracks lie beside each cell. */
  const beside = new Uint8Array(size);
  /** The cells beside a track that already has its two neighbours. */
  const shut = new Uint8Array(size);
  const tracks = rails.cells();
  for (const track of tracks) for (const n of around(track)) beside[n]++;
  for (const track of tracks) if (beside[track] >= 2) for (const n of around(track)) shut[n] = 1;

  const stationAt = ({ x, y }: TileCoord) => {
    const structure = world.getStructureMap().getStructureAt(x, y);
    return structure?.type === 'central_station' ? structure : null;
  };
  /** The cells where a way from or to `at` can end, or why there are none. */
  const endsAt = (at: TileCoord): number[] | Refusal => {
    const station = stationAt(at);
    if (station) return [...new Set(station.footprint.flatMap((cell) => around(cellOf(cell))))].filter(isOpen);
    const cell = cellOf(at);
    if (isTrack(cell)) return beside[cell] < 2 ? around(cell).filter(isOpen) : 'branch';
    if (isOpen(cell)) return [cell];
    return isZoneType(map.getTile(at.x, at.y)!.type) && map.getBuildings().getBuildingAt(at.x, at.y) === null ? 'zone' : 'building';
  };
  const first = endsAt(start);
  if (typeof first === 'string') return { refusal: first, at: start };
  const last = endsAt(end);
  if (typeof last === 'string') return { refusal: last, at: end };
  if (stationAt(start) !== null && stationAt(start) === stationAt(end)) return { refusal: 'one-station', at: start };
  // One tile must add to a line. A longer track may begin and end on open land, because the next drag goes on from it.
  if (same && beside[cellOf(start)] === 0 && !around(cellOf(start)).some((n) => stationAt(tileOf(n)) !== null)) return { refusal: 'lone', at: start };

  /** Search step by step over cell and direction (`4 * cell + step`), without the ends that touch the tracks to avoid. */
  const shortest = (avoidFirst: readonly number[], avoidLast: readonly number[]): Way | null => {
    const mayEnd = (cell: number, avoid: readonly number[]) => shut[cell] === 0 && beside[cell] < 2 && !around(cell).some((n) => avoid.includes(n));
    const goal = new Uint8Array(size);
    for (const cell of last) goal[cell] = 1;
    const seen = new Int32Array(size).fill(-1);
    const bends = new Uint16Array(4 * size).fill(UNREACHED);
    const from = new Int32Array(4 * size).fill(-1);
    // A way of one tile may close the gap between two loose ends.
    let layer = first.filter((cell) => mayEnd(cell, avoidFirst) || (goal[cell] === 1 && shut[cell] === 0 && beside[cell] === 2));
    for (const cell of layer) {
      seen[cell] = 0;
      bends.fill(0, 4 * cell, 4 * cell + 4);
    }
    for (let steps = 0; layer.length > 0; steps++) {
      let best = -1;
      for (const cell of layer) {
        if (goal[cell] === 0 || (steps > 0 && !mayEnd(cell, avoidLast))) continue;
        for (const step of STEPS) if (best === -1 || bends[4 * cell + step] < bends[best]) best = 4 * cell + step;
      }
      if (best !== -1) {
        const cells: number[] = [];
        for (let state = best; state !== -1; state = from[state]) cells.push(state >> 2);
        return { cells: cells.reverse(), bends: bends[best] };
      }
      const reached: number[] = [];
      for (const cell of layer) {
        if (steps > 0 && beside[cell] > 0) continue;
        for (const step of STEPS) {
          const n = next(cell, step);
          if (n === -1 || (seen[n] !== -1 && seen[n] <= steps) || !isOpen(n)) continue;
          if (seen[n] === -1) {
            seen[n] = steps + 1;
            reached.push(n);
          }
          for (const before of STEPS) {
            const total = bends[4 * cell + before] + (before === step ? 0 : 1);
            if (total >= bends[4 * n + step]) continue;
            bends[4 * n + step] = total;
            from[4 * n + step] = 4 * cell + before;
          }
        }
      }
      layer = reached;
    }
    return null;
  };

  const find = (avoidFirst: readonly number[], avoidLast: readonly number[]): Way | null => {
    const way = shortest(avoidFirst, avoidLast);
    if (way === null || way.cells.length === 1) return way;
    const met = around(way.cells[0]).find(isTrack);
    if (met === undefined || !around(way.cells[way.cells.length - 1]).includes(met)) return way;
    // Both ends would join the same loose end, which can take only one of them.
    const [a, b] = [find([...avoidFirst, met], avoidLast), find(avoidFirst, [...avoidLast, met])];
    if (a === null || b === null) return a ?? b;
    return (b.cells.length - a.cells.length || b.bends - a.bends) < 0 ? b : a;
  };
  const way = find([], []);
  if (way !== null) return { tiles: way.cells.map(tileOf) };
  // An open tile beside the middle of a track, or between two of them, is no place to begin or end a longer one.
  for (const at of [start, end]) {
    const cell = cellOf(at);
    if (isOpen(cell) && (shut[cell] === 1 || beside[cell] > 1)) return { refusal: 'branch', at };
  }
  return { refusal: 'no-way', at: end };
}
