/**
 * What holds a tile that Level cannot make even, and the way out. Pure: reads the world, changes nothing.
 *
 * Ground under roads, zones and placed buildings never moves, and so neither do the corners they share with the tile beside them.
 */

import { TileType } from '../core/Tile';
import { SEA_LEVEL, tileVertices } from '../core/Terrain';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { rectDragPath } from './BulldozeTool';
import { Tool } from './Tool';
import { buildToolCommands, isStructuredCell } from './ToolActions';

export type Holder = 'road' | 'zone' | 'building';

/** With neither `by` nor `from` nothing built is in the way: the ground around the tile is as steep as it can be. */
export interface GroundHold {
  /** What to bulldoze first, or null when Level only has to start at `from`. */
  readonly by: Holder | null;
  /** Where `by` lies against `from`, which tells two roads apart. */
  readonly side: 'higher' | 'lower' | null;
  /** What to drag Level from, or null when a click on the tile is enough. */
  readonly from: Holder | null;
  /** One click with this makes the tile fit for a road, so that `by` can stay. */
  readonly click?: Tool.TERRAIN_UP | Tool.TERRAIN_DOWN;
  /** Nothing holds the red tiles of the street, but Level dragged along all of it would spoil one that fits now: begin it at `at`, or build elsewhere. */
  readonly level?: 'here' | 'nowhere';
  /** The tile of a street that it is about, which need not be the first red one. */
  readonly at?: TileCoord;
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

/** The slope a road accepts, whatever its height. */
function isEvenSlope([top, right, bottom, left]: readonly number[]): boolean {
  return top + bottom === left + right;
}

/** The corners of any tile after `tool` was used on `tiles`; for Level, in a drag from `start`. */
function cornersAfter(world: World, tool: Tool, tiles: TileCoord[], start = tiles[0]): (tile: TileCoord) => number[] {
  const writes = buildToolCommands(tool, tiles, world, start).flatMap((c) => (c.kind === 'vertex-edit' ? c.writes : []));
  const heights = new Map(writes.map(({ vx, vy, height }) => [`${vx},${vy}`, height]));
  return ({ x, y }) => tileVertices(x, y).map(([vx, vy]) => heights.get(`${vx},${vy}`) ?? world.getTerrain().getVertexHeight(vx, vy));
}

function clickForRoad(world: World, tile: TileCoord): GroundHold['click'] {
  if (isEvenSlope(cornerHeights(world, tile))) return undefined;
  return ([Tool.TERRAIN_UP, Tool.TERRAIN_DOWN] as const).find((tool) => {
    const after = cornersAfter(world, tool, [tile])(tile);
    return isEvenSlope(after) && Math.min(...after) > SEA_LEVEL;
  });
}

function holdOf(world: World, tile: TileCoord): GroundHold {
  const corners = tileVertices(tile.x, tile.y);
  const holders = AROUND.flatMap(([dx, dy], i) => {
    const at = { x: tile.x + dx, y: tile.y + dy };
    const kind = holderAt(world, at.x, at.y);
    if (kind === null) return [];
    const shared = tileVertices(at.x, at.y).filter(([vx, vy]) => corners.some(([cx, cy]) => cx === vx && cy === vy));
    // Level takes the lowest corner of the tile it starts on.
    return [{ at, kind, beside: i < 4, level: Math.min(...cornerHeights(world, at)), heights: shared.map(([vx, vy]) => world.getTerrain().getVertexHeight(vx, vy)) }];
  });
  const even = new Set(cornerHeights(world, tile)).size === 1;
  const ways = even ? [] : holders.flatMap((from) => {
    const blocking = holders.filter(({ heights }) => heights.some((h) => h !== from.level));
    // Across a corner, a road that climbs past the tile would be told from itself as "the other road".
    return blocking.includes(from) || (!from.beside && blocking.length > 0) ? [] : [{ from, blocking }];
  });
  const cost = ({ from, blocking }: (typeof ways)[number]) => (blocking.length === 0 ? 0 : 100) + (from.kind === 'road' ? 0 : 10) + blocking.length;
  const way = ways.sort((a, b) => cost(a) - cost(b))[0];
  // Nothing built is in the way, but free ground close by is so high or low that Level cannot bring the tile to that height.
  if (way?.blocking.length === 0 && cornersAfter(world, Tool.TERRAIN_LEVEL, [tile], way.from.at)(tile).some((h) => h !== way.from.level)) return { by: null, side: null, from: null };
  const blocking = way?.blocking ?? holders;
  const by = blocking.find(({ kind }) => kind === 'road') ?? blocking[0];
  return {
    by: by?.kind ?? null,
    side: way && by ? (by.heights.some((h) => h > way.from.level) ? 'higher' : 'lower') : null,
    from: way?.from.kind ?? null,
    click: by && clickForRoad(world, tile),
  };
}

/** How far along a street Level is tried from. Each try plans a whole drag. */
const LATER_STARTS = 6;

/** For a street too steep for a road; null when one drag with Level from its first tile to its last, or a click on its only one, is enough. */
export function roadHold(world: World, tiles: readonly TileCoord[]): GroundHold | null {
  const stuckFrom = (start: TileCoord) => {
    const after = cornersAfter(world, Tool.TERRAIN_LEVEL, rectDragPath(start, tiles[tiles.length - 1]), start);
    return tiles.filter((tile) => !isEvenSlope(after(tile)));
  };
  const stuck = stuckFrom(tiles[0]);
  if (stuck.length === 0) return null;
  const isRed = (tile: TileCoord) => !isEvenSlope(cornerHeights(world, tile));
  const red = stuck.filter(isRed);
  if (red.length === 0) {
    // What holds a tile that fits now is not in the way of the street, so nobody is told to bulldoze it.
    const later = tiles.slice(1, 1 + LATER_STARTS).find((start) => stuckFrom(start).length === 0);
    return { by: null, side: null, from: null, level: later ? 'here' : 'nowhere', at: later ?? tiles.find(isRed) };
  }
  const holds = red.map((at) => ({ ...holdOf(world, at), at }));
  return holds.find(({ by, from }) => by !== null || from !== null) ?? holds[0];
}

/** Whether Level, dragged over sloped `tiles` from the first one, makes ground flat for zones or parks, or for one building on all of them. */
export function levelFlattens(world: World, tiles: TileCoord[], together: boolean): boolean {
  const after = cornersAfter(world, Tool.TERRAIN_LEVEL, tiles);
  const flat = (tile: TileCoord) => new Set(after(tile)).size === 1 && after(tile)[0] > SEA_LEVEL;
  if (together) return tiles.every(flat) && new Set(tiles.map((tile) => after(tile)[0])).size === 1;
  return tiles.some((tile) => holderAt(world, tile.x, tile.y) === null && flat(tile));
}

/** For a click or drag of Level, begun at `start`, that moves nothing; null when the ground is level already. */
export function levelHold(world: World, tiles: readonly TileCoord[], start: TileCoord): GroundHold | null {
  const target = Math.min(...cornerHeights(world, start));
  const free = tiles.filter(({ x, y }) => holderAt(world, x, y) === null);
  const tile = free.find((t) => new Set(cornerHeights(world, t)).size > 1) ?? free.find((t) => cornerHeights(world, t)[0] !== target);
  return tile ? holdOf(world, tile) : null;
}
