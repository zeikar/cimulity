/**
 * Deterministic placement of what stands on the ground: trees on open land, along roads and in parks, and street lamps.
 *
 * Pure module: no Pixi, no DOM. Safe to import in vitest headless tests.
 *
 * All of it is in the tiles of core, so that everything stands at its place from every side. Whoever draws it turns it.
 *
 * Offsets on the screen are those of a city that is not turned. They follow the iso basis of IsoTransform.ts:
 *   tile (+1, 0) → screen (+32, +16)
 *   tile (-1, 0) → screen (-32, -16)
 *   tile ( 0,+1) → screen (-32, +16)
 *   tile ( 0,-1) → screen (+32, -16)
 */

import type { RoadDescriptor } from '../../roadAutoTile';
import type { TileCoord } from '../../../types/coordinates';
import { shuffled } from './zoneLooks';

const DECO_SALT = 0x27d4eb2f;

/** Per-category salts passed as extra arguments to decoHash. */
export const PARK_SALT = 1;
export const STREET_SALT = 2;
export const EMPTY_SALT = 3;
const WOODS_SALT = 6;
const PAVEMENT_SALT = 8;
const GROVE_SALT = 10;

/** Deterministic unsigned 32-bit hash of an integer tuple.
 *  View-independent: seed only from (x,y)/id + a category salt, never
 *  Math.random / iteration order / frame count. */
export function decoHash(...nums: number[]): number {
  let h = DECO_SALT | 0;
  for (const n of nums) {
    h = Math.imul(h ^ (n | 0), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 15), 0x45d9f3b);
  }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

/** Smooth hills of 0..1 over the map, about `size` tiles wide. */
export function noise(x: number, y: number, size: number, salt: number): number {
  const [gx, gy] = [Math.floor(x / size), Math.floor(y / size)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [tx, ty] = [smooth(x / size - gx), smooth(y / size - gy)];
  const at = (cx: number, cy: number) => (decoHash(cx, cy, salt) % 1000) / 999;
  return (at(gx, gy) * (1 - tx) + at(gx + 1, gy) * tx) * (1 - ty) + (at(gx, gy + 1) * (1 - tx) + at(gx + 1, gy + 1) * tx) * ty;
}

/** Round, tall (both with blossom in spring), fir and the others by name. A clump is three oaks in one picture. */
export type TreeKind = 'tree0' | 'tree1' | 'tree2' | 'oak' | 'birch' | 'poplar' | 'pine' | 'willow' | 'clump' | 'bush';
export type DecoKind = TreeKind | 'fir' | 'street-tree' | 'planter' | 'lamp' | 'boulders' | 'reeds' | 'bench';

// ── Trees on the grass beside a road ─────────────────────────────────────────

/**
 * Fraction of the tile used to bias the tree trunk toward the road edge.
 * TILE_WIDTH=64 → hw=32; TILE_HEIGHT=32 → hh=16.
 * STREET_SHOULDER=0.25 gives dx-max=8 px, dy-max=4 px — shoulder-width offset.
 */
const STREET_SHOULDER = 0.25;
const HW = 32; // TILE_WIDTH / 2
const HH = 16; // TILE_HEIGHT / 2

/**
 * Proportion of roadside grass cells that get a street tree (out of 100).
 * Lower = sparser. Tunable without touching any other logic.
 */
const STREET_DENSITY = 35;
/** All trees along a street are of one of these. */
const STREET_KINDS = ['tree0', 'tree1', 'birch'] as const;

/** Trees are 38 to 46 px high and a first home 19: at full size a row of trees hides the road and the homes behind it. */
export const STREET_TREE_SCALE = 0.68;

export interface StreetTreeCandidate {
  /** Unique stable key for this tree. */
  key: string;
  kind: TreeKind;
  /** Screen-space X offset (px) toward the adjacent road edge, from tile center. */
  dx: number;
  /** Screen-space Y offset (px) toward the adjacent road edge, from tile center. */
  dy: number;
}

/**
 * Decide whether a street tree stands at grass cell (x, y).
 *
 * Returns a StreetTreeCandidate (with shoulder-biased screen offset) when:
 *   - isPlainGrass(x, y) is true
 *   - exactly 1 of the 4 orthogonal data neighbors is a road tile
 *   - decoHash(x, y, STREET_SALT) % 100 < STREET_DENSITY
 *
 * Returns null for junctions (≥2 road neighbors), non-roadside cells (0 road
 * neighbors), non-grass cells, and cells that fail the hash gate.
 */
export function streetTreeForCell(
  x: number,
  y: number,
  isRoad: (x: number, y: number) => boolean,
  isPlainGrass: (x: number, y: number) => boolean,
): StreetTreeCandidate | null {
  if (!isPlainGrass(x, y)) return null;

  // Orthogonal data neighbors: tile-space delta → [neighbor, screen delta]
  // Screen delta derived from iso basis (see module comment).
  const neighbors: [nx: number, ny: number, sdx: number, sdy: number][] = [
    [x + 1, y,     HW * STREET_SHOULDER,  HH * STREET_SHOULDER],  // tile (+1,0)
    [x - 1, y,    -HW * STREET_SHOULDER, -HH * STREET_SHOULDER],  // tile (-1,0)
    [x,     y + 1, -HW * STREET_SHOULDER,  HH * STREET_SHOULDER], // tile (0,+1)
    [x,     y - 1,  HW * STREET_SHOULDER, -HH * STREET_SHOULDER], // tile (0,-1)
  ];

  const roadNeighbors = neighbors.filter(([nx, ny]) => isRoad(nx, ny));

  if (roadNeighbors.length === 0 || roadNeighbors.length >= 2) return null;

  const h = decoHash(x, y, STREET_SALT);
  if (h % 100 >= STREET_DENSITY) return null;

  const [nx, ny, sdx, sdy] = roadNeighbors[0];
  return {
    key: `street:${x}:${y}`,
    // By the row or column of the road, for both of its sides.
    kind: STREET_KINDS[(nx === x ? decoHash(ny, 1, STREET_SALT) : decoHash(nx, 0, STREET_SALT)) % STREET_KINDS.length],
    dx: sdx,
    dy: sdy,
  };
}

// ── Trees on open land ───────────────────────────────────────────────────────

/** Out of 100 cells of meadow and of wood, how many have trees. Woods lie where `noise` is high. */
const MEADOW_DENSITY = 4;
const WOOD_DENSITY = 62;
const WOOD_FROM = 0.5;
const WOOD_TILES = 7;
/** Two poplars stand on so many of 100 cells with trees where fewer than `POPLARS_BELOW` of 100 have any. */
const POPLARS = 18;
const POPLARS_BELOW = 8;
/** And one clump on so many in an oak grove where more than `CLUMPS_ABOVE` have. It is a picture of oaks: any other grove would lose its colour. */
const CLUMPS = 50;
const CLUMPS_ABOVE = 45;
/** Of 100 cells with trees near water, how many have a willow. */
const WILLOWS = 60;
/** The largest size with anything built on one of these tiles. */
const LOW_TREE = 0.75;
const CLOSE_BY = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

function treeDensity(x: number, y: number): number {
  const wood = Math.max(0, noise(x, y, WOOD_TILES, WOODS_SALT) - WOOD_FROM) / (1 - WOOD_FROM);
  return MEADOW_DENSITY + (WOOD_DENSITY - MEADOW_DENSITY) * Math.min(1, wood * 1.5);
}

/** Each grove, a round place about so many tiles wide, has a kind of its own, and one tree in eight of it another one. */
const GROVE_TILES = 8;
const STRAYS = 12;
/** The kind of a grove for a pick in 0..99: a third has blossom in spring. */
const groveKind = (pick: number): TreeKind | 'conifer' => (pick < 18 ? 'tree0' : pick < 35 ? 'tree1' : pick < 58 ? 'oak' : pick < 78 ? 'birch' : 'conifer');

/** The kind of the nearest middle of a grove. */
function groveAt(x: number, y: number): TreeKind | 'conifer' {
  const [gx, gy] = [Math.floor(x / GROVE_TILES), Math.floor(y / GROVE_TILES)];
  let best = { far: Infinity, pick: 0 };
  for (let cy = gy - 1; cy <= gy + 1; cy++) {
    for (let cx = gx - 1; cx <= gx + 1; cx++) {
      const h = decoHash(cx, cy, GROVE_SALT);
      const far = Math.hypot((cx + (h % 256) / 256) * GROVE_TILES - x, (cy + ((h >>> 8) % 256) / 256) * GROVE_TILES - y);
      if (far < best.far) best = { far, pick: (h >>> 16) % 100 };
    }
  }
  return groveKind(best.pick);
}

export interface LandTree {
  /** Unique stable key: "land:x:y:i" where i is the slot index on this cell. */
  key: string;
  kind: TreeKind;
  /** Of the full-size picture. */
  scale: number;
  /** Sub-tile screen-space X offset (px) from tile center. */
  dx: number;
  /** Sub-tile screen-space Y offset (px) from tile center. */
  dy: number;
  /** Slot index within this cell (0 or 1); use for intra-tile z ordering. */
  slotIndex: number;
}

/**
 * Returns 0–2 deterministic trees for a plain-grass cell (x, y): woods with open meadows between them.
 *
 * Eligibility (GRASS + no structure owner, DIRT excluded) is fully delegated to
 * the isPlainGrass predicate — this function never inspects tile state itself.
 *
 * None stands beside a road, which it would hide. Close to a road, a zone or a building trees are low, so that those stay in sight
 * from every side; but for its size, what gets built on a neighbour does not change a tree.
 */
export function landTreesForCell(
  x: number,
  y: number,
  isRoad: (x: number, y: number) => boolean,
  isPlainGrass: (x: number, y: number) => boolean,
  isNearWater: (x: number, y: number) => boolean,
  isBuilt: (x: number, y: number) => boolean,
): LandTree[] {
  if (!isPlainGrass(x, y)) return [];

  const density = treeDensity(x, y);
  if (decoHash(x, y, EMPTY_SALT) % 100 >= density) return [];
  if (isRoad(x + 1, y) || isRoad(x - 1, y) || isRoad(x, y + 1) || isRoad(x, y - 1)) return [];

  // A hash of its own for each choice, so that they do not depend on each other.
  const pick = (channel: number, i = 0) => decoHash(x, y, i + channel * 10, EMPTY_SALT);
  const largest = CLOSE_BY.some(([ox, oy]) => isBuilt(x + ox, y + oy)) ? LOW_TREE : Infinity;
  /** Largest in the middle of a wood. */
  const scale = (i: number, more = 0) => Math.min(largest, 0.65 + 0.3 * (density / WOOD_DENSITY) + (pick(5, i) % 31) / 100 + more);
  const grove = groveAt(x, y);

  if (density < POPLARS_BELOW && pick(7) % 100 < POPLARS) {
    // Beside each other along one of the two ways that streets run.
    const way = pick(8) % 2 ? 1 : -1;
    return [-1, 1].map((side, i) => ({ key: `land:${x}:${y}:${i}`, kind: 'poplar', scale: scale(i, 0.15), dx: side * way * 9, dy: side * 4.5, slotIndex: i }));
  }
  if (density > CLUMPS_ABOVE && grove === 'oak' && pick(7) % 100 < CLUMPS) {
    return [{ key: `land:${x}:${y}:0`, kind: 'clump', scale: scale(0), dx: (pick(0) % 13) - 6, dy: (pick(1) % 9) - 4, slotIndex: 0 }];
  }

  const count = decoHash(x, y, 30, EMPTY_SALT) % 100 < density * 0.8 ? 2 : 1;
  const hasWillow = isNearWater(x, y) && pick(9) % 100 < WILLOWS;

  return Array.from({ length: count }, (_, i) => {
    const own = pick(6, i) % 100 < STRAYS ? groveKind(pick(2, i) % 100) : grove;
    const kind: TreeKind = i === 0 && hasWillow ? 'willow'
      : own === 'conifer' ? (pick(4, i) % 100 < 35 ? 'pine' : 'tree2')
      : pick(4, i) % 100 < 14 ? 'bush' : own;
    // Two on one cell keep to their own half, and the first one behind the second.
    const spread = count === 1 ? (pick(0, i) % 37) - 18 : (i ? 1 : -1) * (5 + (pick(0, i) % 14));
    const depth = count === 1 ? (pick(1, i) % 19) - 9 : (i ? 1 : -1) * (pick(1, i) % 8);
    return { key: `land:${x}:${y}:${i}`, kind, scale: scale(i), dx: spread, dy: depth, slotIndex: i };
  });
}

// ── Beaches ──────────────────────────────────────────────────────────────────

const BEACH_SALT = 9;

/**
 * Boulders or reeds on about one tile in four of the shore, on the sand between the line of the water and the grass. `height`: of
 * the corners of the ground, from the top corner of the tile; `low` is the height of the water. The place is in tiles.
 */
export function beachObject(x: number, y: number, height: (dx: number, dy: number) => number, low: number): { kind: 'boulders' | 'reeds'; scale: number; u: number; v: number } | null {
  const wet = CORNERS_OF_TILE.filter(([u, v]) => height(u, v) <= low);
  if (wet.length === 0 || wet.length === 4) return null;
  const pick = decoHash(x, y, BEACH_SALT);
  if (pick % 100 >= 25) return null;
  const mean = (axis: 0 | 1) => wet.reduce((sum, corner) => sum + corner[axis], 0) / wet.length;
  // From the wet side a little way up.
  const [u, v] = [mean(0), mean(1)].map((at) => 0.5 + (at - 0.5) * 0.5);
  const along = ((pick >>> 8) % 100) / 100 - 0.5;
  const [du, dv] = [u - 0.5, v - 0.5];
  const length = Math.hypot(du, dv) || 1;
  return { kind: (pick >>> 5) % 5 < 3 ? 'boulders' : 'reeds', scale: 0.8 + ((pick >>> 16) % 30) / 100, u: u - (dv / length) * along * 0.5, v: v + (du / length) * along * 0.5 };
}
const CORNERS_OF_TILE = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

// ── Pavements ────────────────────────────────────────────────────────────────

export interface PavementObject {
  key: string;
  kind: 'street-tree' | 'lamp' | 'planter';
  /** On the tile, 0..1 from its top corner along x and y. */
  u: number;
  v: number;
  /** Of the full-size picture. */
  scale: number;
}

/** What stands on pavements, from the middle of the road. */
const OUT = 0.415;
/** Tiles from one lamp of a street to the next. The trees stand halfway. */
const RHYTHM = 4;
/** The same on a bridge. */
const BRIDGE_RHYTHM = 3;
/** Out of 100 streets, how many have trees. */
const PLANTED = 85;
/** Of a tree at a junction, 15 px high: it may cover pavement and kerb, but not the middle of the crossing. */
const CORNER_TREE_SCALE = 0.72;
/** Tile offsets of the corners, clockwise from the one between north and east. */
const CORNERS = [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const;

export interface PavementSurroundings {
  isRoad(dx: number, dy: number): boolean;
  /**
   * May a tree stand on this side of the road? From some side of the city it hides what is there, so that has to be open ground,
   * and no empty zone, which has to stay in sight.
   */
  canPlant(dx: number, dy: number): boolean;
  /** Does a shop stand right there? */
  isShop(dx: number, dy: number): boolean;
  /** Is the road itself one? It has no trees. */
  isBridge: boolean;
}

/**
 * One lamp at a junction and others in an even rhythm along streets, never two close together; trees halfway between them and at
 * one corner of a junction; and tubs with clipped bushes in front of every second shop. Only for a road that has pavements.
 */
export function pavementObjects(x: number, y: number, { kind, arms }: RoadDescriptor, { isRoad, canPlant, isShop, isBridge }: PavementSurroundings): PavementObject[] {
  /** `along` in tiles from the middle of the side. */
  const object = (of: PavementObject['kind'], dx: number, dy: number, along = 0, scale = 1): PavementObject =>
    ({ key: `pave:${x}:${y}:${dx}:${dy}:${along}`, kind: of, u: 0.5 + dx * OUT + (dx === 0 ? along : 0), v: 0.5 + dy * OUT + (dy === 0 ? along : 0), scale });
  const isJunction = (dx: number, dy: number) =>
    isRoad(dx, dy) && ([[0, -1], [1, 0], [0, 1], [-1, 0]] as const).filter(([sx, sy]) => (dx + sx === 0 && dy + sy === 0) || isRoad(dx + sx, dy + sy)).length > 2;

  if (kind === 'cross' || kind === 'tee') {
    const free = CORNERS.filter(([dx, dy]) => !isRoad(dx, dy));
    const pick = decoHash(x, y, PAVEMENT_SALT);
    const open = free.filter(([dx, dy]) => !isBridge && canPlant(dx, dy));
    const planted = open[(pick >>> 4) % open.length];
    const others = free.filter((corner) => corner !== planted);
    // The next junction to the north or west has one already.
    const lamp = isJunction(0, -1) || isJunction(-1, 0) ? undefined : others[pick % others.length];
    return [
      ...(planted ? [object('street-tree', planted[0], planted[1], 0, CORNER_TREE_SCALE)] : []),
      ...(lamp ? [object('lamp', lamp[0], lamp[1])] : []),
    ];
  }
  if (kind !== 'straight') return [];

  const alongY = arms[0] === 'N';
  const [along, street] = alongY ? [y, x] : [x, y];
  const look = decoHash(street, alongY ? 1 : 0, PAVEMENT_SALT);
  const place = along + (look % RHYTHM);
  const sides = ([-1, 1] as const).map((side) => (alongY ? [side, 0] : [0, side]) as readonly [number, number]).filter(([dx, dy]) => !isRoad(dx, dy));
  const besideJunction = alongY ? isJunction(0, -1) || isJunction(0, 1) : isJunction(-1, 0) || isJunction(1, 0);
  const tubs = (x + y) % 2 === 0 ? [] : sides.filter(([dx, dy]) => isShop(dx, dy)).flatMap(([dx, dy]) => [-0.25, 0.25].map((at) => object('planter', dx, dy, at)));
  const rhythm = isBridge ? BRIDGE_RHYTHM : RHYTHM;
  if (place % rhythm === 0) {
    const lamp = sides[Math.floor(place / rhythm) % 2];
    return [...tubs, ...(lamp === undefined || besideJunction ? [] : [object('lamp', ...lamp)])];
  }
  if (isBridge || place % RHYTHM !== RHYTHM / 2 || (look >>> 4) % 100 >= PLANTED) return tubs;
  return [...tubs, ...sides.filter(([dx, dy]) => canPlant(dx, dy)).map(([dx, dy]) => object('street-tree', dx, dy))];
}

// ── Parks ────────────────────────────────────────────────────────────────────

export interface ParkSlot {
  /** Unique stable key for this decoration. */
  key: string;
  kind: DecoKind;
  /** Of the full-size picture. */
  scale: number;
  /** Sub-tile screen-space X offset (px) added to the tile-center position. */
  dx: number;
  /** Sub-tile screen-space Y offset (px) added to the tile-center position. */
  dy: number;
  /** The picture stands the other way round: a bench along the other axis. */
  mirrored: boolean;
}

/** Each park is one of these. What it is built of is drawn in `parkDrawing.ts`. */
export const PARK_LOOKS = ['roses', 'pond', 'playground', 'court', 'plaza', 'bandstand', 'maze', 'grove'] as const;
export type ParkLook = (typeof PARK_LOOKS)[number];
const columnLook = shuffled(47, PARK_LOOKS.length);
const rowLook = shuffled(51, PARK_LOOKS.length);

/** By the place alone, so that a park keeps its look whatever comes beside it. Two up to six tiles apart along a street never have the same. */
export const parkLookAt = (x: number, y: number): ParkLook => PARK_LOOKS[(columnLook(x) + rowLook(y)) % PARK_LOOKS.length];

/** Is there another park at the north, east, south and west side? The hedge is open there. */
export type ParkJoins = readonly [boolean, boolean, boolean, boolean];

export const parkJoins = (x: number, y: number, isPark: (x: number, y: number) => boolean): ParkJoins =>
  [isPark(x, y - 1), isPark(x + 1, y), isPark(x, y + 1), isPark(x - 1, y)];

/** Four parks in a square are one large park instead. */
export const BLOCK_LOOKS = ['lake', 'pitch', 'garden', 'fair'] as const;
export type BlockLook = (typeof BLOCK_LOOKS)[number];
const columnBlock = shuffled(41, BLOCK_LOOKS.length);
const rowBlock = shuffled(58, BLOCK_LOOKS.length);

/** Of the park on a tile of core. */
export interface ParkPlan extends TileCoord {
  look: ParkLook | BlockLook;
  /** Of a large park: which of its tiles this is, as the offset from the one with the lowest x and y in core. */
  quarter?: TileCoord;
}

/** Of every park of a city, by `parkKey`. */
export type ParkPlans = ReadonlyMap<string, ParkPlan>;
export const parkKey = (x: number, y: number): string => `${x},${y}`;

const QUARTERS_OF_BLOCK = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
/** From one block to those that have a side, or a part of one, in common with it. */
const BESIDE_BLOCK: readonly (readonly [number, number])[] = [-1, 0, 1].flatMap((d) => [[-2, d], [2, d], [d, -2], [d, 2]] as const);
const AT_CORNERS_OF_BLOCK: typeof BESIDE_BLOCK = [[-2, -2], [2, -2], [-2, 2], [2, 2]];

/**
 * Every square of four parks at one height is a large one, wherever it begins. The one that was complete first takes its tiles
 * first, so a park that comes later never breaks it up or changes its look.
 */
export function parkPlans(parks: Iterable<{ readonly id: number } & TileCoord>, heightAt: (x: number, y: number) => number): ParkPlans {
  const ids = new Map<string, number>();
  const plans = new Map<string, ParkPlan>();
  for (const { id, x, y } of parks) {
    ids.set(parkKey(x, y), id);
    plans.set(parkKey(x, y), { x, y, look: parkLookAt(x, y) });
  }
  const squares = [...ids.keys()].flatMap((key) => {
    const [x, y] = key.split(',').map(Number);
    const own = QUARTERS_OF_BLOCK.map(([dx, dy]) => ids.get(parkKey(x + dx, y + dy)));
    const isLevel = QUARTERS_OF_BLOCK.every(([dx, dy]) => heightAt(x + dx, y + dy) === heightAt(x, y));
    return isLevel && own.every((id) => id !== undefined) ? [{ x, y, complete: Math.max(...own) }] : [];
  }).sort((a, b) => a.complete - b.complete || a.y - b.y || a.x - b.x);
  const blocks = new Map<string, BlockLook>();
  for (const { x, y } of squares) {
    const keys = QUARTERS_OF_BLOCK.map(([dx, dy]) => parkKey(x + dx, y + dy));
    if (keys.some((key) => plans.get(key)!.quarter)) continue;
    // By the place, but unlike all that it touches, or at least unlike those it has a side in common with.
    const first = columnBlock(x >> 1) + rowBlock(y >> 1);
    const looks = BLOCK_LOOKS.map((_, i) => BLOCK_LOOKS[(first + i) % BLOCK_LOOKS.length]);
    const unlike = (near: typeof BESIDE_BLOCK) => (look: BlockLook) => near.every(([dx, dy]) => blocks.get(parkKey(x + dx, y + dy)) !== look);
    const look = looks.find(unlike([...BESIDE_BLOCK, ...AT_CORNERS_OF_BLOCK])) ?? looks.find(unlike(BESIDE_BLOCK)) ?? looks[0];
    blocks.set(keys[0], look);
    QUARTERS_OF_BLOCK.forEach(([dx, dy], i) => plans.set(keys[i], { x: x + dx, y: y + dy, look, quarter: { x: dx, y: dy } }));
  }
  return plans;
}

/** Every park has one, for the lights in winter. */
const FIR_SCALE = 0.72;

/** Of a large park, in tiles from its first corner. Where something stands in the middle, trees are beside it from every side: behind it they would seem to grow out of it. */
const BLOCK_OBJECTS: Record<BlockLook, readonly (readonly [DecoKind, number, number, number])[]> = {
  lake: [['fir', 0.94, 0.08, 0.72], ['willow', 1, 1, 0.72], ['birch', 0.08, 1.06, 0.68], ['bush', 1.86, 0.2, 0.8], ['bush', 0.2, 1.84, 0.8], ['bench', 1.62, 1.84, 0.8]],
  pitch: [['fir', 0.13, 0.13, 0.75], ['tree1', 1.88, 0.12, 0.6], ['tree0', 0.12, 1.88, 0.6]],
  garden: [['fir', 0.76, 0.1, 0.62], ['bench', 1.0, 1.72, 0.7], ['bench', 1.0, 0.28, 0.7]],
  fair: [['fir', 0.93, 0.1, 0.7], ['bench', 1.9, 1.07, 0.75], ['bench', 1.07, 1.9, 0.75], ['bench', 0.1, 0.93, 0.75]],
};

export function parkObjectsForCell(id: number, { x, y, look, quarter }: ParkPlan): ParkSlot[] {
  const key = (i: number) => `park:${id}:${i}`;
  if (quarter) {
    const own = BLOCK_OBJECTS[look as BlockLook].filter(([, u, v]) => Math.floor(u) === quarter.x && Math.floor(v) === quarter.y);
    return own.map(([kind, u, v, scale], i) => {
      const [du, dv] = [u - quarter.x - 0.5, v - quarter.y - 0.5];
      return { key: key(i), kind, scale, dx: (du - dv) * HW, dy: (du + dv) * HH, mirrored: false };
    });
  }
  const h = decoHash(x, y, PARK_SALT);
  const mirrored = (h & 1) === 1;
  const slot = (kind: DecoKind, dx: number, dy: number, scale: number) => ({ kind, dx: mirrored ? -dx : dx, dy, scale, mirrored });
  const tree = (bit: number, dx: number, dy: number) => slot((['tree0', 'tree1', 'oak', 'birch'] as const)[(h >>> bit) & 3], dx, dy, 0.9);
  const slots = [
    // That of a maze is what one looks for in it. Any other stands at the back of a city that is not turned, and beside the middle from every side.
    look === 'maze' ? slot('fir', 0, 0, FIR_SCALE) : slot('fir', -12, -7.5, FIR_SCALE),
    ...(look === 'grove' ? [tree(1, 13, -5), tree(3, -19, 3), slot('bench', 15, 5, 0.8)] : []),
    ...(look === 'pond' ? [slot('reeds', 15, 4, 0.5)] : []),
  ];
  return slots.map((s, i) => ({ key: key(i), ...s }));
}
