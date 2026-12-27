/** What the recipes of the placed buildings share: how they turn towards the street, and what stands round them. Pure. */

import type { Street } from '@/game/render/streetSides';
import { BINS, FIRE } from '../style/buildingColors';
import { METAL_DARK, TRUNK } from '../style/sharedColors';
import { wallPx, type BuildingKit, type Side, type Wall, type Walls } from './buildingKit';
import { fracToLocal, type FracRect } from './massingGeometry';

/** Rect around a middle point. */
export const around = (cx: number, cy: number, halfX: number, halfY: number): FracRect => ({
  x0: cx - halfX,
  y0: cy - halfY,
  x1: cx + halfX,
  y1: cy + halfY,
});

/**
 * A building with a long front, drawn for a street on the lower left; for one on the lower right alone, x and y change places. One sees
 * its front, and with a street behind it its back. On a corner its short wall, the side, has a door too.
 */
export interface Plan {
  view: 'front' | 'back';
  isCorner: boolean;
  rect: (r: FracRect) => FracRect;
  at: (x: number, y: number) => [number, number];
  front: (walls: Walls) => Wall;
  side: (walls: Walls) => Wall;
  /** Part of a wall. */
  span: (from: number, to: number) => { u0: number; u1: number };
  axis: (along: 'x' | 'y') => 'x' | 'y';
}

export function planFor(street: Street): Plan {
  const own = { view: street === 'away' ? 'back' : 'front', isCorner: street === 'SW+SE' } as const;
  if (street !== 'SE') {
    return { ...own, rect: (r) => r, at: (x, y) => [x, y], front: ({ sw }) => sw, side: ({ se }) => se, span: (u0, u1) => ({ u0, u1 }), axis: (along) => along };
  }
  return {
    ...own,
    rect: ({ x0, y0, x1, y1 }) => ({ x0: y0, y0: x0, x1: y1, y1: x1 }),
    at: (x, y) => [y, x],
    front: ({ se }) => se,
    side: ({ sw }) => sw,
    // The end of a wall that is left on one is right on the other.
    span: (from, to) => ({ u0: 1 - to, u1: 1 - from }),
    axis: (along) => (along === 'x' ? 'y' : 'x'),
  };
}

export const looksAt = (street: Street, { side }: { side: Side }): boolean => street.includes(side);

/** A roller door for deliveries. */
export function shutter(k: BuildingKit, w: Wall, u0: number, u1: number, top: number): void {
  k.patch(w, u0, u1, 0, top, METAL_DARK);
  for (let z = 1; z + 1.6 < top; z += 2.6) k.patch(w, u0 + wallPx(w, 0.8), u1 - wallPx(w, 0.8), z, z + 1.7, FIRE.shutter);
}

/** Dustbins behind a building. */
export function bins(k: BuildingKit, { rect }: Plan, x: number, y: number): void {
  for (const [at, color] of [[x, BINS[0]], [x + 0.13, METAL_DARK]] as const) k.prop(rect(around(at, y, 0.05, 0.05)), 0, 5, color, color);
}

/** A little ball tree on the forecourt. Low, so that it hides no sign. */
export function tree(k: BuildingKit, [x, y]: readonly [number, number], r = 5): void {
  k.line([fracToLocal(x, y, 0), fracToLocal(x, y, r)], TRUNK, 1.8);
  k.bush(x, y, r * 0.75, r);
}

/** Along the front, as big as the cars on the streets; `load`: a van. */
export function parkedCar(k: BuildingKit, { rect, front }: Plan, x: number, y: number, body: number, stripe: number, load = false): void {
  const r = { x0: x, y0: y, x1: x + 0.34, y1: y + 0.17 };
  k.masses.push({ rect: rect(r), top: 4 });
  k.patch(front(k.prop(rect(r), 0.8, 4, body, body)), 0, 1, 1.4, 2.8, stripe);
  const cabin = load ? { ...r, x1: x + 0.25 } : { ...r, x0: x + 0.07, x1: x + 0.25 };
  k.prop(rect(cabin), 4.8, load ? 4.4 : 2.4, load ? body : 0x7390a6, body);
}
