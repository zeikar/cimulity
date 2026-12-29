/** What a person looks like: a few flat shapes in the clear colours, shades and outline of the cars. In px at zoom 1, a little larger than true, as the cars are. */

import { createRng } from '../../core/prng';
import type { ScreenCoord } from '../../types/coordinates';
import { DARK_INK, SHADOW_COLOR } from '../visuals/style/tone';
import { QuadWriter, type Stamp } from './quadWriter';

/** Tiles from one step of a foot to its next. On the ground it moves back as fast as the body goes on, so it does not slide. */
export const STRIDE = 0.22;

export const SKINS = [0xfde0c6, 0xf6c79e, 0xe0a578, 0xbd7f55, 0x9c6446, 0x7a5040];
/** Grey first. */
export const HAIRS = [0xc4c0c6, 0x443b49, 0x6b4838, 0x9a6040, 0xe9bd62, 0xc8653a];
const TOPS = [0xe8604c, 0x5d93d4, 0xf6bf4a, 0x4fb0a8, 0xfcf8f1, 0xf08aa0, 0x9a7cc8, 0xf0904a];
/** Trousers and skirts. */
const LEGWEAR = [0x5f7fbc, 0x6b6580, 0xd9bb8c, 0x9a6d54, 0x4f9ba0];
const TIGHTS = LEGWEAR[1];
const SHOE = 0x5a4c54;
const WHITE = 0xfcf8f1;
const BAGS = [WHITE, 0xe8604c, 0xc4935e];
const DOGS = [0xc98f56, 0xf4ead8, 0x6b5145];

export const WALKER_SWATCHES: readonly number[] = [...SKINS, ...HAIRS, ...TOPS, ...LEGWEAR, SHOE, ...BAGS, ...DOGS, DARK_INK, SHADOW_COLOR];

/** The colours are places in the lists above, each drawn for itself. */
export interface Look {
  child: boolean;
  top: number;
  legs: number;
  skin: number;
  hair: number;
  longHair: boolean;
  skirt: boolean;
  /** Colour of hat and scarf in the cold, and of the umbrella. */
  wool: number;
  bag: number | null;
  umbrella: boolean;
}

const random = createRng(49);
const one = (list: readonly unknown[]) => Math.floor(random() * list.length);
const looks = (count: number, child: boolean): Look[] => Array.from({ length: count }, (_, i) => ({
  child,
  skin: i % SKINS.length,
  // No grey children.
  hair: child ? 1 + one(HAIRS.slice(1)) : one(HAIRS),
  top: one(TOPS), legs: one(LEGWEAR), wool: one(TOPS),
  longHair: random() < 0.5, skirt: random() < 0.3,
  bag: !child && random() < 0.25 ? one(BAGS) : null, umbrella: !child && random() < 0.18,
}));
/** So few that all their steps can be kept, and so many that nobody meets a twin. */
export const GROWN_UPS: readonly Look[] = looks(36, false);
export const CHILDREN: readonly Look[] = looks(12, true);

/** `onIce`: on skates, in a short jacket with hat and scarf. */
export type Wear = 'light' | 'usual' | 'warm' | 'onIce';

const LINE = { alpha: 0.55, width: 0.45 };
/** Of the side to the left on the screen, as on walls. */
const SHADE = 0.8;

/** Heights from the bottom to the top, and how far the shape goes there to the left and right. */
type Outline = readonly (readonly [height: number, left: number, right: number])[];

function shape(out: QuadWriter, outline: Outline, color: number, shade = 1, opacity = 1): void {
  for (let i = 1; i < outline.length; i++) {
    const [[z0, l0, r0], [z1, l1, r1]] = [outline[i - 1], outline[i]];
    out.quad([{ x: l0, y: -z0 }, { x: r0, y: -z0 }, { x: r1, y: -z1 }, { x: l1, y: -z1 }], color, shade, opacity);
  }
}

function line(out: QuadWriter, outline: Outline): void {
  const w = LINE.width;
  const last = outline.length - 1;
  shape(out, outline.map(([z, l, r], i) => [i === 0 ? z - w : i === last ? z + w : z, l - w, r + w] as const), DARK_INK, 1, LINE.alpha);
}

const at = (c: number, outline: readonly (readonly [height: number, half: number])[]): Outline => outline.map(([z, half]) => [z, c - half, c + half]);

/** All above the legs. `right`: they look to the right of the screen; `near`: towards the viewer. */
function drawBody(out: QuadWriter, look: Look, wear: Wear, right: boolean, near: boolean): void {
  const s = right ? 1 : -1;
  const isLong = wear === 'warm';
  const warm = isLong || wear === 'onIce';
  const underUmbrella = warm && look.umbrella;
  if (underUmbrella) shape(out, at(s * 1.9, [[5, 0.32], [14, 0.32]]), DARK_INK);
  const hem = isLong ? 2.7 : look.skirt ? 2.5 : 3.7;
  const wide = isLong || look.skirt ? 2.4 : 1.9;
  const body: Outline = at(0, [[hem, wide], [6.6, 1.95], [8, 1.3]]);
  line(out, body);
  shape(out, body.map(([z, l]) => [z, l, 0.1]), TOPS[look.top], SHADE);
  shape(out, body.map(([z, , r]) => [z, 0.1, r]), TOPS[look.top]);
  if (look.skirt && !isLong) shape(out, at(0, [[hem, wide], [4.8, 1.9]]), LEGWEAR[look.legs]);

  const c = s * 0.25;
  const hair = HAIRS[look.hair];
  const [chin, crown] = [[8, 1], [11.7, 1.15]] as const;
  const head = at(c, [chin, [9, 1.9], [10.6, 1.95], crown]);
  line(out, head);
  shape(out, head, SKINS[look.skin]);
  if (near) {
    shape(out, at(c, [[10.4, 1.95], [10.6, 1.95], crown]), hair);
    // The back of the head.
    const [l, r] = right ? [c - 1.95, c - 0.9] : [c + 0.9, c + 1.95];
    shape(out, [[look.longHair ? 7.6 : 9.2, l, r], [10.5, l, r]], hair, 0.92);
    for (const eye of [0.3, 1.3]) shape(out, at(c + s * eye, [[9.2, 0.2], [9.9, 0.2]]), DARK_INK);
  } else shape(out, look.longHair ? at(c, [[7, 1], [7.6, 1.6], [9, 1.9], [10.6, 1.95], crown]) : at(c, [[8.7, 1.6], [9, 1.9], [10.6, 1.95], crown]), hair, 0.92);

  if (warm) {
    const wool = TOPS[look.wool];
    const hat = at(c, [[10.2, 2.15], [11.3, 2], [12.4, 1]]);
    line(out, hat);
    shape(out, hat, wool);
    shape(out, at(c, [[10.2, 2.2], [10.8, 2.15]]), WHITE);
    shape(out, at(c, [[12.2, 0.65], [13.2, 0.65]]), WHITE);
    shape(out, at(0, [[7.3, 1.5], [8.2, 1.3]]), wool, 0.9);
  }
  if (underUmbrella) {
    const x = s * 1.1;
    const canopy = at(x, [[12.2, 5.2], [14.1, 4.1], [15.4, 1.6]]);
    line(out, canopy);
    shape(out, canopy, TOPS[look.wool]);
    shape(out, canopy.map(([z, l]) => [z, l, x + l * 0.3]), TOPS[look.wool], SHADE);
  }
}

/** On the ground for one half of the stride, moving back under the body, and then forwards through the air. */
function foot(phase: number): { along: number; up: number } {
  const t = phase - Math.floor(phase);
  return t < 0.5 ? { along: 1 - 4 * t, up: 0 } : { along: 4 * t - 3, up: Math.sin((t - 0.5) * 2 * Math.PI) * 0.9 };
}
const STANDING = { along: 0, up: 0 };
/** On the ice each foot glides under the body for one half of the stride, and pushes off far to the back in the other. */
function skate(phase: number): { along: number; up: number } {
  const t = phase - Math.floor(phase);
  const push = t < 0.5 ? 0 : Math.sin((t - 0.5) * 2 * Math.PI);
  return { along: 0.5 - 2.8 * push, up: 0.5 * push };
}
/** Of a skater to the front, in px for each px of height. */
const LEAN = 0.16;
const BLADE = HAIRS[0];

/** A quad from one short level line to another. */
function limb(out: QuadWriter, x0: number, y0: number, half0: number, x1: number, y1: number, half1: number, color: number, shade: number, opacity: number): void {
  out.quad([{ x: x0 - half0, y: y0 }, { x: x0 + half0, y: y0 }, { x: x1 + half1, y: y1 }, { x: x1 - half1, y: y1 }], color, shade, opacity);
}

/** For a way in the tiles of the picture: to the right of the screen, towards the viewer. On a diagonal street one of the two is 0 but for rounding, which must not turn anybody round. */
export const facing = ({ x, y }: ScreenCoord) => ({ right: x - y > 1e-3, near: x + y > 1e-3 });

/** To the left, as that of a building (`SUN_DIR_WORLD`). */
function shadow(out: QuadWriter, { x, y }: ScreenCoord, k: number, opacity: number): void {
  out.quad([{ x: x + 1.6 * k, y: y - 0.6 }, { x: x - 2.8 * k, y: y - 0.5 }, { x: x - 3.6 * k, y: y + 0.7 }, { x: x + k, y: y + 0.9 }], SHADOW_COLOR, 1, 0.3 * opacity);
}

/** Whole, round their place on the ground. `s`, `t`: 1 or -1, for the way along the axes of the screen; `phase`: as for drawWalker. */
function drawFigure(out: QuadWriter, look: Look, wear: Wear, s: number, t: number, phase: number | null): void {
  const onIce = wear === 'onIce';
  const k = look.child ? 0.85 : 1.2;
  const [right, near] = [s > 0, t > 0];
  shadow(out, { x: 0, y: 0 }, k, 1);

  const reach = STRIDE * 32 / 4;
  const feet = phase === null ? [STANDING, STANDING] : [0, 0.5].map((half) => (onIce ? skate : foot)(phase + half));
  const bob = phase === null || onIce ? 0 : 0.35 * Math.abs(Math.cos(phase * 2 * Math.PI));
  const skin = SKINS[look.skin];
  const legs = !look.skirt || wear === 'warm' ? LEGWEAR[look.legs] : onIce ? TIGHTS : skin;
  // The leg farther from the viewer first.
  const order = right === near ? [0, 1] : [1, 0];
  for (const lined of [true, false]) for (const i of order) {
    const x = (i === 0 ? -0.75 : 0.75) * k;
    const [fx, fy] = [x + feet[i].along * reach * s, feet[i].along * reach * t / 2 - feet[i].up * k];
    if (lined) limb(out, fx, fy + LINE.width, 1.2 * k, x, -4.3 * k, 1.2 * k, DARK_INK, 1, LINE.alpha);
    else {
      limb(out, fx, fy, 0.65 * k, x, -4.3 * k, 0.75 * k, legs, i === 0 ? SHADE : 1, 1);
      if (onIce) limb(out, fx + 0.25 * s * k, fy + 0.7, 1.3 * k, fx + 0.25 * s * k, fy, 1.3 * k, BLADE, 1, 1);
      limb(out, fx + 0.25 * s * k, fy + 0.1, 0.85 * k, fx, fy - 0.9 * k, 0.65 * k, SHOE, 1, 1);
    }
  }

  const body = new QuadWriter(out.colors);
  drawBody(body, look, wear, right, near);
  const { positions, uvs } = body.stamp();
  const lean = onIce ? LEAN * s : 0;
  // Over the hips.
  out.append({ positions: positions.map((p, i) => (i % 2 === 0 ? p - lean * (positions[i + 1] + 4) : p) * k), uvs }, 0, -bob * k, 1);

  // The arm that one sees swings against the leg of its side.
  const [shoulder, y] = [(-1.2 * s + lean * 3) * k, -bob * k];
  const hand = shoulder + feet[1].along * 1.2 * s * k;
  limb(out, hand, y - 4.1 * k, 0.8 * k, shoulder, y - 7.2 * k, 0.8 * k, DARK_INK, 1, 0.3);
  limb(out, hand, y - 4.6 * k, 0.45 * k, shoulder, y - 7.1 * k, 0.55 * k, wear === 'light' ? skin : TOPS[look.top], 0.88, 1);
  limb(out, hand, y - 4.2 * k, 0.45 * k, hand, y - 5 * k, 0.45 * k, skin, 1, 1);
  if (look.bag !== null) {
    limb(out, hand, y - 1.2, 1.7, hand, y - 4.4, 1.5, DARK_INK, 1, LINE.alpha);
    limb(out, hand, y - 1.7, 1.2, hand, y - 3.9, 1, BAGS[look.bag], 1, 1);
  }
}

/** Pictures of a stride. A foot is never farther than a quarter of a px from its place. */
const STEPS = 16;
const WEARS = { light: 0, usual: 1, warm: 2, onIce: 3 } as const;
const stamps = new Map<Look, (Stamp | undefined)[]>();
/** The colours that the stamps are for. */
let stampedIn: readonly number[] | null = null;
/** Up to 29 MB, once a whole year was seen, skaters among them. */
export const forgetStamps = (): void => stamps.clear();

/** `ground`: where they stand on the screen. `dir`: the way they go in the tiles of the picture. `phase`: strides walked, or null for one who stands. */
export function drawWalker(out: QuadWriter, ground: ScreenCoord, dir: ScreenCoord, phase: number | null, look: Look, wear: Wear, opacity: number): void {
  if (stampedIn !== out.colors) stamps.clear();
  stampedIn = out.colors;
  let own = stamps.get(look);
  if (own === undefined) stamps.set(look, (own = []));
  const step = phase === null ? STEPS : Math.floor((phase - Math.floor(phase)) * STEPS);
  const { right, near } = facing(dir);
  const key = ((WEARS[wear] * 2 + (right ? 1 : 0)) * 2 + (near ? 1 : 0)) * (STEPS + 1) + step;
  let stamp = own[key];
  if (stamp === undefined) {
    const figure = new QuadWriter(out.colors);
    drawFigure(figure, look, wear, right ? 1 : -1, near ? 1 : -1, phase === null ? null : (step + 0.5) / STEPS);
    own[key] = stamp = figure.stamp();
  }
  out.append(stamp, ground.x, ground.y, opacity);
}

/** `color`: a place in the list of its kinds. */
export function drawDog(out: QuadWriter, ground: ScreenCoord, dir: ScreenCoord, phase: number | null, color: number, opacity: number): void {
  const s = facing(dir).right ? 1 : -1;
  // Down the screen, for a tile of the way.
  const slope = (dir.x + dir.y) / 2;
  const coat = DOGS[color % DOGS.length];
  shadow(out, ground, 0.8, opacity);
  const at = (x: number, z: number) => [ground.x + x * s, ground.y + x * slope * 0.8 - z] as const;
  const box = (x0: number, z0: number, x1: number, z1: number, paint: number, grow: number, alpha: number) => {
    const [[ax, ay], [bx, by]] = [at(x0 - grow, z0 - grow), at(x1 + grow, z0 - grow)];
    const h = z1 - z0 + 2 * grow;
    out.quad([{ x: ax, y: ay - h }, { x: bx, y: by - h }, { x: bx, y: by }, { x: ax, y: ay }], paint, 1, alpha * opacity);
  };
  const step = phase === null ? 0 : Math.sin(phase * 4 * Math.PI) * 0.6;
  for (const [grow, paint, alpha] of [[LINE.width, DARK_INK, LINE.alpha], [0, coat, 1]] as const) {
    for (const [x, sign] of [[-1.6, 1], [-0.9, -1], [0.9, 1], [1.5, -1]]) box(x - 0.3 + step * sign, 0, x + 0.3 + step * sign, 1.4, paint, grow / 2, alpha);
    box(-1.9, 1.2, 1.7, 2.9, paint, grow, alpha);
    box(1.2, 2.4, 3, 4.2, paint, grow, alpha);
    box(-2.6, 2.4, -1.8, 3.6, paint, grow / 2, alpha);
  }
}
