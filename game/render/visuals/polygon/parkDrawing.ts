/** The ground of a park and what is built on it. Pure. */

import { PAVEMENT, SAND, WATER } from '../style/groundColors';
import { CONCRETE, CREAM, FLOWERS, LAMP_GLASS, LAWN, LEAF, LEAF_2, METAL_DARK, PARK_COLORS, POOL, SOIL, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LOOKS as SEASON_LOOKS, snowIn } from '../style/seasons';
import { TERRACE } from '../style/yardColors';
import { LIGHT, inShade, ink } from '../style/tone';
import { mix, type BuildingKit } from './buildingKit';
import { around } from './civicParts';
import type { TileCoord } from '../../../types/coordinates';
import { fracToLocal, massingBoxFaces, type FracRect, type Point } from './massingGeometry';
import type { BlockLook, ParkJoins, ParkLook, ParkPlan, Spot } from './parkPlan';

/** Of one tile, with its sides as they are in the picture. */
export interface ParkGround extends Partial<Pick<ParkPlan, 'ways' | 'spurs'>> {
  look: ParkPlan['look'];
  joins: ParkJoins;
  /** Of a scene on several tiles: which of them this is, from the one at the back of the picture. The scene is the same from every side. */
  part?: ParkPlan['part'];
  /** A fair without power has no lamps. */
  dark?: boolean;
  /** Which flowers grow on a lawn, 0 for none. */
  flowers?: number;
  /** Where a path that goes straight on is halfway, if it winds. */
  halfway?: Spot;
}

/** The four places that a quarter turn takes to each other. */
const allRound = (x: number, y: number): readonly Spot[] =>
  ([[x, y], [-y, x], [-x, -y], [y, -x]] as const).map(([dx, dy]) => [0.5 + dx, 0.5 + dy]);

const rect = (x0: number, y0: number, x1: number, y1: number): Spot[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** Part of a circle, a whole one without `from` and `to`; its radius can follow the angle. */
const arc = (cx: number, cy: number, radius: number | ((angle: number) => number), from = 0, to = 2 * Math.PI, n = 20): Spot[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / n;
    const r = typeof radius === 'number' ? radius : radius(angle);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });

/** So much of the snow lies on paint: a court under a blanket would be one more white lawn. */
const SNOW_COVER = 0.62;

/** Half the width of a path, and of the gate that it goes through. */
const PATH = 0.095;
const GATE = 0.14;

/** What a path is made of: straight pieces and bends, and a round place where three meet or one ends. */
function pathsOf({ ways = [], spurs = [], halfway = [0.5, 0.5] }: ParkGround, half: number): (readonly Spot[])[] {
  const straight = ([ax, ay]: Spot, [bx, by]: Spot): Spot[] => {
    const far = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [((by - ay) / far) * half, ((ax - bx) / far) * half];
    return [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
  };
  // Round at its beginning, where it can be a bend in the path that it goes on from.
  const pieces = spurs.flatMap(([from, to]) => [straight(from, to), arc(from[0], from[1], half, 0, 2 * Math.PI, 12)]);
  const [a, b] = ways;
  if (ways.length === 2 && a[0] + b[0] !== 1 && a[1] + b[1] !== 1) {
    // Round the corner of the tile between the two.
    const [cx, cy] = [Math.round(a[0] + b[0] - 0.5), Math.round(a[1] + b[1] - 0.5)];
    const from = Math.atan2(a[1] - cy, a[0] - cx);
    const turn = Math.atan2(b[1] - cy, b[0] - cx) - from;
    const to = from + (Math.abs(turn) > Math.PI ? turn - Math.sign(turn) * 2 * Math.PI : turn);
    return [...pieces, [...arc(cx, cy, 0.5 + half, from, to, 8), ...arc(cx, cy, 0.5 - half, to, from, 8)]];
  }
  if (ways.length === 2) {
    const [ox, oy] = [halfway[0] - 0.5, halfway[1] - 0.5];
    const [nx, ny] = [(b[1] - a[1]) * half, (a[0] - b[0]) * half];
    const at = (t: number, side: number): Spot => {
      const out = Math.sin(Math.PI * t);
      return [a[0] + (b[0] - a[0]) * t + ox * out + nx * side, a[1] + (b[1] - a[1]) * t + oy * out + ny * side];
    };
    const steps = ox === 0 && oy === 0 ? [0, 1] : [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => i / 8);
    return [...pieces, [...steps.map((t) => at(t, 1)), ...steps.map((t) => at(1 - t, -1))]];
  }
  return [...pieces, ...ways.map((way) => straight(way, [0.5, 0.5])), ...(ways.length > 0 ? [arc(0.5, 0.5, 0.115 + half)] : [])];
}

/** Hedges along the sides where the park ends, open where a path goes through; a park of one tile has a gate in the middle of each. */
function hedges(k: BuildingKit, { joins: [north, east, south, west], ways = [], spurs = [] }: ParkGround, sides: 'back' | 'front'): void {
  const isAlone = !(north || east || south || west);
  const inset = isAlone ? 0.08 : 0.055;
  const [x0, x1, y0, y1] = [west ? 0 : inset + 0.01, east ? 1 : 0.99 - inset, north ? 0 : inset + 0.01, south ? 1 : 0.99 - inset];
  // In front they are lower, or they would hide a third of the beds.
  const [at, height, alongX, alongY] = sides === 'back' ? [inset, 4, !north, !west] : [1 - inset, 2.6, !south, !east];
  const edge = Math.round(at);
  /** What is left of the hedge between the gates. `axis`: that across it. */
  const pieces = (from: number, to: number, axis: 0 | 1) => {
    const gates = isAlone ? [0.5] : [...ways, ...spurs.flat()].filter((spot) => spot[axis] === edge).map((spot) => spot[1 - axis]);
    return gates.reduce<number[][]>((left, gate) => left.flatMap(([a, b]) => [[a, Math.min(b, gate - GATE)], [Math.max(a, gate + GATE), b]]), [[from, to]]).filter(([a, b]) => b - a > 0.02);
  };
  const half = isAlone ? 0.045 : 0.04;
  if (alongX) for (const [from, to] of pieces(x0, x1, 1)) hedge(k, { x0: from, y0: at - half, x1: to, y1: at + half }, height, HEDGE);
  if (alongY) for (const [from, to] of pieces(y0, y1, 0)) hedge(k, { x0: at - half, y0: from, x1: at + half, y1: to }, height, HEDGE);
}

const HEDGE = { ...LEAF, dark: inShade(LEAF.shade, 0.85) };

/** Without lines: they would be a third of so low a thing. */
function hedge(k: BuildingKit, r: FracRect, height: number, leaf: typeof HEDGE | typeof PARK_COLORS.yew): void {
  const { top, left, right } = massingBoxFaces(r, 0, height);
  k.poly(left, leaf.dark);
  k.poly(right, leaf.shade);
  k.poly(top, leaf.light);
}

type Draw = (k: BuildingKit, paint: (spots: readonly Spot[], color: number) => void, frost: (spots: readonly Spot[]) => void) => void;

const roses: Draw = (k, paint, frost) => {
  paint(arc(0.5, 0.5, 0.18), PAVEMENT.joint);
  paint(arc(0.5, 0.5, 0.155), PAVEMENT.base);
  frost(arc(0.5, 0.5, 0.18));
  PARK_COLORS.roses.forEach((color, quarter) => {
    const turned = (spots: readonly Spot[]): Spot[] => spots.map(([x, y]) => allRound(x - 0.5, y - 0.5)[quarter]);
    const bed = (d: number) => turned([[0.13 + d, 0.13 + d], [0.465 - d, 0.13 + d], ...arc(0.5, 0.5, 0.215 + d, Math.PI * 1.5 - 0.17 - d, Math.PI + 0.17 + d, 5), [0.13 + d, 0.465 - d]]);
    paint(bed(0), SOIL);
    paint(bed(0.022), LEAF_2.shade);
    const flowers: Spot[] = [[0.19, 0.19], [0.3, 0.185], [0.41, 0.19], [0.185, 0.3], [0.29, 0.29], [0.385, 0.265], [0.19, 0.41], [0.265, 0.385]];
    for (const [x, y] of turned(flowers)) { k.disc(x, y, 0.4, 0.052, inShade(color, 0.8)); k.disc(x - 0.006, y - 0.006, 1.6, 0.043, color); };
    frost(bed(0));
  });
  k.round(0.5, 0.5, [[0, 0.07, CONCRETE], [3, 0.03, CONCRETE], [6, 0.03, 0]], CONCRETE, 5);
  k.disc(0.5, 0.5, 6.5, 0.085, WHITE);
  k.disc(0.5, 0.5, 7, 0.06, POOL);
};

const pond: Draw = (k, paint) => {
  const shore = (d: number) => arc(0.5, 0.5, (a) => 0.385 + 0.035 * Math.sin(2 * a + 0.6) + 0.02 * Math.sin(3 * a) - d, 0, 2 * Math.PI, 18);
  paint(shore(-0.045), SAND.dark);
  paint(shore(-0.03), SAND.base);
  paint(shore(0), WATER.base);
  for (const [x, y, r] of [[0.3, 0.66, 0.045], [0.37, 0.72, 0.035], [0.7, 0.3, 0.04]]) k.disc(x, y, 0, r, LAWN);
  k.disc(0.3, 0.66, 0.8, 0.016, FLOWERS[2]);
  for (const [x, y] of [[0.62, 0.74], [0.73, 0.68]]) duck(k, x, y);
  bridge(k, [0.5, 0.1], [0.5, 0.9], 0.085, WOOD_DARK);
};

/** A humped bridge along y, from sand to sand: planks between two rails on posts. */
function bridge(k: BuildingKit, [x, y0]: Spot, [, y1]: Spot, half: number, rail: number): void {
  const steps = 6;
  const at = (i: number, side: number, up = 0) => fracToLocal(x + side, y0 + ((y1 - y0) * i) / steps, 0.8 + up + 4.5 * Math.sin((Math.PI * i) / steps));
  const ends = [...Array(steps + 1).keys()];
  const railing = (side: number, color: number) => {
    for (const i of ends) if (i % 2 === 0) k.line([at(i, side), at(i, side, 4.5)], color, 1.3);
    k.line(ends.map((i) => at(i, side, 4.2)), color, 1.3);
  };
  railing(-half, inShade(rail, 0.8));
  k.poly([...ends.map((i) => at(i, half, -2)), ...ends.map((i) => at(i, half)).reverse()], inShade(rail, 0.7));
  for (const i of ends.slice(1)) k.poly([at(i - 1, -half), at(i - 1, half), at(i, half), at(i, -half)], WOOD);
  for (let i = 0.5; i < steps; i++) k.line([at(i, -half), at(i, half)], WOOD_DARK, 0.6);
  railing(half, rail);
}

const playground: Draw = (k, paint, frost) => {
  paint(arc(0.5, 0.5, 0.43), inShade(PARK_COLORS.play, 0.88));
  paint(arc(0.5, 0.5, 0.405), PARK_COLORS.play);
  frost(arc(0.5, 0.5, 0.43));
  // The tower, with its slide down to the front.
  const [x, y, half] = [0.4, 0.42, 0.095];
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1]]) k.line([fracToLocal(x + dx * half, y + dy * half, 0), fracToLocal(x + dx * half, y + dy * half, 15)], WOOD_DARK, 1.6);
  k.prop(around(x, y, half, half), 5.5, 2.5, WOOD, WOOD);
  const slide = (side: number, z: number, i: number): ReturnType<typeof fracToLocal> => fracToLocal(x + side, y + half + 0.31 * i, [8, 3.4, 0.8][Math.round(i * 2)] + z);
  k.poly([slide(-0.055, 0, 0), slide(0.055, 0, 0), slide(0.055, 0, 0.5), slide(0.055, 0, 1), slide(-0.055, 0, 1), slide(-0.055, 0, 0.5)], PARK_COLORS.slide);
  for (const side of [-0.06, 0.06]) k.line([slide(side, 1.2, 0), slide(side, 1.2, 0.5), slide(side, 1.2, 1)], inShade(PARK_COLORS.slide, 0.72), 1.3);
  k.line([fracToLocal(x + half, y + half, 0), fracToLocal(x + half, y + half, 15)], WOOD_DARK, 1.6);
  const [n, e, s, w] = massingBoxFaces(around(x, y, half + 0.05, half + 0.05), 14, 0).top;
  const tip = fracToLocal(x, y, 24);
  k.poly([n, e, tip], inShade(PARK_COLORS.roof, LIGHT.slopeBack));
  k.poly([n, w, tip], inShade(PARK_COLORS.roof, LIGHT.slopeBack));
  k.solid([[[w, s, tip], inShade(PARK_COLORS.roof, LIGHT.slopeSW), LIGHT.slopeSW], [[s, e, tip], PARK_COLORS.roof, 1]]);
  // An arch to climb, and a spring rider.
  const rung = (i: number) => [0.68, 0.78].map((ax) => fracToLocal(ax, 0.36 + 0.05 * i, 10 * Math.sin((Math.PI * i) / 6)));
  const rungs = [0, 1, 2, 3, 4, 5, 6].map(rung);
  for (const i of [0, 1]) k.line(rungs.map((ends) => ends[i]), PARK_COLORS.climb, 1.6);
  for (const ends of rungs.slice(1, -1)) k.line(ends, PARK_COLORS.climb, 1.2);
  k.line([fracToLocal(0.65, 0.78, 0), fracToLocal(0.65, 0.78, 3)], METAL_DARK, 1.4);
  k.ball(0.65, 0.78, 3, 2.6, FLOWERS[0]);
};

const court: Draw = (k, paint, frost) => {
  const line = 0.022;
  const [x0, x1, y0, y1] = [0.23, 0.77, 0.13, 0.87];
  paint(rect(0.09, 0.05, 0.91, 0.95), PARK_COLORS.surround);
  paint(rect(x0, y0, x1, y1), PARK_COLORS.court);
  const mark = (ax: number, ay: number, bx: number, by: number) => paint(rect(ax - line / 2, ay - line / 2, bx + line / 2, by + line / 2), WHITE);
  for (const x of [x0, 0.3, 0.7, x1]) mark(x, y0, x, y1);
  for (const y of [y0, y1]) mark(x0, y, x1, y);
  for (const y of [0.31, 0.69]) mark(0.3, y, 0.7, y);
  mark(0.5, 0.31, 0.5, 0.69);
  frost(rect(0.09, 0.05, 0.91, 0.95));
  fence(k, [[0.09, 0.95], [0.09, 0.05], [0.91, 0.05]]);
  const net = (z: number) => [fracToLocal(0.19, 0.5, z), fracToLocal(0.81, 0.5, z)];
  k.shapes.push({ points: [...net(4.5), ...net(0.4).reverse()], color: WHITE, alpha: 0.45 });
  k.line(net(4.6), WHITE, 1.3);
  for (const x of [0.19, 0.81]) k.line([fracToLocal(x, 0.5, 0), fracToLocal(x, 0.5, 5)], WOOD_DARK, 1.4);
};

/** Of wire between thin posts. */
function fence(k: BuildingKit, corners: readonly Spot[]): void {
  corners.slice(1).forEach(([bx, by], i) => {
    const [ax, ay] = corners[i];
    for (const z of [4, 8]) k.line([fracToLocal(ax, ay, z), fracToLocal(bx, by, z)], METAL_DARK, z === 8 ? 1 : 0.6);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) k.line([0, 8].map((z) => fracToLocal(ax + (bx - ax) * t, ay + (by - ay) * t, z)), METAL_DARK, 0.9);
  });
}

const plaza: Draw = (k, paint, frost) => {
  const [from, field] = [0.06, 0.176];
  paint(rect(from - 0.02, from - 0.02, 1.02 - from, 1.02 - from), PAVEMENT.joint);
  paint(rect(from, from, 1 - from, 1 - from), PAVEMENT.base);
  for (let i = 0; i < 25; i += 2) {
    const [x, y] = [from + (i % 5) * field, from + Math.floor(i / 5) * field];
    paint(rect(x, y, x + field, y + field), PARK_COLORS.tile);
  }
  frost(rect(from - 0.02, from - 0.02, 1.02 - from, 1.02 - from));
  const [back, right, front, left] = [[0.15, 0.15], [0.85, 0.15], [0.85, 0.85], [0.15, 0.85]];
  const tub = ([x, y]: number[]) => {
    k.round(x, y, [[0, 0.05, WHITE], [3.5, 0.065, 0]], WHITE, 5);
    k.bush(x, y, 3, 3.6);
  };
  tub(back);
  fountain(k, 0.5, 0.5, 1.6);
  for (const at of [left, right, front]) tub(at);
};

/** Two bowls and the water in them. */
export function fountain(k: BuildingKit, x: number, y: number, size: number): void {
  k.round(x, y, [[0, 0.16 * size, CONCRETE], [4, 0.17 * size, 0]], WHITE, 12);
  k.disc(x, y, 4, 0.14 * size, POOL);
  k.round(x, y, [[3.4, 0.03 * size, CONCRETE], [6 + 4 * size, 0.022 * size, 0]], CONCRETE, 6);
  k.disc(x, y, 6 + 4 * size, 0.075 * size, WHITE);
  k.disc(x, y, 7 + 4 * size, 0.055 * size, POOL);
  k.disc(x, y, 9.4 + 4 * size, 0.024 * size, WHITE);
}

const bandstand: Draw = (k, paint, frost) => {
  paint(arc(0.5, 0.5, 0.36), PAVEMENT.joint);
  paint(arc(0.5, 0.5, 0.335), PAVEMENT.base);
  frost(arc(0.5, 0.5, 0.36));
  crescent(k, paint, Math.PI * 0.75);
  crescent(k, paint, Math.PI * 1.75);
  k.round(0.5, 0.5, [[0, 0.25, CONCRETE], [3, 0.25, 0]], WHITE, 12);
  for (const [x, y] of allRound(0.15, 0.15)) k.line([fracToLocal(x, y, 3), fracToLocal(x, y, 14)], WOOD_DARK, 1.6);
  stripedRoof(k, 0.5, 0.5, 0.3, 13, 24, 10, [PARK_COLORS.roof, WHITE]);
};

/** A bed of flowers along the paving. */
function crescent(k: BuildingKit, paint: Parameters<Draw>[1], middle: number): void {
  paint([...arc(0.5, 0.5, 0.475, middle - 0.55, middle + 0.55, 6), ...arc(0.5, 0.5, 0.385, middle + 0.55, middle - 0.55, 6)], LEAF_2.shade);
  for (let i = 0; i < 7; i++) {
    const [x, y] = arc(0.5, 0.5, i % 2 ? 0.41 : 0.45, middle - 0.45 + 0.15 * i, middle, 1)[0];
    k.disc(x, y, 1, 0.03, [FLOWERS[1], FLOWERS[0], FLOWERS[3]][i % 3]);
  }
}

/** A cone in stripes. Those at the back are only seen on a flat one, and are drawn first. */
function stripedRoof(k: BuildingKit, x: number, y: number, radius: number, z: number, top: number, stripes: number, colors: readonly [number, number]): void {
  const tip = fracToLocal(x, y, top);
  const at = (i: number) => fracToLocal(...(arc(x, y, radius, (2 * Math.PI * i) / stripes, 0, 1)[0] as [number, number]), z);
  // The one straight behind the tip comes first, and the next ones on both sides of it.
  const order = Array.from({ length: stripes }, (_, i) => i).sort((a, b) => at(a).y + at(a + 1).y - at(b).y - at(b + 1).y);
  for (const i of order) {
    const [a, b] = [at(i), at(i + 1)];
    const middle = (a.x + b.x) / 2 - tip.x;
    const light = (a.y + b.y) / 2 < fracToLocal(x, y, z).y ? 0.9 : middle < -radius * 14 ? LIGHT.slopeSW : 1;
    k.topPoly([a, b, tip], inShade(colors[i % 2], light), light);
  }
  const eave = Array.from({ length: stripes / 2 + 1 }, (_, i) => i).map((i) => at(i + Math.round(-stripes / 8)));
  k.line(eave, ink(colors[0]), 1);
}

const maze: Draw = (k, paint, frost) => {
  paint(rect(0.05, 0.05, 0.95, 0.95), PARK_COLORS.gravel);
  frost(rect(0.05, 0.05, 0.95, 0.95));
  const half = 0.032;
  /** One side of a ring; `gap`: where one walks through it. */
  const side = (ring: number, alongX: boolean, front: boolean, gap?: number) => {
    const at = 0.5 + (front ? ring : -ring);
    const [from, to] = [0.5 - ring - half, 0.5 + ring + half];
    for (const [a, b] of gap === undefined ? [[from, to]] : [[from, gap - 0.06], [gap + 0.06, to]]) {
      hedge(k, alongX ? { x0: a, x1: b, y0: at - half, y1: at + half } : { x0: at - half, x1: at + half, y0: a, y1: b }, 4.5, PARK_COLORS.yew);
    }
  };
  const rings = [0.425, 0.28, 0.14];
  rings.forEach((ring, i) => { side(ring, true, false, i === 1 ? 0.34 : undefined); side(ring, false, false, i === 0 ? 0.3 : undefined); });
  [...rings].reverse().forEach((ring, i) => { side(ring, false, true, i === 0 ? 0.5 : undefined); side(ring, true, true, i === 2 ? 0.66 : undefined); });
};

const grove: Draw = (k, paint, frost) => cloth(k, paint, frost, 0.36, 0.5);

/** In checks for a picnic, with a basket. */
function cloth(k: BuildingKit, paint: Parameters<Draw>[1], frost: Parameters<Draw>[2], x: number, y: number): void {
  const size = 0.075;
  paint(rect(x, y, x + 4 * size, y + 4 * size), WHITE);
  for (let i = 0; i < 16; i++) if ((i + Math.floor(i / 4)) % 2 === 0) paint(rect(x + (i % 4) * size, y + Math.floor(i / 4) * size, x + ((i % 4) + 1) * size, y + (Math.floor(i / 4) + 1) * size), PARK_COLORS.roof);
  frost(rect(x, y, x + 4 * size, y + 4 * size));
  k.prop(around((x % 1) + 0.1, (y % 1) + 0.1, 0.04, 0.055), 0, 3, WOOD, mix(WOOD, WHITE, 0.4));
}

// ---- large parks: the ground from 0 to 2, and what stands on it in the tile it stands on ----

type DrawQuarter = (k: BuildingKit, paint: Parameters<Draw>[1], frost: Parameters<Draw>[2], quarter: 'back' | 'right' | 'left' | 'front', dark: boolean) => void;

const lake: DrawQuarter = (k, paint, frost, quarter) => {
  const shore = (d: number) => arc(1, 1, (a) => 0.74 + 0.05 * Math.sin(2 * a + 0.9) + 0.035 * Math.sin(3 * a + 0.4) - d, 0, 2 * Math.PI, 36);
  paint(shore(-0.07), SAND.dark);
  paint(shore(-0.05), SAND.base);
  paint(shore(0), WATER.base);
  // Its willow is a sprite, which stands in the middle from every side.
  const island = (d: number) => arc(1, 1, (a) => 0.27 + 0.03 * Math.sin(2 * a) - d, 0, 2 * Math.PI, 16);
  paint(island(0), SAND.base);
  paint(island(0.045), LAWN);
  if (quarter === 'left') {
    bridge(k, [0.88, 0.17], [0.88, 0.76], 0.09, PARK_COLORS.roof);
  } else if (quarter === 'right') {
    jetty(k, 0.3, 0.84, 0.68);
    rowingBoat(k, 0.44, 0.52, PARK_COLORS.roof);
    rowingBoat(k, 0.4, 0.95, FLOWERS[1]);
  } else {
    for (const [x, y] of [[0.22, 0.3], [0.36, 0.2], [0.34, 0.42]]) duck(k, x, y);
    for (const [x, y, r] of [[0.1, 0.52, 0.05], [0.2, 0.58, 0.04]]) k.disc(x, y, 0, r, LAWN);
  }
};

function duck(k: BuildingKit, x: number, y: number): void {
  k.disc(x, y, 1, 0.034, WHITE);
  k.disc(x + 0.022, y - 0.022, 3, 0.019, WHITE);
}

/** Along x, with the bow to the back. */
function rowingBoat(k: BuildingKit, x: number, y: number, color: number): void {
  const hull = (d: number, z: number) => [[-0.17, 0], [-0.09, -0.055], [0.12, -0.05], [0.12, 0.05], [-0.09, 0.055]].map(([dx, dy]) => fracToLocal(x + dx * d, y + dy * d, z));
  k.poly(hull(1, 0), inShade(color, 0.7));
  k.poly(hull(1, 1.8), color, true);
  k.poly(hull(0.68, 1.6), WOOD);
  k.line([fracToLocal(x + 0.01, y - 0.05, 1.8), fracToLocal(x + 0.01, y + 0.05, 1.8)], WHITE, 1.2);
}

const pitch: DrawQuarter = (k, paint, frost, quarter) => {
  /** A rectangle with round ends round the pitch. */
  const track = (d: number) => {
    const r = 0.3 - d;
    const [x0, x1, y0, y1] = [0.1 + d, 1.9 - d, 0.34 + d, 1.9 - d];
    return ([[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1], [x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3]] as const).flatMap(([cx, cy, turn]) => arc(cx, cy, r, (turn * Math.PI) / 2, ((turn + 1) * Math.PI) / 2, 5));
  };
  paint(track(0), PARK_COLORS.track);
  for (const d of [0.055, 0.11]) { paint(track(d), WHITE); paint(track(d + 0.014), PARK_COLORS.track); }
  frost(track(0));
  const [x0, y0, y1] = [0.28, 0.52, 1.72];
  for (let i = 0; i < 6; i++) paint(rect(x0 + 0.24 * i, y0, x0 + 0.24 * (i + 1), y1), i % 2 ? LAWN : PARK_COLORS.mown);
  const mark = (ax: number, ay: number, bx: number, by: number) => paint(rect(ax - 0.013, ay - 0.013, bx + 0.013, by + 0.013), WHITE);
  const middle = (y0 + y1) / 2;
  for (const x of [0.34, 1, 1.66]) mark(x, 0.57, x, 1.67);
  for (const y of [0.57, 1.67]) mark(0.34, y, 1.66, y);
  for (const [goal, box] of [[0.34, 0.54], [1.66, 1.46]]) {
    mark(box, middle - 0.24, box, middle + 0.24);
    for (const dy of [-0.24, 0.24]) mark(Math.min(goal, box), middle + dy, Math.max(goal, box), middle + dy);
  }
  // Its line is a ring in one piece, cut open at one place.
  paint([...arc(1, middle, 0.19), ...arc(1, middle, 0.164, 2 * Math.PI, 0)], WHITE);
  if (quarter === 'back') stand(k, 0.32, 0.94);
  if (quarter === 'right') stand(k, 0.06, 0.68);
  // By the quarters that are drawn later, because they reach into those behind them.
  if (quarter === 'left') goalPosts(k, 0.34, middle - 1, -0.05);
  if (quarter === 'front') goalPosts(k, 0.66, middle - 1, 0.05);
};

/** Three steps of seats with people on them. */
function stand(k: BuildingKit, x0: number, x1: number): void {
  const PEOPLE = [PARK_COLORS.roof, PARK_COLORS.slide, FLOWERS[1], WHITE, FLOWERS[2]];
  [[0.05, 9], [0.125, 6], [0.2, 3]].forEach(([y, z], step) => {
    k.prop({ x0, y0: y, x1, y1: y + 0.075 }, 0, z, step === 1 ? PARK_COLORS.slide : WHITE, step === 1 ? mix(PARK_COLORS.slide, WHITE, 0.3) : CONCRETE);
    for (let i = 0; i < 7; i++) {
      if ((i * 5 + step * 3) % 4 === 0) continue;
      k.ball(x0 + 0.05 + ((x1 - x0 - 0.1) * i) / 6, y + 0.04, z, 1.5, PEOPLE[(i + step * 2) % 5]);
    }
  });
}

/** Along y, with the middle at `y` and the net behind it at `depth`. */
function goalPosts(k: BuildingKit, x: number, y: number, depth: number): void {
  const [near, far] = [y + 0.14, y - 0.14];
  k.shapes.push({ points: [fracToLocal(x, far, 7), fracToLocal(x, near, 7), fracToLocal(x + depth, near, 0), fracToLocal(x + depth, far, 0)], color: WHITE, alpha: 0.4 });
  k.line([fracToLocal(x, far, 0), fracToLocal(x, far, 7), fracToLocal(x, near, 7), fracToLocal(x, near, 0)], WHITE, 1.6);
}

const garden: DrawQuarter = (k, paint, frost, quarter) => {
  paint(arc(1, 1, 0.47), PAVEMENT.joint);
  paint(arc(1, 1, 0.44), PAVEMENT.base);
  frost(arc(1, 1, 0.47));
  // Four parterres, with room between them for the paths of the park.
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const at = ([x, y]: Spot): Spot => [1 + sx * x, 1 + sy * y];
    const bed = (d: number): Spot[] => [[0.83 - d, 0.83 - d], [0.17 + d, 0.83 - d], ...arc(0, 0, 0.53 + d, Math.PI / 2 - 0.33 - d * 0.9, 0.33 + d * 0.9, 6), [0.83 - d, 0.17 + d]].map((spot) => at(spot as [number, number]));
    const colors = sx === sy ? [PARK_COLORS.roses[0], FLOWERS[1]] : [FLOWERS[1], PARK_COLORS.roses[0]];
    paint(bed(0), PARK_COLORS.yew.shade);
    paint(bed(0.035), PARK_COLORS.yew.light);
    paint(bed(0.06), colors[0]);
    paint(bed(0.115), PARK_COLORS.yew.light);
    paint(bed(0.135), colors[1]);
    frost(bed(0.06));
  }
  if (quarter === 'front') fountain(k, 0, 0, 1.75);
};

const fair: DrawQuarter = (k, paint, frost, quarter, dark) => {
  paint(arc(1, 1, 0.88, 0, 2 * Math.PI, 32), PAVEMENT.joint);
  paint(arc(1, 1, 0.85, 0, 2 * Math.PI, 32), PAVEMENT.base);
  frost(arc(1, 1, 0.88, 0, 2 * Math.PI, 32));
  if (quarter === 'left') stall(k, 0.36, 0.64, [PARK_COLORS.slide, WHITE], dark);
  if (quarter === 'right') stall(k, 0.64, 0.36, [FLOWERS[1], WHITE], dark);
  if (quarter === 'front') carousel(k, 0, 0, dark);
};

/** A booth under a striped roof. */
function stall(k: BuildingKit, x: number, y: number, colors: readonly [number, number], dark: boolean): void {
  k.prop(around(x, y, 0.13, 0.13), 0, 5, WOOD, WOOD);
  for (const [dx, dy] of [[-1, 1], [1, -1], [1, 1]]) k.line([5, 11].map((z) => fracToLocal(x + dx * 0.12, y + dy * 0.12, z)), WHITE, 1.4);
  stripedRoof(k, x, y, 0.24, 10.5, 18, 8, colors);
  bulbs(k, arc(x, y, 0.24, -0.5, Math.PI / 2 + 0.5, 7), 10, dark);
}

/** With horses that go round between its posts. */
function carousel(k: BuildingKit, x: number, y: number, dark: boolean): void {
  const [floor, eave] = [3.5, 21];
  k.round(x, y, [[0, 0.4, PARK_COLORS.roof], [floor, 0.4, 0]], CREAM, 14);
  const spots = [...Array(10).keys()].map((i) => arc(x, y, 0.31, (i * Math.PI) / 5 + 0.3, 0, 1)[0]).sort(([ax, ay], [bx, by]) => ax + ay - bx - by);
  const horses = (from: number, to: number) => spots.slice(from, to).forEach(([hx, hy], i) => {
    k.line([fracToLocal(hx, hy, floor), fracToLocal(hx, hy, eave)], FLOWERS[1], 1.2);
    horse(k, fracToLocal(hx, hy, floor + 4 + ((i * 3) % 5)), [PARK_COLORS.roof, PARK_COLORS.slide, FLOWERS[2], WOOD, PARK_COLORS.climb][i % 5]);
  });
  horses(0, 5);
  k.round(x, y, [[floor, 0.13, WHITE], [9, 0.13, FLOWERS[1]], [12, 0.13, WHITE], [eave, 0.13, 0]], WHITE, 7);
  const { x: cx, y: cy } = fracToLocal(x, y, floor);
  if (!dark) k.lampPoly([[-5.9, 0], [-3.4, 2.4], [0, 3.2], [3.4, 2.4], [5.9, 0], [5.9, -14], [-5.9, -14]].map(([dx, dy]) => ({ x: cx + dx, y: cy + dy })), 1);
  horses(5, 10);
  stripedRoof(k, x, y, 0.45, eave, 33, 16, [PARK_COLORS.roof, WHITE]);
  k.ball(x, y, 32, 2, FLOWERS[1]);
  bulbs(k, arc(x, y, 0.45, 0, 2 * Math.PI, 24).filter(([bx, by]) => bx + by > x + y - 0.1), eave - 0.8, dark);
}

/** It looks to the right. `at`: the middle of its body. */
function horse(k: BuildingKit, { x, y }: Point, color: number): void {
  k.poly([[-3.2, -1.2], [1.6, -1.2], [2.6, -4], [4.6, -3.2], [4.4, -1.8], [3.2, -1.8], [2.6, 1], [2.8, 3], [1.6, 3], [1.2, 1.4], [-1.6, 1.4], [-2.4, 3], [-3.4, 2.6]].map(([dx, dy]) => ({ x: x + dx, y: y + dy })), color);
}

/** Little lamps in a row, `z` px above the ground. */
function bulbs(k: BuildingKit, spots: readonly Spot[], z: number, dark: boolean): void {
  for (const [x, y] of spots) {
    const at = fracToLocal(x, y, z);
    const points = [[-1, 0], [0, -1.1], [1, 0], [0, 1.1]].map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }));
    k.poly(points, LAMP_GLASS);
    if (!dark) k.lampPoly(points, 1);
  }
}

/** The back corner of the picnic. It lies there from every side, so no tree may stand on it after any turn. */
export const MEADOW_CLOTH = [1.4, 1.42] as const;

/** An old tree with a bench round it, and a picnic. Its trees are sprites. */
const meadow: DrawQuarter = (k, paint, frost, quarter) => {
  paint(arc(1, 1, 0.33), TERRACE.joint);
  paint(arc(1, 1, 0.305), TERRACE.base);
  paint(arc(1, 1, 0.13), LAWN);
  if (quarter === 'back') drift(k, 0.42, 0.36, 1);
  if (quarter === 'right') drift(k, 0.6, 0.62, 2);
  if (quarter === 'left') drift(k, 0.62, 0.68, 3);
  if (quarter === 'front') { cloth(k, paint, frost, ...MEADOW_CLOTH); k.round(0, 0, [[0, 0.17, WOOD_DARK], [2.6, 0.18, 0]], WOOD, 12); k.disc(0, 0, 2.6, 0.11, LAWN); }
};

const SNOW_ON_LAWN = SEASON_LOOKS.winter.flat.get(LAWN)!;

/** Low flowers in the grass. In winter the snow on the lawn lies over them. */
function drift(k: BuildingKit, x: number, y: number, flowers: number, spread = 0.07): void {
  const colors = [[FLOWERS[1], WHITE], [FLOWERS[2], WHITE], [FLOWERS[0], FLOWERS[1]]][flowers - 1];
  // The spiral of a sunflower, a little longer than wide.
  const spots = Array.from({ length: 9 }, (_, i): Spot => {
    const [angle, far] = [i * 2.4 + flowers, spread * Math.sqrt(i + 0.5)];
    return [x + Math.cos(angle) * far * 1.25, y + Math.sin(angle) * far];
  });
  spots.forEach(([u, v], i) => k.disc(u, v, 0.6, 0.026, colors[i % 3 === 0 ? 1 : 0]));
  for (const [u, v] of spots) k.shapes.push({ points: arc(u, v, 0.034, 0, 2 * Math.PI, 8).map(([a, b]) => fracToLocal(a, b, 0.6)), color: SNOW_ON_LAWN, snow: 0 });
}

/** In a large park: a round island between two bridges, a jetty and boats. */
function greatLake(k: BuildingKit, paint: Parameters<Draw>[1], { x, y }: TileCoord): void {
  const shore = (d: number) => arc(1.5, 1.5, (a) => 1.24 + 0.07 * Math.sin(2 * a + 0.9) + 0.05 * Math.sin(3 * a + 0.4) - d, 0, 2 * Math.PI, 48);
  paint(shore(-0.08), SAND.dark);
  paint(shore(-0.055), SAND.base);
  paint(shore(0), WATER.base);
  const island = (d: number) => arc(1.5, 1.5, (a) => 0.42 + 0.04 * Math.sin(2 * a) - d, 0, 2 * Math.PI, 20);
  paint(island(0), SAND.base);
  paint(island(0.05), LAWN);
  paint(arc(1.5, 1.5, 0.27), TERRACE.base);
  paint(arc(1.5, 1.5, 0.15), LAWN);
  for (const side of [[[1.42, 1], [1.58, 1], [1.58, 1.3], [1.42, 1.3]], [[1.42, 1.7], [1.58, 1.7], [1.58, 2], [1.42, 2]]] as const) paint(side, TERRACE.base);
  const at = `${x}${y}`;
  // Each by the last of its tiles, which is drawn over those behind it.
  if (at === '11') bridge(k, [0.5, -0.78], [0.5, 0.16], 0.1, PARK_COLORS.roof);
  if (at === '12') bridge(k, [0.5, -0.16], [0.5, 0.74], 0.1, PARK_COLORS.roof);
  if (at === '21') {
    jetty(k, 0.3, 0.86, 0.36);
    rowingBoat(k, 0.4, 0.2, PARK_COLORS.roof);
    rowingBoat(k, 0.36, 0.66, FLOWERS[1]);
  }
  if (at === '00' || at === '02') for (const [dx, dy] of [[0.62, 0.62], [0.76, 0.5], [0.72, 0.76]]) duck(k, dx, at === '00' ? dy : dy - 0.36);
  if (at === '20') for (const [dx, dy, r] of [[0.3, 0.6, 0.06], [0.42, 0.68, 0.045], [0.24, 0.74, 0.04]]) k.disc(dx, dy, 0, r, LAWN);
  if (at === '01') rowingBoat(k, 0.62, 0.4, PARK_COLORS.slide);
}

function jetty(k: BuildingKit, x0: number, x1: number, y: number): void {
  for (const x of [x0 + 0.06, x0 + 0.28]) k.line([fracToLocal(x, y + 0.12, 1), fracToLocal(x, y + 0.12, -1.5)], WOOD_DARK, 1.6);
  k.poly([[x0, y], [x1, y], [x1, y + 0.12], [x0, y + 0.12]].map(([x, v]) => fracToLocal(x, v, 1.6)), WOOD);
  for (let x = x0 + 0.1; x < x1 - 0.1; x += 0.1) k.line([fracToLocal(x, y, 1.6), fracToLocal(x, y + 0.12, 1.6)], WOOD_DARK, 0.7);
}

const LOOKS: Record<ParkLook, Draw> = { roses, pond, playground, court, plaza, bandstand, maze, grove };
const BLOCKS: Record<BlockLook, DrawQuarter> = { lake, pitch, garden, fair, meadow };
/** Of the parks of one tile, the others have an edge of their own. */
const HEDGED: ReadonlySet<ParkPlan['look']> = new Set(['roses', 'bandstand']);

/** What of a polygon lies on one tile. */
function onTile(spots: readonly Spot[], x: number, y: number): readonly Spot[] {
  for (const [axis, edge, sign] of [[0, x, 1], [0, x + 1, -1], [1, y, 1], [1, y + 1, -1]] as const) {
    const inside = (spot: Spot) => (spot[axis] - edge) * sign;
    spots = spots.flatMap((spot, i) => {
      const last = spots[(i + spots.length - 1) % spots.length];
      const [a, b] = [inside(last), inside(spot)];
      const cut: Spot[] = a * b < 0 ? [[last[0] + ((spot[0] - last[0]) * a) / (a - b), last[1] + ((spot[1] - last[1]) * a) / (a - b)]] : [];
      return b >= 0 ? [...cut, spot] : cut;
    });
  }
  return spots;
}

/** Ground layer of the park: its trees, benches and lamps are sprites. */
export function park(k: BuildingKit, ground: ParkGround): void {
  const { look, joins, part, dark = false, flowers = 0, ways = [] } = ground;
  const { x: left, y: top } = part ?? { x: 0, y: 0 };
  const painter = (x: number, y: number) => (spots: readonly Spot[], style: { color: number; snow?: number; alpha?: number }) => {
    const points = onTile(spots, x, y).map(([u, v]) => fracToLocal(u - x, v - y, 0));
    if (points.length > 2) k.shapes.push({ points, ...style });
  };
  const lay = painter(left, top);
  const paint = (spots: readonly Spot[], color: number) => lay(spots, { color });
  const frost = (spots: readonly Spot[]) => lay(spots, { color: snowIn(1), snow: 0, alpha: SNOW_COVER });
  const isHedged = joins.includes(true) || HEDGED.has(look);
  for (const [half, color] of [[PATH + 0.025, TERRACE.joint], [PATH, TERRACE.base]] as const) for (const piece of pathsOf(ground, half)) painter(0, 0)(piece, { color });
  if (isHedged) hedges(k, ground, 'back');
  if (look === 'walk' || look === 'lawn') {
    // Where paths meet there is a bed in the middle.
    if (ways.length > 2) { k.disc(0.5, 0.5, 0, 0.125, LEAF_2.shade); drift(k, 0.5, 0.5, 3, 0.03); }
    else if (flowers > 0) drift(k, look === 'lawn' ? 0.5 : 0.76, look === 'lawn' ? 0.5 : 0.76, flowers);
  } else if (part?.size === 3) greatLake(k, paint, part);
  else if (part) BLOCKS[look as BlockLook](k, paint, frost, left ? (top ? 'front' : 'right') : top ? 'left' : 'back', dark);
  else LOOKS[look as ParkLook](k, paint, frost);
  if (isHedged) hedges(k, ground, 'front');
  // Its own ground would lie over their shadows, and those of what is high would fall on the next lot.
  k.masses.length = 0;
}
