import { describe, expect, it } from 'vitest';
import { cutLine, cutPolygon, cutShapes, horizonAt, type Horizon } from './horizon';

/** A rise between x = 10 and 30 with its top at x = 20. */
const RISE: Horizon = [{ x: 10, y: 0 }, { x: 20, y: -10 }, { x: 30, y: 0 }];
const area = (points: readonly { x: number; y: number }[]) =>
  Math.abs(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;
/** Cuts are exact to a few hundredths of a px. */
const point = (x: number, y: number) => ({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1) });
const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

describe('ground that rises before a floor', () => {
  it('hides what is below its upper edge, and nothing beside it', () => {
    expect([10, 15, 20, 25, 30].map((x) => horizonAt(RISE, x))).toEqual([0, -5, -10, -5, 0]);
    expect(horizonAt(RISE, 9.9)).toBeGreaterThan(1000);
    expect(horizonAt(RISE, 30.1)).toBeGreaterThan(1000);
  });

  it('cuts a polygon along that edge', () => {
    const whole = box(12, -30, 28, 10);
    const cut = cutPolygon(whole, RISE);
    expect(cut.every(({ x, y }) => y <= horizonAt(RISE, x) + 0.05)).toBe(true);
    expect(cut).toContainEqual(point(20, -10));
    // 16 wide and 30 high up to y = 0, less the hill, which is 6 high on average.
    expect(area(cut)).toBeCloseTo(16 * 30 - 16 * 6, 0);
  });

  it('leaves alone what stands above it or beside it, and nothing of what is behind it', () => {
    for (const seen of [box(12, -30, 28, -11), box(32, -5, 40, 20), box(0, -5, 9, 20)]) expect(cutPolygon(seen, RISE)).toEqual(seen);
    expect(cutPolygon(box(15, -4, 25, 10), RISE)).toEqual([]);
  });

  it('cuts through a polygon whose corners are all seen when its top stands out between them', () => {
    const cut = cutPolygon([{ x: 0, y: -30 }, { x: 40, y: -30 }, { x: 40, y: -5 }, { x: 0, y: -5 }], RISE);
    expect(cut).toContainEqual(point(20, -10));
    expect(area(cut)).toBeCloseTo(40 * 25 - 25, 0);
  });

  it('leaves the seen parts of a line and does not draw along its own edge', () => {
    const parts = cutLine([{ x: 0, y: -5 }, { x: 40, y: -5 }], RISE);
    expect(parts.map((part) => [part[0], part.at(-1)!].map(({ x, y }) => [Math.round(x), Math.round(y)]))).toEqual([[[0, -5], [15, -5]], [[25, -5], [40, -5]]]);
    expect(cutLine([{ x: 12, y: 5 }, { x: 28, y: 5 }], RISE)).toEqual([]);
  });

  it('cuts a drawing, and leaves out what it hides', () => {
    const color = 0xff0000;
    const shapes = [{ points: box(-8, -40, 8, -20), color }, { points: box(-8, -20, 8, 0), color }, { points: box(-2, -4, 2, 0), color }, { points: [{ x: -8, y: -1 }, { x: 8, y: -1 }], color, line: 1 }];
    const cut = cutShapes(shapes, RISE.map(({ x, y }) => ({ x: x - 20, y })));
    expect(cut).toHaveLength(2);
    expect(cut[0]).toBe(shapes[0]);
    expect(cut[1].points).toContainEqual(point(0, -10));
  });
});
