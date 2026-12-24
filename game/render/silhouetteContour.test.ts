import { describe, expect, it } from 'vitest';
import { silhouetteOf, type DrawnShape } from './buildingPick';
import { polygonContains } from './IsoTransform';
import { silhouetteContours } from './silhouetteContour';
import { BuildingKit } from './visuals/polygon/buildingKit';
import { drawZoneBuilding } from './visuals/polygon/zoneBuildings';

const box = (x0: number, y0: number, x1: number, y1: number): DrawnShape => ({ points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });

describe('silhouetteContours', () => {
  it('goes once round shapes that overlap or lie inside each other', () => {
    const [loop, ...others] = silhouetteContours([box(0, 0, 20, 30), box(5, -10, 15, 10), box(3, 3, 6, 6)]);
    expect(others).toEqual([]);
    expect(loop).toEqual([
      { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: -10 }, { x: 15, y: -10 }, { x: 15, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }, { x: 0, y: 30 },
    ]);
  });

  it('has a loop for each part that stands apart, and goes round a line as wide as it is drawn', () => {
    const loops = silhouetteContours([box(0, 0, 10, 10), { points: [{ x: 30, y: 0 }, { x: 30, y: 20 }], line: 4 }]);
    expect(loops.map((loop) => [Math.min(...loop.map(({ x }) => x)), Math.max(...loop.map(({ x }) => x)), loop.length])).toEqual([[0, 10, 4], [28, 32, 4]]);
  });

  it('has one point for a corner, not one for each end of the outlines that meet there', () => {
    const kit = new BuildingKit('normal', 1);
    kit.box({ x0: 0, y0: 0, x1: 1, y1: 1 }, 0, 40, 0xffffff, 0xffffff);
    expect(silhouetteContours(kit.shapes).map((loop) => loop.length)).toEqual([6]);
  });

  it.each(['residential', 'commercial', 'industrial'] as const)('holds every corner of a building (%s) with a fraction of its points', (type) => {
    for (let form = 0; form < 5; form++) for (const density of [0, 1, 2] as const) {
      const { shapes } = silhouetteOf(drawZoneBuilding({ type, level: 5, density, w: 2, h: 2, form, quarter: form % 4, variant: form, condition: 'normal' }).shapes);
      const loops = silhouetteContours(shapes);
      const points = shapes.flatMap((shape) => shape.points);
      expect(loops.flat().length).toBeLessThan(points.length / 4);
      // Some lie on the line itself, which is straightened, but none a pixel outside of it.
      const near = ({ x, y }: { x: number; y: number }) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]].map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
      expect(points.filter((p) => !near(p).some((q) => loops.some((loop) => polygonContains(loop, q))))).toEqual([]);
    }
  });
});
