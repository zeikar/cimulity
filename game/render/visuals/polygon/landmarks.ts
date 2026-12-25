/**
 * The two landmarks. Unlike the other placed buildings they have four different sides and do not turn towards the viewer: a turn
 * of the map walks round them. Each is planned in its own tiles, 0..3 both ways, with the front at y = 3. Pure.
 */

import type { LandmarkType } from '@/game/core/StructureMap';
import { SIDES, type PictureSide } from '@/game/render/streetSides';
import { CROWN_LIGHT, GLASS_SKY, HOME_CHIMNEY, HOME_ROOFS, HOME_WALLS, LANDMARK, NO_POWER_GLASS, SHUTTER } from '../style/buildingColors';
import { LAMPLIGHT } from '../style/daylight';
import { PAVEMENT } from '../style/groundColors';
import { CONCRETE, CREAM, FLOWERS, LAWN, LEAF, LEAF_2, METAL, METAL_DARK, POOL, SOIL, TRUNK, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LIGHT, OUTLINE_ALPHA, glassInShade, inShade, ink } from '../style/tone';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { BuildingKit, CIRCLE_X, CIRCLE_Y, ROUND_SHADE_FROM, mix, type Axis, type RoundSection, type Wall, type Walls } from './buildingKit';
import { fracToLocal, massingBoxFaces, type FracRect, type Point } from './massingGeometry';
import { roundTree } from './recipeParts';

/** `front`: where in the picture it is. `dark`: no road with power beside it. */
export interface LandmarkLook { readonly front: PictureSide; readonly dark: boolean }

const { glass: GLASS, glassDark: GLASS_DARK, red: RED, gold: GOLD, lavender: LAVENDER } = LANDMARK;
/** Under glass, and so too grey to take the colour of a season: the plants in there stay green all year. */
export const PALM = { leaf: 0x3f917d, shade: 0x2f7769, trunk: 0x7d7f68 } as const;
const BRICK = HOME_WALLS[0][0];
const TILES = HOME_ROOFS[2][0];
const MIDDLE = 1.5;

type PlanSide = 'front' | 'left' | 'back' | 'right';
/** As SIDES: the order in which a quarter turn takes each to the place of the next one. */
const PLAN_SIDES: readonly PlanSide[] = ['front', 'left', 'back', 'right'];

const rect = (x0: number, y0: number, x1: number, y1: number): FracRect => ({ x0, y0, x1, y1 });

/** From the plan of a landmark to the picture. */
class Plan {
  private readonly quarters: number;

  constructor(front: PictureSide) {
    this.quarters = SIDES.indexOf(front);
  }

  at(x: number, y: number): [number, number] {
    let [dx, dy] = [x - MIDDLE, y - MIDDLE];
    for (let i = 0; i < this.quarters; i++) [dx, dy] = [-dy, dx];
    return [MIDDLE + dx, MIDDLE + dy];
  }

  rect({ x0, y0, x1, y1 }: FracRect): FracRect {
    const [[ax, ay], [bx, by]] = [this.at(x0, y0), this.at(x1, y1)];
    return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
  }

  axis(axis: Axis): Axis {
    return this.quarters % 2 === 0 ? axis : axis === 'x' ? 'y' : 'x';
  }

  point(x: number, y: number, z: number): Point {
    return fracToLocal(...this.at(x, y), z);
  }

  /** The wall on this side, or null if it looks away from the viewer. */
  wall({ sw, se }: Walls, side: PlanSide): Wall | null {
    const seen = SIDES[(PLAN_SIDES.indexOf(side) + this.quarters) % 4];
    return seen === 'SW' ? sw : seen === 'SE' ? se : null;
  }

  /** For `onRound`: the angle at which this side of a round body is seen, or null behind it. */
  angle(side: PlanSide): number | null {
    const seen = SIDES[(PLAN_SIDES.indexOf(side) + this.quarters) % 4];
    return seen === 'SW' ? 0.75 : seen === 'SE' ? 0.25 : null;
  }
}

/** `on`: the ground it stands on, in the plan, that no other part shares. Of a flat one beside the round dome only a part. */
interface Part { on: FracRect; draw: () => void }

/** Back parts first. One is behind another if it ends where the other begins, or before; side by side on the screen they may come in any order. */
function paint(plan: Plan, parts: readonly Part[]): void {
  const left = parts.map(({ on, draw }) => ({ on: plan.rect(on), draw }));
  const ends = (a: FracRect, b: FracRect, axis: Axis) => (axis === 'x' ? a.x1 <= b.x0 + 1e-6 : a.y1 <= b.y0 + 1e-6);
  const isBehind = (a: FracRect, b: FracRect) => (ends(a, b, 'x') || ends(a, b, 'y')) && !ends(b, a, 'x') && !ends(b, a, 'y');
  while (left.length > 0) {
    const next = left.findIndex(({ on }) => !left.some((other) => isBehind(other.on, on)));
    left.splice(Math.max(0, next), 1)[0].draw();
  }
}

/** On a round body: `angle` from the right end (0) round the front (a half) to the left end (1), in half turns. */
function onRound(x: number, y: number, radius: number, z: number, angle: number): Point {
  const c = fracToLocal(x, y, z);
  return { x: c.x + Math.cos(angle * Math.PI) * radius * CIRCLE_X, y: c.y + Math.sin(angle * Math.PI) * radius * CIRCLE_Y };
}
const shadeAt = (angle: number): number => (angle > ROUND_SHADE_FROM ? LIGHT.left : LIGHT.right);

type Ring = readonly [z: number, radius: number];

/** A ring of `n` panes in sight with posts between them; a lamp is behind each. */
function panes(k: BuildingKit, [x, y]: readonly [number, number], [z0, r0]: Ring, [z1, r1]: Ring, n: number, post = 0.1): void {
  for (let i = 0; i < n; i++) {
    const [from, to] = [(i + post) / n, (i + 1 - post) / n];
    const shade = shadeAt((from + to) / 2);
    const color = i % 4 === 1 ? mix(GLASS, GLASS_SKY, 0.4) : i % 2 ? GLASS_DARK : GLASS;
    k.glassPoly([onRound(x, y, r0, z0, from), onRound(x, y, r0, z0, to), onRound(x, y, r1, z1, to), onRound(x, y, r1, z1, from)], glassInShade(color, shade), shade, 1, k.hasLamp(0));
  }
}

/** One pane of green glass in a wall, with a lamp behind it. The warm shade of `k.pane` would make it so green that it took the colour of the season. */
function pane(k: BuildingKit, w: Wall, u0: number, u1: number, z0: number, z1: number, color: number): void {
  k.glassPoly([w.at(u0, z1), w.at(u1, z1), w.at(u1, z0), w.at(u0, z0)], glassInShade(color, w.shade), w.shade, 1, k.hasLamp(0));
}

const dot = ({ x, y }: Point, rx: number, ry = rx, n = 8): Point[] =>
  Array.from({ length: n }, (_, i) => ({ x: x + rx * Math.cos((i * 2 * Math.PI) / n), y: y + ry * Math.sin((i * 2 * Math.PI) / n) }));

/** Without lines: they would be a third of so low a thing. */
function hedge(k: BuildingKit, plan: Plan, r: FracRect, h = 5): void {
  const { top, left, right } = massingBoxFaces(plan.rect(r), 0, h);
  k.poly(left, inShade(LEAF.shade, 0.85));
  k.poly(right, LEAF.shade);
  k.poly(top, LEAF.light);
}

const hedgePart = (k: BuildingKit, plan: Plan, r: FracRect, h?: number): Part => ({ on: r, draw: () => hedge(k, plan, r, h) });
/** On its own ground, which would hide the shadow that the city gives to a building: a landmark gets none. The light comes from the left whatever the turn. */
function shadow(k: BuildingKit, x: number, y: number, r: number, long: number): void {
  const c = fracToLocal(x, y, 0);
  k.shapes.push({ points: dot({ x: c.x + long, y: c.y + long / 2 }, r * CIRCLE_X, r * CIRCLE_Y, 18), color: ink(PAVEMENT.joint), alpha: 0.16 });
}
const treePart = (k: BuildingKit, plan: Plan, x: number, y: number, r: number, leaf: typeof LEAF | typeof LEAF_2 = LEAF): Part =>
  ({ on: rect(x - 0.05, y - 0.05, x + 0.05, y + 0.05), draw: () => roundTree(k, ...plan.at(x, y), r, leaf) });

// ---- Botanical Garden: a glass dome over palms between two glass wings. In front a portal and a lily pool between beds of flowers,
// behind it the brick house of the gardeners, a small glasshouse and a pond with a red bridge ----

const DOME = { x: 1.5, y: 1.36, radius: 0.87, foot: 23, rise: 42, ribs: 10, rows: 4, share: 0.84 } as const;

function botanicalGarden(k: BuildingKit, plan: Plan): void {
  const flat = (r: FracRect, color: number) => k.flat(plan.rect(r), 0, color);
  flat(rect(0.03, 0.03, 2.97, 2.97), PAVEMENT.joint);
  flat(rect(0.07, 0.07, 2.93, 2.93), LAWN);
  k.disc(...plan.at(DOME.x, DOME.y), 0, 1.04, PAVEMENT.base);
  flat(rect(1.14, 2, 1.86, 2.97), PAVEMENT.base);
  k.disc(...plan.at(1.5, 2.6), 0, 0.4, PAVEMENT.base);
  flat(rect(1.02, 0.03, 1.98, 0.6), PAVEMENT.base);
  shadow(k, ...plan.at(DOME.x, DOME.y), DOME.radius, 14);
  for (const x of [0.5, 2.5]) shadow(k, ...plan.at(x, 1.36), 0.34, 5);

  paint(plan, [
    { on: rect(0.7, 0.54, 2.3, 2.1), draw: () => rotunda(k, plan) },
    { on: rect(0.1, 1.04, 0.7, 1.68), draw: () => wing(k, plan, rect(0.1, 1.04, 0.7, 1.68), 'left') },
    { on: rect(2.3, 1.04, 2.9, 1.68), draw: () => wing(k, plan, rect(2.3, 1.04, 2.9, 1.68), 'right') },
    { on: rect(1.18, 2.1, 1.82, 2.36), draw: () => portal(k, plan, rect(1.18, 2.1, 1.82, 2.36)) },
    { on: rect(1.22, 2.4, 1.78, 2.92), draw: () => lilyPool(k, plan) },
    ...[1.1, 1.9].map((x) => ({ on: rect(x - 0.05, 2.28, x + 0.05, 2.4), draw: () => urn(k, plan, x, 2.36) })),
    ...parterre(k, plan, 0.12, [FLOWERS[0], FLOWERS[2], FLOWERS[0]]),
    ...parterre(k, plan, 1.98, [FLOWERS[1], LAVENDER, FLOWERS[1]]),
    ...gardenersYard(k, plan),
    ...pondGarden(k, plan),
  ]);
}

/** The wall of glass under the dome, the dome over its palms, and the lantern. */
function rotunda(k: BuildingKit, plan: Plan): void {
  const [x, y] = plan.at(DOME.x, DOME.y);
  const { radius, foot } = DOME;
  k.roundBody(x, y, [[0, radius + 0.03, CREAM], [4, radius, WHITE], [foot, radius, 0]], WHITE);
  panes(k, [x, y], [5, radius], [foot - 4, radius], 12, 0.08);
  k.round(x, y, [[foot - 3, radius + 0.035, WHITE], [foot, radius + 0.035, 0]], WHITE, 14);
  dome(k, x, y);
}

function dome(k: BuildingKit, x: number, y: number): void {
  const { radius, foot, rise, ribs, rows, share } = DOME;
  /** `up` in 0..1, from the foot to where the ribs would meet. */
  const at = (angle: number, up: number): Point => onRound(x, y, radius * Math.cos((up * Math.PI) / 2), foot + rise * Math.sin((up * Math.PI) / 2), angle);
  const dull = (color: number) => (k.condition === 'unpowered' ? mix(color, NO_POWER_GLASS, 0.5) : color);
  /** Does the dome look at the viewer there? Its upper part does so all round. */
  const isSeen = (angle: number, up: number): boolean => {
    const [a, b, c] = [at(angle, up), at(angle + 0.02, up), at(angle, up + 0.02)];
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
  };
  const row = (i: number) => (i * share) / rows;
  const step = 1 / ribs;
  const angles = Array.from({ length: 2 * ribs }, (_, i) => i * step - 0.5);

  for (let i = 0; i < rows; i++) for (const from of angles) {
    if (!isSeen(from + step / 2, row(i + 0.5))) continue;
    const quad = [at(from, row(i)), at(from + step, row(i)), at(from + step, row(i + 1)), at(from, row(i + 1))];
    // Lightest at the upper right, where the sun is.
    const sun = 0.42 + 0.42 * Math.cos((from + step / 2 - 0.1) * Math.PI) + 0.16 * (i / (rows - 1));
    k.poly(quad, dull(mix(inShade(GLASS_DARK, 0.9), mix(GLASS, GLASS_SKY, 0.35), Math.min(1, Math.max(0, sun)))));
    // Brighter near the ground, where the lamps are.
    if (k.hasLamp(0)) k.shapes.push({ points: quad, color: LAMPLIGHT, alpha: [0.95, 0.9, 0.82, 0.7][i], lamp: 0 });
  }
  for (const [dx, dy, z, size] of [[0.14, -0.22, 45, 1.15], [-0.26, 0.22, 34, 1.15], [0.42, 0.2, 23, 0.85]] as const) palm(k, x + dx, y + dy, z, size);
  // The sky in the glass.
  for (const [angle, i, alpha] of [[0.3, 2, 0.5], [0.3 - step, 1, 0.3], [0.62, 2, 0.22]] as const) {
    k.shapes.push({ points: [at(angle, row(i) + 0.02), at(angle + 0.05, row(i) + 0.02), at(angle + 0.045, row(i + 1) - 0.02), at(angle + 0.005, row(i + 1) - 0.02)], color: 0xffffff, alpha });
  }

  const line = (points: Point[], width: number, shade = 1) => k.line(points, inShade(WHITE, shade), width);
  for (let i = 1; i < rows; i++) line(angles.concat(1.5).filter((angle) => isSeen(angle, row(i))).sort((a, b) => a - b).map((angle) => at(angle, row(i))), 1);
  for (const angle of angles) {
    const ups = Array.from({ length: 9 }, (_, i) => (i * share) / 8).filter((up) => isSeen(angle, up));
    // Every second one is a main rib.
    if (ups.length > 1) line(ups.map((up) => at(angle, up)), Math.round((angle + 0.5) / step) % 2 ? 1 : 2.2, angle > ROUND_SHADE_FROM ? 0.84 : 1);
  }
  k.shapes.push({ points: hull(angles.flatMap((angle) => Array.from({ length: 9 }, (_, i) => at(angle, (i * share) / 8)))).filter((p) => p.y < at(0, 0).y + 0.5), color: ink(GLASS_DARK), line: OUTLINE_PX, alpha: OUTLINE_ALPHA });

  const top = foot + rise * Math.sin((share * Math.PI) / 2);
  k.round(x, y, [[top - 2, 0.24, WHITE], [top + 1, 0.24, 0]], WHITE, 8);
  k.round(x, y, [[top + 1, 0.16, WHITE], [top + 12, 0.16, 0]], WHITE, 8);
  panes(k, [x, y], [top + 2.5, 0.16], [top + 10, 0.16], 4, 0.14);
  k.round(x, y, [[top + 11, 0.21, WHITE], [top + 13, 0.21, 0]], WHITE, 8);
  k.round(x, y, [[top + 13, 0.18, GLASS_DARK], [top + 17, 0.13, GLASS_DARK], [top + 21, 0.03, 0]], GLASS_DARK, 8);
  k.round(x, y, [[top + 20, 0.02, GOLD], [top + 22, 0.03, GOLD], [top + 24, 0.065, GOLD], [top + 27, 0.065, GOLD], [top + 29.5, 0.02, 0]], GOLD, 6);
}

/** Round all points, from the one at the left over the top to the one at the right and back. */
function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (from: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of from) {
      while (out.length > 1 && (out[out.length - 1].x - out[out.length - 2].x) * (p.y - out[out.length - 2].y) - (out[out.length - 1].y - out[out.length - 2].y) * (p.x - out[out.length - 2].x) <= 0) out.pop();
      out.push(p);
    }
    return out;
  };
  return half(sorted);
}

/** Seen through the glass; its crown is `z` px high. */
function palm(k: BuildingKit, x: number, y: number, z: number, size: number): void {
  const [foot, crown] = [fracToLocal(x, y, DOME.foot - 1), fracToLocal(x, y, z)];
  k.line([foot, { x: (foot.x + crown.x) / 2 + 1, y: (foot.y + crown.y) / 2 }, crown], PALM.trunk, 2);
  for (const [dx, dy, color] of [[-11, 8, PALM.shade], [11, 8, PALM.shade], [-15, 1, PALM.leaf], [15, 1, PALM.leaf], [-10, -7, PALM.shade], [10, -7, PALM.leaf], [1, -10, PALM.leaf]] as const) {
    const tip = { x: crown.x + dx * size, y: crown.y + dy * size };
    const bow = { x: crown.x + dx * 0.5 * size, y: crown.y + (dy * 0.5 - 5) * size };
    k.poly([crown, bow, tip, { x: bow.x + 0.8, y: bow.y + 4.2 * size }], color);
  }
}

/** Points of a barrel roof: `along` its axis, from the end nearer to the back of the picture, and `round` it from its front eave (0) to the one behind (1). */
function vaultPoints(r: FracRect, axis: Axis, h: number, rise: number): (along: number, round: number) => Point {
  const [mid, half] = axis === 'x' ? [(r.y0 + r.y1) / 2, (r.y1 - r.y0) / 2] : [(r.x0 + r.x1) / 2, (r.x1 - r.x0) / 2];
  return (along, round) => {
    const across = mid + half * Math.cos(round * Math.PI);
    const z = h + rise * Math.sin(round * Math.PI);
    return axis === 'x' ? fracToLocal(r.x0 + (r.x1 - r.x0) * along, across, z) : fracToLocal(across, r.y0 + (r.y1 - r.y0) * along, z);
  };
}

const arc = (at: (along: number, round: number) => Point, along: number): Point[] => Array.from({ length: 13 }, (_, i) => at(along, i / 12));

/** An arch of glass with bars like a fan, over a wall `h` px high. */
function fanLight(k: BuildingKit, end: Wall, h: number, rise: number, width = 0.4): void {
  const at = (angle: number, part: number) => end.at(0.5 + part * width * Math.cos(angle), h + part * rise * Math.sin(angle));
  k.glassPoly(Array.from({ length: 11 }, (_, i) => at((Math.PI * i) / 10, 1)), glassInShade(GLASS, end.shade), end.shade, 1, k.hasLamp(0));
  for (const part of [0.25, 0.5, 0.75]) k.line([end.at(0.5, h), at(Math.PI * part, 1)], inShade(WHITE, end.shade), 1);
}

/** A glasshouse with a barrel roof that runs out to one side, and a garden door in its end. */
function wing(k: BuildingKit, plan: Plan, on: FracRect, side: 'left' | 'right'): void {
  const [h, rise] = [15, 12];
  const [r, axis] = [plan.rect(on), plan.axis('x')];
  const walls = k.vault(r, axis, 0, h, rise, WHITE, mix(GLASS, GLASS_SKY, 0.3));
  for (const w of [plan.wall(walls, 'front'), plan.wall(walls, 'back')]) {
    if (!w) continue;
    k.patch(w, 0, 1, 0, 3, CREAM);
    for (let i = 0; i < 3; i++) pane(k, w, 0.05 + i * 0.31, 0.33 + i * 0.31, 4, h - 1.5, i === 1 ? GLASS : GLASS_DARK);
  }
  const at = vaultPoints(r, axis, h, rise);
  for (const along of [0.34, 0.67]) k.line(arc(at, along), WHITE, 1.4);
  for (const round of [0.25, 0.5]) k.line([at(0, round), at(1, round)], WHITE, 1);
  // The inner end is the dome's.
  k.line(arc(at, plan.wall(walls, side) ? 1 : 0), inShade(WHITE, 0.9), 2);
  const end = plan.wall(walls, side);
  if (!end) return;
  k.patch(end, 0, 1, 0, 3, CREAM);
  k.patch(end, 0.33, 0.67, 0, h, WHITE);
  pane(k, end, 0.07, 0.29, 4, h - 1.5, GLASS_DARK);
  pane(k, end, 0.71, 0.93, 4, h - 1.5, GLASS_DARK);
  for (const [u0, u1] of [[0.38, 0.49], [0.51, 0.62]]) pane(k, end, u0, u1, 1, h - 2, GLASS);
  fanLight(k, end, h, rise * 0.82);
}

/** The way in: a tall arch of stone with a glass door. */
function portal(k: BuildingKit, plan: Plan, on: FracRect): void {
  const [h, rise] = [19, 15];
  const [r, axis] = [plan.rect(on), plan.axis('y')];
  const walls = k.vault(r, axis, 0, h, rise, WHITE, mix(GLASS, GLASS_SKY, 0.3));
  const at = vaultPoints(r, axis, h, rise);
  const front = plan.wall(walls, 'front');
  k.line(arc(at, front ? 1 : 0), inShade(WHITE, 0.94), 3);
  if (!front) return;
  k.patch(front, 0, 0.14, 0, 4, CREAM);
  k.patch(front, 0.86, 1, 0, 4, CREAM);
  k.patch(front, 0, 1, h - 2, h - 0.5, CREAM);
  fanLight(k, front, h, rise * 0.72, 0.33);
  for (const [u0, u1, color] of [[0.17, 0.31, GLASS], [0.35, 0.49, GLASS_DARK], [0.51, 0.65, GLASS_DARK], [0.69, 0.83, GLASS]]) pane(k, front, u0, u1, 0.5, h - 3, color);
  k.patch(front, 0.46, 0.54, 6, 7.5, GOLD);
  const { x, y } = front.at(0.5, h + rise * 0.86);
  k.poly(dot({ x, y }, 2), GOLD);
}

function lilyPool(k: BuildingKit, plan: Plan): void {
  const [x, y] = plan.at(1.5, 2.6);
  k.round(x, y, [[0, 0.26, CREAM], [3, 0.27, 0]], WHITE, 12);
  k.disc(x, y, 3, 0.215, POOL);
  for (const [dx, dy, r] of [[-0.1, 0.05, 0.045], [0.11, -0.04, 0.05], [0.04, 0.12, 0.04], [-0.05, -0.12, 0.035]]) k.disc(...plan.at(1.5 + dx, 2.6 + dy), 3, r, LEAF_2.light);
  for (const [dx, dy] of [[-0.1, 0.05], [0.11, -0.04]]) {
    const bloom = plan.point(1.5 + dx, 2.6 + dy, 4.2);
    k.poly(dot(bloom, 1.5), FLOWERS[2]);
    // Wider than the bloom: the kit lays no snow on anything as small as that.
    k.snowOnPlant(dot(bloom, 3), FLOWERS[2]);
  }
}

/** A stone vase with a small palm beside the way in. */
function urn(k: BuildingKit, plan: Plan, x: number, y: number): void {
  const c = fracToLocal(...plan.at(x, y), 0);
  const around = (half: readonly (readonly [number, number])[]) => [...half, ...[...half].reverse().map(([dx, z]) => [-dx, z] as const)].map(([dx, z]) => ({ x: c.x + dx, y: c.y - z }));
  const stone = around([[-3.4, 0], [-3.4, 2.5], [-1.6, 4], [-4, 7], [-4.4, 9.5]]);
  k.poly(stone, CREAM);
  // Its shaded side, and a line round it that is thinner than on a building.
  k.poly([...stone.slice(0, 5), { x: c.x - 1, y: c.y - 9.5 }, { x: c.x - 1, y: c.y }], inShade(CREAM, 0.8));
  k.line([...stone, stone[0]], inShade(CREAM, 0.55), 0.8);
  c.y -= 9;
  for (const [dx, dy] of [[-6, -3], [6, -3], [-3.5, -8], [3.5, -8], [0, -9]]) k.poly([{ x: c.x - 1.2, y: c.y }, { x: c.x + dx * 0.6 - 1, y: c.y + dy * 0.8 - 1.5 }, { x: c.x + dx, y: c.y + dy }, { x: c.x + 1.2, y: c.y }], dx > 0 ? LEAF.light : LEAF_2.shade);
}

/** Three rows of flowers in a frame of hedges. */
function parterre(k: BuildingKit, plan: Plan, x: number, colors: readonly number[]): Part[] {
  const [y, w, d] = [1.86, 0.9, 1.02];
  const thick = 0.08;
  const outer = x < 1 ? x : x + w - thick;
  const inner = x < 1 ? x + w - thick : x;
  const bed = rect(x + 0.15, y + 0.14, x + w - 0.15, y + d - 0.15);
  return [
    hedgePart(k, plan, rect(outer, y, outer + thick, y + d - thick)),
    hedgePart(k, plan, rect(inner, y + 0.3, inner + thick, y + d - thick)),
    hedgePart(k, plan, rect(x, y + d - thick, x + w, y + d)),
    {
      on: { ...bed, y0: 2.1 },
      draw: () => {
        k.flat(plan.rect(bed), 0, SOIL);
        const blooms = colors.flatMap((color, i) => Array.from({ length: 6 }, (_, j) => (
          { color, at: plan.point(bed.x0 + ((i + 0.5) / 3) * (bed.x1 - bed.x0), bed.y0 + ((j + 0.5) / 6) * (bed.y1 - bed.y0), 2.6) })));
        for (const { color, at } of blooms.sort((a, b) => a.at.y - b.at.y)) {
          k.poly(dot({ x: at.x, y: at.y + 1.6 }, 3.2, 2.2), LEAF.shade);
          k.poly(dot(at, 2.4, 2), color);
        }
        k.snowOnPlant(massingBoxFaces(plan.rect(rect(bed.x0 - 0.06, bed.y0 - 0.06, bed.x1 + 0.06, bed.y1 + 0.06)), 2, 0).top, SOIL);
      },
    },
  ];
}

/** Behind the dome: the brick house with the boiler, and at the left a glasshouse for seedlings and their beds. */
function gardenersYard(k: BuildingKit, plan: Plan): Part[] {
  const house = rect(1.1, 0.14, 1.9, 0.54);
  const glasshouse = rect(0.16, 0.16, 0.62, 0.86);
  return [
    {
      on: house,
      draw: () => {
        const walls = k.gable(plan.rect(house), 0, 14, 10, plan.axis('x'), BRICK, TILES);
        const back = plan.wall(walls, 'back');
        if (back) {
          k.patch(back, 0.4, 0.6, 0, 10.5, LANDMARK.door);
          for (const u of [0.1, 0.7]) k.pane(back, u, u + 0.2, 4.5, 10.5, CROWN_LIGHT, true);
        }
        for (const w of [plan.wall(walls, 'left'), plan.wall(walls, 'right')]) if (w) k.pane(w, 0.32, 0.68, 4.5, 11, CROWN_LIGHT, true);
        const [x, y] = plan.at(1.3, 0.36);
        k.round(x, y, [[14, 0.075, HOME_CHIMNEY[0]], [40, 0.06, CREAM], [43, 0.07, 0]], METAL_DARK, 6);
      },
    },
    {
      on: glasshouse,
      draw: () => {
        const r = plan.rect(glasshouse);
        const walls = k.gable(r, 0, 10, 9, plan.axis('y'), WHITE, mix(GLASS, GLASS_SKY, 0.3));
        for (const side of PLAN_SIDES) {
          const w = plan.wall(walls, side);
          if (!w) continue;
          const n = side === 'left' || side === 'right' ? 4 : 2;
          for (let i = 0; i < n; i++) pane(k, w, (i + 0.1) / n, (i + 0.9) / n, 2, 8.5, i % 2 ? GLASS_DARK : GLASS);
        }
        for (const t of [0.25, 0.5, 0.75]) {
          const y = glasshouse.y0 + (glasshouse.y1 - glasshouse.y0) * t;
          const [ridge, a, b] = [plan.point(0.39, y, 19), plan.point(0.12, y, 9), plan.point(0.66, y, 9)];
          // The slope that is seen is the lower one on the screen.
          k.line([ridge, a.y > b.y ? a : b], WHITE, 1);
        }
      },
    },
    ...[0.7, 0.86].map((x): Part => ({
      on: rect(x, 0.18, x + 0.1, 0.54),
      draw: () => {
        k.flat(plan.rect(rect(x, 0.18, x + 0.1, 0.8)), 0, SOIL);
        const at = [0.24, 0.37, 0.5, 0.63, 0.74].map((y) => plan.at(x + 0.05, y)).sort(([a, b], [c, d]) => a + b - c - d);
        for (const [a, b] of at) k.bush(a, b, 0, 2.2);
      },
    })),
  ];
}

/** At the back on the right. */
function pondGarden(k: BuildingKit, plan: Plan): Part[] {
  return [
    {
      on: rect(2.24, 0.24, 2.9, 0.54),
      draw: () => {
        const ends = [[2.51, 0.65], [2.63, 0.39]] as const;
        for (const [x, y] of ends) k.disc(...plan.at(x, y), 0, 0.27, CONCRETE);
        for (const [x, y] of ends) k.disc(...plan.at(x, y), 0, 0.235, POOL);
        // A bridge over the middle.
        const rail = (y: number, z: number) => Array.from({ length: 9 }, (_, i) => plan.point(2.26 + (0.62 * i) / 8, y, z + 7 * Math.sin((i * Math.PI) / 8)));
        const sides = [0.44, 0.6].sort((a, b) => rail(a, 0)[0].y - rail(b, 0)[0].y);
        k.poly([...rail(sides[0], 0), ...rail(sides[1], 0).reverse()], WOOD);
        for (const side of sides) k.line(rail(side, 4), RED, 1.8);
      },
    },
    { on: rect(2.1, 0.12, 2.24, 0.26), draw: () => maple(k, ...plan.at(2.18, 0.2), 9) },
    { on: rect(2.76, 0.86, 2.86, 0.96), draw: () => maple(k, ...plan.at(2.81, 0.9), 6) },
  ];
}

/** Red all year, so that this corner is known from the others. */
function maple(k: BuildingKit, x: number, y: number, r: number): void {
  const c = fracToLocal(x, y, r * 1.5);
  k.line([fracToLocal(x, y, 0), c], TRUNK, 1.8);
  k.poly(dot(c, r, r * 0.92, 10), inShade(LANDMARK.maple, 0.62));
  k.poly(dot({ x: c.x + r * 0.1, y: c.y - r * 0.18 }, r * 0.76, r * 0.7, 10), LANDMARK.maple);
  // Only on top, or it would be a white disc with a red line round it.
  k.snowOnPlant(dot({ x: c.x + r * 0.08, y: c.y - r * 0.45 }, r * 0.7, r * 0.42, 10), LANDMARK.maple);
}

// ---- Sky Tower: a slim shaft with a red and glass head, on a round glass hall. In front the entrance and the lift behind glass, at the
// right a café, behind it the ramp for deliveries and the stairs, at the left a fountain ----

const HALL = { radius: 0.92, top: 17 } as const;
const HEAD = { from: 306, top: 352 } as const;
/** It swings out at its foot and below the head. In small steps, or snow would lie on it as on a roof. */
const SHAFT: readonly Ring[] = [[HALL.top + 12, 0.43], [41, 0.38], [58, 0.34], [100, 0.285], [170, 0.24], [262, 0.21], [286, 0.22], [299, 0.29], [HEAD.from + 3, 0.43]];

function shaftRadius(z: number): number {
  const i = Math.max(1, SHAFT.findIndex(([high]) => high >= z));
  const [[z0, r0], [z1, r1]] = [SHAFT[i - 1], SHAFT[i]];
  return r0 + ((r1 - r0) * (z - z0)) / (z1 - z0);
}

function skyTower(k: BuildingKit, plan: Plan): void {
  k.flat(rect(0.03, 0.03, 2.97, 2.97), 0, PAVEMENT.joint);
  k.flat(rect(0.07, 0.07, 2.93, 2.93), 0, PAVEMENT.base);
  k.disc(MIDDLE, MIDDLE, 0, 1.3, PAVEMENT.joint);
  k.disc(MIDDLE, MIDDLE, 0, 1.25, PAVEMENT.base);
  for (let i = 0; i < 16; i++) k.line([onRound(MIDDLE, MIDDLE, 0.9, 0, i / 8), onRound(MIDDLE, MIDDLE, 1.25, 0, i / 8)], PAVEMENT.joint, 1);
  k.snowOnPlant(massingBoxFaces(rect(0.03, 0.03, 2.97, 2.97), 0, 0).top, PAVEMENT.base);
  // Swept round the hall.
  k.disc(MIDDLE, MIDDLE, 0, 1.08, PAVEMENT.base);
  shadow(k, MIDDLE, MIDDLE, HALL.radius, 12);

  paint(plan, [
    { on: rect(0.72, 0.72, 2.28, 2.28), draw: () => { hall(k, plan); shaft(k, plan); head(k, plan); } },
    { on: rect(1.14, 2.28, 1.86, 2.6), draw: () => entrance(k, plan) },
    { on: rect(1.2, 0.3, 1.8, 0.72), draw: () => delivery(k, plan) },
    ...cafe(k, plan),
    ...fountainGarden(k, plan),
    ...TREES.map(([x, y], i) => planter(k, plan, x, y, i < 4 ? 8 : 5.5, i % 2 ? LEAF_2 : LEAF)),
  ]);
}

const TREES = [[0.24, 2.76], [2.76, 2.76], [2.76, 0.24], [0.24, 0.24], [0.62, 2.76], [2.38, 2.76]] as const;

function planter(k: BuildingKit, plan: Plan, x: number, y: number, r: number, leaf: typeof LEAF | typeof LEAF_2): Part {
  return {
    on: rect(x - 0.12, y - 0.12, x + 0.12, y + 0.12),
    draw: () => {
      k.disc(...plan.at(x, y), 0, 0.15, WHITE);
      k.disc(...plan.at(x, y), 0.6, 0.12, LAWN);
      shadow(k, ...plan.at(x, y), 0.13, 3.5);
      roundTree(k, ...plan.at(x, y), r, leaf);
    },
  };
}

function hall(k: BuildingKit, plan: Plan): void {
  const { radius, top } = HALL;
  const [x, y] = [MIDDLE, MIDDLE];
  k.roundBody(x, y, [[0, radius, CREAM], [2.5, radius, WHITE], [top, radius, 0]], WHITE);
  panes(k, [x, y], [3, radius], [top - 3, radius], 16);
  k.round(x, y, [[top - 1, radius + 0.05, WHITE], [top + 2, radius + 0.05, 0]], WHITE, 14);
  k.round(x, y, [[top + 2, radius - 0.02, mix(GLASS, GLASS_SKY, 0.25)], [top + 14, 0.46, 0]], WHITE, 14);
  for (let i = 1; i < 14; i++) k.line([onRound(x, y, radius - 0.02, top + 2, i / 14), onRound(x, y, 0.46, top + 14, i / 14)], inShade(WHITE, shadeAt(i / 14)), 1);
  // Under a red awning one sees where the café is.
  const right = plan.angle('right');
  if (right !== null) stripes(k, right, 0.2, top - 1.5, radius + 0.03, 5, radius + 0.17);
}

/** A striped awning round a part of the hall. */
function stripes(k: BuildingKit, middle: number, half: number, z: number, radius: number, drop: number, out: number): void {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const [from, to] = [middle - half + (2 * half * i) / n, middle - half + (2 * half * (i + 1)) / n];
    k.poly([onRound(MIDDLE, MIDDLE, radius, z, from), onRound(MIDDLE, MIDDLE, radius, z, to), onRound(MIDDLE, MIDDLE, out, z - drop, to), onRound(MIDDLE, MIDDLE, out, z - drop, from)], inShade(i % 2 ? WHITE : RED, shadeAt((from + to) / 2)));
  }
}

function shaft(k: BuildingKit, plan: Plan): void {
  const [x, y] = [MIDDLE, MIDDLE];
  // For the scaffolding.
  k.masses.push({ rect: rect(x - 0.4, y - 0.4, x + 0.4, y + 0.4), top: HEAD.top });
  k.round(x, y, SHAFT.map(([z, radius]): RoundSection => [z, radius, WHITE]), WHITE, 12);
  const strip = (from: number, to: number, color: number) =>
    k.poly([...SHAFT.map(([z, radius]) => onRound(x, y, radius, z, from)), ...SHAFT.map(([z, radius]) => onRound(x, y, radius, z, to)).reverse()], color);
  // Between the light and the shade.
  strip(0.5, ROUND_SHADE_FROM, inShade(WHITE, 0.9));
  strip(0.86, 1, inShade(WHITE, 0.64));
  for (const angle of [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88]) k.line(SHAFT.map(([z, radius]) => onRound(x, y, radius, z, angle)), inShade(WHITE, shadeAt(angle) * 0.82), 1);
  // Floodlight, brightest at the foot and below the head.
  const [low, high, n] = [SHAFT[0][0], HEAD.from, 18];
  if (k.hasLamp(0)) for (let i = 0; i < n; i++) {
    const [z0, z1] = [low + ((high - low) * i) / n, low + ((high - low) * (i + 1)) / n];
    const dim = 1 - Math.abs((2 * i) / (n - 1) - 1);
    // Less in the shade, or the shaft would look flat.
    for (const [angles, alpha] of [[[0, 0.15, 0.3, 0.45, ROUND_SHADE_FROM], 0.84], [[ROUND_SHADE_FROM, 0.75, 0.88, 1], 0.58]] as const) {
      const edge = (z: number) => angles.map((angle) => onRound(x, y, shaftRadius(z), z, angle));
      k.shapes.push({ points: [...edge(z0), ...edge(z1).reverse()], color: LAMPLIGHT, alpha: alpha - 0.3 * dim, lamp: 0 });
    }
  }

  const on = (angle: number, z: number) => onRound(x, y, shaftRadius(z), z, angle);
  const front = plan.angle('front');
  if (front !== null) {
    // The lift goes up behind glass: by night a line of light from the street to the head.
    const half = 0.085;
    const frame = (z0: number, z1: number, wide: number) => [on(front - wide, z0), on(front + wide, z0), on(front + wide, z1), on(front - wide, z1)];
    for (let z = 32; z < 296; z += 12) k.poly(frame(z, z + 12, half * 1.4), inShade(CREAM, shadeAt(front) * 0.9));
    for (let z = 33; z < 296; z += 12) k.glassPoly(frame(z, z + 10, half), glassInShade((z / 12) % 2 < 1 ? GLASS : GLASS_DARK, shadeAt(front)), shadeAt(front), 1, k.hasLamp(0));
    k.poly(frame(196, 210, half * 1.25), inShade(RED, shadeAt(front)));
    k.glassPoly(frame(200, 206, half), inShade(CROWN_LIGHT, shadeAt(front)), shadeAt(front), 1, k.hasLamp(0));
  }
  const back = plan.angle('back');
  // The stairs wind up behind small windows.
  if (back !== null) for (let i = 0, z = 40; z < 292; i++, z += 15) {
    const angle = back + [-0.1, 0, 0.1, 0][i % 4];
    k.glassPoly([on(angle - 0.05, z), on(angle + 0.05, z), on(angle + 0.05, z + 7), on(angle - 0.05, z + 7)], glassInShade(GLASS_DARK, shadeAt(back)), shadeAt(back), 1, k.hasLamp(0) && i % 3 !== 1);
  }
}

function head(k: BuildingKit, plan: Plan): void {
  const [x, y] = [MIDDLE, MIDDLE];
  const { from, top } = HEAD;
  k.round(x, y, [[from, 0.42, CREAM], [from + 6, 0.62, RED], [from + 14, 0.68, WHITE], [top - 11, 0.8, RED], [top - 2, 0.83, RED], [top, 0.81, 0]], RED, 16);
  // The deck lies a little below its rim.
  const c = fracToLocal(x, y, top);
  k.poly(dot(c, 0.72 * CIRCLE_X, 0.72 * CIRCLE_Y, 32), inShade(RED, 0.7));
  k.topPoly(dot({ x: c.x, y: c.y + 1 }, 0.71 * CIRCLE_X, 0.72 * CIRCLE_Y - 1, 32), CREAM, 1);
  panes(k, [x, y], [from + 15.5, 0.685], [from + 23.5, 0.735], 14, 0.07);
  panes(k, [x, y], [from + 25, 0.745], [top - 12.5, 0.795], 14, 0.07);
  // Ribs that carry it.
  for (let i = 0; i < 9; i++) k.line([onRound(x, y, shaftRadius(294), 294, (i + 0.5) / 9), onRound(x, y, 0.42, from, (i + 0.5) / 9), onRound(x, y, 0.6, from + 5.5, (i + 0.5) / 9)], inShade(WHITE, shadeAt((i + 0.5) / 9) * 0.8), 1.4);

  // On the deck: dishes at the back, the engine of the lift in front.
  const dish = () => {
    const c = plan.point(1.5, 1.02, top + 5);
    k.line([plan.point(1.5, 1.02, top), c], METAL, 1.6);
    k.poly(dot(c, 4.2, 3.6, 12), inShade(METAL, 0.8));
    k.poly(dot({ x: c.x + 0.8, y: c.y - 0.5 }, 3.2, 2.7, 12), WHITE);
  };
  paint(plan, [
    { on: rect(1.3, 0.94, 1.7, 1.1), draw: dish },
    { on: rect(1.2, 1.2, 1.8, 1.8), draw: () => mast(k, x, y, top) },
    { on: rect(1.34, 1.86, 1.66, 2.06), draw: () => { k.prop(plan.rect(rect(1.34, 1.86, 1.66, 2.06)), top, 6, CREAM, RED); } },
  ]);
}

function mast(k: BuildingKit, x: number, y: number, top: number): void {
  k.round(x, y, [[top, 0.34, WHITE], [top + 10, 0.32, RED], [top + 12, 0.33, 0]], CREAM, 10);
  panes(k, [x, y], [top + 2.5, 0.34], [top + 8.5, 0.325], 8, 0.12);
  k.round(x, y, [[top + 12, 0.14, WHITE], [top + 28, 0.095, RED], [top + 36, 0.08, WHITE], [top + 46, 0.06, RED], [top + 54, 0.045, WHITE], [top + 64, 0.025, 0]], WHITE, 6);
  k.shining(() => k.round(x, y, [[top + 62, 0.04, RED], [top + 64, 0.085, RED], [top + 69, 0.085, RED], [top + 72, 0.04, 0]], RED, 8));
}

function entrance(k: BuildingKit, plan: Plan): void {
  const r = plan.rect(rect(1.18, 2.28, 1.82, 2.52));
  const walls = k.box(r, 0, 13, WHITE, CREAM);
  const front = plan.wall(walls, 'front');
  if (front) {
    k.patch(front, 0.08, 0.92, 0, 10.5, CREAM);
    for (const [u0, u1] of [[0.12, 0.3], [0.33, 0.49], [0.51, 0.67], [0.7, 0.88]]) k.pane(front, u0, u1, 0.5, 9.5, CROWN_LIGHT, true);
  }
  for (const side of ['left', 'right'] as const) {
    const w = plan.wall(walls, side);
    if (w) pane(k, w, 0.2, 0.8, 1, 9.5, GLASS_DARK);
  }
  // A roof that reaches out over the steps.
  k.prop(plan.rect(rect(1.12, 2.28, 1.88, 2.6)), 13, 3, RED, RED);
}

function delivery(k: BuildingKit, plan: Plan): void {
  const back = plan.wall(k.box(plan.rect(rect(1.2, 0.42, 1.8, 0.72)), 0, 13, CREAM, CONCRETE), 'back');
  if (!back) return;
  for (const u of [0.08, 0.55]) {
    k.patch(back, u, u + 0.37, 0, 10, SHUTTER.door);
    for (const z of [2.5, 5, 7.5]) k.patch(back, u, u + 0.37, z, z + 0.8, SHUTTER.slat);
  }
}

/** Tables under umbrellas on a wooden deck. */
function cafe(k: BuildingKit, plan: Plan): Part[] {
  k.flat(plan.rect(rect(2.42, 0.85, 2.92, 2.15)), 0, WOOD);
  for (let y = 1; y < 2.1; y += 0.16) k.line([plan.point(2.42, y, 0), plan.point(2.92, y, 0)], WOOD_DARK, 0.8);
  return [[2.72, 1.08, RED], [2.68, 1.5, GOLD], [2.72, 1.92, RED]].map(([x, y, color]) => ({
    on: rect(x - 0.1, y - 0.1, x + 0.1, y + 0.1),
    draw: () => {
      const at = plan.at(x, y);
      k.disc(...at, 3.5, 0.07, CREAM);
      k.line([fracToLocal(...at, 0), fracToLocal(...at, 11)], WOOD_DARK, 1.4);
      const rim = (part: number) => onRound(...at, 0.17, 8.5, part / 6);
      for (let i = 0; i < 6; i++) k.poly([fracToLocal(...at, 14), rim(i), rim(i + 1)], inShade(i % 2 ? WHITE : color, shadeAt((i + 0.5) / 6)));
      k.line([fracToLocal(...at, 14), ...[6, 5, 4, 3, 2, 1, 0].map(rim), fracToLocal(...at, 14)], inShade(color, 0.55), 0.8);
    },
  }));
}

function fountainGarden(k: BuildingKit, plan: Plan): Part[] {
  k.flat(plan.rect(rect(0.1, 0.85, 0.52, 2.15)), 0, LAWN);
  return [
    {
      on: rect(0.1, 1.28, 0.5, 1.72),
      draw: () => {
        const at = plan.at(0.31, 1.5);
        k.round(...at, [[0, 0.19, CREAM], [3, 0.2, 0]], WHITE, 10);
        k.disc(...at, 3, 0.155, POOL);
        k.round(...at, [[3, 0.03, CREAM], [8, 0.03, 0]], CREAM, 5);
        k.disc(...at, 8, 0.075, WHITE);
        k.disc(...at, 8.8, 0.05, POOL);
      },
    },
    hedgePart(k, plan, rect(0.12, 0.88, 0.2, 1.22), 4),
    hedgePart(k, plan, rect(0.12, 1.78, 0.2, 2.12), 4),
    treePart(k, plan, 0.38, 1.02, 5.5, LEAF_2),
    treePart(k, plan, 0.38, 1.96, 5.5),
  ];
}

export function drawLandmark(type: LandmarkType, { front, dark }: LandmarkLook = { front: 'SW', dark: false }): BuildingKit {
  const k = new BuildingKit(dark ? 'unpowered' : 'normal', 0);
  (type === 'sky_tower' ? skyTower : botanicalGarden)(k, new Plan(front));
  return k;
}
