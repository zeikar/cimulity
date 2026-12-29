import { describe, expect, it } from 'vitest';
import { sightShapes } from './sightPictures';
import { SIGHTS } from './sights';

describe('sightShapes', () => {
  it('draws each sight, unlike any other, as on a summer day', () => {
    const drawings = SIGHTS.map((sight) => {
      const shapes = sightShapes(sight, false);
      expect(shapes.length).toBeGreaterThan(20);
      expect(shapes.filter(({ lamp, snow }) => lamp !== undefined || snow !== undefined)).toEqual([]);
      expect(shapes.flatMap(({ points }) => points).every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
      return JSON.stringify(shapes);
    });
    expect(new Set(drawings).size).toBe(SIGHTS.length);
  });

  it('puts water only below a bridge that stands', () => {
    for (const sight of SIGHTS) expect(sightShapes(sight, true).length - sightShapes(sight, false).length).toBe(['truss', 'cable-stayed', 'suspension'].includes(sight) ? 1 : 0);
  });
});
