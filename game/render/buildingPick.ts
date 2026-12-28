/** Which building or track is drawn under a point: tested against the shapes on the screen, not against the ground. Pure. */

import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { polygonContains } from './IsoTransform';

/** A filled polygon, with an edge of `OUTLINE_PX` around it if `outline`, or an open line of `line` px. */
export type DrawnShape = { readonly points: ReadonlyArray<ScreenCoord>; readonly line?: number; readonly outline?: boolean; readonly alpha?: number };

/** Half of it lies outside the polygon. At 1 px the lines of roofs, which rise by half a pixel per pixel, break into dots on a screen with one pixel per px. */
export const OUTLINE_PX = 1.4;

/** A corner is drawn pointed as long as its tip is at most this many half widths from the corner. More, and flat faces end in needles. */
export const MITER_LIMIT = 4;

/** What a building or a piece of track covers, in px from where its drawing is placed. The box only saves work. */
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

/** The deck over one tile of a track, a bus stop or a subway entrance. */
export interface DrawnDeck {
  readonly tile: TileCoord;
  /** With its platforms, in world px. */
  readonly silhouette: Silhouette;
  /** Its middle line there, or the foot of the stop. */
  readonly line: ReadonlyArray<ScreenCoord>;
}

/** Half the width of what is stroked along the points. */
function strokeHalf({ line, outline }: DrawnShape): number {
  return (line ?? (outline ? OUTLINE_PX : 0)) / 2;
}

export function silhouetteOf(shapes: ReadonlyArray<DrawnShape>): Silhouette {
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const shape of shapes) {
    const reach = strokeHalf(shape) * MITER_LIMIT;
    for (const { x, y } of shape.points) {
      box.minX = Math.min(box.minX, x - reach);
      box.maxX = Math.max(box.maxX, x + reach);
      box.minY = Math.min(box.minY, y - reach);
      box.maxY = Math.max(box.maxY, y + reach);
    }
  }
  return { shapes, ...box };
}

/** From a point to the middle of a deck, in world px; 0 on all of it. */
export function distanceToDeck({ silhouette, line }: DrawnDeck, p: ScreenCoord): number {
  if (covers({ silhouette, at: { x: 0, y: 0 } }, p)) return 0;
  return Math.min(...line.slice(1).map((b, i) => distanceToSegment(p, line[i], b)));
}

function distanceToSegment(p: ScreenCoord, a: ScreenCoord, b: ScreenCoord): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** NaN, which is close to nothing, if the two points are one. */
function distanceToLine(p: ScreenCoord, a: ScreenCoord, b: ScreenCoord): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / Math.hypot(dx, dy);
}

function strokeCovers(points: ReadonlyArray<ScreenCoord>, closed: boolean, half: number, p: ScreenCoord): boolean {
  const n = points.length;
  return points.some((b, i) => {
    if (i === 0 && !closed) return false;
    const a = points[(i + n - 1) % n];
    if (distanceToSegment(p, a, b) <= half) return true;
    if (i === n - 1 && !closed) return false;
    // The pointed corner at b: where both lines would cross if they went on.
    return Math.hypot(p.x - b.x, p.y - b.y) <= half * MITER_LIMIT
      && distanceToLine(p, a, b) <= half
      && distanceToLine(p, b, points[(i + 1) % n]) <= half;
  });
}

function shapeCovers(shape: DrawnShape, p: ScreenCoord): boolean {
  const filled = shape.line === undefined;
  if (filled && polygonContains(shape.points, p)) return true;
  const half = strokeHalf(shape);
  return half > 0 && strokeCovers(shape.points, filled, half, p);
}

/** Does the building cover a point of the screen, in world px? */
export function covers({ silhouette: s, at }: Pick<PickTarget, 'silhouette' | 'at'>, point: ScreenCoord): boolean {
  const p = { x: point.x - at.x, y: point.y - at.y };
  if (p.x < s.minX || p.x > s.maxX || p.y < s.minY || p.y > s.maxY) return false;
  return s.shapes.some((shape) => shapeCovers(shape, p));
}

/** Tile of the front-most building drawn at `point`, or null where none is. */
export function frontmostAt(point: ScreenCoord, targets: Iterable<PickTarget>): TileCoord | null {
  let best: PickTarget | null = null;
  for (const target of targets) {
    if (best !== null && target.z <= best.z) continue;
    if (covers(target, point)) best = target;
  }
  return best?.tile ?? null;
}
