/** Balconies: what tells a block of homes from an office at any zoom, because they stand out from its outline. Pure. */

import { hash01, type BuildingKit, type Wall, type Walls } from './buildingKit';
import type { Point } from './massingGeometry';
import { BALCONY } from '../style/buildingColors';
import { LEAF } from '../style/sharedColors';
import { LIGHT, SHADOW_COLOR, inShade } from '../style/tone';

/** How far one stands out, in tiles. */
export const BALCONY_OUT = 0.1;
/** How far one reaches past the end of its wall. */
export const BALCONY_PAST = BALCONY_OUT / 2;
/** Height of its parapet in px. */
const RAIL = 6.4;
/** Its shadow on the wall below. */
const SHADOW = { px: 2.8, alpha: 0.26 };
/** Light on the wall behind a column of balconies. Without this dark strip they look like shelves on a flat wall. */
const RECESS = 0.75;
/** Part of the balconies that have plants. */
const PLANTED = 0.25;
/** Of a round plant, in px. */
const PLANT = 1.9;

type Balcony = {
  color: number;
  out?: number;
  /** Which balconies have plants: a number for each one, or none. */
  seed?: number;
  /** The end towards the viewer is hidden by the next balcony round the corner. */
  joined?: boolean;
};

const strip = (w: Wall, u0: number, u1: number, z0: number, z1: number, out: number): Point[] =>
  [w.at(u0, z1, out), w.at(u1, z1, out), w.at(u1, z0, out), w.at(u0, z0, out)];

/** The wall behind a whole column of balconies, from the floor of the lowest one. Draw it before everything on that wall. */
export function recess(k: BuildingKit, w: Wall, u0: number, u1: number, from: number, wall: number): void {
  k.poly(strip(w, u0, u1, from, w.h, 0), inShade(wall, w.shade * RECESS));
}

/** On the wall from `u0` to `u1`, with its floor `z` px above the foot of the wall. Draw the windows behind it first. */
export function balcony(k: BuildingKit, w: Wall, u0: number, u1: number, z: number, { color, out = BALCONY_OUT, seed, joined = false }: Balcony): void {
  k.shapes.push({ points: strip(w, u0, u1, z - SHADOW.px, z, 0), color: SHADOW_COLOR, alpha: SHADOW.alpha });
  // The end that shows is the one at the corner between the two walls.
  if (!joined) {
    const end = w.side === 'SW' ? u1 : u0;
    k.poly([w.at(end, z + RAIL), w.at(end, z + RAIL, out), w.at(end, z, out), w.at(end, z)], inShade(color, w.side === 'SW' ? LIGHT.right : LIGHT.left));
  }
  k.poly(strip(w, u0, u1, z, z + RAIL, out), inShade(color, w.shade));
  // Its lower edge, in place of an outline.
  k.poly(strip(w, u0, u1, z - 0.9, z, out), inShade(color, w.shade * 0.52));
  if (seed !== undefined) plants(k, seed, (t) => w.at(u0 + (u1 - u0) * t, z + RAIL, out));
}

/** Two or three round tufts on every fourth parapet; `at` is a point on its edge, 0..1 from end to end. A line of green all along it would be one more stripe. */
export function plants(k: BuildingKit, seed: number, at: (t: number) => Point): void {
  if (hash01(seed, 91) > PLANTED) return;
  const count = 2 + (hash01(seed, 92) < 0.5 ? 1 : 0);
  const first = 0.18 + hash01(seed, 93) * 0.2;
  const [a, b] = [at(0), at(1)];
  const step = 3.3 / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const tuft = ({ x, y }: Point, r: number): Point[] => Array.from({ length: 7 }, (_, i) => ({ x: x + r * Math.cos((i * Math.PI) / 3.5), y: y + r * 0.9 * Math.sin((i * Math.PI) / 3.5) }));
  const places = Array.from({ length: count }, (_, i) => at(Math.min(0.92, first + i * step)));
  for (const { x, y } of places) k.poly(tuft({ x, y: y - 0.7 }, PLANT), LEAF.shade);
  for (const { x, y } of places) k.poly(tuft({ x: x + 0.2, y: y - 1.2 }, PLANT * 0.66), LEAF.light);
}

/** Round the corner between the two walls, `length` in tiles on each side of it. */
export function cornerBalcony(k: BuildingKit, { sw, se }: Walls, length: number, z: number, style: Balcony): void {
  balcony(k, sw, 1 - length / sw.tiles, 1 + BALCONY_OUT / sw.tiles, z, { ...style, joined: true });
  balcony(k, se, -BALCONY_OUT / se.tiles, length / se.tiles, z, { ...style, joined: true });
}

/** Of a home with this wall. */
export function balconyColor(wall: number): number {
  const light = 0.3 * (wall >> 16) + 0.59 * ((wall >> 8) & 255) + 0.11 * (wall & 255);
  return light < 190 ? BALCONY.onBrick : BALCONY.onPale;
}
