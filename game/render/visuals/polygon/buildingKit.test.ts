import { describe, expect, it } from 'vitest';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { BOARD, DUSTY_GLASS, HOLE, NO_POWER_GLASS } from '../style/buildingColors';
import { BuildingKit, type Shape } from './buildingKit';

const RECT = { x0: 0, y0: 0, x1: 1, y1: 1 };
const edgesOf = (shapes: Shape[], isRim: boolean) =>
  shapes.filter(({ line }) => line !== undefined && (line === OUTLINE_PX) === isRim).reduce((sum, { points }) => sum + points.length - 1, 0);

describe('the lines of a solid', () => {
  it.each<[string, (k: BuildingKit) => void, number, number]>([
    // [silhouette, folds]
    ['a box', (k) => k.box(RECT, 0, 20, 0xffffff, 0xffffff), 6, 3],
    ['a mansard', (k) => k.mansard(RECT, 20, 8, 0.2, 0xffffff), 6, 3],
    ['the front of a pyramid', (k) => k.hip(RECT, 20, 8, 0xffffff), 4, 1],
    ['the walls below a barrel roof', (k) => k.solid([[k.point(0, 0, 0), k.point(1, 0, 0), k.point(1, 1, 0)], [k.point(1, 1, 0), k.point(1, 0, 0), k.point(2, 0, 0)]].map((points) => [points, 0xffffff] as const)), 4, 1],
  ])('%s has every edge once', (_, draw, rims, folds) => {
    const k = new BuildingKit('normal', 1);
    draw(k);
    expect([edgesOf(k.shapes, true), edgesOf(k.shapes, false)]).toEqual([rims, folds]);
  });
});

describe('glass', () => {
  it('has one look per condition; of an abandoned building some panes are boarded and some broken', () => {
    expect(new BuildingKit('normal', 1).glass(0x123456)).toBe(0x123456);
    expect(new BuildingKit('unpowered', 1).glass(0x123456)).toBe(NO_POWER_GLASS);
    const old = new BuildingKit('derelict', 1);
    expect([0, 0.3, 0.6, 1].map((roll) => old.glass(0x123456, 1, roll))).toEqual([BOARD, HOLE, DUSTY_GLASS, DUSTY_GLASS]);
  });

  it('is mostly dusty in an abandoned building, so that a tower of glass is not black', () => {
    const k = new BuildingKit('derelict', 7);
    const { se } = k.walls({ ...RECT, y1: 4 }, 0, 200);
    for (let row = 0; row < 20; row++) k.windows(se, row * 10, row * 10 + 6, row, { lit: 0xffffff, dark: 0x808080 });
    const share = (color: number) => k.shapes.filter((shape) => shape.color === color).length / k.shapes.length;
    expect(share(DUSTY_GLASS)).toBeGreaterThan(0.4);
    expect(share(HOLE)).toBeLessThan(0.3);
    expect(share(HOLE)).toBeGreaterThan(0.1);
  });
});
