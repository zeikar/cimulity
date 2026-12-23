/** Which building is drawn under a point: tested against the shapes on the screen, not against the ground. Pure. */

import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { polygonContains } from './IsoTransform';

/** A filled polygon, or an open line of `line` px. */
export type DrawnShape = { readonly points: ReadonlyArray<ScreenCoord>; readonly line?: number };

/** What a building covers, in px from where its drawing is placed. The box only saves work. */
export interface Silhouette {
  readonly shapes: ReadonlyArray<DrawnShape>;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface PickTarget {
  readonly silhouette: Silhouette;
  /** Where the drawing is placed. */
  readonly at: ScreenCoord;
  /** Draw order: the higher one covers the lower one. */
  readonly z: number;
  /** The tile that stands for the building. */
  readonly tile: TileCoord;
}

export function silhouetteOf(shapes: ReadonlyArray<DrawnShape>): Silhouette {
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const { points, line = 0 } of shapes) {
    for (const { x, y } of points) {
      box.minX = Math.min(box.minX, x - line / 2);
      box.maxX = Math.max(box.maxX, x + line / 2);
      box.minY = Math.min(box.minY, y - line / 2);
      box.maxY = Math.max(box.maxY, y + line / 2);
    }
  }
  return { shapes, ...box };
}

function distanceToSegment(p: ScreenCoord, a: ScreenCoord, b: ScreenCoord): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function shapeCovers({ points, line }: DrawnShape, p: ScreenCoord): boolean {
  if (line === undefined) return polygonContains(points, p);
  return points.some((b, i) => i > 0 && distanceToSegment(p, points[i - 1], b) <= line / 2);
}

function covers(s: Silhouette, p: ScreenCoord): boolean {
  if (p.x < s.minX || p.x > s.maxX || p.y < s.minY || p.y > s.maxY) return false;
  return s.shapes.some((shape) => shapeCovers(shape, p));
}

/** Tile of the front-most building drawn at `point`, or null where none is. */
export function frontmostAt(point: ScreenCoord, targets: Iterable<PickTarget>): TileCoord | null {
  let best: PickTarget | null = null;
  for (const target of targets) {
    if (best !== null && target.z <= best.z) continue;
    if (covers(target.silhouette, { x: point.x - target.at.x, y: point.y - target.at.y })) best = target;
  }
  return best?.tile ?? null;
}
