/**
 * What holds a tile that Level cannot make even, and the way out. Pure: reads the world, changes nothing.
 *
 * Ground under roads, zones and placed buildings never moves, and so neither do the corners they share with the tile beside them.
 */

import { TileType } from '../core/Tile';
import { tileVertices } from '../core/Terrain';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { isStructuredCell } from './ToolActions';

export type Holder = 'road' | 'zone' | 'building';

/** With neither `by` nor `from` nothing is built there: the ground around the tile is as steep as it can be. */
export interface GroundHold {
  /** What to bulldoze first, or null when Level only has to start at `from`. */
  readonly by: Holder | null;
  /** Where `by` lies against `from`, which tells two roads apart. */
  readonly side: 'higher' | 'lower' | null;
  /** What to drag Level from, or null when a click on the tile is enough. */
  readonly from: Holder | null;
}

/** Those that share an edge with the tile come first. */
const AROUND = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

function holderAt(world: World, x: number, y: number): Holder | null {
  const tile = world.getMap().getTile(x, y);
  if (!tile || !isStructuredCell(world, tile, x, y)) return null;
  if (tile.type === TileType.ROAD) return 'road';
  return world.getStructureMap().getStructureAt(x, y) || world.getMap().getBuildings().getBuildingAt(x, y) ? 'building' : 'zone';
}

function cornerHeights(world: World, { x, y }: TileCoord): number[] {
  return tileVertices(x, y).map(([vx, vy]) => world.getTerrain().getVertexHeight(vx, vy));
}

function holdOf(world: World, tile: TileCoord): GroundHold {
  const corners = tileVertices(tile.x, tile.y);
  const holders = AROUND.flatMap(([dx, dy], i) => {
    const at = { x: tile.x + dx, y: tile.y + dy };
    const kind = holderAt(world, at.x, at.y);
    if (kind === null) return [];
    const shared = tileVertices(at.x, at.y).filter(([vx, vy]) => corners.some(([cx, cy]) => cx === vx && cy === vy));
    // Level takes the lowest corner of the tile it starts on.
    return [{ kind, beside: i < 4, level: Math.min(...cornerHeights(world, at)), heights: shared.map(([vx, vy]) => world.getTerrain().getVertexHeight(vx, vy)) }];
  });
  const even = new Set(cornerHeights(world, tile)).size === 1;
  const ways = even ? [] : holders.flatMap((from) => {
    const blocking = holders.filter(({ heights }) => heights.some((h) => h !== from.level));
    // Across a corner, a road that climbs past the tile would be told from itself as "the other road".
    return blocking.includes(from) || (!from.beside && blocking.length > 0) ? [] : [{ from, blocking }];
  });
  const cost = ({ from, blocking }: (typeof ways)[number]) => (blocking.length === 0 ? 0 : 100) + (from.kind === 'road' ? 0 : 10) + blocking.length;
  const way = ways.sort((a, b) => cost(a) - cost(b))[0];
  const blocking = way?.blocking ?? holders;
  const by = blocking.find(({ kind }) => kind === 'road') ?? blocking[0];
  return {
    by: by?.kind ?? null,
    side: way && by ? (by.heights.some((h) => h > way.from.level) ? 'higher' : 'lower') : null,
    from: way?.from.kind ?? null,
  };
}

/** For a tile too steep for a road; null when a click with Level is enough. */
export function roadHold(world: World, tile: TileCoord): GroundHold | null {
  const heights = cornerHeights(world, tile);
  const lowest = Math.min(...heights);
  const held = tileVertices(tile.x, tile.y).map(([vx, vy]) => AROUND.some(([dx, dy]) => {
    const at = { x: tile.x + dx, y: tile.y + dy };
    return tileVertices(at.x, at.y).some(([cx, cy]) => cx === vx && cy === vy) && holderAt(world, at.x, at.y) !== null;
  }));
  const [top, right, bottom, left] = heights.map((h, i) => (held[i] ? h : lowest));
  return top + bottom === left + right ? null : holdOf(world, tile);
}

/** For a click or drag of Level, begun at `start`, that moves nothing; null when the ground is level already. */
export function levelHold(world: World, tiles: readonly TileCoord[], start: TileCoord): GroundHold | null {
  const target = Math.min(...cornerHeights(world, start));
  const free = tiles.filter(({ x, y }) => holderAt(world, x, y) === null);
  const tile = free.find((t) => new Set(cornerHeights(world, t)).size > 1) ?? free.find((t) => cornerHeights(world, t)[0] !== target);
  return tile ? holdOf(world, tile) : null;
}
