/**
 * The ground that roads, parks and placed buildings make for themselves, and which ground a zone can take. Pure: reads the world.
 *
 * Corners of roads, placed buildings and lots never move. Zoned land without a building may tilt, because a lot needs no level ground.
 * A track holds no ground: it runs on a viaduct over any.
 * No tile changes between land and water: no corner sinks into the sea, and those in it stay where a road crosses on a bridge.
 * For all else callers pass only dry tiles.
 */

import { MAX_ELEVATION, MAX_PLAYER_SLOPE_DELTA, MIN_LAND_ELEVATION, SEA_LEVEL, roadHeight, tileVertices, tilesTouchingVertex } from '../core/Terrain';
import type { VertexWrite } from '../core/Terrain';
import { TileType, isZoneType } from '../core/Tile';
import type { Tile, ZoneTileType } from '../core/Tile';
import { isStructureType } from '../core/StructureMap';
import { padOfBuilding, standsOnPad } from '../core/lotGround';
import { DIRECTIONS, LOT_MAX_DEPTH, heightsOf, standsFromStreet } from '../core/zoneGrowth';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';

export interface Grading {
  /** Corners that move, row by row. */
  readonly writes: readonly VertexWrite[];
  /** Tiles whose ground cannot be made to fit. */
  readonly misfits: ReadonlySet<TileCoord>;
}

/**
 * Raise, Lower and Level never move the ground under these: roads, zones and placed buildings. The tile type is enough for the last,
 * because a structure tile always has its StructureMap entry (save validation and the dispatcher see to it).
 */
export function isStructuredCell(world: World, tile: Tile, x: number, y: number): boolean {
  if (tile.type === TileType.ROAD || isZoneType(tile.type) || isStructureType(tile.type)) return true;
  return world.getMap().getBuildings().getBuildingAt(x, y) !== null;
}

/** What a corner costs that moves by `steps`. The price counts moved ground and not height, so the first step weighs most. */
const moving = (steps: number) => (steps === 0 ? 0 : 1 + steps);
/** What a road tile costs, in the same unit, that climbs by 0 to 3 steps. The least earth alone goes up and down twice as often, for 3 to 11% less money. */
const CLIMB = [0, 2, 12, 30] as const;
/** The same for a tile that hangs to its side. */
const TILT = [0, 1, 12, 30] as const;
/** For a first or last tile that is not level, in a street that needs work anyway: the next street could join it only at the same slant for its whole length, and three times as many blocks did not close. */
const SLOPED_END = 4;

const HEIGHTS = MAX_ELEVATION - MIN_LAND_ELEVATION + 1;

/** Corner heights as they will be: the terrain with what is planned on top. Corners are counted row by row. */
class Draft {
  private readonly planned = new Map<number, number>();
  private readonly held = new Map<number, boolean>();
  private readonly size: number;

  constructor(private readonly world: World) {
    this.size = world.getTerrain().getWidth() + 1;
  }

  corner(vx: number, vy: number): number {
    return vy * this.size + vx;
  }

  /** The corners of a tile, in the order of tileVertices. */
  corners({ x, y }: TileCoord): number[] {
    return tileVertices(x, y).map(([vx, vy]) => this.corner(vx, vy));
  }

  now(corner: number): number {
    return this.world.getTerrain().getVertexHeight(corner % this.size, Math.floor(corner / this.size));
  }

  at(corner: number): number {
    return this.planned.get(corner) ?? this.now(corner);
  }

  set(corner: number, height: number): void {
    this.planned.set(corner, height);
  }

  isLevel(tile: TileCoord): boolean {
    return new Set(this.corners(tile).map((corner) => this.at(corner))).size === 1;
  }

  /** Whether something that stands, or what was planned before, needs this corner as it is. */
  isHeld(corner: number): boolean {
    let held = this.held.get(corner);
    if (held === undefined) {
      const map = this.world.getMap();
      held = tilesTouchingVertex(corner % this.size, Math.floor(corner / this.size), map.getWidth(), map.getHeight())
        .some(([x, y]) => {
          const tile = map.getTile(x, y)!;
          return isZoneType(tile.type) ? map.getBuildings().getBuildingAt(x, y) !== null : isStructuredCell(this.world, tile, x, y);
        });
      this.held.set(corner, held);
    }
    return held;
  }

  hold(corner: number): void {
    this.held.set(corner, true);
  }

  /** Whether a corner at `height` is within the step of its neighbours, those in `apart` left out. */
  fits(corner: number, height: number, apart?: ReadonlySet<number>): boolean {
    const map = this.world.getMap(), vx = corner % this.size, vy = Math.floor(corner / this.size);
    for (let y = Math.max(0, vy - 1); y <= Math.min(map.getHeight(), vy + 1); y++) {
      for (let x = Math.max(0, vx - 1); x <= Math.min(map.getWidth(), vx + 1); x++) {
        const beside = y * this.size + x;
        if (beside !== corner && !apart?.has(beside) && Math.abs(this.at(beside) - height) > MAX_PLAYER_SLOPE_DELTA) return false;
      }
    }
    return true;
  }

  writes(): VertexWrite[] {
    return [...this.planned].filter(([corner, height]) => this.now(corner) !== height).sort(([a], [b]) => a - b)
      .map(([corner, height]) => ({ vx: corner % this.size, vy: Math.floor(corner / this.size), height }));
  }
}

/**
 * The best heights for a road along `path`, whose tiles share an edge with the next one: every tile even, for the least of what
 * `moving`, CLIMB, TILT and SLOPED_END count. Only corners of the path move. The misfit is the tile at which no height is left.
 * A path that is even already moves nothing, also where it ends on a slope: level ends would cost it ground that it does not need,
 * and cut the edge off a plain beside it. Over a corner under water the road has the one height of bridges, see roadHeight.
 *
 * It walks the path and keeps, for each pair of heights of the edge through which it leaves a tile, the cheapest way there.
 * From the edge before, one more height gives the tile: the fourth follows, because opposite corners of an even tile have equal sums.
 */
export function gradeRoad(world: World, path: readonly TileCoord[]): Grading {
  if (path.every(({ x, y }) => world.canBuildRoadAt(x, y))) return { writes: [], misfits: new Set() };
  const draft = new Draft(world);
  const stuck = (tile: TileCoord): Grading => ({ writes: [], misfits: new Set([tile]) });
  const tiles = path.map((tile) => draft.corners(tile));
  const own = new Set(tiles.flat());
  const isWet = (corner: number) => draft.now(corner) <= SEA_LEVEL;
  const dry = new Set([...own].filter((corner) => !isWet(corner)));
  const costs = new Map([...own].map((corner) => {
    const now = roadHeight(draft.now(corner));
    return [corner, Array.from({ length: HEIGHTS }, (_, i) => {
      const height = MIN_LAND_ELEVATION + i;
      if (height === now) return 0;
      return isWet(corner) || draft.isHeld(corner) || !draft.fits(corner, height, dry) ? Infinity : moving(Math.abs(height - now));
    })];
  }));

  /** The corners of the side of tile `i` that faces the next one on the path (`ahead` 1), or the one before (-1). */
  const sideOf = (i: number, ahead: 1 | -1) => {
    const [a, b] = i + ahead in path ? [path[i], path[i + ahead]] : i - ahead in path ? [path[i - ahead], path[i]] : [{ x: 0, y: 0 }, { x: ahead, y: 0 }];
    const [top, right, bottom, left] = tiles[i];
    return b.x > a.x ? [right, bottom] : b.x < a.x ? [top, left] : b.y > a.y ? [left, bottom] : [top, right];
  };

  let entry = sideOf(0, -1);
  let best = Array.from({ length: HEIGHTS ** 2 }, (_, state) => costs.get(entry[0])![Math.floor(state / HEIGHTS)] + costs.get(entry[1])![state % HEIGHTS]);
  const ways: { exit: number[]; back: number[] }[] = [];
  for (let i = 0; i < path.length; i++) {
    const exit = sideOf(i, 1);
    // At a turn both edges have one corner, `inner`, and the one across from it is on neither.
    const inner = entry.findIndex((corner) => exit.includes(corner));
    const outer = tiles[i].find((corner) => !entry.includes(corner) && !exit.includes(corner));
    // Not for a click: a street clicked tile by tile would cut a trench into the hill.
    const isEnd = path.length > 2 && (i === 0 || i === path.length - 1);
    const next = new Array<number>(HEIGHTS ** 2).fill(Infinity), back = new Array<number>(HEIGHTS ** 2).fill(-1);
    for (let state = 0; state < best.length; state++) {
      if (best[state] === Infinity) continue;
      const a = Math.floor(state / HEIGHTS), b = state % HEIGHTS;
      for (let c = 0; c < HEIGHTS; c++) {
        // Straight on, c lies ahead of a and d of b. At a turn c is the new corner of the edge ahead, and d the outer one.
        const d = inner === 0 ? b + c - a : inner === 1 ? a + c - b : b + c - a;
        const [lowest, highest] = [Math.min(a, b, c, d), Math.max(a, b, c, d)];
        if (d < 0 || d >= HEIGHTS || highest - lowest > MAX_PLAYER_SLOPE_DELTA) continue;
        const cost = best[state] + (inner < 0
          ? costs.get(exit[0])![c] + costs.get(exit[1])![d] + CLIMB[Math.abs(c - a)] + TILT[Math.abs(b - a)]
          : costs.get(exit.find((corner) => corner !== entry[inner])!)![c] + costs.get(outer!)![d]
            + CLIMB[Math.abs(b - a)] + CLIMB[Math.abs(c - (inner === 0 ? a : b))])
          + (isEnd && highest > lowest ? SLOPED_END : 0);
        const kept = inner === 0 ? a : b;
        const to = inner < 0 ? c * HEIGHTS + d : exit[0] === entry[inner] ? kept * HEIGHTS + c : c * HEIGHTS + kept;
        if (cost < next[to]) {
          next[to] = cost;
          back[to] = state;
        }
      }
    }
    if (next.every((cost) => cost === Infinity)) return stuck(path[i]);
    ways.push({ exit, back });
    best = next;
    entry = exit;
  }

  let state = best.indexOf(Math.min(...best));
  const lay = (corner: number, height: number) => {
    if (!isWet(corner)) draft.set(corner, height);
  };
  const set = (edge: readonly number[]) => {
    lay(edge[0], MIN_LAND_ELEVATION + Math.floor(state / HEIGHTS));
    lay(edge[1], MIN_LAND_ELEVATION + (state % HEIGHTS));
  };
  for (const { exit, back } of ways.reverse()) {
    set(exit);
    state = back[state];
  }
  set(sideOf(0, -1));
  for (let i = 1; i < path.length; i++) {
    const [entered, left] = [sideOf(i, -1), sideOf(i, 1)];
    const outer = tiles[i].findIndex((corner) => !entered.includes(corner) && !left.includes(corner));
    const at = (n: number) => roadHeight(draft.at(tiles[i][(outer + n) % 4]));
    if (outer >= 0) lay(tiles[i][outer], at(1) + at(3) - at(2));
  }
  // The corner outside a turn lies beside one of another tile of the road, and no tile of the road has both.
  const cliff = path.find((_, i) => tiles[i].some((corner) => !draft.fits(corner, draft.at(corner))));
  return cliff ? stuck(cliff) : { writes: draft.writes(), misfits: new Set() };
}

/** Bring all of `cells` to one height: `wanted`, or that of their held corners, else the one that moves the least. False where none fits. */
function layFlat(draft: Draft, cells: readonly TileCoord[], wanted?: number): boolean {
  const corners = [...new Set(cells.flatMap((cell) => draft.corners(cell)))], own = new Set(corners);
  let best = { height: 0, cost: Infinity };
  for (const height of wanted === undefined ? new Set(corners.map((corner) => draft.at(corner)).sort((a, b) => a - b)) : [wanted]) {
    const cost = corners.reduce((sum, corner) => {
      const steps = Math.abs(draft.at(corner) - height);
      return sum + (steps > 0 && (draft.isHeld(corner) || !draft.fits(corner, height, own)) ? Infinity : moving(steps));
    }, 0);
    if (cost < best.cost) best = { height, cost };
  }
  if (best.cost === Infinity) return false;
  for (const corner of corners) {
    draft.set(corner, best.height);
    draft.hold(corner);
  }
  return true;
}

/** The ground for one building, or for one click of a park, on all of `cells`, at the height `wanted` if there is one. */
export function gradeBuilding(world: World, cells: readonly TileCoord[], wanted?: number): Grading {
  const draft = new Draft(world);
  return layFlat(draft, cells, wanted) ? { writes: draft.writes(), misfits: new Set() } : { writes: [], misfits: new Set(cells) };
}

/**
 * Which of `tiles` can be zoned. Zones move no ground, because a lot stands on its pad (lotGround.ts). So a slope can be zoned where a
 * lot from a street can reach it, over land of the same use and on one pad; level land anywhere, for a street that comes later.
 * `zone` is the use they get, and `rezones` tells whether a zoned tile that is not one of them gets it too.
 */
export function zoneLand(world: World, tiles: readonly TileCoord[], zone: ZoneTileType, rezones: (tile: TileCoord) => boolean): { readonly slopes: ReadonlySet<TileCoord>; readonly misfits: ReadonlySet<TileCoord> } {
  const map = world.getMap(), heightAt = heightsOf(world);
  const slopes = new Set<TileCoord>(), misfits = new Set(tiles.filter(({ x, y }) => !world.canBuildAt(x, y, 1, 1)));
  const id = ({ x, y }: TileCoord) => y * map.getWidth() + x;
  const zoned = new Set(tiles.filter((tile) => !misfits.has(tile)).map(id));
  // Row by row from the street, because each lies behind the one before.
  for (let steps = 0; steps < LOT_MAX_DEPTH; steps++) {
    for (const tile of misfits) {
      const { x, y } = tile;
      const isReached = DIRECTIONS.some(({ side, dx, dy }) => {
        if (map.getTile(x + dx * (steps + 1), y + dy * (steps + 1))?.type !== TileType.ROAD) return false;
        for (let i = 1; i <= steps; i++) {
          const there = map.getTile(x + dx * i, y + dy * i)!;
          if (!zoned.has(id(there)) && !(there.type === zone || (isZoneType(there.type) && rezones(there)))) return false;
          // Who stands there has the only lot that could come this far, and its pad can be another one, because it may be wider.
          // One of another use goes with this drag, or is met further on, where its house ends the way.
          const building = map.getBuildings().getBuildingAt(there.x, there.y);
          if (building === null || there.type !== zone) continue;
          const pad = padOfBuilding(building, heightAt);
          return building.frontage === side && Array.from({ length: i }).every((_, k) => standsOnPad(x + dx * k, y + dy * k, pad, heightAt));
        }
        return standsFromStreet(x, y, side, steps, world);
      });
      if (!isReached) continue;
      misfits.delete(tile);
      slopes.add(tile);
      zoned.add(id(tile));
    }
  }
  return { slopes, misfits };
}

/** How many level tiles more one level tile must bring that a drag of parks tilts. */
const WORTH_A_LEVEL_TILE = 2;

/**
 * The ground for a drag of parks over `tiles`. Shaping land tilts what is beside it, so a street that ends one step below a plain would
 * lift or cut a strip and spoil level land on both sides. Each piece of moved ground must therefore pay WORTH_A_LEVEL_TILE. Where one
 * does not, the level tiles it would tilt keep their ground, and the drag is laid again round them. So it never ends with fewer tiles
 * than without shaping, and each round keeps at least one more.
 */
export function gradeParks(world: World, tiles: readonly TileCoord[]): Grading {
  const ground = new Draft(world);
  const level = new Set(tiles.filter((tile) => ground.isLevel(tile)));
  const kept: TileCoord[] = [];
  for (;;) {
    const { draft, misfits } = layRows(world, tiles, kept);
    const wasted = piecesOf(draft, tiles).flatMap((piece) => {
      const count = (has: (tile: TileCoord) => boolean) => piece.filter(has).length;
      const lost = piece.filter((tile) => level.has(tile) && misfits.has(tile));
      return count((tile) => !misfits.has(tile)) - count((tile) => level.has(tile)) >= WORTH_A_LEVEL_TILE * lost.length ? [] : lost;
    });
    if (wasted.length === 0) return { writes: draft.writes(), misfits };
    kept.push(...wasted);
  }
}

/** Those of `tiles` that have a corner that moves, in pieces: tiles with such a corner in common belong together. */
function piecesOf(draft: Draft, tiles: readonly TileCoord[]): TileCoord[][] {
  const around = new Map<number, TileCoord[]>();
  for (const tile of tiles) {
    for (const corner of draft.corners(tile)) {
      if (draft.at(corner) !== draft.now(corner)) around.set(corner, [...(around.get(corner) ?? []), tile]);
    }
  }
  const seen = new Set<TileCoord>(), pieces: TileCoord[][] = [];
  for (const [first] of around.values()) {
    if (seen.has(first)) continue;
    const piece = new Set([first]);
    // It grows while it is walked.
    for (const tile of piece) {
      for (const beside of draft.corners(tile).flatMap((corner) => around.get(corner) ?? [])) piece.add(beside);
    }
    for (const tile of piece) seen.add(tile);
    pieces.push([...piece]);
  }
  return pieces;
}

/**
 * One way to lay the tiles; those in `kept` hold their ground. Only land by a street is shaped: a tile with a road straight ahead
 * within LOT_MAX_DEPTH and nothing but level parks of this drag or level zones on the way. It is taken row by row from the street and
 * so has the height of the street; where two heights meet a tile stays as it is, a bank between two terraces. Everywhere else only
 * level tiles fit, so neither hills nor plains are dug away for a drag.
 */
function layRows(world: World, tiles: readonly TileCoord[], kept: readonly TileCoord[]) {
  const map = world.getMap(), draft = new Draft(world);
  const misfits = new Set<TileCoord>(), laid = new Set<number>();
  const id = ({ x, y }: TileCoord) => y * map.getWidth() + x;
  for (const corner of kept.flatMap((tile) => draft.corners(tile))) draft.hold(corner);
  const isReached = ({ x, y }: TileCoord, row: number) => DIRECTIONS.some(({ dx, dy }) => {
    if (map.getTile(x + dx * row, y + dy * row)?.type !== TileType.ROAD) return false;
    for (let i = 1; i < row; i++) {
      const between = map.getTile(x + dx * i, y + dy * i)!;
      if (!laid.has(id(between)) && !(isZoneType(between.type) && draft.isLevel(between))) return false;
    }
    return true;
  });
  let rest = [...tiles];
  for (let row = 1; row <= LOT_MAX_DEPTH; row++) {
    // One tile after the other: none of a row lies on the way of another one, so `laid` may grow meanwhile.
    rest = rest.filter((tile) => {
      if (!isReached(tile, row)) return true;
      if (layFlat(draft, [tile])) laid.add(id(tile));
      else misfits.add(tile);
      return false;
    });
  }
  for (const tile of rest) {
    if (!draft.isLevel(tile)) misfits.add(tile);
  }
  return { draft, misfits };
}
