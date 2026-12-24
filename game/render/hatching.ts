/** Diagonal stripes over an area, which say `not here` also without colour. Pure. */

import type { ScreenCoord } from '../types/coordinates';

/** The part of a convex polygon where x + y is at least `limit`, or at most. */
function cut(points: readonly ScreenCoord[], limit: number, keepAbove: boolean): ScreenCoord[] {
  const out = (p: ScreenCoord) => (p.x + p.y - limit) * (keepAbove ? -1 : 1);
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length];
    const [a, b] = [out(p), out(q)];
    const own = a <= 0 ? [p] : [];
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) own.push({ x: p.x + ((q.x - p.x) * a) / (a - b), y: p.y + ((q.y - p.y) * a) / (a - b) });
    return own;
  });
}

/** Stripes `width` px wide, one every `pitch` px. They have the same places everywhere, so they run on from one tile to the next. */
export function hatching(points: readonly ScreenCoord[], pitch: number, width: number): ScreenCoord[][] {
  const [step, wide] = [pitch * Math.SQRT2, width * Math.SQRT2];
  const along = points.map(({ x, y }) => x + y);
  const stripes: ScreenCoord[][] = [];
  for (let i = Math.floor(Math.min(...along) / step); i * step < Math.max(...along); i++) {
    const stripe = cut(cut(points, i * step, true), i * step + wide, false);
    if (stripe.length > 2) stripes.push(stripe);
  }
  return stripes;
}
