import { describe, expect, it } from 'vitest';
import type { TileCoord } from '../types/coordinates';
import { outlineLoops } from './areaOutline';

const rect = (x: number, y: number, w: number, h: number): TileCoord[] =>
  Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));

/** Each loop as the map vertices it runs through. */
const vertices = (tiles: TileCoord[]) =>
  outlineLoops(tiles).map((loop) =>
    loop.map(({ tile: { x, y }, corner }) => `${x + (corner === 1 || corner === 2 ? 1 : 0)},${y + (corner >= 2 ? 1 : 0)}`));

describe('outlineLoops', () => {
  it('runs once round a single tile', () => {
    expect(vertices([{ x: 3, y: 5 }])).toEqual([['3,5', '4,5', '4,6', '3,6']]);
  });

  it('runs round a rectangle, not round its tiles, even if a tile comes twice', () => {
    const [loop, ...more] = vertices([...rect(0, 0, 3, 2), { x: 1, y: 1 }]);
    expect(more).toHaveLength(0);
    expect(loop).toEqual(['0,0', '1,0', '2,0', '3,0', '3,1', '3,2', '2,2', '1,2', '0,2', '0,1']);
  });

  it('follows an inner corner', () => {
    const [loop, ...more] = vertices([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]);
    expect(more).toHaveLength(0);
    expect(loop).toEqual(['0,0', '1,0', '2,0', '2,1', '1,1', '1,2', '0,2', '0,1']);
  });

  it('gives a hole its own loop', () => {
    const ring = rect(0, 0, 3, 3).filter(({ x, y }) => x !== 1 || y !== 1);
    const loops = vertices(ring);
    expect(loops.map((l) => l.length).sort((a, b) => a - b)).toEqual([4, 12]);
    expect([...loops.find((l) => l.length === 4)!].sort()).toEqual(['1,1', '1,2', '2,1', '2,2']);
  });

  it('gives tiles that touch only at a corner a loop each', () => {
    expect(vertices([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toEqual([['0,0', '1,0', '1,1', '0,1'], ['1,1', '2,1', '2,2', '1,2']]);
  });

  it('every step of a loop is one tile side, and no side is drawn twice', () => {
    // A staircase, as a diagonal road is.
    const stairs = Array.from({ length: 12 }, (_, i) => ({ x: Math.ceil(i / 2), y: Math.floor(i / 2) }));
    const loops = vertices(stairs);
    const sides = loops.flatMap((loop) => loop.map((v, i) => [v, loop[(i + 1) % loop.length]]));
    for (const [a, b] of sides) {
      const [[ax, ay], [bx, by]] = [a, b].map((v) => v.split(',').map(Number));
      expect(Math.abs(ax - bx) + Math.abs(ay - by)).toBe(1);
    }
    expect(new Set(sides.map(([a, b]) => [a, b].sort().join(' '))).size).toBe(sides.length);
    expect(sides).toHaveLength(26);
  });

  it('is empty for no tiles', () => {
    expect(outlineLoops([])).toEqual([]);
  });
});
