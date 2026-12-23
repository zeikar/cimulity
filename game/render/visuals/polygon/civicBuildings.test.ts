import { describe, expect, it } from 'vitest';
import { structureFootprintSize } from '@/game/core/StructureMap';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { drawCivicBuilding, type CivicType } from './civicBuildings';

const TYPES: CivicType[] = [
  'power_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school', 'park',
];

describe('drawCivicBuilding', () => {
  it.each(TYPES)('%s stays on its footprint and below the culling limit', (type) => {
    const { w, h } = structureFootprintSize(type);
    const kit = drawCivicBuilding(type, 1);
    expect(kit.top).toBeLessThanOrEqual(MAX_BUILDING_LIFT_PX);
    for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
      expect(x).toBeLessThanOrEqual(w * 32);
      expect(x).toBeGreaterThanOrEqual(-h * 32);
      expect(x / 2 + y).toBeLessThanOrEqual(w * 32 + 0.5);
      expect(y - x / 2).toBeLessThanOrEqual(h * 32 + 0.5);
    }
  });

  it('every one is drawn differently', () => {
    expect(new Set(TYPES.map((type) => JSON.stringify(drawCivicBuilding(type, 1).shapes))).size).toBe(TYPES.length);
  });
});
