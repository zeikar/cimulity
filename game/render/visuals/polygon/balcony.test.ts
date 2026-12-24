import { describe, expect, it } from 'vitest';
import { BALCONY, HOME_WALLS } from '../style/buildingColors';
import { LEAF } from '../style/sharedColors';
import { BALCONY_PAST, balcony, balconyColor, recess } from './balcony';
import { BuildingKit } from './buildingKit';

const RECT = { x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 };
const COLOR = BALCONY.onPale;
const xs = (kit: BuildingKit) => kit.shapes.flatMap(({ points }) => points.map(({ x }) => x));

describe('balconies', () => {
  it('stand out from the outline of the building on both walls', () => {
    const bare = new BuildingKit('normal', 0);
    bare.box(RECT, 0, 40, 0xffffff, 0xffffff);
    const kit = new BuildingKit('normal', 0);
    const { sw, se } = kit.box(RECT, 0, 40, 0xffffff, 0xffffff);
    const past = BALCONY_PAST / sw.tiles;
    balcony(kit, sw, -past, 0.5, 12, { color: COLOR });
    balcony(kit, se, 0.5, 1 + past, 12, { color: COLOR });
    expect(Math.min(...xs(kit))).toBeLessThan(Math.min(...xs(bare)) - 3);
    expect(Math.max(...xs(kit))).toBeGreaterThan(Math.max(...xs(bare)) + 3);
  });

  it('about one in four has plants, always the same ones', () => {
    const isPlanted = (seed: number) => {
      const kit = new BuildingKit('normal', 0);
      balcony(kit, kit.walls(RECT, 0, 40).sw, 0.1, 0.9, 12, { color: COLOR, seed });
      return kit.shapes.some(({ color }) => color === LEAF.light);
    };
    const planted = Array.from({ length: 400 }, (_, seed) => isPlanted(seed));
    expect(planted.filter(Boolean).length / 400).toBeCloseTo(0.25, 1);
    expect(Array.from({ length: 400 }, (_, seed) => isPlanted(seed))).toEqual(planted);
  });

  it('the wall behind a column of them is darker than the wall beside it', () => {
    const kit = new BuildingKit('normal', 0);
    recess(kit, kit.walls(RECT, 0, 40).se, 0.2, 0.8, 12, 0xffffff);
    expect(kit.shapes[0].color & 255).toBeLessThan(0xe0);
  });

  it('are cream on pale walls and peach on brick', () => {
    expect(balconyColor(HOME_WALLS[0][2])).toBe(BALCONY.onBrick);
    for (const wall of HOME_WALLS[1]) expect(balconyColor(wall)).toBe(BALCONY.onPale);
  });
});
