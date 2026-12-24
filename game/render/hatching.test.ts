import { describe, expect, it } from 'vitest';
import { hatching } from './hatching';

const tile = (x: number, y: number) => [{ x, y }, { x: x + 32, y: y + 16 }, { x, y: y + 32 }, { x: x - 32, y: y + 16 }];
const area = (points: { x: number; y: number }[]) =>
  Math.abs(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;

describe('hatching', () => {
  it('covers its share of the area and stays inside', () => {
    const stripes = hatching(tile(100, 50), 9, 3);
    expect(stripes.reduce((sum, stripe) => sum + area(stripe), 0) / 1024).toBeCloseTo(1 / 3, 1);
    for (const { x, y } of stripes.flat()) expect(Math.abs(x - 100) / 32 + Math.abs(y - 66) / 16).toBeLessThan(1 + 1e-9);
  });

  it('goes on in the next tile', () => {
    // Along the side that two tiles share.
    const onSide = (stripes: { x: number; y: number }[][]) =>
      stripes.flat().filter(({ x, y }) => Math.abs((x - 100) / 32 + (y - 66) / 16 - 1) < 1e-9).map(({ x }) => +x.toFixed(6)).sort((a, b) => a - b);
    const one = onSide(hatching(tile(100, 50), 9, 3));
    expect(one.length).toBeGreaterThan(1);
    const shared = hatching(tile(132, 66), 9, 3).flat().filter(({ x, y }) => Math.abs((x - 132) / 32 + (y - 82) / 16 + 1) < 1e-9);
    expect(shared.map(({ x }) => +x.toFixed(6)).sort((a, b) => a - b)).toEqual(one);
  });
});
