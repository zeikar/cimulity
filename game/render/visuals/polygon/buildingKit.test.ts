import { describe, expect, it } from 'vitest';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { BOARD, DUSTY_GLASS, HOLE, NO_POWER_GLASS } from '../style/buildingColors';
import { BuildingKit, type Condition, type Shape } from './buildingKit';
import { gardenDoor } from './recipeParts';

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

describe('a building in the evening', () => {
  const draw = (condition: Condition, evening: boolean, share?: number) => {
    const k = new BuildingKit(condition, 7, evening);
    const { se } = k.walls({ ...RECT, y1: 4 }, 0, 200);
    for (let row = 0; row < 20; row++) k.windows(se, row * 10, row * 10 + 6, row, { lit: 0xffffff, dark: 0x808080, share });
    k.shining(() => k.flat(RECT, 200, 0x123456));
    k.flat(RECT, 210, 0x123456);
    return k.shapes;
  };
  const lamps = (shapes: Shape[]) => shapes.map(({ lit }) => lit === true);

  it('has a lamp behind half of its windows, also behind all that are bright by day', () => {
    for (const share of [0.1, 0.5, 0.8]) {
      const [day, evening] = [draw('normal', false, share), draw('normal', true, share)];
      const lit = lamps(evening);
      const windows = lit.slice(0, -2);
      expect(Math.abs(windows.filter(Boolean).length / windows.length - Math.max(share, 0.5))).toBeLessThan(0.08);
      expect(day.slice(0, -2).every(({ color }, i) => color !== 0xffffff || lit[i])).toBe(true);
      expect(day.map(({ points }) => points)).toEqual(evening.map(({ points }) => points));
      expect(lit.slice(-2)).toEqual([true, false]);
    }
  });

  it('has a lamp behind half of the doors to a garden, which are all dark by day', () => {
    const count = (evening: boolean) => Array.from({ length: 200 }, (_, seed) => {
      const k = new BuildingKit('normal', seed, evening);
      for (const w of Object.values(k.walls(RECT, 0, 20))) gardenDoor(k, w, 0.5, 4, 8.5);
      return lamps(k.shapes).filter(Boolean).length;
    }).reduce((a, b) => a + b);
    expect(Math.abs(count(true) / 400 - 0.5)).toBeLessThan(0.08);
    expect(count(false)).toBe(0);
  });

  it('is dark without power or people, and has no light of its own by day', () => {
    for (const shapes of [draw('unpowered', true), draw('derelict', true), draw('normal', false)]) expect(lamps(shapes)).not.toContain(true);
    expect(draw('unpowered', true)).toEqual(draw('unpowered', false));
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
