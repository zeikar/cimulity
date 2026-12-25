import { describe, expect, it } from 'vitest';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { BOARD, DUSTY_GLASS, HOLE, NO_POWER_GLASS } from '../style/buildingColors';
import { LAMP_GROUPS, LIT_SHARE, isEarly } from '../style/daylight';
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

describe('a building at night', () => {
  const draw = (condition: Condition, share?: number) => {
    const k = new BuildingKit(condition, 7);
    const { se } = k.walls({ ...RECT, y1: 4 }, 0, 200);
    for (let row = 0; row < 20; row++) k.windows(se, row * 10, row * 10 + 6, row, { lit: 0xffffff, dark: 0x808080, share });
    k.shining(() => k.flat(RECT, 200, 0x123456));
    k.flat(RECT, 210, 0x123456);
    return k.shapes;
  };
  const isLamp = ({ lamp }: Shape) => lamp !== undefined;

  it('has a lamp over three of five windows, also over all that are bright by day', () => {
    for (const share of [0.1, 0.5, 0.8]) {
      const shapes = draw('normal', share);
      const panes = shapes.slice(0, -2).filter((shape) => !isLamp(shape));
      const lamps = shapes.filter(isLamp);
      expect(Math.abs(lamps.length / panes.length - Math.max(share, LIT_SHARE))).toBeLessThan(0.08);
      const lit = new Set(lamps.map(({ points }) => points));
      expect(panes.every(({ color, points }) => color !== 0xffffff || lit.has(points))).toBe(true);
      // Right over its own pane, or a wall that is drawn later would show through.
      expect(lamps.every((lamp) => shapes[shapes.indexOf(lamp) - 1].points === lamp.points)).toBe(true);
      expect(shapes.slice(-2).map(({ lit: own }) => own === true)).toEqual([true, false]);
    }
  });

  it('has a lamp over three of five doors to a garden, which are all dark by day', () => {
    const lamps = Array.from({ length: 200 }, (_, seed) => {
      const k = new BuildingKit('normal', seed);
      for (const w of Object.values(k.walls(RECT, 0, 20))) gardenDoor(k, w, 0.5, 4, 8.5);
      return k.shapes.filter(isLamp).length;
    }).reduce((a, b) => a + b);
    expect(Math.abs(lamps / 400 - LIT_SHARE)).toBeLessThan(0.08);
  });

  it('has its lamps in two of the groups, and a street in all', () => {
    const groups = (seed: number) => {
      const k = new BuildingKit('normal', seed);
      const { se } = k.walls({ ...RECT, y1: 4 }, 0, 200);
      for (let row = 0; row < 20; row++) k.windows(se, row * 10, row * 10 + 6, row, { lit: 0xffffff, dark: 0x808080 });
      return new Set(k.shapes.flatMap(({ lamp }) => (lamp === undefined ? [] : [lamp])));
    };
    const all = Array.from({ length: 60 }, (_, seed) => groups(seed));
    expect(all.every(({ size }) => size === 2)).toBe(true);
    expect(new Set(all.flatMap((of) => [...of])).size).toBe(LAMP_GROUPS);
  });

  it('has its first lamp on until the morning, and that of each street too, so that no building with power is dark at night', () => {
    for (let seed = 0; seed < 60; seed++) {
      const k = new BuildingKit('normal', seed);
      const pane = (roll: number) => k.lampPoly([], 1, roll);
      k.atStreet(['SW'], () => pane(0.2));
      k.atStreet(['SE'], () => pane(0.8));
      pane(0.2);
      expect(k.shapes.some(({ lamp }) => isEarly(lamp!))).toBe(false);
    }
  });

  it('is dark without power or people', () => {
    for (const shapes of [draw('unpowered'), draw('derelict')]) expect(shapes.filter((shape) => isLamp(shape) || shape.lit)).toEqual([]);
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
