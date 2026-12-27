import { describe, expect, it } from 'vitest';
import { structureFootprintSize } from '@/game/core/StructureMap';
import type { Street } from '@/game/render/streetSides';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { drawCivicBuilding, type CivicType } from './civicBuildings';

const TYPES: CivicType[] = [
  'power_plant', 'wind_turbine', 'solar_farm', 'nuclear_plant', 'fusion_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school', 'park',
];

const STREETS: Street[] = ['away', 'SW', 'SE', 'SW+SE'];

describe('drawCivicBuilding', () => {
  it.each(TYPES.flatMap((type) => STREETS.map((street) => [type, street] as const)))('%s with its street %s stays on its footprint and below the culling limit', (type, street) => {
    const { w, h } = structureFootprintSize(type);
    const kit = drawCivicBuilding(type, 1, street);
    expect(kit.top).toBeLessThanOrEqual(MAX_BUILDING_LIFT_PX);
    for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
      expect(x).toBeLessThanOrEqual(w * 32);
      expect(x).toBeGreaterThanOrEqual(-h * 32);
      expect(x / 2 + y).toBeLessThanOrEqual(w * 32 + 0.5);
      expect(y - x / 2).toBeLessThanOrEqual(h * 32 + 0.5);
    }
  });

  it('every one is drawn differently, also from behind', () => {
    for (const street of STREETS) expect(new Set(TYPES.map((type) => JSON.stringify(drawCivicBuilding(type, 1, street).shapes))).size).toBe(TYPES.length);
  });

  it('has a front for each street and a back, but some are the same from every side', () => {
    for (const type of TYPES) {
      const looks = new Set(STREETS.map((street) => JSON.stringify(drawCivicBuilding(type, 1, street).shapes)));
      expect(looks.size, type).toBe(['water_tower', 'park', 'wind_turbine', 'solar_farm', 'fusion_plant'].includes(type) ? 1 : STREETS.length);
    }
  });

  it('is as high and smokes at the same places whatever the street', () => {
    for (const type of TYPES) {
      const kits = STREETS.map((street) => drawCivicBuilding(type, 1, street));
      for (const { top, chimneys } of kits) expect({ top, chimneys }).toEqual({ top: kits[0].top, chimneys: kits[0].chimneys });
    }
  });
});
