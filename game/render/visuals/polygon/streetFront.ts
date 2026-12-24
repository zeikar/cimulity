/** Takes the parts of a building that depend on where its streets are out of its drawing, so that a turn draws only those again. Pure. */

import { OUTLINE_PX } from '@/game/render/buildingPick';
import type { Shape } from './buildingKit';
import type { Point } from './massingGeometry';
import type { Street } from '@/game/render/streetSides';

/** A shape with its box, and how far its line or outline reaches beyond the points. */
export type Boxed = { shape: Shape; minX: number; maxX: number; minY: number; maxY: number; reach: number };

export function boxed(shape: Shape): Boxed {
  const box = { shape, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, reach: (shape.line ?? (shape.outline ? OUTLINE_PX : 0)) / 2 };
  for (const { x, y } of shape.points) {
    box.minX = Math.min(box.minX, x);
    box.maxX = Math.max(box.maxX, x);
    box.minY = Math.min(box.minY, y);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

export function boxesMeet(a: Boxed, b: Boxed, reach: number): boolean {
  return a.minX < b.maxX + reach && a.maxX > b.minX - reach && a.minY < b.maxY + reach && a.maxY > b.minY - reach;
}

/** Does a line along an edge of `a` have all of `a` on one side and all of `b` on the other? */
function hasGap(a: ReadonlyArray<Point>, b: ReadonlyArray<Point>, reach: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const [p, q] = [a[i], a[(i + 1) % a.length]];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1e-6) continue;
    const [nx, ny] = [(q.y - p.y) / length, (p.x - q.x) / length];
    // Loops, because a turn asks this some ten thousand times.
    let [min, max, otherMin, otherMax] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { x, y } of a) {
      const at = x * nx + y * ny;
      if (at < min) min = at;
      if (at > max) max = at;
    }
    for (const { x, y } of b) {
      const at = x * nx + y * ny;
      if (at < otherMin) otherMin = at;
      if (at > otherMax) otherMax = at;
    }
    if (otherMin >= max + reach || otherMax <= min - reach) return true;
  }
  return false;
}

/** The shapes that are there with every street. */
export const bodyShapes = (shapes: ReadonlyArray<Shape>): Shape[] => shapes.filter(({ front }) => front === undefined);

/** Those to draw on top of the body with this street: its doors and signs, and a second time what covers them. */
export function frontShapes(shapes: ReadonlyArray<Shape>, street: Street): Shape[] {
  const front: Boxed[] = [];
  for (const shape of shapes) {
    const isOwn = shape.front?.includes(street);
    if (!isOwn && (shape.front || front.length === 0)) continue;
    const own = boxed(shape);
    const covers = (below: Boxed): boolean => {
      const reach = own.reach + below.reach - 0.01;
      return boxesMeet(own, below, reach) && !hasGap(shape.points, below.shape.points, reach) && !hasGap(below.shape.points, shape.points, reach);
    };
    if (isOwn || front.some(covers)) front.push(own);
  }
  return front.map(({ shape }) => shape);
}
