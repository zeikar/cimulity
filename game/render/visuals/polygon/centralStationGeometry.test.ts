import { describe, it, expect } from 'vitest';
import {
  STATION_HALL,
  STATION_HALL_RISE_PX,
  STATION_HALL_WALL_PX,
  STATION_TOWER,
  STATION_TOWERS,
  centralStationFaces,
  centralStationShapes,
  onWall,
  stationMasses,
  wallArch,
  wallBand,
} from './centralStationGeometry';
import { MAX_BUILDING_LIFT_PX } from '../../viewportCulling';
import { frontmostAt, silhouetteOf } from '../../buildingPick';
import { fracToLocal, massingBoxFaces, type Point } from './massingGeometry';

const WALL = [{ x: 10, y: 0 }, { x: 0, y: 5 }, { x: 0, y: 45 }, { x: 10, y: 40 }];

const middle = fracToLocal((STATION_TOWER.x0 + STATION_TOWER.x1) / 2, (STATION_TOWER.y0 + STATION_TOWER.y1) / 2, 0);
/** Of the tip, above the ground in the middle of the tower. */
const heightOf = (tower: (typeof STATION_TOWERS)[number]) => middle.y - Math.min(...centralStationShapes(tower).flatMap(({ points }) => points.map(({ y }) => y)));

describe('station massing', () => {
  it.each(STATION_TOWERS)('the tower of kind %s is at least twice as high as the hall ridge, and about as high as the others', (tower) => {
    expect(heightOf(tower)).toBeGreaterThanOrEqual(2 * (STATION_HALL_WALL_PX + STATION_HALL_RISE_PX));
    expect(heightOf(tower)).toBeLessThan(MAX_BUILDING_LIFT_PX);
    expect(Math.abs(heightOf(tower) - heightOf('clock'))).toBeLessThan(12);
  });

  it('the tower stands behind the hall without overlapping it, and both stay inside the 2x2 lot', () => {
    expect(STATION_TOWER.y1).toBeLessThan(STATION_HALL.y0);
    for (const { x0, y0, x1, y1 } of [STATION_TOWER, STATION_HALL]) {
      expect(Math.min(x0, y0)).toBeGreaterThan(0);
      expect(Math.max(x1, y1)).toBeLessThan(2);
    }
  });

  it('has a hall and a tower that cast a shadow, whichever tower it is', () => {
    for (const tower of STATION_TOWERS) {
      const [hall, own] = stationMasses(tower);
      expect(hall.rect).toBe(STATION_HALL);
      expect(own.rect).toBe(STATION_TOWER);
      expect(own.top).toBeGreaterThan(2 * hall.top);
      expect(own.top).toBeLessThan(heightOf(tower));
    }
  });
});

describe.each(STATION_TOWERS)('centralStationFaces with the tower of kind %s', (kind) => {
  const { tower, hall } = centralStationFaces(kind);
  const covers = (x: number, y: number) =>
    frontmostAt({ x, y }, [{ silhouette: silhouetteOf(centralStationShapes(kind)), at: { x: 0, y: 0 }, z: 1, tile: { x: 7, y: 8 } }]) !== null;

  it('ends in one tip over the middle of the tower', () => {
    const tip = tower.top.kind === 'dome' ? tower.top.tip[1] : tower.top.left[0];
    expect(tip.x).toBeCloseTo(middle.x, 6);
    if (tower.top.kind === 'roof') expect(tower.top.right[0]).toEqual(tip);
    // The tip must be higher than all walls, or a hidden face would show.
    expect(tip.y).toBeLessThan(Math.min(...[tower.left, tower.right].flat().map((p) => p.y)));
  });

  it('each clock is centred 14 px below the top of its wall and fits inside it', () => {
    [tower.left, tower.right].forEach((wall, i) => {
      const clock = tower.clocks[i];
      const center = onWall(wall, 0.5, 14);
      expect(clock.center.x).toBeCloseTo(center.x, 6);
      expect(clock.center.y).toBeCloseTo(center.y, 6);
      const xs = wall.map((p) => p.x);
      for (const p of [...clock.outline, ...clock.hands]) {
        expect(p.x).toBeGreaterThan(Math.min(...xs));
        expect(p.x).toBeLessThan(Math.max(...xs));
      }
    });
  });

  it('the hall is gabled at its south-east end, and the same with every tower', () => {
    expect(hall.gable.side).toBe('SE');
    expect(hall).toEqual(centralStationFaces('clock').hall);
  });

  it('is picked by all that is drawn, also by the edge around it, and not beside it', () => {
    const { x, y } = tower.top.kind === 'dome' ? tower.top.tip[1] : tower.top.left[0];
    if (kind !== 'spire') {
      expect(covers(x, y - (kind === 'clock' ? 0.4 : -0.4))).toBe(true);
      expect(covers(x, y - 6)).toBe(false);
    }
    // Where only the low roof of the clock tower has walls below it.
    const { top } = massingBoxFaces(STATION_TOWER, 0, 88);
    expect(covers(top[1].x - 1, top[1].y)).toBe(kind === 'clock');
  });
});

describe('the pointed roof', () => {
  it('carries a flag that hangs at its pole, and both are picked', () => {
    const { top } = centralStationFaces('spire').tower;
    if (top.kind !== 'roof' || top.spire === null) throw new Error('no flag');
    const { pole: [foot, head], cloth } = top.spire;
    expect(foot).toEqual(top.left[0]);
    expect(cloth.filter(({ x }) => Math.abs(x - head.x) < 0.01).length).toBeGreaterThanOrEqual(2);
    expect(cloth.every(({ y }) => y >= head.y && y < foot.y)).toBe(true);
    const target = { silhouette: silhouetteOf(centralStationShapes('spire')), at: { x: 0, y: 0 }, z: 1, tile: { x: 7, y: 8 } };
    const inside: Point = { x: cloth.reduce((sum, p) => sum + p.x, 0) / cloth.length, y: cloth.reduce((sum, p) => sum + p.y, 0) / cloth.length };
    for (const point of [inside, { x: foot.x, y: foot.y - 2 }]) expect(frontmostAt(point, [target])).toEqual({ x: 7, y: 8 });
  });
});

describe('the dome', () => {
  it('has its shade at the left, within what it is the shade of', () => {
    const { top } = centralStationFaces('dome').tower;
    if (top.kind !== 'dome') throw new Error('no dome');
    for (const { all, shade } of [top.storey, top.cornice, top.dome, top.snow, top.lantern, top.lanternRoof]) {
      const box = (points: Point[]) => [Math.min(...points.map(({ x }) => x)), Math.max(...points.map(({ x }) => x)), Math.min(...points.map(({ y }) => y)), Math.max(...points.map(({ y }) => y))];
      const [whole, part] = [box(all), box(shade)];
      expect(part[0]).toBeCloseTo(whole[0], 6);
      expect(part[1]).toBeLessThan(whole[1] - 1);
      expect(part[2]).toBeGreaterThanOrEqual(whole[2] - 0.01);
      expect(part[3]).toBeLessThanOrEqual(whole[3] + 0.01);
    }
  });
});

describe('wall helpers', () => {
  it('onWall follows the slope of the wall top', () => {
    expect(onWall(WALL, 0.5, 10)).toEqual({ x: 5, y: 12.5 });
  });

  it('wallBand spans the whole wall between two depths', () => {
    expect(wallBand(WALL, 2, 4)).toEqual([{ x: 10, y: 2 }, { x: 0, y: 7 }, { x: 0, y: 9 }, { x: 10, y: 4 }]);
  });

  it('wallArch starts and ends on the sill and peaks at the crown in the middle', () => {
    const arch = wallArch(WALL, 0.2, 0.8, 6, 30, 5);
    expect(arch[0]).toEqual(onWall(WALL, 0.2, 30));
    expect(arch[arch.length - 1]).toEqual(onWall(WALL, 0.8, 30));
    const crown = arch[(arch.length - 1) / 2];
    expect(crown.x).toBeCloseTo(onWall(WALL, 0.5, 6).x, 6);
    expect(crown.y).toBeCloseTo(onWall(WALL, 0.5, 6).y, 6);
  });
});
