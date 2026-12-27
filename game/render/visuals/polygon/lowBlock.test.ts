import { describe, expect, it } from 'vitest';
import { structureFootprintSize } from '@/game/core/StructureMap';
import { polygonContains } from '@/game/render/IsoTransform';
import { drawLowBlock } from './lowBlock';
import { massingBoxFaces } from './massingGeometry';

const TYPES = ['central_station', 'power_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school', 'botanical_garden', 'sky_tower'] as const;
/** Of the plain block: its faces and their lines. */
const BLOCK_SHAPES = drawLowBlock(1, 1).shapes.length;

describe('drawLowBlock', () => {
  it('gives every structure a sign of its own, all of it on the roof', () => {
    const signs = TYPES.map((type) => {
      const size = structureFootprintSize(type).w;
      const sign = drawLowBlock(size, size, type).shapes.slice(BLOCK_SHAPES).map(({ points }) => points);
      const roof = massingBoxFaces({ x0: 0.1, y0: 0.1, x1: size - 0.1, y1: size - 0.1 }, 9, 0).top;
      expect(sign.flat().every((p) => polygonContains(roof, p)), type).toBe(true);
      return JSON.stringify(sign);
    });
    expect(new Set(signs).size).toBe(TYPES.length);
  });

  it('has no snow on it, which would hide what it says', () => {
    for (const type of [undefined, ...TYPES]) expect(drawLowBlock(2, 2, type).shapes.filter(({ snow }) => snow !== undefined)).toEqual([]);
  });

  it('leaves the block of a zone building plain', () => {
    expect(drawLowBlock(2, 1).shapes.filter(({ line }) => line === undefined)).toHaveLength(3);
  });
});
