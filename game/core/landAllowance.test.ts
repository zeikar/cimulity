import { describe, expect, it } from 'vitest';
import { isImpossible, landAllowance, maxDensityForLot } from './landAllowance';

const lot = (w: number, h: number) => ({ x: 3, y: 5, w, h });

describe('landAllowance', () => {
  it.each([
    [1, 1, 1, 500, 8],
    [1, 4, 1, 500, 8],
    [2, 1, 1, 500, 10],
    [3, 1, 1, 500, 10],
    [2, 2, 1, 500, 10],
    [3, 2, 2, 800, 20],
    [2, 3, 2, 800, 20],
    [2, 4, 2, 800, 20],
    [3, 3, 2, 1000, 24],
    [3, 4, 2, 1000, 24],
  ])('of a lot %i wide and %i deep', (width, depth, density, floorAreaRatio, floors) => {
    for (const side of ['N', 'S'] as const) expect(landAllowance(lot(width, depth), side)).toEqual({ density, floorAreaRatio, floors });
    for (const side of ['W', 'E'] as const) expect(landAllowance(lot(depth, width), side)).toEqual({ density, floorAreaRatio, floors });
    expect(maxDensityForLot(lot(width, depth), 'S')).toBe(density);
  });
});

describe('isImpossible', () => {
  it('is High on a lot one tile wide along its street', () => {
    expect(isImpossible(2, lot(1, 3), 'S')).toBe(true);
    expect(isImpossible(2, lot(1, 3), 'W')).toBe(false);
    expect(isImpossible(1, lot(1, 3), 'S')).toBe(false);
  });
});
