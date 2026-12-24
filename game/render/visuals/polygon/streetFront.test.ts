import { describe, expect, it } from 'vitest';
import type { Street } from '../../streetSides';
import type { Shape } from './buildingKit';
import { bodyShapes, frontShapes } from './streetFront';
import { FORMS, drawZoneBuilding, type ZoneLook } from './zoneBuildings';

const square = (x: number, y: number, size: number, more: Partial<Shape> = {}): Shape => ({
  points: [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }], color: 0, ...more,
});
const front: Street[] = ['SW'];

describe('the front of a building', () => {
  it('is drawn with what covers it, and what covers that, but with nothing below or beside it', () => {
    const wall = square(0, 0, 100);
    const door = square(10, 10, 10, { front });
    const other = square(10, 10, 10, { front: ['SE'] });
    const wing = square(15, 15, 20);
    const onWing = square(30, 30, 10);
    const beside = square(60, 60, 10);
    const all = [wall, door, other, wing, onWing, beside];
    expect(bodyShapes(all)).toEqual([wall, wing, onWing, beside]);
    expect(frontShapes(all, 'SW')).toEqual([door, wing, onWing]);
    expect(frontShapes(all, 'away')).toEqual([]);
  });

  it('knows a slanted shape beside it from one over it, and counts the width of a line', () => {
    const door = square(0, 0, 10, { front });
    const slope = (x: number, y: number, line?: number): Shape => ({ points: [{ x, y }, { x: x + 20, y: y + 20 }, { x: x + 20, y }], color: 0, line });
    const isOver = (shape: Shape) => frontShapes([door, shape], 'SW').length === 2;
    expect([slope(11, 0), slope(5, -10), slope(5, 0), slope(11, 0, 4)].map(isOver)).toEqual([false, false, true, true]);
  });
});

describe('the zone buildings', () => {
  const streets: Street[] = ['away', 'SW', 'SE', 'SW+SE'];
  const looks = (['residential', 'commercial', 'industrial'] as const).flatMap((type) => Array.from({ length: FORMS }, (_, form) => (
    ([[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [5, 1], [5, 2]] as const).flatMap(([level, density]) => ([[1, 1], [2, 1], [1, 2], [2, 2], [4, 2]] as const).flatMap(([w, h]) => [0, 3].map(
      (variant): ZoneLook => ({ type, form, level, density, w, h, variant, quarter: variant % 4, condition: 'normal' }),
    )))
  )).flat());
  const points = (shapes: Shape[]) => shapes.reduce((sum, shape) => sum + shape.points.length, 0);

  it('have an entrance on every wall at a street, and none on the other', () => {
    for (const look of looks) {
      const { shapes } = drawZoneBuilding(look);
      const own = (street: Street) => shapes.filter((shape) => shape.front?.includes(street));
      const [away, sw, se, corner] = streets.map(own);
      const name = JSON.stringify(look);
      expect(sw.length, name).toBeGreaterThan(0);
      expect(se.length, name).toBeGreaterThan(0);
      expect(sw.some((shape) => se.includes(shape)), name).toBe(false);
      expect(away.some((shape) => sw.includes(shape) || se.includes(shape)), name).toBe(false);
      // On a corner both walls have theirs. A villa keeps to one porch, and an office to one sign.
      for (const side of ['SW', 'SE'] as const) expect(corner.some(({ front: at }) => at?.length === 2 && at.includes(side)), name).toBe(true);
    }
  });

  it('draw again after a turn only a small part of themselves', () => {
    const all = looks.reduce((sum, look) => sum + streets.length * points(drawZoneBuilding(look).shapes), 0);
    const again = looks.reduce((sum, look) => {
      const { shapes } = drawZoneBuilding(look);
      return sum + streets.reduce((part, street) => part + points(frontShapes(shapes, street)), 0);
    }, 0);
    expect(again / all).toBeLessThan(0.15);
  });
});
