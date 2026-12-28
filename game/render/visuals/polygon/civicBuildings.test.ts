import { describe, expect, it } from 'vitest';
import { structureFootprintSize } from '@/game/core/StructureMap';
import type { Street } from '@/game/render/streetSides';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { HOSPITAL } from '../style/buildingColors';
import { WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { drawCivicBuilding, formCount, type CivicType } from './civicBuildings';
import { BLOCK_LOOKS, PARK_LOOKS } from './decorationPlacement';
import type { ParkGround } from './parkDrawing';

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

  it('keeps every park on its tile and lower than a house, alone, joined and as each quarter of a large one', () => {
    const joins = Array.from({ length: 16 }, (_, i) => [(i & 1) > 0, (i & 2) > 0, (i & 4) > 0, (i & 8) > 0] as const);
    const single: ParkGround[] = PARK_LOOKS.flatMap((look) => joins.map((open) => ({ look, joins: open })));
    const quarters: ParkGround[] = BLOCK_LOOKS.flatMap((look) => [0, 1, 2, 3].flatMap((i) => [false, true].flatMap((dark) => joins.map((open) => {
      const quarter = { x: i & 1, y: i >> 1 };
      const [north, east, south, west] = open;
      return { look, quarter, dark, joins: [north || quarter.y === 1, east || quarter.x === 0, south || quarter.y === 0, west || quarter.x === 1] as const };
    }))));
    const drawn = new Set<string>();
    for (const ground of [...single, ...quarters]) {
      const kit = drawCivicBuilding('park', 0, 'away', ground);
      drawn.add(JSON.stringify([ground.look, ground.quarter, kit.shapes.length]));
      expect(kit.masses).toEqual([]);
      expect(kit.top).toBeLessThanOrEqual(36);
      // What is in the middle of a large one is drawn whole by its front quarter.
      const reach = ground.quarter && ground.quarter.x + ground.quarter.y === 2 ? 1 : 0;
      for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
        expect(x / 32).toBeLessThanOrEqual(1);
        expect(x / 32).toBeGreaterThanOrEqual(-1);
        expect(x / 2 + y).toBeLessThanOrEqual(32 + 0.5);
        expect(y - x / 2).toBeLessThanOrEqual(32 + 0.5);
        expect(y).toBeGreaterThanOrEqual(-36 - 16 * reach);
      }
    }
    expect(drawn.size).toBeGreaterThanOrEqual(PARK_LOOKS.length + 4 * BLOCK_LOOKS.length);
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

  it('has a white cross on teal that shines at night on every hospital, on the roof and on a wall from every side, and never a red one', () => {
    const both = (color: number) => [color, inShade(color, LIGHT.left)];
    for (let form = 0; form < formCount('hospital'); form++) for (const street of STREETS) {
      const shining = draw('hospital', form, street).shapes.filter(({ lit }) => lit);
      const count = (color: number) => shining.filter((shape) => both(color).includes(shape.color)).length;
      expect(count(HOSPITAL.sign)).toBeGreaterThanOrEqual(2);
      expect(count(WHITE)).toBeGreaterThanOrEqual(4);
      expect(count(HOSPITAL.red)).toBe(0);
    }
  });
});
