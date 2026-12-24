/** Helpers that the recipes for homes, offices and factories share. Pure. */

import type { Axis, BuildingKit } from './buildingKit';
import type { FracRect } from './massingGeometry';

export const LAWN = 0x69b04a;
export const WHITE = 0xffffff;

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

/** A rect along `axis`, cut at the part `t` of its length: back part, front part. */
export function split(r: FracRect, axis: Axis, t: number): [FracRect, FracRect] {
  const at = axis === 'x' ? r.x0 + (r.x1 - r.x0) * t : r.y0 + (r.y1 - r.y0) * t;
  return axis === 'x' ? [{ ...r, x1: at }, { ...r, x0: at }] : [{ ...r, y1: at }, { ...r, y0: at }];
}

/** Coloured line along the two visible top edges. */
export function parapet(k: BuildingKit, r: FracRect, z: number, color: number, width = 2): void {
  const { sw, se } = k.walls(r, 0, z);
  k.line([sw.at(0, z), sw.at(1, z), se.at(1, z)], color, width);
}
