import { describe, expect, it } from 'vitest';
import { roadAutoTile } from './roadAutoTile';
import { roadSurface, type TilePoint } from './roadSurface';

const surface = (...neighbors: [number, number][]) =>
  roadSurface(roadAutoTile((dx, dy) => neighbors.some(([x, y]) => x === dx && y === dy)));

/** Shoelace. */
const area = (points: TilePoint[]) =>
  Math.abs(points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * y, 0)) / 2;

/** What lies on one side of the tile: on x = `at` for axis 0, on y = `at` for axis 1. */
const reach = (parts: TilePoint[][], axis: 0 | 1, at: 0 | 1) =>
  parts.flat().filter((p) => p[axis] === at).map((p) => p[1 - axis]).sort();

describe('roadSurface', () => {
  it('reaches exactly the sides where the road goes on', () => {
    const parts = surface([0, -1], [1, 0]);
    expect(reach(parts, 1, 0)).toHaveLength(2);
    expect(reach(parts, 0, 1)).toHaveLength(2);
    expect(reach(parts, 1, 1)).toEqual([]);
    expect(reach(parts, 0, 0)).toEqual([]);
  });

  it('is as wide as asked for', () => {
    const road = roadAutoTile((dx, dy) => dx === 0 && dy !== 0);
    const width = (parts: TilePoint[][]) => { const [a, b] = reach(parts, 1, 0); return b - a; };
    expect([width(roadSurface(road)), width(roadSurface(road, 0.2))].map((w) => Number(w.toFixed(6)))).toEqual([0.63, 0.4]);
  });

  it('meets the next tile without a step', () => {
    const [north, south, east, west] = ([[0, -1], [0, 1], [1, 0], [-1, 0]] as [number, number][]).map((n) => surface(n));
    expect(reach(north, 1, 0)).toEqual(reach(south, 1, 1));
    expect(reach(west, 0, 0)).toEqual(reach(east, 0, 1));
  });

  it('draws a straight road as one strip of even width, with parts that do not overlap', () => {
    const parts = surface([0, -1], [0, 1]);
    const width = Math.max(...parts.flat().map(([x]) => x)) - Math.min(...parts.flat().map(([x]) => x));
    expect(parts.reduce((sum, part) => sum + area(part), 0)).toBeCloseTo(width);
  });

  it('cuts the corner of a road that climbs in steps', () => {
    // (0,-1) and (1,0) carry on, and so does the staircase beyond them.
    const parts = surface([0, -1], [1, 0], [-1, -1], [1, 1]);
    expect(parts).toHaveLength(1);
    expect(reach(parts, 1, 0)).toHaveLength(2);
    expect(reach(parts, 0, 1)).toHaveLength(2);
    // Convex: the sum of the triangles from one corner is the whole.
    const [a, b, c, d] = parts[0];
    expect(area([a, b, c]) + area([a, c, d])).toBeCloseTo(area(parts[0]));
  });

  it('shows a road without neighbours as a patch', () => {
    expect(surface()).toHaveLength(1);
  });
});
