/**
 * What closes the gap between the level floor of a lot and the ground round it. Homes have a wall of stone with a green
 * bank above it, which ends on open land if there is some; shops and plants a wall of warm stone, never a bare one if it is high, or
 * their yards would look like parking decks. One that would be as high as a house
 * stops half way for a ledge with bushes, or a hillside of homes back to back would read as a castle. In world px. Pure.
 */

import type { BuildingType } from '@/game/core/Building';
import { ELEVATION_HEIGHT } from '@/game/core/Terrain';
import { tileToScreen } from '@/game/render/IsoTransform';
import type { LotEdge, LotRelief } from '@/game/render/lotRelief';
import { cutLine, cutPolygon, horizonAt, type Horizon } from '@/game/render/horizon';
import { shadowOffsetScreen } from '../lighting';
import { BANK, WALL_STONE } from '../style/sharedColors';
import { inShade, ink, LIGHT } from '../style/tone';
import { circle, hash01, mix } from './buildingKit';
import type { Point } from './massingGeometry';
import type { Prop } from './yardPropFrames';

/** Flat paint on the ground: a filled polygon, or an open line of `line` px. */
export interface WallShape { points: Point[]; color: number; line?: number; alpha?: number }
export interface Plant { prop: Prop; at: Point }
/** `plants` stand at the foot of a bank and on ledges. */
interface Drawn { shapes: WallShape[]; plants: Plant[] }
export interface LotWalls {
  /** On the ground beside the walls. */
  shadows: Point[][];
  /** By the tile of the lot they lie on, from the back to the front. */
  parts: (Drawn & { tile: Point })[];
  /** Along the edge of the ground that hides the foot of the house: over the house. */
  rim: Drawn;
}

interface Masonry { base: number; cap: number; isGreen: boolean }
const MASONRY: Record<BuildingType, Masonry> = {
  residential: { base: WALL_STONE.base, cap: WALL_STONE.cap, isGreen: true },
  commercial: { base: WALL_STONE.base, cap: WALL_STONE.cap, isGreen: false },
  industrial: { base: WALL_STONE.plain, cap: WALL_STONE.cap, isGreen: false },
};

/** Lighter than the shade of a house: a long wall as dark as that would be the heaviest thing on the hill. */
const WALL_SHADE = 0.82;
/** Of the stones along the top, in tiles and px. */
const CAP = 0.05, CAP_UP = 1.2;
const COURSE = ELEVATION_HEIGHT / 2;
/** Anything higher, which is only a wall between two lots, has a ledge half way, that stands out over the lower one. */
const TALL = 2 * ELEVATION_HEIGHT + 1;
const LEDGE = 0.13;
/** From here on plants always hang over a wall. */
const HIGH = 1.5 * ELEVATION_HEIGHT;
/** How far a bank runs out for each px that it is high, on land that is open and where it has only its own lot. */
const SPREAD = 0.017, LEAN = 0.0062;
/** How much of a bank is stone, from its foot up: grass alone would not stand out from the lawns and meadows round it. None where there is only half a step. */
const stoneOf = (high: number) => Math.max(0, Math.min(0.6 * high, 1.2 * (high - ELEVATION_HEIGHT / 2)));

/** An edge with heights in px. `at`: a place `t` along it from left to right, `z` px high and `inn` tiles into the lot. */
interface Edge {
  at: (t: number, z: number, inn?: number) => Point;
  floor: number;
  outer: (t: number) => number;
  light: number;
  isSun: boolean;
  seed: readonly [number, number, number];
  joins: readonly [boolean, boolean];
}
type Range = readonly [number, number];
type Height = (t: number) => number;

function edgeOf({ tile, side, outer: [oa, ob], joins }: LotEdge, pad: number, seedOf: (tile: Point) => Point): Edge {
  const place = seedOf(tile);
  return {
    at: (t, z, inn = 0) => {
      const { x, y } = tileToScreen({ x: tile.x + side.a[0] + (side.b[0] - side.a[0]) * t - side.dx * inn, y: tile.y + side.a[1] + (side.b[1] - side.a[1]) * t - side.dy * inn });
      return { x, y: y - z };
    },
    floor: pad * ELEVATION_HEIGHT,
    outer: (t) => (oa + (ob - oa) * t) * ELEVATION_HEIGHT,
    light: side.light === 'sun' ? LIGHT.right : WALL_SHADE,
    isSun: side.light === 'sun',
    // The side by its way in the picture, because a turn draws another side anyway.
    seed: [place.x, place.y, side.dx + 2 * side.dy],
    joins,
  };
}

/** Where along an edge something straight is above 0, which it must be at one end. */
function above(height: Height): Range {
  const [a, b] = [height(0), height(1)];
  if (a >= 0 && b >= 0) return [0, 1];
  const zero = a / (a - b);
  return a > 0 ? [0, zero] : [zero, 1];
}

const strip = ({ at }: Edge, [from, to]: Range, high: Height, highInn: number, low: Height, lowInn: number): Point[] =>
  [at(from, high(from), highInn), at(to, high(to), highInn), at(to, low(to), lowInn), at(from, low(from), lowInn)];

/** Light stones along the top of a wall. */
function coping(edge: Edge, range: Range, top: Height, inn: number, cap: number): WallShape[] {
  const up: Height = (t) => top(t) + CAP_UP;
  return [
    { points: strip(edge, range, up, inn, (t) => top(t) - 1, inn), color: inShade(cap, edge.isSun ? 0.94 : 0.84) },
    { points: strip(edge, range, up, inn + CAP, up, inn), color: cap },
  ];
}

/** Courses follow the floor. Some stones are a breath lighter or darker, and none has joints, which would be grit from afar. */
function stoneFace(edge: Edge, range: Range, high: Height, low: Height, inn: number, base: number): WallShape[] {
  const [from, to] = range;
  const { at, seed, floor } = edge;
  const tone = (color: number) => inShade(color, edge.light);
  const shapes: WallShape[] = [{ points: strip(edge, range, high, inn, (t) => low(t) - 0.6, inn), color: tone(base) }];
  const [top, bottom] = [Math.max(high(from), high(to)), Math.min(low(from), low(to))];
  for (let k = Math.floor((bottom - floor) / COURSE); floor + (k + 1) * COURSE <= top + 0.01; k++) {
    const [z0, z1] = [floor + k * COURSE, floor + (k + 1) * COURSE];
    let t = from + 0.02 + 0.1 * hash01(...seed, k, 1);
    for (let n = 0; t < to - 0.04; n++) {
      const end = Math.min(to, t + 0.13 + 0.1 * hash01(...seed, k, n, 2));
      const pick = hash01(...seed, k, n, 3);
      const fits = [t, end].every((u) => z1 <= high(u) + 0.01 && z0 >= low(u) - 0.01);
      if (fits && pick < 0.34) {
        const color = pick < 0.24 ? mix(base, 0xffffff, 0.2) : mix(base, ink(base), 0.07);
        shapes.push({ points: [at(t + 0.012, z1 - 0.7, inn), at(end - 0.012, z1 - 0.7, inn), at(end - 0.012, z0 + 0.7, inn), at(t + 0.012, z0 + 0.7, inn)], color: tone(color) });
      }
      t = end;
    }
  }
  const line = { color: ink(base), line: 1, alpha: 0.38 };
  shapes.push({ points: [at(from, low(from), inn), at(to, low(to), inn)], ...line });
  for (const t of endsOf(edge, range)) shapes.push({ points: [at(t, low(t), inn), at(t, high(t), inn)], ...line });
  return shapes;
}

/** Where a wall ends or turns. */
const endsOf = ({ joins }: Edge, [from, to]: Range): number[] => [...(from <= LEDGE && !joins[0] ? [from] : []), ...(to >= 1 - LEDGE && !joins[1] ? [to] : [])];

function leaves(c: Point, r: number, isSun: boolean): WallShape[] {
  return [
    { points: circle(c, r, r * 0.9, 9), color: BANK.leafShade },
    { points: circle({ x: c.x + 0.35, y: c.y - 0.45 }, r * 0.74, r * 0.66, 9), color: isSun ? BANK.leafLight : BANK.leaf },
  ];
}

/** Grass from `high` down to a wall of stone. */
function bankFace(edge: Edge, range: Range, high: Height, highInn: number, low: Height, lowInn: number, { base, cap }: Masonry): WallShape[] {
  const [from, to] = range;
  const ends = [from, to].map((t) => low(t) + stoneOf(high(t) - low(t)));
  const ground: Height = (t) => ends[0] + (ends[1] - ends[0]) * ((t - from) / (to - from));
  const isStone = range.some((t) => ground(t) > low(t));
  const inn = (t: number, z: number) => lowInn + (highInn - lowInn) * ((z - ground(t)) / Math.max(0.01, high(t) - ground(t)));
  const shapes: WallShape[] = [
    { points: strip(edge, range, high, highInn, ground, lowInn), color: edge.isSun ? BANK.sun : BANK.shade },
    ...(isStone ? [...stoneFace(edge, range, ground, low, lowInn, base), ...coping(edge, range, ground, lowInn, cap)] : []),
    { points: [edge.at(from, high(from), highInn), edge.at(to, high(to), highInn)], color: BANK.line, line: 1, alpha: 0.28 },
  ];
  for (const t of endsOf(edge, range)) {
    shapes.push({ points: [edge.at(t, ground(t)), edge.at(t, high(t))], color: BANK.line, line: 1, alpha: 0.3 });
    const r = Math.min(3, (high(t) - ground(t)) * 0.25);
    if (r > 1.5) shapes.push(...leaves(edge.at(t + (t < 0.5 ? r : -r) / 32, ground(t) + r * 1.6, inn(t, ground(t) + r * 1.6)), r, edge.isSun));
  }
  for (let i = 0; i < 3; i++) {
    const t = from + (to - from) * (0.16 + 0.32 * i + 0.14 * (hash01(...edge.seed, i, 21) - 0.5));
    const up = high(t) - ground(t);
    if (up < 5 || hash01(...edge.seed, i, 24) < 0.3) continue;
    const z = ground(t) + up * (0.25 + 0.4 * hash01(...edge.seed, i, 22));
    shapes.push(...leaves(edge.at(t, z, inn(t, z)), Math.min(up * 0.3, 1.9 + 1.1 * hash01(...edge.seed, i, 23)), edge.isSun));
  }
  return shapes;
}

/** Leaves that hang over the top of a wall, wide above and narrow below. */
function ivy(edge: Edge, [from, to]: Range, high: Height, low: Height, inn: number): WallShape[] {
  const deepAt: Height = (t) => high(t) - low(t);
  const isHigh = Math.max(deepAt(from), deepAt(to)) >= HIGH;
  const share = 0.2 + 0.6 * hash01(...edge.seed, 11);
  // On a high one that slopes nearer to its higher end, where it would be bare.
  const middle = from + (to - from) * (isHigh ? (share + 0.5 + 0.5 * Math.sign(deepAt(to) - deepAt(from))) / 2 : share);
  const deep = deepAt(middle);
  if (!isHigh && (hash01(...edge.seed, 9) > 0.55 || deep < ELEVATION_HEIGHT * 0.8)) return [];
  const shapes: WallShape[] = [];
  const rows = Math.min(5, Math.floor((deep * 0.75) / 2.6));
  for (let row = rows; row >= 0; row--) {
    const wide = 1 - row / (rows + 1);
    for (const [i, share] of [-1, 0, 1].entries()) {
      if (i !== 1 && row > rows / 2 && hash01(...edge.seed, row, i, 12) < 0.6) continue;
      const t = middle + share * 0.09 * wide + 0.03 * (hash01(...edge.seed, row, i, 13) - 0.5);
      if (t > from + 0.03 && t < to - 0.03) shapes.push(...leaves(edge.at(t, high(t) + 1 - row * 2.6, inn - 0.02), 1.6 + 1.1 * wide, edge.isSun));
    }
  }
  return shapes;
}

/** One wall or bank between two heights. `deep`: how far it leans back into the lot. */
function tier(edge: Edge, range: Range, high: Height, low: Height, inn: number, isBelow: boolean, masonry: Masonry, isTop: boolean): { shapes: WallShape[]; deep: number } {
  if (masonry.isGreen) {
    const lean = LEAN * Math.max(high(0) - low(0), high(1) - low(1));
    // A bank below the floor leans back into its lot, and one above it down to its foot there.
    return { shapes: isBelow ? bankFace(edge, range, high, inn + lean, low, inn, masonry) : bankFace(edge, range, high, inn, low, inn + lean, masonry), deep: lean };
  }
  return { shapes: [...stoneFace(edge, range, high, low, inn, masonry.base), ...(isTop ? [...coping(edge, range, high, isBelow ? inn : inn - CAP, masonry.cap), ...ivy(edge, range, high, low, inn)] : [])], deep: 0 };
}

/** Nothing else lies behind a gap: a bank that leans away from its edge would show the sky at its ends. */
const backingOf = (edge: Edge, range: Range, { base, isGreen }: Masonry): WallShape[] =>
  [{ points: strip(edge, range, () => edge.floor, 0, edge.outer, 0), color: isGreen ? (edge.isSun ? BANK.sun : BANK.shade) : inShade(base, edge.light) }];

/** Not over an end, where the wall of the next lot would cut them. */
const bushesAlong = (edge: Edge, [from, to]: Range, height: Height, inn: number): Plant[] => [0.25, 0.5, 0.75].flatMap((t, i): Plant[] => {
  const at = from + (to - from) * (t + 0.08 * (hash01(...edge.seed, i, 31) - 0.5));
  return hash01(...edge.seed, i, 32) < 0.2 ? [] : [{ prop: BUSHES[Math.floor(hash01(...edge.seed, i, 33) * BUSHES.length)], at: edge.at(at, height(at), inn) }];
});

/** The gap at one edge. `isBelow`: the floor is the upper end. `lower`: what the half at the foot is made of. `isPlanted`: there is room for bushes before it. */
function wall(edge: Edge, isBelow: boolean, own: Masonry, lower: Masonry, isPlanted: boolean): Drawn {
  const floor: Height = () => edge.floor;
  const [high, low] = isBelow ? [floor, edge.outer] : [edge.outer, floor];
  const range = above((t) => high(t) - low(t));
  const backing = backingOf(edge, range, own);
  const tall = Math.max(high(0) - low(0), high(1) - low(1));
  if (!isBelow || tall <= TALL) {
    const plants = isPlanted && !own.isGreen && tall >= HIGH ? bushesAlong(edge, range, low, 0) : [];
    return { shapes: [...backing, ...tier(edge, range, high, low, own.isGreen || isBelow ? 0 : CAP, isBelow, own, true).shapes], plants };
  }

  const half: Height = () => edge.floor - tall / 2;
  // On the screen it ends where the wall does: there it goes round the corner at the front, and stops short of the one at the side.
  const by = edge.isSun ? -LEDGE : LEDGE;
  const [from, to] = [range[0] + (edge.joins[0] ? 0 : by), range[1] + (edge.joins[1] ? 0 : by)];
  const under = tier(edge, [from, to], half, low, -LEDGE, true, lower, false);
  const over = tier(edge, range, high, half, under.deep, true, own, true);
  const [front, back] = [under.deep - LEDGE, under.deep + 0.02];
  const ledge: WallShape[] = [{ points: [edge.at(range[0], half(0), back), edge.at(range[1], half(0), back), edge.at(to, half(0), front), edge.at(from, half(0), front)], color: BANK.sun }];
  if (!lower.isGreen) ledge.push({ points: strip(edge, [from, to], (t) => half(t) + 0.4, front, (t) => half(t) - 1, front), color: inShade(lower.cap, edge.isSun ? 0.94 : 0.84) });
  // The upper wall first: what stands on the ledge is nearer.
  return { shapes: [...backing, ...over.shapes, ...ledge, ...under.shapes], plants: bushesAlong(edge, [from, to], half, (front + back) / 2) };
}

const BUSHES = ['bush', 'bush', 'bush', 'bush-flowers'] as const satisfies readonly Prop[];

/** Steps from the street to the door, cut into the wall. `t`: their middle on the edge. */
export function stairs(edge: Edge, t: number, half: number, cap: number): WallShape[] {
  const foot = edge.outer(t);
  const rise = edge.floor - foot;
  if (rise < 3) return [];
  const count = Math.ceil(rise / 4);
  const [h, deep] = [rise / count, 0.05];
  const [from, to] = [Math.max(0.02, t - half), Math.min(0.98, t + half)];
  return Array.from({ length: count }, (_, i) => {
    const [z0, z1] = [foot + i * h - (i === 0 ? 0.8 : 0), foot + (i + 1) * h];
    return [
      { points: [edge.at(from, z1, i * deep), edge.at(to, z1, i * deep), edge.at(to, z0, i * deep), edge.at(from, z0, i * deep)], color: inShade(cap, edge.isSun ? 0.84 : 0.7) },
      { points: [edge.at(from, z1, i * deep), edge.at(to, z1, i * deep), edge.at(to, z1, (i + 1) * deep), edge.at(from, z1, (i + 1) * deep)], color: cap },
    ];
  }).flat();
}

/**
 * All round a lot. `heightAt`: of the ground at a corner of a tile, in steps. `isOpen`: whether a bank may end on a tile.
 * `seedOf`: the place of a tile by which its stones and bushes are chosen.
 */
export function lotWalls(
  { pad, edges, horizon }: Pick<LotRelief, 'pad' | 'edges' | 'horizon'>, type: BuildingType,
  heightAt: (vx: number, vy: number) => number, isOpen: (x: number, y: number) => boolean, seedOf: (tile: Point) => Point,
): LotWalls {
  const own = MASONRY[type];
  const shadows: Point[][] = [];
  const parts = new Map<string, LotWalls['parts'][number]>();
  const partOf = ({ x, y }: Point) => {
    const key = `${x},${y}`;
    let part = parts.get(key);
    if (part === undefined) parts.set(key, (part = { tile: { x, y }, shapes: [], plants: [] }));
    return part;
  };
  const spreads = (edge: LotEdge | undefined): edge is LotEdge => edge !== undefined && own.isGreen && edge.beyond === 'open' && Math.min(...edge.outer) < pad;

  for (const one of edges) {
    const { side, beyond, outer, tile, door } = one;
    const edge = edgeOf(one, pad, seedOf);
    const part = partOf(tile);
    const add = ({ shapes, plants }: Drawn) => { part.shapes.push(...shapes); part.plants.push(...plants); };
    const isLot = beyond === 'residential' || beyond === 'commercial' || beyond === 'industrial';
    const isBelow = Math.min(...outer) < pad, isAbove = Math.max(...outer) > pad;
    if (side.isFront) {
      if (isBelow) add(spreads(one) ? spreadBank(one, edge, own, heightAt) : wall(edge, true, own, isLot ? MASONRY[beyond] : own, beyond === 'open'));
      if (door !== null) part.shapes.push(...stairs(edge, door, own.isGreen ? 0.11 : 0.17, own.cap));
      if (isBelow && side.light === 'shade') shadows.push(shadowBelow(edge));
    } else {
      // The face of a wall that holds up the next lot is part of that one.
      if (isAbove && !isLot) add(wall(edge, false, own, own, false));
      if (isAbove && side.light === 'shade') shadows.push(shadowAbove(edge));
      // Of a wall that looks away one sees only the top.
      if (isBelow && !own.isGreen) part.shapes.push(coping(edge, above((t) => edge.floor - edge.outer(t)), () => edge.floor, 0, own.cap)[1]);
    }
  }
  if (own.isGreen) for (const corner of corners(edges, spreads)) partOf(corner.tile).shapes.push(...bankCorner(corner, own, pad, heightAt, isOpen));

  /** What the ground before the floor hides is left out. */
  const seen = ({ tile, shapes, plants }: LotWalls['parts'][number], line: Horizon) => ({
    tile, plants: plants.filter(({ at }) => at.y <= horizonAt(line, at.x)),
    shapes: shapes.flatMap((shape): WallShape[] => {
      if (shape.line !== undefined) return cutLine(shape.points, line).map((points) => ({ ...shape, points }));
      const points = cutPolygon(shape.points, line);
      return points.length < 3 ? [] : [{ ...shape, points }];
    }),
  });
  return {
    shadows,
    parts: [...parts.values()].map((part) => (horizon ? seen(part, horizon) : part)).sort((a, b) => a.tile.x + a.tile.y - b.tile.x - b.tile.y),
    rim: horizon ? rimOf(horizon, edges, pad, own, seedOf) : { shapes: [], plants: [] },
  };
}

/** Ground at any point, in px. */
const groundIn = (heightAt: (vx: number, vy: number) => number) => (x: number, y: number): number => {
  const [vx, vy] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - vx, y - vy];
  return ((heightAt(vx, vy) * (1 - u) + heightAt(vx + 1, vy) * u) * (1 - v) + (heightAt(vx, vy + 1) * (1 - u) + heightAt(vx + 1, vy + 1) * u) * v) * ELEVATION_HEIGHT;
};

/** The foot of a bank that starts at a corner of the floor or on its edge and falls away towards (dx, dy). */
function footOf(x: number, y: number, dx: number, dy: number, floor: number, ground: (x: number, y: number) => number): { x: number; y: number; z: number } {
  const out = Math.min(0.42, SPREAD * Math.max(0, floor - ground(x, y)));
  return { x: x + dx * out, y: y + dy * out, z: Math.min(floor, ground(x + dx * out, y + dy * out)) };
}

/** The upper edge of the stones there. */
const raised = ({ x, y, z }: { x: number; y: number; z: number }, floor: number) => ({ x, y, z: z + stoneOf(floor - z) });

const screenOf = ({ x, y, z }: { x: number; y: number; z: number }): Point => {
  const at = tileToScreen({ x, y });
  return { x: at.x, y: at.y - z };
};

function spreadBank({ tile, side }: LotEdge, edge: Edge, own: Masonry, heightAt: (vx: number, vy: number) => number): Drawn {
  const { base, cap } = own;
  const plants: Plant[] = [];
  const [from, to] = above((t) => edge.floor - edge.outer(t));
  const ground = groundIn(heightAt);
  const footAt = (t: number) => footOf(tile.x + side.a[0] + (side.b[0] - side.a[0]) * t, tile.y + side.a[1] + (side.b[1] - side.a[1]) * t, side.dx, side.dy, edge.floor, ground);
  const foot = (t: number, isTop = false) => screenOf(isTop ? raised(footAt(t), edge.floor) : footAt(t));
  /** The line where it ends, in place of the edge of the lot. */
  const front: Edge = { ...edge, at: (t, z, inn = 0) => { const { x, y } = footAt(t); return screenOf({ x: x - side.dx * inn, y: y - side.dy * inn, z }); } };
  const [low, top] = [footAt, (t: number) => raised(footAt(t), edge.floor)].map((of): Height => { const [z0, z1] = [of(from).z, of(to).z]; return (t) => z0 + (z1 - z0) * ((t - from) / (to - from)); });
  const [a, b] = [edge.at(from, edge.floor), edge.at(to, edge.floor)];
  const shapes: WallShape[] = [
    { points: [a, b, foot(to, true), foot(from, true)], color: edge.isSun ? BANK.sun : BANK.shade },
    ...(top(from) > low(from) || top(to) > low(to) ? [...stoneFace(front, [from, to], top, low, 0, base), ...coping(front, [from, to], top, 0, cap)] : []),
    { points: [foot(from), foot(to)], color: BANK.line, line: 1, alpha: 0.25 },
  ];
  for (let i = 0; i < 3; i++) {
    const t = from + (to - from) * (0.18 + 0.32 * i + 0.12 * (hash01(...edge.seed, i, 21) - 0.5));
    const [upper, lower] = [edge.at(t, edge.floor), foot(t, true)];
    const deep = lower.y - upper.y;
    if (deep < 6 || hash01(...edge.seed, i, 24) < 0.3) continue;
    const share = 0.3 + 0.4 * hash01(...edge.seed, i, 22);
    shapes.push(...leaves({ x: upper.x + (lower.x - upper.x) * share, y: upper.y + deep * share }, 1.9 + 1.1 * hash01(...edge.seed, i, 23), edge.isSun));
  }
  // Bushes at the foot, so that a house on a high floor does not stand like a statue.
  if (hash01(...edge.seed, 41) < 0.75) {
    const t = from + (to - from) * (0.25 + 0.5 * hash01(...edge.seed, 42));
    if (edge.floor - edge.outer(t) > ELEVATION_HEIGHT * 0.7) plants.push({ prop: BUSHES[Math.floor(hash01(...edge.seed, 43) * BUSHES.length)], at: foot(t) });
  }
  return { shapes, plants };
}

/** `tile`: one of the lot beside it. */
interface Corner { x: number; y: number; tile: Point; ways: readonly { dx: number; dy: number; isSun: boolean }[] }

/** Corners of the lot where a bank goes round, from one of its sides to the next. */
function corners(edges: readonly LotEdge[], spreads: (edge: LotEdge | undefined) => edge is LotEdge): Corner[] {
  /** Along the same side of the same lot, whose next tile can lie beside a street, or on that of the next one. */
  const goesOn = ({ tile, side, joins }: LotEdge, end: number): boolean => {
    const step = end === 0 ? -1 : 1;
    const next = edges.find((other) => other.side === side && other.tile.x === tile.x + (side.b[0] - side.a[0]) * step && other.tile.y === tile.y + (side.b[1] - side.a[1]) * step);
    return next ? spreads(next) : joins[end];
  };
  const found = new Map<string, Corner & { ways: { dx: number; dy: number; isSun: boolean }[] }>();
  for (const edge of edges) if (spreads(edge)) for (const [end, [cx, cy]] of [edge.side.a, edge.side.b].entries()) {
    // At the back corner it falls away behind the floor.
    if (goesOn(edge, end) || (edge.side.name === 'NE' && end === 0) || (edge.side.name === 'NW' && end === 1)) continue;
    const [x, y] = [edge.tile.x + cx, edge.tile.y + cy];
    const corner = found.get(`${x},${y}`) ?? { x, y, tile: edge.tile, ways: [] };
    corner.tile = edge.tile;
    corner.ways.push({ dx: edge.side.dx, dy: edge.side.dy, isSun: edge.side.dx - edge.side.dy > 0 });
    found.set(`${x},${y}`, corner);
  }
  return [...found.values()];
}

function bankCorner({ x, y, tile, ways }: Corner, own: Masonry, pad: number, heightAt: (vx: number, vy: number) => number, isOpen: (x: number, y: number) => boolean): WallShape[] {
  const floor = pad * ELEVATION_HEIGHT;
  const ground = groundIn(heightAt);
  if (ground(x, y) >= floor - 0.5) return [];
  const top = screenOf({ x, y, z: floor });
  const grass = (isSun: boolean) => (isSun ? BANK.sun : BANK.shade);
  type Place = Parameters<typeof screenOf>[0];
  /** Stones from `feet` up, with light ones on top that reach `inn` over the grass. */
  const stones = (feet: Place[], inn: Point[], isSun: boolean): WallShape[] => {
    if (feet.every(({ z }) => stoneOf(floor - z) === 0)) return [];
    const top = (up: number, share = 0) => feet.map((foot, i) => { const { x, y, z } = raised(foot, floor); return screenOf({ x: x + inn[i].x * share, y: y + inn[i].y * share, z: z + up }); });
    return [
      { points: [...top(0), ...feet.map(screenOf).toReversed()], color: inShade(own.base, isSun ? LIGHT.right : WALL_SHADE) },
      { points: [...top(CAP_UP), ...top(-1).toReversed()], color: inShade(own.cap, isSun ? 0.94 : 0.84) },
      { points: [...top(CAP_UP), ...top(CAP_UP, CAP).toReversed()], color: own.cap },
    ];
  };
  if (ways.length < 2) {
    // Beside a street or another lot the bank just ends. One sees an end that looks to the front, and that is to the left where the bank itself is to the right.
    const [{ dx, dy }] = ways;
    const isSun = dy !== 0;
    if (isSun ? x === tile.x : y === tile.y) return [];
    const feet = [footOf(x, y, dx, dy, floor, ground), { x, y, z: ground(x, y) }];
    const inn = isSun ? { x: -1, y: 0 } : { x: 0, y: -1 };
    return [{ points: [top, ...feet.map((foot) => screenOf(raised(foot, floor)))], color: grass(isSun) }, ...stones(feet, [inn, inn], isSun)];
  }
  const [a, b] = ways;
  if (!isOpen(a.dx + b.dx > 0 ? x : x - 1, a.dy + b.dy > 0 ? y : y - 1)) return ways.flatMap((way) => bankCorner({ x, y, tile, ways: [way] }, own, pad, heightAt, isOpen));
  const around = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const [cos, sin] = [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)];
    const [dx, dy] = [a.dx * cos + b.dx * sin, a.dy * cos + b.dy * sin];
    return { foot: footOf(x, y, dx, dy, floor, ground), inn: { x: -dx, y: -dy } };
  });
  return [{ steps: around.slice(0, 3), way: a }, { steps: around.slice(2), way: b }].flatMap(({ steps, way }) => {
    const feet = steps.map(({ foot }) => foot);
    return [
      { points: [top, ...feet.map((foot) => screenOf(raised(foot, floor)))], color: grass(way.isSun) },
      // The half towards the back shows only its grass.
      ...(way.dx + way.dy > 0 ? stones(feet, steps.map(({ inn }) => inn), way.isSun) : []),
    ];
  });
}

/** Of the wall below the floor, on the lower ground to its left. */
function shadowBelow(edge: Edge): Point[] {
  const { dx, dy } = shadowOffsetScreen(1);
  const foot = [0, 1].map((t) => ({ p: edge.at(t, Math.min(edge.floor, edge.outer(t))), up: Math.max(0, edge.floor - edge.outer(t)) / ELEVATION_HEIGHT }));
  return [...foot.map(({ p }) => p), ...foot.toReversed().map(({ p, up }) => ({ x: p.x + dx * up, y: p.y + dy * up }))];
}

/** Of what holds the hill back, on the floor. */
function shadowAbove(edge: Edge): Point[] {
  const up = [0, 1].map((t) => shadowOffsetScreen(Math.max(0, edge.outer(t) - edge.floor) / ELEVATION_HEIGHT));
  const [a, b] = [edge.at(0, edge.floor), edge.at(1, edge.floor)];
  return [a, b, { x: b.x + up[1].dx, y: b.y + up[1].dy }, { x: a.x + up[0].dx, y: a.y + up[0].dy }];
}

/** Open ground that rises before the floor ends in a line, and in bushes, which break its straight edge. A pavement has its own edge. */
function rimOf(horizon: Horizon, edges: readonly LotEdge[], pad: number, own: Masonry, seedOf: (tile: Point) => Point): Drawn {
  const shapes: WallShape[] = [];
  const plants: Plant[] = [];
  for (const { side, tile, outer, beyond } of edges) {
    if (!side.isFront || beyond !== 'open' || Math.max(...outer) <= pad) continue;
    const [a, b] = [side.a, side.b].map(([cx, cy]) => tileToScreen({ x: tile.x + cx, y: tile.y + cy }));
    const place = seedOf(tile);
    const onRim = (x: number): Point => ({ x, y: horizonAt(horizon, x) });
    const isHidden = ({ y }: Point) => y <= Math.max(a.y, b.y);
    const line = [onRim(a.x + 0.02), ...horizon.filter(({ x }) => x > a.x + 0.02 && x < b.x - 0.02), onRim(b.x - 0.02)];
    line.forEach((p, i) => {
      const from = line[i - 1];
      // The ends of the horizon fall away steeply.
      if (!from || !isHidden(from) || !isHidden(p) || p.x - from.x < 1 || Math.abs(p.y - from.y) > 3 * (p.x - from.x)) return;
      shapes.push({ points: [from, p], color: ink(own.base), line: 1.2, alpha: 0.4 });
    });
    for (const [i, t] of [0.12, 0.38, 0.62, 0.88].entries()) {
      const chance = hash01(place.x, place.y, side.dx, i, 51);
      const at = onRim(a.x + (b.x - a.x) * (t + 0.12 * (chance - 0.5)));
      // Not where the rise is only a kerb.
      if (chance < 0.25 || outer[0] + (outer[1] - outer[0]) * t < pad + 0.4 || !isHidden(at)) continue;
      plants.push({ prop: chance > 0.92 ? 'bush-flowers' : 'bush', at: { x: at.x, y: at.y + 2 } });
    }
  }
  return { shapes, plants };
}
