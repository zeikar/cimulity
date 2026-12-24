import { describe, expect, it } from 'vitest';
import { Turn, type Direction } from '../../turn';
import { ZONE_SIGNS, hasSlopeMark, zoneBorder } from './zoneMarks';

describe('zoneBorder', () => {
  it('is a line at every side where the area ends', () => {
    expect(zoneBorder(() => true)).toEqual([]);
    expect(zoneBorder(() => false)).toHaveLength(4);
    const [line, ...others] = zoneBorder((dx) => dx < 1);
    expect(others).toEqual([]);
    expect(Math.min(...line.map(([u]) => u))).toBeCloseTo(0.93);
  });

  it('closes the corner where the area turns inwards', () => {
    const [corner, ...others] = zoneBorder((dx, dy) => !(dx === 1 && dy === 1));
    expect(others).toEqual([]);
    for (const [u, v] of corner) expect(Math.min(u, v)).toBeGreaterThan(0.9);
  });
});

describe('hasSlopeMark', () => {
  const steep = new Set(['0,0', '1,0', '2,0', '0,1', '1,1', '2,1', '5,2', '7,7', '8,8']);
  const marks = (direction: Direction) => {
    const turn = new Turn(direction, 10, 10);
    const isSteep = (x: number, y: number) => { const core = turn.coreTile({ x, y }); return steep.has(`${core.x},${core.y}`); };
    return Array.from({ length: 100 }, (_, i) => ({ x: i % 10, y: Math.floor(i / 10) }))
      .filter(({ x, y }) => hasSlopeMark((dx, dy) => isSteep(x + dx, y + dy), turn.coreTile({ x, y })))
      .map((tile) => { const { x, y } = turn.coreTile(tile); return `${x},${y}`; }).sort();
  };

  it('lies on every second uneven tile of an area, on each lone one, and on no other', () => {
    expect(marks(0)).toEqual(['0,0', '1,1', '2,0', '5,2', '7,7', '8,8']);
  });

  it.each([1, 2, 3] as const)('stays on its tile, seen from side %i', (direction) => {
    expect(marks(direction)).toEqual(marks(0));
  });
});

describe('ZONE_SIGNS', () => {
  it('differ in shape and fit on a tile', () => {
    const signs = Object.values(ZONE_SIGNS);
    expect(new Set(signs.map((sign) => JSON.stringify(sign))).size).toBe(3);
    for (const [x, y] of signs.flat(2)) expect(Math.abs(x) / 32 + Math.abs(y) / 16).toBeLessThan(0.8);
  });
});
