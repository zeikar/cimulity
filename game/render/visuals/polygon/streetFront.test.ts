import { describe, expect, it } from 'vitest';
import type { Street } from '../../streetSides';
import type { Shape } from './buildingKit';
import { splitFronts } from './streetFront';
import { FORMS, canHaveTrade, drawZoneBuilding, type ZoneLook } from './zoneBuildings';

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
    const { body, frontOf } = splitFronts(all);
    expect(body).toEqual([wall, wing, onWing, beside]);
    expect(frontOf('SW')).toEqual([door, wing, onWing]);
    expect(frontOf('SE')).toEqual([other, wing, onWing]);
    expect(frontOf('away')).toEqual([]);
  });

  it('has what one can see through instead of the body, for every street, or it would be drawn twice', () => {
    const wall = square(0, 0, 100);
    const door = square(10, 10, 10, { front });
    const shadow = square(15, 15, 20, { alpha: 0.3 });
    const box = square(30, 30, 10, { outline: true });
    const shadowBeside = square(60, 60, 10, { alpha: 0.3 });
    // Round the door, not over it.
    const rim: Shape = { points: [{ x: 5, y: 50 }, { x: 5, y: 5 }, { x: 50, y: 5 }, { x: 50, y: 50 }], color: 0, line: 1, alpha: 0.6 };
    const { body, frontOf } = splitFronts([wall, door, rim, shadow, box, shadowBeside]);
    expect(body).toEqual([wall, rim, shadowBeside]);
    expect(frontOf('SW')).toEqual([door, shadow, box]);
    expect(frontOf('away')).toEqual([shadow, box]);
  });

  it('knows a slanted shape beside it from one over it, and counts the width of a line', () => {
    const door = square(0, 0, 10, { front });
    const slope = (x: number, y: number, line?: number): Shape => ({ points: [{ x, y }, { x: x + 20, y: y + 20 }, { x: x + 20, y }], color: 0, line });
    const isOver = (shape: Shape) => splitFronts([door, shape]).frontOf('SW').length === 2;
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
  looks.push(...(['cinema', 'hotel', 'store', 'bank'] as const).flatMap((trade) => looks.filter((look) => canHaveTrade(look) && look.form < 2).map((look) => ({ ...look, trade }))));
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

  it('have every shape of their street, and what one can see through only once', () => {
    for (const look of looks) {
      const { shapes } = drawZoneBuilding(look);
      const { body, frontOf } = splitFronts(shapes);
      for (const street of streets) {
        const times = new Map<Shape, number>();
        for (const shape of [...body, ...frontOf(street)]) times.set(shape, (times.get(shape) ?? 0) + 1);
        const wrong = shapes.filter((shape) => {
          const count = times.get(shape) ?? 0;
          if (shape.front) return count !== (shape.front.includes(street) ? 1 : 0);
          return (shape.alpha ?? 1) < 1 || shape.outline ? count !== 1 : count < 1;
        });
        expect(wrong, `${street} ${JSON.stringify(look)}`).toEqual([]);
      }
    }
  });

  it('draw again after a turn only a small part of themselves', () => {
    const all = looks.reduce((sum, look) => sum + streets.length * points(drawZoneBuilding(look).shapes), 0);
    const again = looks.reduce((sum, look) => {
      const { shapes } = drawZoneBuilding(look);
      const { frontOf } = splitFronts(shapes);
      return sum + streets.reduce((part, street) => part + points(frontOf(street)), 0);
    }, 0);
    expect(again / all).toBeLessThan(0.18);
  });
});
