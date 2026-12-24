/** The line round all shapes of a building together, which has far fewer points than the shapes. Pure. */

import { OUTLINE_PX, type DrawnShape } from './buildingPick';
import type { ScreenCoord } from '../types/coordinates';

/** Corners less than this many px apart in x count as one above the other. */
const SAME_X = 0.25;
/** A point that lies this close to the line between its neighbours, in px, is left out: by so much the end of every outline sticks out. */
const STRAIGHT = OUTLINE_PX / 2;

/** The polygons that a shape covers: an open line is one for each of its parts. */
function polygonsOf({ points, line }: DrawnShape): ReadonlyArray<ScreenCoord>[] {
  if (line === undefined) return [points];
  return points.slice(1).map((b, i) => {
    const a = points[i];
    const by = line / 2 / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    const [nx, ny] = [(a.y - b.y) * by, (b.x - a.x) * by];
    return [{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }];
  });
}

/** The first point stays. */
function withoutStraight(loop: readonly ScreenCoord[]): ScreenCoord[] {
  const kept = [loop[0]];
  let last = 0;
  for (let i = 1; i < loop.length; i++) {
    const [a, b] = [loop[last], loop[(i + 1) % loop.length]];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const reach = STRAIGHT * Math.hypot(dx, dy);
    // All that were left out since then, or a round corner would lose one point after the other.
    for (let k = last + 1; k <= i; k++) {
      if (Math.abs(dx * (loop[k].y - a.y) - dy * (loop[k].x - a.x)) <= reach) continue;
      kept.push(loop[i]);
      last = i;
      break;
    }
  }
  return kept;
}

/**
 * One loop for each part that stands apart from the others to the left or right. It follows the highest and the lowest point at every
 * x: a building stands on the ground, so between the two there is hardly ever sky.
 */
export function silhouetteContours(shapes: ReadonlyArray<DrawnShape>): ScreenCoord[][] {
  const polygons = shapes.flatMap(polygonsOf);
  const xs: number[] = [];
  const indexOf = new Map<number, number>();
  for (const x of Float64Array.from(polygons.flat(), (p) => p.x).sort()) {
    if (xs.length === 0 || x - xs[xs.length - 1] > SAME_X) xs.push(x);
    indexOf.set(x, xs.length - 1);
  }
  /** Of the strip between xs[i] and xs[i + 1]: at 2i on its left side, at 2i + 1 on its right. */
  const top = new Float64Array(2 * xs.length).fill(Infinity);
  const bottom = new Float64Array(2 * xs.length).fill(-Infinity);
  for (const polygon of polygons) polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length];
    const [a, b] = p.x < q.x ? [p, q] : [q, p];
    const [from, to] = [indexOf.get(a.x)!, indexOf.get(b.x)!];
    const slope = (b.y - a.y) / (xs[to] - xs[from]);
    for (let side = 2 * from; side < 2 * to; side++) {
      const y = a.y + slope * (xs[(side + 1) >> 1] - xs[from]);
      top[side] = Math.min(top[side], y);
      bottom[side] = Math.max(bottom[side], y);
    }
  });

  const loops: ScreenCoord[][] = [];
  let [above, below]: ScreenCoord[][] = [[], []];
  for (let side = 0; side < 2 * xs.length; side++) {
    if (top[side] !== Infinity) {
      const x = xs[(side + 1) >> 1];
      above.push({ x, y: top[side] });
      below.push({ x, y: bottom[side] });
    } else if (above.length > 0) {
      loops.push(withoutStraight([...above, ...below.reverse()]));
      [above, below] = [[], []];
    }
  }
  return loops;
}
