/** Where a hydro dam can stand: straight across water, from bank to bank. Pure. */

import { lotBboxOf } from './buildingFootprint';
import { TileType } from './Tile';
import type { World } from './World';

type Tile = { readonly x: number; readonly y: number };

/** In tiles. One tile of water is a ditch; a wide lake or the sea is no river. */
export const DAM_LENGTH = { min: 2, max: 8 } as const;
/** Tiles of water that must lie on either side, or a pond of one's own digging would make as much power as a river. */
export const DAM_WATER = 40;
/** Free tiles between two dams. Without them one river would hold a dam on every tile of its way. */
export const DAM_GAP = 12;

/** `dry`: no water here. `banks`: none, or none near enough. `still`: too little water beside it. `near`: another dam. */
export type DamRefusal = 'dry' | 'banks' | 'still' | 'near' | 'road' | 'track' | 'building';

/** Whether a rect of this size can be a dam. */
export function isDamSize(w: number, h: number): boolean {
  return Math.min(w, h) === 1 && Math.max(w, h) >= DAM_LENGTH.min && Math.max(w, h) <= DAM_LENGTH.max;
}

/** The water in a line through `at`, if land ends it on both sides within the length of a dam. */
function crossing(world: World, at: Tile, dx: number, dy: number): Tile[] | null {
  const wayTo = (sign: number) => {
    let n = 0;
    while (n < DAM_LENGTH.max && world.isWater(at.x + sign * (n + 1) * dx, at.y + sign * (n + 1) * dy)) n++;
    // Past the edge of the map there is no bank.
    return { n, ends: world.getMap().getTile(at.x + sign * (n + 1) * dx, at.y + sign * (n + 1) * dy) !== null };
  };
  const [before, after] = [wayTo(-1), wayTo(1)];
  const length = before.n + 1 + after.n;
  if (!before.ends || !after.ends || length < DAM_LENGTH.min || length > DAM_LENGTH.max) return null;
  return Array.from({ length }, (_, i) => ({ x: at.x + (i - before.n) * dx, y: at.y + (i - before.n) * dy }));
}

/** Whether enough water lies beside `dam`, on the side of (dx, dy). */
function hasWater(world: World, dam: readonly Tile[], dx: number, dy: number): boolean {
  const key = ({ x, y }: Tile) => `${x},${y}`;
  const seen = new Set(dam.map(key));
  const found: Tile[] = [];
  const add = (tile: Tile) => {
    if (!world.isWater(tile.x, tile.y) || seen.has(key(tile))) return;
    seen.add(key(tile));
    found.push(tile);
  };
  for (const { x, y } of dam) add({ x: x + dx, y: y + dy });
  for (let i = 0; i < found.length && found.length < DAM_WATER; i++) {
    const { x, y } = found[i];
    for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) add({ x: x + sx, y: y + sy });
  }
  return found.length >= DAM_WATER;
}

function whyNotHere(world: World, dam: readonly Tile[]): DamRefusal | null {
  for (const { x, y } of dam) {
    if (world.getRails().has(x, y)) return 'track';
    if (world.getMap().getTile(x, y)!.type === TileType.ROAD) return 'road';
    if (world.getStructureMap().getStructureAt(x, y) !== null) return 'building';
  }
  const mine = lotBboxOf(dam);
  for (const { type, footprint } of world.getStructureMap().iterStructures()) {
    if (type !== 'hydro_dam') continue;
    const other = lotBboxOf(footprint);
    const apart = Math.max(other.x - (mine.x + mine.w), mine.x - (other.x + other.w), other.y - (mine.y + mine.h), mine.y - (other.y + other.h));
    if (apart < DAM_GAP) return 'near';
  }
  const across = mine.w > 1 ? { dx: 0, dy: 1 } : { dx: 1, dy: 0 };
  return hasWater(world, dam, across.dx, across.dy) && hasWater(world, dam, -across.dx, -across.dy) ? null : 'still';
}

/** The tiles of a dam through `at`, from north to south or west to east, or why there can be none. Of two ways across it takes the shorter one that is free. */
export function damThrough(world: World, at: Tile): readonly Tile[] | DamRefusal {
  if (!world.isWater(at.x, at.y)) return 'dry';
  const ways = [crossing(world, at, 1, 0), crossing(world, at, 0, 1)].filter((way) => way !== null).sort((a, b) => a.length - b.length);
  const reasons = ways.map((way) => whyNotHere(world, way));
  return ways[reasons.indexOf(null)] ?? reasons[0] ?? 'banks';
}
