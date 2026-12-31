/**
 * Where ground that rises before a level floor hides what stands on it. A picture has no depth of its own, so whatever is drawn
 * on such a floor is cut along this line. Pure.
 */

import type { Shape } from './visuals/polygon/buildingKit';
import type { Point } from './visuals/polygon/massingGeometry';

/** From left to right on the screen: below it nothing of the floor is seen. Beyond its ends all is. */
export type Horizon = readonly Point[];

/** Far below everything that stands on the floor. */
const OPEN = 1e4;
/** Px within which two places are the same: a city that moved on the map is drawn from other sums. */
const NEAR = 1e-4;

/** Lowest `y` that is seen at `x`; where the horizon falls away straight down, that to the left of it. `under`: the place whose piece of the horizon counts. */
export function horizonAt(horizon: Horizon, x: number, under = x): number {
  for (let i = 1; i < horizon.length; i++) {
    const [a, b] = [horizon[i - 1], horizon[i]];
    if (under >= a.x && under <= b.x && b.x > a.x) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return OPEN;
}

/** The corners of a line on the screen, and those where it crosses the horizon or passes one of its corners. */
function cornersAlong(a: Point, b: Point, horizon: Horizon): Point[] {
  const at = (t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const cuts = [0, 1];
  if (Math.abs(a.x - b.x) > NEAR) for (const { x } of horizon) {
    const t = (x - a.x) / (b.x - a.x);
    // Not twice at the same place, also when that comes from another sum.
    if (cuts.every((other) => Math.abs((other - t) * (b.x - a.x)) > NEAR) && t > 0 && t < 1) cuts.push(t);
  }
  cuts.sort((s, t) => s - t);
  const found: Point[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [at(cuts[i]), at(cuts[i + 1])];
    const roomAt = (p: Point) => horizonAt(horizon, p.x, (from.x + to.x) / 2) - p.y;
    const [r0, r1] = [roomAt(from), roomAt(to)];
    const clamp = (p: Point, room: number): Point => (room < 0 ? { x: p.x, y: p.y + room } : p);
    found.push(clamp(from, r0));
    if (Math.min(r0, r1) < -NEAR && Math.max(r0, r1) > NEAR) found.push(at(cuts[i] + ((cuts[i + 1] - cuts[i]) * r0) / (r0 - r1)));
    found.push(clamp(to, r1));
  }
  return found;
}

const isSame = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < NEAR && Math.abs(a.y - b.y) < NEAR;

/** What is seen of a polygon: all below the horizon is pushed up to it. Empty if nothing is. */
export function cutPolygon(points: readonly Point[], horizon: Horizon): Point[] {
  if (points.every(({ x, y }) => y <= horizonAt(horizon, x) + NEAR) && points.every((p, i) => isAbove(p, points[(i + 1) % points.length], horizon))) return [...points];
  const cut = points.flatMap((a, i) => cornersAlong(a, points[(i + 1) % points.length], horizon));
  const ring = cut.filter((p, i) => !isSame(p, cut[(i + cut.length - 1) % cut.length]));
  const area = Math.abs(ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;
  return area < 0.05 ? [] : ring;
}

/** No corner of the horizon stands out above the line between two points that are seen. */
const isAbove = (a: Point, b: Point, horizon: Horizon): boolean => a.x === b.x || horizon.every(({ x, y }) => {
  const t = (x - a.x) / (b.x - a.x);
  return t <= 0 || t >= 1 || a.y + (b.y - a.y) * t <= y + NEAR;
});

/** The parts of an open line that are seen. */
export function cutLine(points: readonly Point[], horizon: Horizon): Point[][] {
  const parts: Point[][] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const corners = cornersAlong(points[i], points[i + 1], horizon);
    for (let j = 0; j + 1 < corners.length; j++) {
      const [a, b] = [corners[j], corners[j + 1]];
      if (isSame(a, b)) continue;
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // A piece that was pushed up lies on the horizon itself.
      if (middle.y > horizonAt(horizon, middle.x) - 0.01) continue;
      const last = parts.at(-1);
      if (last && isSame(last.at(-1)!, a)) last.push(b);
      else parts.push([a, b]);
    }
  }
  return parts;
}

export function cutShapes(shapes: readonly Shape[], horizon: Horizon): Shape[] {
  const highest = Math.min(...horizon.map(({ y }) => y));
  return shapes.flatMap((shape): Shape[] => {
    // Most of a house is above all of it.
    if (shape.points.every(({ y }) => y <= highest)) return [shape];
    if (shape.line !== undefined) return cutLine(shape.points, horizon).map((points) => ({ ...shape, points }));
    const points = cutPolygon(shape.points, horizon);
    return points.length < 3 ? [] : [{ ...shape, points }];
  });
}
