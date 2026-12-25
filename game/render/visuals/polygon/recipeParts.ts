/** Helpers that the recipes for homes, offices and factories share. Pure. */

import { CIRCLE_X, CIRCLE_Y, both, hash01, wallPx, type Axis, type BuildingKit, type Side, type Wall } from './buildingKit';
import { fracToLocal, type FracRect, type Point } from './massingGeometry';
import { HOME_WINDOWS } from '../style/buildingColors';
import { CREAM, TRUNK, type LEAF, type LEAF_2 } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';

export type Span = readonly [number, number];

/** The lot without a margin. */
export const lot = (w: number, h: number, margin: number): FracRect => ({ x0: margin, y0: margin, x1: w - margin, y1: h - margin });

/** Point and rect given along and across an axis, so one recipe serves w x h and h x w lots. */
export const onAxis = (axis: Axis, along: number, across: number): [number, number] =>
  axis === 'x' ? [along, across] : [across, along];

export const rectOnAxis = (axis: Axis, along: Span, across: Span): FracRect => {
  const [[x0, x1], [y0, y1]] = axis === 'x' ? [along, across] : [across, along];
  return { x0, y0, x1, y1 };
};

/** The longer side; on a square lot the look decides. */
export const longAxis = (w: number, h: number, flip: boolean): Axis => (w === h ? (flip ? 'x' : 'y') : w > h ? 'x' : 'y');

/** Of what lies along `axis`: the wall at its end, and the long one. */
export const endSide = (axis: Axis): Side => (axis === 'x' ? 'SE' : 'SW');
export const longSide = (axis: Axis): Side => (axis === 'x' ? 'SW' : 'SE');
/** For a part of a building of which both walls can have a door. */
export const BOTH_SIDES: readonly Side[] = ['SW', 'SE'];

/** A rect along `axis`, cut at the part `t` of its length: back part, front part. */
export function split(r: FracRect, axis: Axis, t: number): [FracRect, FracRect] {
  const at = axis === 'x' ? r.x0 + (r.x1 - r.x0) * t : r.y0 + (r.y1 - r.y0) * t;
  return axis === 'x' ? [{ ...r, x1: at }, { ...r, x0: at }] : [{ ...r, y1: at }, { ...r, y0: at }];
}

/** Points on a circle round `x`, `y`: `turn` 0 is its right end on the screen, 0.5 the point next to the viewer, 1 its left end. */
export function onCircle(x: number, y: number, radius: number): (turn: number, z: number) => Point {
  const c = fracToLocal(x, y, 0);
  return (turn, z) => ({ x: c.x + Math.cos(Math.PI * turn) * radius * CIRCLE_X, y: c.y - z + Math.sin(Math.PI * turn) * radius * CIRCLE_Y });
}

/** Of a round body: the points of its circle that face the two sides, and their light. */
export const ROUND_WALLS = [['SW', 0.75, LIGHT.left], ['SE', 0.25, LIGHT.right]] as const satisfies [Side, number, number][];

/** A tree on the lot of a building, no higher than a bush at the same place would be: `r` in px. */
export function roundTree(k: BuildingKit, x: number, y: number, r: number, leaf: typeof LEAF | typeof LEAF_2): void {
  const foot = k.point(x, y, 0);
  const crown = (dx: number, dy: number, size: number) => Array.from({ length: 12 }, (_, i) => (
    { x: foot.x + dx + size * Math.cos((i * Math.PI) / 6), y: foot.y - 3.5 - r + dy + size * Math.sin((i * Math.PI) / 6) }));
  k.poly([{ x: foot.x - 1, y: foot.y - 5 }, { x: foot.x + 1, y: foot.y - 5 }, { x: foot.x + 1.2, y: foot.y }, { x: foot.x - 1.2, y: foot.y }], TRUNK);
  k.poly(crown(0, 0, r + 0.6), leaf.line);
  k.poly(crown(0, 0, r - 0.5), leaf.shade);
  k.poly(crown(r * 0.08, -r * 0.16, r * 0.72), leaf.light);
  k.snowOnPlant(crown(0, 0, r - 0.5), leaf.light);
}

/** The way out to the garden: one pane in a pale frame down to the ground, of the size of the front door that covers it at a street. `half` its width and its height are in px. */
export function gardenDoor(k: BuildingKit, w: Wall, u: number, half: number, top: number): void {
  const [frame, pane] = [wallPx(w, half), wallPx(w, half - 1)];
  k.patch(w, u - frame, u + frame, 0, top, CREAM);
  const lit = isGardenDoorLit(k, w.side, Math.floor(w.along(u)));
  k.glassPoly([w.at(u - pane, top - 1), w.at(u + pane, top - 1), w.at(u + pane, 0.8), w.at(u - pane, 0.8)], inShade(HOME_WINDOWS.dark, w.shade), w.shade, 1, lit);
}

/** Never by day. `tile`: which one of the wall it is in. */
export const isGardenDoorLit = (k: BuildingKit, side: Side, tile = 0): boolean => k.hasLamp(hash01(k.seed, 16, side === 'SW' ? 1 : 2, tile));

/** Raised rim of a flat roof, with a band of its colour on the two visible walls below it. */
export function parapet(k: BuildingKit, r: FracRect, z: number, color: number, deck: number, band = 2): void {
  for (const w of both(k.walls(r, 0, z))) k.patch(w, 0, 1, z - band, z, color);
  k.rim(r, z, color, deck);
}
