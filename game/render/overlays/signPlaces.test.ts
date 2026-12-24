import { describe, expect, it } from 'vitest';
import { signPlaces } from './signPlaces';

const rect = (x0: number, y0: number, w: number, h: number) =>
  Array.from({ length: w * h }, (_, i) => ({ x: x0 + (i % w), y: y0 + Math.floor(i / w) }));

describe('signPlaces', () => {
  it('has one sign for a small area, in its middle, wherever the area lies', () => {
    for (const [x, y] of [[0, 0], [3, 3], [7, 2]]) expect(signPlaces(rect(x, y, 3, 3))).toEqual([{ x: x + 1, y: y + 1 }]);
    expect(signPlaces([{ x: 5, y: 5 }])).toEqual([{ x: 5, y: 5 }]);
  });

  it('has one for each of two areas that only touch at a corner', () => {
    expect(signPlaces([...rect(0, 0, 2, 2), ...rect(2, 2, 2, 2)])).toHaveLength(2);
  });

  it('has one per block of a large area, and at least one for a thin one', () => {
    expect(signPlaces(rect(4, 4, 12, 8))).toHaveLength(6);
    const line = signPlaces(rect(1, 1, 30, 1));
    expect(line).toHaveLength(1);
    expect(line[0].y).toBe(1);
  });

  it('avoids a place where a sign would cover something, unless there is no other', () => {
    expect(signPlaces(rect(0, 0, 3, 1), ({ x }) => x !== 1)).toEqual([{ x: 0, y: 0 }]);
    expect(signPlaces(rect(0, 0, 3, 1), () => false)).toEqual([{ x: 1, y: 0 }]);
  });

  it('only names tiles that it was given', () => {
    const ring = rect(0, 0, 5, 5).filter(({ x, y }) => x === 0 || y === 0 || x === 4 || y === 4);
    for (const place of signPlaces(ring)) expect(ring).toContainEqual(place);
  });
});
