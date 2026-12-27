import { describe, expect, it } from 'vitest';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { BOARD, DUSTY_GLASS, HOLE, NO_POWER_GLASS } from '../style/buildingColors';
import { LAMP_GROUPS, LIT_SHARE, isEarly } from '../style/daylight';
import { polygonContains } from '../../IsoTransform';
import { SNOW_GROUPS } from '../style/seasons';
import { LAWN, LEAF } from '../style/sharedColors';
import { BuildingKit, type Condition, type Shape } from './buildingKit';
import { gardenDoor, roundTree } from './recipeParts';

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

describe('snow', () => {
  const snowOf = (draw: (k: BuildingKit) => void, condition: Condition = 'normal', seed = 1) => {
    const k = new BuildingKit(condition, seed);
    draw(k);
    return k.shapes.flatMap((shape, i) => (shape.snow === undefined ? [] : [{ ...shape, below: k.shapes[i - 1] }]));
  };
  /** Px from a point to the nearest edge of the polygon, or 0 inside. */
  const outside = (points: Shape['points'], p: Shape['points'][number]) => polygonContains(points, p) ? 0 : Math.min(...points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }));
  /** A box whose top is 32 px wide and 16 px high at one tile. */
  const box = (size: number) => (k: BuildingKit) => { k.box({ x0: 0, y0: 0, x1: size, y1: size }, 0, 20, 0xffffff, 0xffffff); };

  it('lies on every kind of roof, all of it on the roof below, and leaves the front eaves free', () => {
    const roofs: [string, (k: BuildingKit) => void, number][] = [
      ['a box', box(1), 1],
      ['a hip', (k) => k.hip(RECT, 20, 8, 0xffffff), 4],
      ['a mansard', (k) => k.mansard(RECT, 20, 8, 0.2, 0xffffff), 3],
      ['a gable', (k) => k.gable(RECT, 0, 20, 14, 'x', 0xffffff, 0xffffff), 1],
      ['a wedge', (k) => k.wedge(RECT, 0, 10, 20, 'x', 0xffffff, 0xffffff), 1],
    ];
    const low = (points: Shape['points']) => Math.max(...points.map((p) => p.y));
    for (const [name, draw, count] of roofs) {
      const all = snowOf(draw);
      expect(all.length, name).toBeGreaterThanOrEqual(count);
      for (const { points, below } of all) {
        // Less than a pixel, under the line round the roof or the slope in front.
        for (const point of points) expect(outside(below.points, point), name).toBeLessThan(1);
        if (points === all[all.length - 1].points) expect(low(points), name).toBeLessThan(low(below.points) - 0.5);
      }
    }
  });

  it('lies on no top under 24 px², and on no mouth of a chimney', () => {
    // Of a square the top has 1024 px² per square tile.
    expect(snowOf(box(Math.sqrt(23 / 1024)))).toHaveLength(0);
    expect(snowOf(box(Math.sqrt(25 / 1024)))).toHaveLength(1);
    const sections = [[0, 0.3, 0xffffff], [40, 0.2, 0]] as const;
    expect(snowOf((k) => k.chimney(0.5, 0.5, sections, HOLE, 6))).toHaveLength(0);
    expect(snowOf((k) => k.round(0.5, 0.5, sections, HOLE))).not.toHaveLength(0);
  });

  it('lies on a lawn, a bush and a tree only where they are too brown for the season, on an abandoned building', () => {
    const plants: ((k: BuildingKit) => void)[] = [(k) => k.flat(RECT, 20, LAWN), (k) => k.bush(0.5, 0.5, 20, 6), (k) => roundTree(k, 0.5, 0.5, 6, LEAF)];
    for (const draw of plants) expect((['normal', 'unpowered', 'derelict'] as const).map((condition) => snowOf(draw, condition).length)).toEqual([0, 0, 1]);
  });

  it('lies on a bush of any colour but not on a ball, which would lose its light', () => {
    expect(snowOf((k) => k.bush(0.5, 0.5, 20, 3, 0xffeeb4))).toHaveLength(1);
    expect(snowOf((k) => k.ball(0.5, 0.5, 20, 3, 0xffeeb4))).toHaveLength(0);
  });

  it('has no light of its own on a sign, or it would lie there in summer too', () => {
    const snow = snowOf((k) => k.shining(() => k.prop(RECT, 20, 8, 0xffffff, 0xffffff)));
    expect(snow.map(({ lit, below }) => [lit, below.lit])).toEqual([[undefined, true]]);
  });

  it('comes to all of a building at once, and to a city in every group', () => {
    const groups = Array.from({ length: 80 }, (_, seed) => new Set(snowOf((k) => k.hip(RECT, 20, 8, 0xffffff), 'normal', seed).map(({ snow }) => snow)));
    expect(groups.every(({ size }) => size === 1)).toBe(true);
    expect(new Set(groups.flatMap((of) => [...of])).size).toBe(SNOW_GROUPS);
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
