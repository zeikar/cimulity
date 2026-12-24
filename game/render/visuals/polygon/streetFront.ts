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
    // Loops, because this is asked very often while the looks of a city are drawn first.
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

/** The convex parts of a shape: of a line round a wall only its edges, not the wall between them. */
function partsOf(shape: Shape): Boxed[] {
  const { points, line } = shape;
  if (line === undefined || points.length <= 2) return [boxed(shape)];
  return points.slice(1).map((point, i) => boxed({ ...shape, points: [points[i], point] }));
}

function covers(above: Boxed, below: Boxed): boolean {
  const reach = above.reach + below.reach - 0.01;
  return boxesMeet(above, below, reach) && !hasGap(above.shape.points, below.shape.points, reach) && !hasGap(below.shape.points, above.shape.points, reach);
}

const ALL_STREETS: readonly Street[] = ['away', 'SW', 'SE', 'SW+SE'];
const bitsOf = (streets: readonly Street[]): number => streets.reduce((bits, street) => bits | (1 << ALL_STREETS.indexOf(street)), 0);
const EVERY = bitsOf(ALL_STREETS);

/** What lies below it shows through it, or through the line round it. */
const isSeeThrough = ({ alpha = 1, outline }: Shape): boolean => alpha < 1 || outline === true;

/** Of each shape, for which streets it is drawn on top of the body. */
function frontBits(shapes: ReadonlyArray<Shape>): number[] {
  /** The parts of all fronts so far. */
  const front: { parts: Boxed[]; bits: number }[] = [];
  return shapes.map((shape) => {
    let bits = shape.front ? bitsOf(shape.front) : 0;
    if (!shape.front && front.length === 0) return 0;
    const parts = partsOf(shape);
    if (!shape.front) {
      for (const below of front) {
        if ((below.bits & ~bits) !== 0 && parts.some((part) => below.parts.some((other) => covers(part, other)))) bits |= below.bits;
      }
      if (bits !== 0 && isSeeThrough(shape)) bits = EVERY;
    }
    if (bits !== 0) front.push({ parts, bits });
    return bits;
  });
}

/**
 * `body` is what is drawn once, `frontOf` what is drawn on top of it with a street: its doors and signs, and what covers them.
 * Most of that is in the body too and is drawn a second time. What one can see through would then be darker, so it is not in the
 * body but in the front of every street.
 */
export function splitFronts(shapes: ReadonlyArray<Shape>): { body: Shape[]; frontOf: (street: Street) => Shape[] } {
  const all = frontBits(shapes);
  // `frontOf` lives as long as the drawing, so it holds on to nothing else.
  const front = shapes.flatMap((shape, i) => (all[i] === 0 ? [] : [{ shape, bits: all[i] }]));
  return {
    body: shapes.filter((shape, i) => !shape.front && !(all[i] !== 0 && isSeeThrough(shape))),
    frontOf: (street) => front.filter(({ bits }) => (bits & bitsOf([street])) !== 0).map(({ shape }) => shape),
  };
}
