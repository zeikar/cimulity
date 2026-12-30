/** What deer, sheep and mountain goats look like: round flat shapes in the clear colours, shades and outline of the trees they stand beside. In px at zoom 1. */

import type { ScreenCoord } from '../../types/coordinates';
import { DARK_INK, SHADOW_COLOR } from '../visuals/style/tone';
import { QuadWriter, drawLimb, type Stamp } from './quadWriter';

const COAT = 0xc98552, FAWN_COAT = 0xdb9c64, BELLY = 0xf3dcb8, HOOF = 0x5b4038, ANTLER = 0xb08a62;
const WOOL = 0xfdf7ea, FLEECE_SHADE = 0xdcd3cf, FACE = 0x5f4d55;
const GREY_COAT = 0xf1eeec, GREY_SHADE = 0xc4bfc4, BROWN_COAT = 0x9c6b4c, HORN = 0x75615c;
/** Those of a goat that would be bright blue in the light of the ground at night. */
export const PALE_GOAT: readonly number[] = [GREY_COAT, GREY_SHADE];
export const HERD_SWATCHES: readonly number[] = [COAT, FAWN_COAT, BELLY, HOOF, ANTLER, WOOL, FLEECE_SHADE, FACE, ...PALE_GOAT, BROWN_COAT, HORN, DARK_INK, SHADOW_COLOR];

export type Animal = 'stag' | 'doe' | 'fawn' | 'sheep' | 'lamb' | 'billy' | 'nanny' | 'kid';
/** Of a full-grown one. */
const SIZE: Record<Animal, number> = { stag: 0.98, doe: 0.9, fawn: 0.64, sheep: 1, lamb: 0.66, billy: 1.08, nanny: 0.96, kid: 0.7 };
/** Tiles from one step of a foot to its next. */
export const HERD_STRIDE = 0.26;

/** `down`: how far the head is on its way to the grass, 0..1. `phase`: strides walked, or null for one who stands. */
export interface Pose { down: number; phase: number | null }

/** Ahead of the middle and above the ground. */
type Spot = readonly [along: number, z: number];

const LINE = { width: 0.55, alpha: 0.62 };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = ([ax, az]: Spot, [bx, bz]: Spot, t: number): Spot => [mix(ax, bx, t), mix(az, bz, t)];

/** Everything of one animal, in the order in which it is drawn. Lines first: they go round all of it, not round each part. */
class Figure {
  private readonly parts: { from: Spot; r0: number; to: Spot; r1: number; color: number; shade: number; layer: number; lined: boolean }[] = [];
  private layer = 0;

  /** A round limb. */
  add(from: Spot, r0: number, to: Spot, r1: number, color: number, shade = 1, lined = true): this {
    this.parts.push({ from, r0, to, r1, color, shade, layer: this.layer, lined });
    return this;
  }

  /** What follows has a line of its own over all before it. */
  next(): this {
    this.layer++;
    return this;
  }

  /** `k`: px for each px of the figure. */
  draw(out: QuadWriter, place: (spot: Spot) => ScreenCoord, k: number, opacity: number): void {
    for (let layer = 0; layer <= this.layer; layer++) {
      const own = this.parts.filter((part) => part.layer === layer);
      for (const { from, r0, to, r1, lined } of own) if (lined) drawLimb(out, place(from), r0 * k + LINE.width, place(to), r1 * k + LINE.width, DARK_INK, 1, LINE.alpha * opacity);
      for (const { from, r0, to, r1, color, shade } of own) drawLimb(out, place(from), r0 * k, place(to), r1 * k, color, shade, opacity);
    }
  }
}

/** On the ground for one half of the stride, moving back under the body, and then forwards through the air. */
function foot(phase: number | null, reach: number): Spot {
  if (phase === null) return [0, 0];
  const t = phase - Math.floor(phase);
  return t < 0.5 ? [reach * (1 - 4 * t), 0] : [reach * (4 * t - 3), Math.sin((t - 0.5) * 2 * Math.PI) * 1.1];
}

function legs(figure: Figure, phase: number | null, reach: number, hips: readonly (readonly [spot: Spot, beat: number])[], r: number, color: number, shade: number, end: number): void {
  for (const [[x, z], beat] of hips) {
    const [fx, fz] = foot(phase === null ? null : phase + beat, reach);
    const [hip, hoof]: Spot[] = [[x, z], [x + fx, fz + r]];
    figure.add(hip, r * 1.5, hoof, r, color, shade).add(between(hoof, hip, 0.12), r * 1.05, hoof, r * 1.05, end, 1, false);
  }
}

function deer(animal: 'stag' | 'doe' | 'fawn', { down, phase }: Pose, reach: number): Figure {
  const figure = new Figure();
  const young = animal === 'fawn';
  const coat = young ? FAWN_COAT : COAT;
  legs(figure, phase, reach, [[[-3.7, 9], 0.5], [[4.1, 9], 0]], 0.6, coat, 0.75, HOOF);
  figure.next();
  legs(figure, phase, reach, [[[-4.9, 9], 0], [[3, 9], 0.5]], 0.66, coat, 0.96, HOOF);
  const nape = between([7.2, 18.2], [10, 6], down), nose = between([11, 16.9], [11.4, 1.8], down);
  // Tail, body and neck. The underside is pale.
  figure.add([-6.8, 12.6], 0.9, [-7.8, 10.8], 0.75, BELLY)
    .add([-4, 11.2], 2.85, [0, 11], 2.4, coat).add([0, 11], 2.4, [3.4, 11.3], 2.75, coat).add([4, 11.9], 2.3, nape, 1.35, coat);
  figure.add([-2.6, 9.2], 0.62, [3, 9.2], 0.62, BELLY, 1, false).add([-6.3, 11.8], 0.75, [-6, 10], 0.7, BELLY, 1, false);
  if (young) for (const [x, z] of [[-4.6, 12.7], [-2.4, 12.7], [-0.2, 12.1], [2, 12.9], [-3.4, 11.1], [1, 10.9]] as const) figure.add([x, z], 0.55, [x, z], 0.55, WOOL, 1, false);
  figure.next();
  // Along the head and across it, whatever way it is held.
  const long = Math.hypot(nose[0] - nape[0], nose[1] - nape[1]), [ax, az] = [(nose[0] - nape[0]) / long, (nose[1] - nape[1]) / long];
  const on = (along: number, up: number): Spot => [nape[0] + ax * along - az * up, nape[1] + az * along + ax * up];
  if (animal === 'stag') for (const [lean, shade] of [[1.7, 0.85], [0, 1]] as const) {
    const [root, bend, tip] = [on(-0.4 + lean * 0.4, 1.2), on(-3.2 + lean, 4.6), on(-1.6 + lean, 9)];
    figure.add(root, 0.6, bend, 0.55, ANTLER, shade).add(bend, 0.55, tip, 0.4, ANTLER, shade)
      .add(between(root, bend, 0.4), 0.5, on(1 + lean, 4.8), 0.4, ANTLER, shade).add(bend, 0.5, on(-5.4 + lean, 7.2), 0.4, ANTLER, shade);
  }
  figure.add(on(-0.7, 0.7), 1, on(-3.6, 1.5), 0.5, coat, 0.86);
  figure.add(on(0.1, 0), young ? 2.1 : 1.75, on(3.1, -0.5), 1, coat).add(on(2.3, -1), 0.6, on(3.3, -0.95), 0.55, BELLY, 1, false);
  figure.add(on(3.9, -0.1), 0.5, on(3.9, -0.1), 0.5, HOOF, 0.7, false).add(on(0.9, 0.4), 0.5, on(0.9, 0.4), 0.5, DARK_INK, 0.6, false);
  return figure;
}

/** Curls round the back of a sheep, from its tail to its neck and below. */
const CURLS = [[-4.9, 6.2, 2.1], [-3.8, 8.6, 2], [-1.4, 9.9, 2.1], [1.4, 9.8, 2.1], [3.7, 8.4, 2], [4.2, 6, 2], [2.4, 4.4, 1.7], [-0.2, 4.1, 1.8], [-3, 4.4, 1.8]] as const;

function sheep(isLamb: boolean, { down, phase }: Pose, reach: number): Figure {
  const figure = new Figure();
  legs(figure, phase, reach, [[[-2.4, 4], 0.5], [[3.2, 4], 0]], 0.75, FACE, 0.75, FACE);
  figure.next();
  legs(figure, phase, reach, [[[-3.6, 4], 0], [[2, 4], 0.5]], 0.8, FACE, 1, FACE);
  for (const [x, z, r] of CURLS) figure.add([x, z], r, [x, z], r, z < 5 ? FLEECE_SHADE : WOOL);
  figure.add([-2.6, 7.2], 2.9, [2.4, 7.2], 2.9, WOOL, 1, false).add([-2.8, 5], 1.2, [2.6, 5], 1.2, FLEECE_SHADE, 1, false);
  for (const [x, z] of [[-2.7, 7.6], [0.4, 8.3], [2.2, 6.5]] as const) figure.add([x - 0.8, z], 0.32, [x + 0.7, z + 0.5], 0.32, FLEECE_SHADE, 1, false);
  figure.next();
  const [nape, nose] = [between([5.4, 9.2], [6, 5.4], down), between([8.6, 7.4], [7.8, 1.9], down)];
  figure.add([nape[0] - 0.5, nape[1] + 0.3], 0.8, [nape[0] - 2.4, nape[1] - 0.6], 0.6, FACE, 0.85);
  figure.add(nape, isLamb ? 1.95 : 1.75, nose, 1.15, FACE);
  figure.add([nape[0] - 0.5, nape[1] + 1.2], 1.25, [nape[0] + 0.3, nape[1] + 1.3], 1.05, WOOL);
  const eye = between(nape, nose, 0.32);
  figure.add([eye[0] + 0.1, eye[1] + 0.3], 0.52, [eye[0] + 0.1, eye[1] + 0.3], 0.52, WOOL, 1, false).add([eye[0] + 0.25, eye[1] + 0.25], 0.28, [eye[0] + 0.25, eye[1] + 0.25], 0.28, DARK_INK, 0.6, false);
  return figure;
}

/** Of the horns from their root on, along the head and across it: a billy's reach far back over its neck. */
const HORNS = { billy: [[0.3, 1.1], [-2, 4.2], [-5, 5.2], [-7.8, 3.4]], nanny: [[0.3, 1.1], [-1.2, 3.5], [-3.6, 4.4]] } as const;

/** A billy is grey-white, a nanny brown, and their kid is brown with a pale face and belly. */
function goat(animal: 'billy' | 'nanny' | 'kid', { down, phase }: Pose, reach: number): Figure {
  const figure = new Figure();
  const [coat, under, socks] = animal === 'billy' ? [GREY_COAT, GREY_SHADE, GREY_SHADE] : [BROWN_COAT, GREY_COAT, BROWN_COAT];
  legs(figure, phase, reach, [[[-2.9, 6.6], 0.5], [[3.5, 6.6], 0]], 0.75, socks, 0.75, HOOF);
  figure.next();
  legs(figure, phase, reach, [[[-4.1, 6.6], 0], [[2.4, 6.6], 0.5]], 0.82, socks, 1, HOOF);
  const nape = between([6, 14], [8, 5.6], down), nose = between([9.9, 11.9], [9.4, 1.8], down);
  // A short tail that stands up, a deep body and a strong neck.
  figure.add([-6, 10.4], 0.9, [-7.4, 12], 0.6, coat)
    .add([-3.7, 9], 2.9, [0, 9], 2.8, coat).add([0, 9], 2.8, [3.2, 9.4], 3.1, coat).add([3.7, 10], 2.7, nape, 1.6, coat);
  figure.add([-3.2, 6.7], 0.8, [3.2, 6.9], 0.9, under, 1, false);
  // The long hair of the old one hangs down from its chest and flanks.
  if (animal === 'billy') for (const [x, z] of [[-3.6, 6.4], [-1.4, 6.1], [0.8, 6.1], [4, 6.8], [5.2, 8.4]] as const) figure.add([x, z], 0.9, [x - 0.5, z - 1.5], 0.45, GREY_SHADE);
  figure.next();
  const long = Math.hypot(nose[0] - nape[0], nose[1] - nape[1]), [ax, az] = [(nose[0] - nape[0]) / long, (nose[1] - nape[1]) / long];
  const on = ([along, up]: Spot): Spot => [nape[0] + ax * along - az * up, nape[1] + az * along + ax * up];
  if (animal !== 'kid') {
    const horn = HORNS[animal], thick = animal === 'billy' ? 1.05 : 0.7;
    for (let i = 1; i < horn.length; i++) figure.add(on(horn[i - 1]), thick * (1 - (i - 1) * 0.22), on(horn[i]), thick * (1 - i * 0.22), HORN);
    // The beard hangs straight down, whatever way the head is held.
    const chin = on([3, -0.9]), length = animal === 'billy' ? 3.9 : 2.6;
    figure.add(chin, 0.95, [chin[0] - 0.5, Math.max(0.5, chin[1] - length)], 0.35, animal === 'billy' ? GREY_SHADE : GREY_COAT);
  }
  figure.add(on([-0.6, 0.4]), 0.8, on([-3, -0.5]), 0.5, coat, 0.86);
  figure.add(nape, animal === 'kid' ? 2.1 : 1.8, nose, 1.05, coat).add(between(nape, nose, 0.7), 0.95, nose, 0.8, animal === 'billy' ? GREY_SHADE : GREY_COAT, 1, false);
  figure.add(nose, 0.45, nose, 0.45, HOOF, 0.7, false).add(on([1.1, 0.5]), 0.5, on([1.1, 0.5]), 0.5, DARK_INK, 0.6, false);
  return figure;
}

const figureOf = (animal: Animal, pose: Pose, reach: number): Figure => {
  if (animal === 'sheep' || animal === 'lamb') return sheep(animal === 'lamb', pose, reach);
  if (animal === 'billy' || animal === 'nanny' || animal === 'kid') return goat(animal, pose, reach);
  return deer(animal, pose, reach);
};

/** Those that stand still, as nearly all do at any moment: an animal has 80 quads. Up to 1.5 MB. */
const stamps = new Map<string, Stamp>();
const MOST_STAMPS = 300;
/** The colours that the stamps are for. */
let stampedIn: readonly number[] | null = null;

/** `ground`: where it stands on the screen. `dir`: the way it goes in the tiles of the picture. */
export function drawAnimal(out: QuadWriter, ground: ScreenCoord, dir: ScreenCoord, pose: Pose, animal: Animal, opacity: number): void {
  if (pose.phase !== null || (pose.down !== 0 && pose.down !== 1)) return drawFigure(out, ground, dir, pose, animal, opacity);
  if (stampedIn !== out.colors || stamps.size === MOST_STAMPS) stamps.clear();
  stampedIn = out.colors;
  const key = [animal, dir.x, dir.y, pose.down].join();
  let stamp = stamps.get(key);
  if (stamp === undefined) {
    const figure = new QuadWriter(out.colors);
    drawFigure(figure, { x: 0, y: 0 }, dir, pose, animal, 1);
    stamps.set(key, (stamp = figure.stamp()));
  }
  out.append(stamp, ground.x, ground.y, opacity);
}

function drawFigure(out: QuadWriter, ground: ScreenCoord, dir: ScreenCoord, pose: Pose, animal: Animal, opacity: number): void {
  const k = SIZE[animal];
  const [across, down] = [(dir.x - dir.y) * 32, (dir.x + dir.y) * 16];
  const s = across < 0 ? -1 : 1;
  // It is seen from its side whatever way it goes, but its feet lie along that way.
  const slope = Math.max(-0.3, Math.min(0.3, down / Math.max(1, Math.abs(across))));
  const place = ([along, z]: Spot): ScreenCoord => ({ x: ground.x + s * k * along, y: ground.y + k * (along * slope - z) });
  const flat = animal === 'sheep' || animal === 'lamb' ? 3.4 : 4.2;
  // To the left, as those of the trees.
  const [tail, chest] = [-flat, flat].map((along) => { const { x, y } = place([along, 0]); return { x: x - 1.6, y: y + 0.4 }; });
  drawLimb(out, tail, 2.1 * k, chest, 2.1 * k, SHADOW_COLOR, 1, 0.3 * opacity);
  const reach = (HERD_STRIDE * Math.abs(across)) / 4 / k;
  figureOf(animal, pose, reach).draw(out, place, k, opacity);
}
