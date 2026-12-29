import { describe, expect, it } from 'vitest';
import type { TilePoint } from '../../roadSurface';
import { Turn, type Direction } from '../../turn';
import { aboveRock, hasRock, isShore, ledgesOf, shoreParts, type LedgeParts, type VertexHeight } from './shoreLine';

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

describe('ledgesOf', () => {
  const PARTS = ['shadow', 'line', 'side', 'sunny', 'lip', 'top'] as const satisfies readonly (keyof LedgeParts)[];
  /** Rock of 4 by 4 tiles, one step above the land, with 2 by 2 tiles in its middle one step higher. */
  const hill: VertexHeight = (x, y) => 4 + [[4, 8], [5, 7]].filter(([a, b]) => x >= a && x <= b && y >= a && y <= b).length;
  const at = (x: number, y: number) => ledgesOf(from(hill, x, y));

  it('leaves low ground alone, and draws only the top of level rock', () => {
    expect(ledgesOf(() => 3)).toEqual([]);
    expect(ledgesOf(() => 4)).toEqual([]);
    for (const height of [5, 6, 8]) {
      const ledges = ledgesOf(() => height);
      expect(ledges).toHaveLength(1);
      expect(area(ledges[0].top)).toBeCloseTo(1, 6);
      expect([...ledges[0].line, ...ledges[0].side, ...ledges[0].shadow]).toEqual([]);
    }
  });

  it('covers a part of the tile at an edge, so that the edge can be round', () => {
    const [{ line }] = ledgesOf((x) => (x > 0 ? 5 : 4));
    expect(area(line)).toBeGreaterThan(0.1);
    expect(area(line)).toBeLessThan(0.9);
  });

  it('tells rock on a tile from rock that is only near by', () => {
    // From the west: far from the rock, right beside it, its edge and its level part.
    expect([1, 2, 3, 4, 5].map((x) => hasRock(from(hill, x, 6)))).toEqual([false, false, true, true, true]);
    expect(ledgesOf(from(hill, 2, 6))).not.toEqual([]);
  });

  it('shows a side as high all along the edges that face the viewer, the one to the right in the sun, and only a line along the others', () => {
    /** Of the rock on a tile, how much is side, and how much of that lies in the sun. */
    const shares = (height: VertexHeight) => {
      const [{ line, side, sunny, lip }] = ledgesOf(height);
      const seen = area(side) - area(lip);
      return { rim: area(line) - area(side), seen, sun: area(sunny) > 0 ? 1 : 0 };
    };
    const [east, south, west, north] = [(x: number) => (x < 1 ? 5 : 4), (_: number, y: number) => (y < 1 ? 5 : 4), (x: number) => (x > 0 ? 5 : 4), (_: number, y: number) => (y > 0 ? 5 : 4)].map(shares);
    // On the screen the east side of a tile is the right one, and the south side the left one.
    expect(east.seen + east.rim).toBeCloseTo(0.28, 2);
    expect(south.seen).toBeCloseTo(east.seen, 6);
    expect([east.sun, south.sun]).toEqual([1, 0]);
    for (const { seen, rim } of [west, north]) {
      expect(seen).toBeLessThan(0.01);
      expect(rim).toBeGreaterThan(0.02);
    }
  });

  it('is a stair, one ledge on the other, and stays within the rock and its tile', () => {
    const edges = (x: number) => at(x, 6).filter(({ line, top }) => line.length + top.length > 0).map(({ line, top }) => [line.length > 0, area(top) > 0.99]);
    // From the west: the lower edge, the upper one on the level rock before it, and the level rock on top.
    expect([3, 4, 5].map(edges)).toEqual([[[true, false]], [[false, true], [true, false]], [[false, true]]]);
    for (let y = 2; y < 10; y++) for (let x = 2; x < 10; x++) for (const { shadow, line, side, sunny, lip, top } of at(x, y)) {
      if (area(top) < 0.99) for (const [inner, outer] of [[side, line], [sunny, side], [lip, side], [top, lip]]) expect(area(inner)).toBeLessThanOrEqual(area(outer) + 1e-6);
      for (const [u, v] of [shadow, line, side, sunny, lip, top].flat(2)) expect(Math.min(u, v, 1 - u, 1 - v)).toBeGreaterThan(-1e-9);
    }
  });

  it('meets the next tile at the same places', () => {
    const inside = (values: number[]) => values.filter((v) => v > 0.001 && v < 0.999);
    let met = 0;
    for (let y = 2; y < 10; y++) for (let x = 2; x < 9; x++) for (const part of PARTS) {
      // A tile that is all top leaves out what lies below it.
      const [here, next] = [at(x, y), at(x + 1, y)].map((ledges) => ledges.flatMap((ledge) => ledge[part]));
      const [a, b] = [inside(onSide(here, 1)), inside(onSide(next, 0))];
      met += a.length;
      expect(a, `${part} of ${x},${y}`).toEqual(b);
    }
    expect(met).toBeGreaterThan(20);
  });

  it('tells how far a point is above the edge', () => {
    expect(aboveRock(() => 5, 0.5, 0.5)).toBeCloseTo(0.5, 6);
    expect(aboveRock((x) => (x > 0 ? 5 : 4), 0.5, 0.3)).toBeCloseTo(0, 6);
  });
});
