import { describe, expect, it } from 'vitest';
import { chartScale } from './chartScale';

const heights = (values: number[], kind: 'share' | 'amount') => chartScale(values, kind)!.heights.map((height) => Math.round(height * 1000) / 1000);

describe('chartScale', () => {
  it('fills the chart once the values differ by the least span or more', () => {
    expect(chartScale([0.5, 0.75, 1], 'share')).toEqual({ low: 0.5, high: 1, heights: [0, 0.5, 1] });
    expect(chartScale([500, 750, 1000], 'amount')).toEqual({ low: 500, high: 1000, heights: [0, 0.5, 1] });
  });

  it('draws less than 10 points of a share, or 10% of an amount, as small as it is, in the middle', () => {
    expect(heights([0.5, 0.52], 'share')).toEqual([0.4, 0.6]);
    expect(heights([990, 1000], 'amount')).toEqual([0.45, 0.55]);
    expect(heights([0.4, 0.4], 'share')).toEqual([0.5, 0.5]);
    expect(chartScale([990, 1000], 'amount')).toMatchObject({ low: 990, high: 1000 });
  });

  it('never goes below nothing, nor above 100%', () => {
    expect(heights([0, 0.01], 'share')).toEqual([0, 0.1]);
    expect(heights([0.99, 1], 'share')).toEqual([0.9, 1]);
    expect(heights([0, 0], 'share')).toEqual([0, 0]);
    expect(heights([1, 1], 'share')).toEqual([1, 1]);
  });

  it('has a flat line for a city with nothing, and no scale without a value', () => {
    expect(heights([0, 0], 'amount')).toEqual([0, 0]);
    expect(chartScale([], 'amount')).toBeNull();
  });
});
