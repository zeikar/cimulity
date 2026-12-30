import { describe, expect, it } from 'vitest';
import type { VertexHeight } from './shoreLine';
import { cornerShade, slopeTufts } from './slopeShade';

const from = (height: VertexHeight, x: number, y: number): VertexHeight => (dx, dy) => height(x + dx, y + dy);
/** Flat, one slope from x = 3 to 4 that falls to the east, towards the light, and flat again. */
const step: VertexHeight = (x) => (x <= 3 ? 2 : 1);
/** The other way round. */
const rise: VertexHeight = (x) => (x <= 3 ? 1 : 2);

describe('cornerShade', () => {
  it('is nothing on flat land', () => {
    expect(cornerShade(() => 2)).toBeNull();
  });

  it('is darker away from the light and brighter towards it, on the slope most of all', () => {
    const mean = (shade: readonly number[] | null) => shade!.reduce((sum, light) => sum + light, 0) / 4;
    expect(mean(cornerShade(from(rise, 3, 3)))).toBeLessThan(mean(cornerShade(from(rise, 2, 3))));
    expect(mean(cornerShade(from(rise, 2, 3)))).toBeLessThan(1);
    expect(mean(cornerShade(from(step, 3, 3)))).toBeGreaterThan(1);
  });

  it('jumps less from one tile to the next than the slope differs from the flat', () => {
    const [flat, slope] = [cornerShade(from(step, 2, 3))!, cornerShade(from(step, 3, 3))!];
    // The right side of one tile is the left side of the other.
    expect(Math.abs(flat[1] - slope[0])).toBeLessThan(0.06);
  });

  it('has no fold at all between a steep slope and a steeper one', () => {
    const hill: VertexHeight = (x) => [7, 7, 7, 7, 5, 2, 2, 2][Math.max(0, Math.min(7, x))];
    const [steep, steeper] = [cornerShade(from(hill, 3, 3))!, cornerShade(from(hill, 4, 3))!];
    expect([steep[1], steep[2]]).toEqual([expect.closeTo(steeper[0], 9), expect.closeTo(steeper[3], 9)]);
  });
});

describe('slopeTufts', () => {
  it('stand near the upper edge, and only on slopes', () => {
    expect(slopeTufts(1, 1, () => 2)).toEqual([]);
    const tufts = Array.from({ length: 30 }, (_, y) => slopeTufts(3, y, from(step, 3, y))).flat();
    expect(tufts.length).toBeGreaterThan(30);
    for (const [u, v] of tufts) {
      expect(u).toBeLessThan(0.2);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('stand at the corner if only that is high', () => {
    const corner: VertexHeight = (x, y) => (x === 0 && y === 0 ? 2 : 1);
    for (const [u, v] of Array.from({ length: 20 }, (_, y) => slopeTufts(3, y, corner)).flat()) expect(u + v).toBeLessThan(0.8);
  });
});
