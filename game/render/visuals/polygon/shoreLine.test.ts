import { describe, expect, it } from 'vitest';
import type { TilePoint } from '../../roadSurface';
import { Turn, type Direction } from '../../turn';
import { isShore, rockParts, shoreParts, type VertexHeight } from './shoreLine';

/** A lake of 3 by 3 water tiles in flat land; its corners are at 0. */
const lake: VertexHeight = (x, y) => (x >= 4 && x <= 7 && y >= 4 && y <= 7 ? 0 : 1);
const from = (height: VertexHeight, x: number, y: number): VertexHeight => (dx, dy) => height(x + dx, y + dy);
const area = (loops: TilePoint[][]) => loops.reduce((sum, loop) => sum + Math.abs(loop.reduce((twice, [u, v], i) => {
  const [nu, nv] = loop[(i + 1) % loop.length];
  return twice + u * nv - nu * v;
}, 0)) / 2, 0);
/** Where the outline of `loops` meets the side u = `at`. */
const onSide = (loops: TilePoint[][], at: number) => loops.flat().filter(([u]) => Math.abs(u - at) < 1e-9).map(([, v]) => +v.toFixed(6)).sort();

describe('shoreParts', () => {
  it('is only for tiles near both land and water', () => {
    expect(isShore(from(lake, 3, 5))).toBe(true);
    expect(isShore(from(lake, 10, 5))).toBe(false);
    expect(isShore(() => 0)).toBe(false);
  });

  it('covers the middle of a lake with water, and puts water in foam and foam in sand', () => {
    expect(area(shoreParts(5, 5, from(lake, 5, 5)).water)).toBeCloseTo(1, 6);
    for (let y = 2; y < 9; y++) for (let x = 2; x < 9; x++) {
      const { sand, foam, water } = shoreParts(x, y, from(lake, x, y));
      expect(area(sand)).toBeGreaterThanOrEqual(area(water) - 1e-6);
      expect(area(sand)).toBeGreaterThanOrEqual(area(foam) - 1e-6);
      for (const [u, v] of [sand, foam, water].flat(2)) expect(Math.min(u, v, 1 - u, 1 - v)).toBeGreaterThan(-1e-9);
    }
  });

  it('meets the next tile at the same places', () => {
    for (let y = 2; y < 9; y++) for (let x = 2; x < 8; x++) {
      const [here, next] = [shoreParts(x, y, from(lake, x, y)), shoreParts(x + 1, y, from(lake, x + 1, y))];
      for (const part of ['sand', 'foam', 'water'] as const) {
        const inside = (values: number[]) => values.filter((v) => v > 0.001 && v < 0.999);
        expect(inside(onSide(here[part], 1)), `${part} of ${x},${y}`).toEqual(inside(onSide(next[part], 0)));
      }
    }
  });

  it('is as wide at each place from every side', () => {
    const size = 11;
    const areas = ([0, 1, 2, 3] as Direction[]).map((direction) => {
      const turn = new Turn(direction, size, size);
      return Array.from({ length: size * size }, (_, i) => {
        const { x, y } = turn.tile({ x: i % size, y: Math.floor(i / size) });
        const { sand, foam, water } = shoreParts(x, y, (dx, dy) => {
          const core = turn.corePoint({ x: x + dx, y: y + dy });
          return lake(core.x, core.y);
        }, turn);
        return [sand, foam, water].map(area);
      }).flat();
    });
    for (const other of areas.slice(1)) other.forEach((value, i) => expect(value).toBeCloseTo(areas[0][i], 4));
  });

  it('cuts the corners of the lake', () => {
    expect(area(shoreParts(4, 4, from(lake, 4, 4)).water)).toBeLessThan(1);
  });
});

describe('rockParts', () => {
  it('covers high ground and leaves low ground alone', () => {
    expect(rockParts(() => 3)).toEqual([]);
    expect(area(rockParts(() => 6))).toBeCloseTo(1, 6);
    const part = area(rockParts((x) => (x > 0 ? 5 : 4)));
    expect(part).toBeGreaterThan(0.1);
    expect(part).toBeLessThan(0.9);
  });
});
