import { describe, expect, it } from 'vitest';
import type { Mass } from '../visuals/polygon/buildingKit';
import { STATION_TOWERS, stationMasses } from '../visuals/polygon/centralStationGeometry';
import { drawCivicBuilding } from '../visuals/polygon/civicBuildings';
import { drawZoneBuilding, type ZoneLook } from '../visuals/polygon/zoneBuildings';
import { LIFT_PX, SCAFFOLD_DOWN, SCAFFOLD_UP, liftShapes, liftStands, liftsRound, type Lift } from './scaffold';

const box = (x0: number, y0: number, x1: number, y1: number, top: number): Mass => ({ rect: { x0, y0, x1, y1 }, top });
const topOf = (lifts: Lift[]) => Math.max(...lifts.map(({ z }) => z)) + LIFT_PX;
const zone = (look: Partial<ZoneLook>) => liftsRound(drawZoneBuilding({ type: 'residential', level: 1, density: 0, w: 1, h: 1, form: 0, quarter: 0, variant: 0, condition: 'normal', ...look }).masses);

describe('liftsRound', () => {
  it('stands lift on lift round a box, outside its walls, up to its roof', () => {
    const lifts = liftsRound([box(0.1, 0.2, 0.9, 1.8, 40)]);
    expect(lifts.map(({ z }) => z)).toEqual([0, LIFT_PX, 2 * LIFT_PX]);
    for (const { rect } of lifts) {
      expect(rect.x0).toBeLessThan(0.1);
      expect(rect.y0).toBeLessThan(0.2);
      expect(rect.x1).toBeGreaterThan(0.9);
      expect(rect.y1).toBeGreaterThan(1.8);
    }
  });

  it('steps in where a tower stands on a base', () => {
    const lifts = liftsRound([box(0, 0, 3, 3, 27), box(0.2, 0.2, 1.2, 1.2, 80)]);
    expect(lifts[0].rect.x1).toBeGreaterThan(3);
    expect(lifts.filter(({ z }) => z >= 27).every(({ rect }) => rect.x1 < 1.5)).toBe(true);
    expect(topOf(lifts)).toBeGreaterThan(70);
  });

  it('is one round parts that touch, also when only a third one joins them, but one for each tower that stands alone', () => {
    const rects = (masses: Mass[]) => new Set(liftsRound(masses).map(({ rect }) => rect)).size;
    expect(rects([box(0, 0, 1, 1, 30), box(2, 0, 3, 1, 30), box(1, 0, 2, 1, 30)])).toBe(1);
    expect(rects([box(0, 0, 1, 1, 30), box(2, 0, 3, 1, 30)])).toBe(2);
  });

  it('leaves out what is low or thin', () => {
    expect(liftsRound([box(0, 0, 1, 1, 6), box(0, 0, 0.2, 0.2, 50)])).toEqual([]);
    expect(liftsRound(drawCivicBuilding('park', 1, 'away').masses)).toEqual([]);
  });

  it('stands round every building, near its full height', () => {
    for (const type of ['residential', 'commercial', 'industrial'] as const) {
      for (let level = 1; level <= 5; level++) {
        const lifts = zone({ type, level });
        const roof = Math.max(...drawZoneBuilding({ type, level, density: 0, w: 1, h: 1, form: 0, quarter: 0, variant: 0, condition: 'normal' }).masses
          .filter(({ rect: { x0, x1 } }) => x1 - x0 > 0.27).map(({ top }) => top));
        expect(Math.abs(topOf(lifts) - roof), `${type} ${level}`).toBeLessThan(10);
      }
    }
    expect(topOf(zone({ type: 'commercial', level: 5, density: 2, w: 4, h: 4 }))).toBeGreaterThan(120);
  });
});

describe('liftStands', () => {
  const lifts = liftsRound([box(0, 0, 1, 1, 65)]);
  const at = (t: number) => lifts.map((lift) => liftStands(lift, topOf(lifts), t));

  it('goes up from the ground and comes down from the top, and nothing hangs in the air', () => {
    expect(at(0)).toEqual([0, 0, 0, 0, 0]);
    expect(at(SCAFFOLD_UP)).toEqual([1, 1, 1, 1, 1]);
    expect(at((SCAFFOLD_UP + SCAFFOLD_DOWN) / 2)).toEqual([1, 1, 1, 1, 1]);
    expect(at(1)).toEqual([0, 0, 0, 0, 0]);
    for (let t = 0; t <= 1; t += 0.01) at(t).forEach((stands, i, all) => { if (i > 0 && stands > 0) expect(all[i - 1]).toBeCloseTo(1); });
  });

  it.each<[string, readonly Mass[]]>([
    ...STATION_TOWERS.map((tower) => [`a Central Station with the tower of kind ${tower}`, stationMasses(tower)] as [string, Mass[]]),
    ['the fire station', drawCivicBuilding('fire_station', 1, 'away').masses],
    ['a tower on a tower on a base', [box(0, 0, 3, 3, 18), box(0.5, 0.5, 2.5, 2.5, 45), box(1, 1, 2, 2, 90)]],
  ])('reaches down to the ground also where %s steps in', (_, masses) => {
    const steps = liftsRound(masses);
    expect(new Set(steps.map(({ rect }) => rect.x1)).size).toBeGreaterThan(1);
    for (let t = 0; t <= 1; t += 0.01) {
      const seen = steps.filter((lift) => liftStands(lift, topOf(steps), t) > 0);
      for (const { rect, z } of seen) {
        const below = seen.filter((other) => other.rect.x1 === rect.x1 && other.z < z && other.z + LIFT_PX >= z - 0.01);
        expect(z === 0 || below.some((other) => liftStands(other, topOf(steps), t) >= 0.5)).toBe(true);
      }
    }
  });

  it('shows nothing before its turn or after its time', () => {
    expect([...at(-0.5), ...at(1.5)].every((stands) => stands === 0)).toBe(true);
  });
});

describe('liftShapes', () => {
  const { back, front } = liftShapes(1, 2);
  const points = (shapes: typeof back) => shapes.flatMap((shape) => shape.points);

  it('has two sides behind the building and two in front of it', () => {
    // The corners of the ground lie at y = 0 at the back, 16 to the right, 32 to the left and 48 in front.
    const lowest = (shapes: typeof back) => Math.max(...points(shapes).map(({ y }) => y));
    const highest = (shapes: typeof back) => Math.min(...points(shapes).map(({ y }) => y));
    expect([lowest(back), lowest(front)]).toEqual([32, 48]);
    expect(highest(back)).toBeLessThan(-LIFT_PX);
    expect(highest(front)).toBeGreaterThan(highest(back) + 10);
  });

  it('hangs its sheets only in front, and one can see through them', () => {
    const sheets = (shapes: typeof back) => shapes.filter(({ alpha }) => alpha !== undefined);
    expect(sheets(back)).toEqual([]);
    expect(sheets(front)).toHaveLength(2);
    expect(sheets(front).every(({ alpha }) => alpha! > 0.3 && alpha! < 0.8)).toBe(true);
  });

  it('has more poles along a longer side', () => {
    expect(liftShapes(1, 4).front.length).toBeGreaterThan(front.length);
  });
});
