import { describe, expect, it } from 'vitest';
import { dashes, trainAt } from './subwayShapes';

describe('trainAt', () => {
  it('waits at the first end, goes to the other, waits there and comes back', () => {
    // 6 tiles take 2 seconds, and each halt 1.
    expect([0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 5, 6, 6.5].map((seconds) => trainAt(6, seconds))).toEqual([0, 0, 0, 1.5, 3, 6, 6, 6, 3, 0, 0]);
  });

  it('never leaves its tunnel, however short, and never jumps', () => {
    for (const tiles of [1, 5, 40]) {
      let last = trainAt(tiles, 0);
      for (let seconds = 0; seconds < 60; seconds += 0.05) {
        const at = trainAt(tiles, seconds);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(at).toBeLessThanOrEqual(tiles);
        expect(Math.abs(at - last)).toBeLessThan(0.151);
        last = at;
      }
    }
  });
});

describe('dashes', () => {
  const lengthOf = (points: { x: number; y: number }[]) => points.slice(1).reduce((sum, { x, y }, i) => sum + Math.hypot(x - points[i].x, y - points[i].y), 0);

  it('begins with a dash and leaves gaps as long as the dashes', () => {
    expect(dashes([{ x: 0, y: 0 }, { x: 25, y: 0 }], 5)).toEqual([[{ x: 0, y: 0 }, { x: 5, y: 0 }], [{ x: 10, y: 0 }, { x: 15, y: 0 }], [{ x: 20, y: 0 }, { x: 25, y: 0 }]]);
    expect(dashes([{ x: 0, y: 0 }, { x: 18, y: 0 }], 5)).toHaveLength(2);
  });

  it('goes round corners', () => {
    const [first, second, ...rest] = dashes([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 20 }], 6);
    expect(first).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }]);
    expect(second).toEqual([{ x: 4, y: 8 }, { x: 4, y: 14 }]);
    expect(rest).toEqual([[{ x: 4, y: 20 }]].filter(([point]) => point.y < 20));
    for (const dash of [first, second]) expect(lengthOf(dash)).toBe(6);
  });

  it('is nothing on a way without length', () => {
    expect(dashes([{ x: 1, y: 1 }], 5)).toEqual([]);
  });
});
