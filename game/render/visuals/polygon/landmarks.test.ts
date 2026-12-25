import { describe, expect, it } from 'vitest';
import { structureFootprintSize, type LandmarkType } from '@/game/core/StructureMap';
import { polygonContains } from '@/game/render/IsoTransform';
import { SIDES } from '@/game/render/streetSides';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { isEarly, isLeafy } from '../style/daylight';
import { FLOWERS, LAWN, LEAF, LEAF_2 } from '../style/sharedColors';
import { inShade } from '../style/tone';
import { PALM, drawLandmark } from './landmarks';

const TYPES: LandmarkType[] = ['botanical_garden', 'sky_tower'];
const LOOKS = TYPES.flatMap((type) => SIDES.flatMap((front) => [false, true].map((dark) => [type, front, dark] as const)));

describe('drawLandmark', () => {
  it.each(LOOKS)('%s with its front at %s, dark: %s, stays on its footprint', (type, front, dark) => {
    const { w, h } = structureFootprintSize(type);
    for (const { x, y } of drawLandmark(type, { front, dark }).shapes.flatMap((s) => s.points)) {
      expect(x).toBeLessThanOrEqual(w * 32);
      expect(x).toBeGreaterThanOrEqual(-h * 32);
      expect(x / 2 + y).toBeLessThanOrEqual(w * 32 + 0.5);
      expect(y - x / 2).toBeLessThanOrEqual(h * 32 + 0.5);
    }
  });

  it('shows another side for every turn, and is as high from each', () => {
    for (const type of TYPES) {
      const kits = SIDES.map((front) => drawLandmark(type, { front, dark: false }));
      expect(new Set(kits.map(({ shapes }) => JSON.stringify(shapes))).size).toBe(4);
      expect(new Set(kits.map(({ top }) => top)).size).toBe(1);
    }
  });

  it('the Sky Tower is the highest building of all', () => {
    expect(drawLandmark('sky_tower').top).toBeGreaterThan(MAX_BUILDING_LIFT_PX);
    expect(drawLandmark('botanical_garden').top).toBeLessThan(MAX_BUILDING_LIFT_PX);
  });

  it('its lamps burn until the morning, and without power it has none', () => {
    for (const type of TYPES) for (const front of SIDES) {
      const lamps = drawLandmark(type, { front, dark: false }).shapes.flatMap(({ lamp }) => lamp ?? []);
      expect(lamps.length).toBeGreaterThan(20);
      expect(lamps.filter(isEarly)).toEqual([]);
      expect(drawLandmark(type, { front, dark: true }).shapes.filter(({ lamp, lit }) => lamp !== undefined || lit)).toEqual([]);
    }
  });

  it('no pink flower is seen in winter: snow lies on the beds and on the water lilies', () => {
    for (const front of SIDES) for (const dark of [false, true]) {
      const { shapes } = drawLandmark('botanical_garden', { front, dark });
      const blooms = shapes.flatMap(({ points, color }, i) => (color === FLOWERS[2] ? [{ points, above: shapes.slice(i + 1) }] : []));
      // A row of a bed and two in the pool.
      expect(blooms).toHaveLength(8);
      for (const { points, above } of blooms) {
        expect(above.some((shape) => shape.snow !== undefined && points.every((point) => polygonContains(shape.points, point)))).toBe(true);
      }
    }
  });

  it('only what grows outside takes the colour of the season: no glass, and no palm under it', () => {
    for (const color of Object.values(PALM)) expect(isLeafy(color)).toBe(false);
    const outside = [LAWN, ...[LEAF, LEAF_2].flatMap(({ light, shade, line }) => [light, shade, line, inShade(shade, 0.85)])];
    for (const [type, front, dark] of LOOKS) {
      const leafy = drawLandmark(type, { front, dark }).shapes.filter(({ color, line }) => line === undefined && isLeafy(color)).map(({ color }) => color);
      expect([...new Set(leafy)].filter((color) => !outside.includes(color)).map((color) => color.toString(16))).toEqual([]);
    }
  });
});
