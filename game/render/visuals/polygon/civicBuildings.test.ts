import { describe, expect, it } from 'vitest';
import { structureFootprintSize } from '@/game/core/StructureMap';
import type { Street } from '@/game/render/streetSides';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { HOSPITAL } from '../style/buildingColors';
import { LIGHT, inShade } from '../style/tone';
import { drawCivicBuilding, formCount, type CivicType } from './civicBuildings';

const TYPES: CivicType[] = [
  'power_plant', 'wind_turbine', 'solar_farm', 'nuclear_plant', 'fusion_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school', 'park',
];

const STREETS: Street[] = ['away', 'SW', 'SE', 'SW+SE'];
/** Every form of every type. */
const LOOKS = TYPES.flatMap((type) => Array.from({ length: formCount(type) }, (_, form) => [type, form] as const));
const draw = (type: CivicType, form: number, street: Street) => drawCivicBuilding(type, 1, street, undefined, form);

describe('drawCivicBuilding', () => {
  it.each(LOOKS.flatMap(([type, form]) => STREETS.map((street) => [type, form, street] as const)))('%s of form %i with its street %s stays on its footprint and below the culling limit', (type, form, street) => {
    const { w, h } = structureFootprintSize(type);
    const kit = draw(type, form, street);
    expect(kit.top).toBeLessThanOrEqual(MAX_BUILDING_LIFT_PX);
    for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
      expect(x).toBeLessThanOrEqual(w * 32);
      expect(x).toBeGreaterThanOrEqual(-h * 32);
      expect(x / 2 + y).toBeLessThanOrEqual(w * 32 + 0.5);
      expect(y - x / 2).toBeLessThanOrEqual(h * 32 + 0.5);
    }
  });

  it('every one is drawn differently, also from behind', () => {
    for (const street of STREETS) expect(new Set(LOOKS.map(([type, form]) => JSON.stringify(draw(type, form, street).shapes))).size).toBe(LOOKS.length);
  });

  it('has a front for each street and a back, but some are the same from every side', () => {
    for (const [type, form] of LOOKS) {
      const looks = new Set(STREETS.map((street) => JSON.stringify(draw(type, form, street).shapes)));
      expect(looks.size, `${type} ${form}`).toBe(['water_tower', 'park', 'wind_turbine', 'solar_farm', 'fusion_plant'].includes(type) ? 1 : STREETS.length);
    }
  });

  it('is as high and smokes at the same places whatever the street', () => {
    for (const [type, form] of LOOKS) {
      const kits = STREETS.map((street) => draw(type, form, street));
      for (const { top, chimneys } of kits) expect({ top, chimneys }).toEqual({ top: kits[0].top, chimneys: kits[0].chimneys });
    }
  });

  it('has a red cross that shines at night on every hospital, on the roof and on a wall from every side', () => {
    const reds = [HOSPITAL.red, inShade(HOSPITAL.red, LIGHT.left)];
    for (let form = 0; form < formCount('hospital'); form++) for (const street of STREETS) {
      expect(draw('hospital', form, street).shapes.filter(({ lit, color }) => lit && reds.includes(color)).length).toBeGreaterThanOrEqual(4);
    }
  });
});
