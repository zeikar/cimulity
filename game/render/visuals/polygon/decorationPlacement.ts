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

const DECO_SALT = 0x27d4eb2f;

/** Per-category salts passed as extra arguments to decoHash. */
export const PARK_SALT = 1;
export const STREET_SALT = 2;
export const EMPTY_SALT = 3;
const WOODS_SALT = 6;
const PINE_SALT = 7;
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
function noise(x: number, y: number, size: number, salt: number): number {
  const [gx, gy] = [Math.floor(x / size), Math.floor(y / size)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [tx, ty] = [smooth(x / size - gx), smooth(y / size - gy)];
  const at = (cx: number, cy: number) => (decoHash(cx, cy, salt) % 1000) / 999;
  return (at(gx, gy) * (1 - tx) + at(gx + 1, gy) * tx) * (1 - ty) + (at(gx, gy + 1) * (1 - tx) + at(gx + 1, gy + 1) * tx) * ty;
}

/** Round, tall, conifer; a small one for pavements. */
export type TreeKind = 'tree0' | 'tree1' | 'tree2' | 'bush';
export type DecoKind = TreeKind | 'fir' | 'street-tree' | 'planter' | 'lamp' | 'boulders' | 'reeds' | 'bench' | 'flowerbed';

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

/** A tree is 38 px high and a first home 19: at full size a row of trees hides the road and the homes behind it. */
export const STREET_TREE_SCALE = 0.68;

export interface StreetTreeCandidate {
  /** Unique stable key for this tree. */
  key: string;
  /** Sprite variant index (0 or 1). */
  variant: 0 | 1;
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

  const [, , sdx, sdy] = roadNeighbors[0];
  return {
    key: `street:${x}:${y}`,
    variant: (h % 2) as 0 | 1,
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
const PINE_TILES = 9;
/** Round and tall trees keep to groves, for they have different colours in spring and autumn. `STRAYS`: how widely they mix at the edges, now about one tree in eight. */
const GROVE_TILES = 6;
const STRAYS = 0.24;

function treeDensity(x: number, y: number): number {
  const wood = Math.max(0, noise(x, y, WOOD_TILES, WOODS_SALT) - WOOD_FROM) / (1 - WOOD_FROM);
  return MEADOW_DENSITY + (WOOD_DENSITY - MEADOW_DENSITY) * Math.min(1, wood * 1.5);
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
 * What gets built on a neighbour does not change the trees of a cell.
 *
 * None stands beside a road: at full size it would hide the road.
 */
export function landTreesForCell(
  x: number,
  y: number,
  isRoad: (x: number, y: number) => boolean,
  isPlainGrass: (x: number, y: number) => boolean,
): LandTree[] {
  if (!isPlainGrass(x, y)) return [];

  const density = treeDensity(x, y);
  if (decoHash(x, y, EMPTY_SALT) % 100 >= density) return [];
  if (isRoad(x + 1, y) || isRoad(x - 1, y) || isRoad(x, y + 1) || isRoad(x, y - 1)) return [];

  const count = decoHash(x, y, 30, EMPTY_SALT) % 100 < density * 0.8 ? 2 : 1;
  const pines = noise(x, y, PINE_TILES, PINE_SALT) > 0.58 ? 75 : 6;
  const grove = noise(x, y, GROVE_TILES, GROVE_SALT) - 0.5;

  return Array.from({ length: count }, (_, i) => {
    // A hash of its own for each choice, so that they do not depend on each other.
    const pick = (channel: number) => decoHash(x, y, i + channel * 10, EMPTY_SALT);
    const kind: TreeKind = pick(3) % 100 < pines ? 'tree2' : pick(4) % 100 < 14 ? 'bush' : grove > STRAYS * ((pick(6) % 100) / 100 - 0.5) ? 'tree0' : 'tree1';
    // Two on one cell keep to their own half, and the first one behind the second.
    const spread = count === 1 ? (pick(0) % 37) - 18 : (i ? 1 : -1) * (5 + (pick(0) % 14));
    const depth = count === 1 ? (pick(1) % 19) - 9 : (i ? 1 : -1) * (pick(1) % 8);
    return { key: `land:${x}:${y}:${i}`, kind, scale: 0.78 + (pick(5) % 38) / 100, dx: spread, dy: depth, slotIndex: i };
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
/** The same along the water. */
const QUAY_RHYTHM = 3;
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
  isWater(dx: number, dy: number): boolean;
}

/**
 * One lamp at a junction and others in an even rhythm along streets, never two close together; trees halfway between them and at
 * one corner of a junction; and tubs with clipped bushes in front of every second shop. Only for a road that has pavements.
 */
export function pavementObjects(x: number, y: number, { kind, arms }: RoadDescriptor, { isRoad, canPlant, isShop, isWater }: PavementSurroundings): PavementObject[] {
  /** `along` in tiles from the middle of the side. */
  const object = (of: PavementObject['kind'], dx: number, dy: number, along = 0, scale = 1): PavementObject =>
    ({ key: `pave:${x}:${y}:${dx}:${dy}:${along}`, kind: of, u: 0.5 + dx * OUT + (dx === 0 ? along : 0), v: 0.5 + dy * OUT + (dy === 0 ? along : 0), scale });
  const isJunction = (dx: number, dy: number) =>
    isRoad(dx, dy) && ([[0, -1], [1, 0], [0, 1], [-1, 0]] as const).filter(([sx, sy]) => (dx + sx === 0 && dy + sy === 0) || isRoad(dx + sx, dy + sy)).length > 2;

  if (kind === 'cross' || kind === 'tee') {
    const free = CORNERS.filter(([dx, dy]) => !isRoad(dx, dy));
    const pick = decoHash(x, y, PAVEMENT_SALT);
    const open = free.filter(([dx, dy]) => canPlant(dx, dy) && !isWater(dx, dy));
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
  const wet = sides.find(([dx, dy]) => isWater(dx, dy));
  const tubs = (x + y) % 2 === 0 ? [] : sides.filter(([dx, dy]) => isShop(dx, dy)).flatMap(([dx, dy]) => [-0.25, 0.25].map((at) => object('planter', dx, dy, at)));
  if (place % (wet ? QUAY_RHYTHM : RHYTHM) === 0) {
    const lamp = wet ?? sides[Math.floor(place / RHYTHM) % 2];
    return [...tubs, ...(lamp === undefined || besideJunction ? [] : [object('lamp', ...lamp)])];
  }
  if (place % RHYTHM !== RHYTHM / 2 || (look >>> 4) % 100 >= PLANTED) return tubs;
  return [...tubs, ...sides.filter(([dx, dy]) => !isWater(dx, dy) && canPlant(dx, dy)).map(([dx, dy]) => object('street-tree', dx, dy))];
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

/** Each park is one of these. The ground of it is drawn in `civicBuildings.ts`. */
export type ParkLook = 'grove' | (typeof CENTRES)[number];
const CENTRES = ['fountain', 'flowers', 'pond', 'pavilion'] as const;

export function parkLook(id: number): ParkLook {
  return (['grove', ...CENTRES] as const)[decoHash(id, PARK_SALT) % 5];
}

export interface ParkPlan {
  look: ParkLook;
  /** Its trees and bench stand the other way round. */
  mirrored: boolean;
  /** One of its trees is a fir, which has lights in winter: one for every group of four. */
  fir: boolean;
}

/** Is there another park at the north, east, south and west side? The hedge is open there. */
export type ParkJoins = readonly [boolean, boolean, boolean, boolean];

export const parkJoins = (x: number, y: number, isPark: (x: number, y: number) => boolean): ParkJoins =>
  [isPark(x, y - 1), isPark(x + 1, y), isPark(x, y + 1), isPark(x - 1, y)];

const PARK_BLOCK = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

/** Parks side by side make one: of four tiles only one has a centre, the others are lawn with a tree and a bench. */
export function parkPlan(x: number, y: number, id: number, isPark: (x: number, y: number) => boolean): ParkPlan {
  const mirrored = (decoHash(id, PARK_SALT, 2) & 1) === 1;
  if (!parkJoins(x, y, isPark).includes(true)) return { look: parkLook(id), mirrored, fir: true };
  const [left, top] = [Math.floor(x / 2) * 2, Math.floor(y / 2) * 2];
  const pick = decoHash(left, top, PARK_SALT);
  const chosen = PARK_BLOCK.map((_, i) => PARK_BLOCK[(i + pick) % 4]).find(([dx, dy]) => isPark(left + dx, top + dy))!;
  const isChosen = left + chosen[0] === x && top + chosen[1] === y;
  return { look: isChosen ? CENTRES[(pick >>> 4) % CENTRES.length] : 'grove', mirrored, fir: isChosen };
}

/** At full size a row of parks looks like wild forest, with its paths and benches covered. */
const PARK_TREE_SCALE = 0.72;
/** Taller than the trees beside it, or nobody would find its lights. */
const FIR_SCALE = 0.8;

/**
 * A grove has a tree and a bench. Everywhere else two small trees stand beside opposite gates, which is the one place where neither is
 * in front of the middle, from whichever side one looks.
 */
export function parkObjectsForCell(id: number, { look, mirrored, fir }: ParkPlan): ParkSlot[] {
  const h = decoHash(id, PARK_SALT, 1);
  const slot = (kind: DecoKind, dx: number, dy: number, scale: number) => ({ kind, dx: mirrored ? -dx : dx, dy, scale, mirrored });
  const tree = (bit: number, dx: number, dy: number, scale = PARK_TREE_SCALE) => slot((h >>> bit) & 1 ? 'tree0' : 'tree1', dx, dy, scale);
  const slots = [
    ...(look === 'grove'
      ? [fir ? slot('fir', -14, -1, FIR_SCALE) : tree(0, -14, -1), slot('bench', 10, 5, 0.85)]
      : [fir ? slot('fir', -16, 4.8, FIR_SCALE) : tree(0, -16, 4.8, 0.55), tree(1, 16, -4.8, 0.55)]),
    ...(look === 'flowers' ? [slot('flowerbed', 0, 0.5, 0.8)] : []),
    ...(look === 'pond' ? [slot('reeds', 9, -1, 0.45)] : []),
  ];
  return slots.map((s, i) => ({ key: `park:${id}:${i}`, ...s }));
}
