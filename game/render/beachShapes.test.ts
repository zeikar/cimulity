import { describe, expect, it } from 'vitest';
import type { TileCoord } from '../types/coordinates';
import { BEACH_PAINTS, BEACH_SCENES, beachShapes } from './beachShapes';
import { fracToLocal } from './visuals/polygon/massingGeometry';

const WAYS: TileCoord[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
const all = BEACH_SCENES.flatMap((kind) => WAYS.flatMap((way) => [1, 2].flatMap((rise) => Array.from({ length: BEACH_PAINTS }, (_, paint) => ({ kind, way, rise, paint, shapes: beachShapes(kind, way, rise, paint) })))));

describe('beachShapes', () => {
  it('stays small and at its place, so that it hides neither the shore nor the homes behind it', () => {
    for (const { kind, way, rise, shapes } of all) {
      const out = kind === 'swimmer' ? 0.9 : 0.3, middle = fracToLocal(0.5 + way.x * out, 0.5 + way.y * out, 0);
      const points = shapes.flatMap((shape) => shape.points);
      expect(Math.max(...points.map(({ x }) => Math.abs(x - middle.x))), kind).toBeLessThan(22);
      expect(Math.max(...points.map(({ y }) => y - middle.y)), kind).toBeLessThan(10);
      expect(Math.max(...points.map(({ y }) => middle.y - y)), kind).toBeLessThan(20 + 4 * rise);
    }
  });

  it('is another drawing for each kind, side and paint, and the same each time', () => {
    for (const rise of [1, 2]) {
      const drawings = all.filter((one) => one.rise === rise).map(({ shapes }) => JSON.stringify(shapes));
      expect(new Set(drawings).size).toBe(drawings.length);
    }
    const { kind, way, rise, paint, shapes } = all[0];
    expect(beachShapes(kind, way, rise, paint)).toEqual(shapes);
  });

  it('has the swimmer in the water, and the others on the sand', () => {
    for (const { kind, way, shapes } of all.filter(({ rise }) => rise === 1)) {
      // How far the middle of its lowest shape lies from the middle of the tile towards the water, which begins at 0.5.
      const { points } = shapes[0], along = fracToLocal(way.x, way.y, 0), zero = fracToLocal(0.5, 0.5, 6);
      const [x, y] = [points.reduce((sum, p) => sum + p.x, 0) / points.length - zero.x, points.reduce((sum, p) => sum + p.y, 0) / points.length - zero.y];
      expect((x * along.x + y * along.y) / (along.x ** 2 + along.y ** 2) > 0.5, kind).toBe(kind === 'swimmer');
    }
  });

  it('draws a castle and its bucket from the back to the front, from every side', () => {
    for (const { way, rise, shapes } of all.filter(({ kind }) => kind === 'castle')) {
      const lowest = (some: typeof shapes) => Math.max(...some.flatMap(({ points }) => points.map(({ y }) => y)));
      // After the shadow and the sand below it. A tower and the bucket are three shapes each.
      expect(lowest(shapes.slice(-3)), `${way.x},${way.y} ${rise}`).toBe(lowest(shapes.slice(2)));
    }
  });
});
