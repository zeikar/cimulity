/**
 * Which roads over water are long bridges, and of which kind. Looks and names only: every tile of a bridge costs and does the
 * same. The kind follows from the length, as builders choose it, so the player has nothing to pick and a save nothing to keep.
 */

import type { TileCoord } from '../types/coordinates';
import { MIN_LAND_ELEVATION } from './Terrain';
import { TileType } from './Tile';
import type { World } from './World';

export type LongBridge = 'truss' | 'cable-stayed' | 'suspension';

export interface BridgeSpan {
  kind: LongBridge;
  /** From end to end. */
  tiles: TileCoord[];
  /** The middle of the road where the first tile begins and where the last one ends, in tiles. The bridge lies straight between. */
  from: { x: number; y: number };
  to: { x: number; y: number };
}

/** Shortest length of each kind, in tiles; below the first one it is a bridge of stone arches. */
export const LONG_BRIDGES: readonly (readonly [number, LongBridge])[] = [[13, 'suspension'], [8, 'cable-stayed'], [4, 'truss']];

const SIDES = [{ x: 0, y: -1 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }] as const;
/** Index into SIDES. */
const opposite = (side: number): number => (side + 2) % 4;

type City = Pick<World, 'getMap' | 'getTerrain' | 'getRails' | 'isBridge'>;

/** The two sides on which the road goes on, or null for a tile that no long bridge can cross: a junction, a ramp, or one with a track above it or along it, whose viaduct leaves no room for towers. */
function waysOf(city: City, x: number, y: number): [number, number] | null {
  if (!city.isBridge(x, y) || city.getRails().has(x, y)) return null;
  const { topH, rightH, bottomH, leftH } = city.getTerrain().getTileCornerHeights(x, y);
  if (Math.max(topH, rightH, bottomH, leftH) > MIN_LAND_ELEVATION) return null;
  const isRoad = SIDES.map((side) => city.getMap().getTile(x + side.x, y + side.y)?.type === TileType.ROAD);
  if (SIDES.some((side, i) => !isRoad[i] && city.getRails().has(x + side.x, y + side.y))) return null;
  const ways = [0, 1, 2, 3].filter((side) => isRoad[side]);
  return ways.length === 2 ? [ways[0], ways[1]] : null;
}

/** The tiles behind `tile` that go on straight, or in the same staircase, when one leaves it through `out` after coming in through `into`. */
function runFrom(city: City, tile: TileCoord, into: number, out: number): TileCoord[] {
  const run: TileCoord[] = [];
  for (let { x, y } = tile; ;) {
    [x, y] = [x + SIDES[out].x, y + SIDES[out].y];
    const next = opposite(into);
    into = opposite(out);
    if (!waysOf(city, x, y)?.every((side) => side === into || side === next)) return run;
    out = next;
    run.push({ x, y });
  }
}

export function bridgeSpans(city: City): BridgeSpan[] {
  const spans: BridgeSpan[] = [];
  const seen = new Set<string>();
  for (const { x, y, type } of city.getMap().iterateTiles()) {
    if (type !== TileType.ROAD || seen.has(`${x},${y}`)) continue;
    const ways = waysOf(city, x, y);
    if (ways === null) continue;
    const [first, last] = ways;
    const before = runFrom(city, { x, y }, last, first).reverse();
    const tiles = [...before, { x, y }, ...runFrom(city, { x, y }, first, last)];
    for (const tile of tiles) seen.add(`${tile.x},${tile.y}`);
    // The road crosses each side in its middle: a staircase goes from there to the middle of the next side, half as far on both axes.
    const step = { x: (SIDES[last].x - SIDES[first].x) / 2, y: (SIDES[last].y - SIDES[first].y) / 2 };
    const from = { x: x + 0.5 + SIDES[first].x / 2 - step.x * before.length, y: y + 0.5 + SIDES[first].y / 2 - step.y * before.length };
    const to = { x: from.x + step.x * tiles.length, y: from.y + step.y * tiles.length };
    const length = Math.hypot(step.x, step.y) * tiles.length;
    const kind = LONG_BRIDGES.find(([least]) => length >= least)?.[1];
    if (kind) spans.push({ kind, tiles, from, to });
  }
  return spans;
}
