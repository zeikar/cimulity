import { describe, it, expect } from 'vitest';
import {
  STATION_HALL,
  STATION_HALL_RISE_PX,
  STATION_HALL_WALL_PX,
  STATION_TOWER,
  STATION_TOWER_CAP_PX,
  STATION_TOWER_WALL_PX,
  centralStationFaces,
  centralStationShapes,
  onWall,
  wallArch,
  wallBand,
} from './centralStationGeometry';
import { frontmostAt, silhouetteOf } from '../../buildingPick';
import { fracToLocal } from './massingGeometry';

const WALL = [{ x: 10, y: 0 }, { x: 0, y: 5 }, { x: 0, y: 45 }, { x: 10, y: 40 }];

describe('station massing', () => {
  it('the tower top is at least twice as high as the hall ridge', () => {
    expect(STATION_TOWER_WALL_PX + STATION_TOWER_CAP_PX).toBeGreaterThanOrEqual(2 * (STATION_HALL_WALL_PX + STATION_HALL_RISE_PX));
  });

  it('the tower stands behind the hall without overlapping it, and both stay inside the 2x2 lot', () => {
    expect(STATION_TOWER.y1).toBeLessThan(STATION_HALL.y0);
    for (const { x0, y0, x1, y1 } of [STATION_TOWER, STATION_HALL]) {
      expect(Math.min(x0, y0)).toBeGreaterThan(0);
      expect(Math.max(x1, y1)).toBeLessThan(2);
    }
  });
});

describe('centralStationFaces', () => {
  const { tower, hall } = centralStationFaces();

  it('both cap faces meet at one apex over the middle of the tower', () => {
    const apex = fracToLocal(0.4, 0.35, STATION_TOWER_WALL_PX + STATION_TOWER_CAP_PX);
    for (const cap of [tower.capLeft, tower.capRight]) {
      expect(cap[0].x).toBeCloseTo(apex.x, 6);
      expect(cap[0].y).toBeCloseTo(apex.y, 6);
    }
    // The apex must be the highest point drawn, or a hidden cap face would show.
    const highest = Math.min(...[tower.left, tower.right].flat().map((p) => p.y));
    expect(apex.y).toBeLessThan(highest);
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

  it('the hall is gabled at its south-east end', () => {
    expect(hall.gable.side).toBe('SE');
  });

  it('is picked by the edge drawn around it too', () => {
    const { x, y } = tower.capLeft[0];
    const target = { silhouette: silhouetteOf(centralStationShapes()), at: { x: 0, y: 0 }, z: 1, tile: { x: 7, y: 8 } };
    // Half of the 1 px edge lies above the tip of the tower.
    expect(frontmostAt({ x, y: y - 0.4 }, [target])).toEqual({ x: 7, y: 8 });
    expect(frontmostAt({ x, y: y - 6 }, [target])).toBeNull();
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
