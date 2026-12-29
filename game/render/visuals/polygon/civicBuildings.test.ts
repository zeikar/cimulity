import { describe, expect, it } from 'vitest';
import { structureFootprintSize } from '@/game/core/StructureMap';
import type { Street } from '@/game/render/streetSides';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { HOSPITAL, POWER_PLANT } from '../style/buildingColors';
import { WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { drawCivicBuilding, formCount, type CivicType } from './civicBuildings';
import type { ParkGround } from './parkDrawing';
import { BLOCK_LOOKS, PARK_LOOKS, parkPlans } from './parkPlan';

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

  it('keeps every park on its tile and lower than a house, alone, joined and as each part of a scene', () => {
    const joins = Array.from({ length: 16 }, (_, i) => [(i & 1) > 0, (i & 2) > 0, (i & 4) > 0, (i & 8) > 0] as const);
    const single: ParkGround[] = PARK_LOOKS.flatMap((look) => joins.map((open) => ({ look, joins: open })));
    const quarters: ParkGround[] = BLOCK_LOOKS.flatMap((look) => [0, 1, 2, 3].flatMap((i) => [false, true].flatMap((dark) => joins.map((open) => {
      const part = { x: i & 1, y: i >> 1, size: 2 };
      const [north, east, south, west] = open;
      return { look, part, dark, joins: [north || part.y === 1, east || part.x === 0, south || part.y === 0, west || part.x === 1] as const };
    }))));
    // With every kind of path, in a park that has streets on two sides, and a great lake.
    const tiles = Array.from({ length: 160 }, (_, id) => ({ id, x: 10 + (id % 16), y: 10 + Math.floor(id / 16) })).filter(({ x, y }) => y < 17 || x % 4 === 0);
    const joined: ParkGround[] = [...parkPlans(tiles, () => 0, (x, y) => x === 9 || y === 9).values()].map((plan, i) => ({ ...plan, flowers: i % 4, halfway: [0.5, i % 2 ? 0.5 : 0.41] as const }));
    for (const kind of ['walk', 'lawn', 'lake']) expect(joined.map(({ look }) => look)).toContain(kind);
    const drawn = new Set<string>();
    for (const ground of [...single, ...quarters, ...joined]) {
      const kit = drawCivicBuilding('park', 0, 'away', ground);
      drawn.add(JSON.stringify([ground.look, ground.part, kit.shapes.length]));
      expect(kit.masses).toEqual([]);
      expect(kit.top).toBeLessThanOrEqual(36);
      // What is in the middle of a scene is drawn whole by the part in front, and a long bridge by the one that it ends on.
      const isGreat = ground.part?.size === 3;
      const reach = isGreat || (ground.part && ground.part.x + ground.part.y === 2) ? 1 : 0;
      const half = isGreat ? 1.4 : 1;
      for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
        expect(Math.abs(x / 32)).toBeLessThanOrEqual(half);
        expect(x / 2 + y).toBeLessThanOrEqual(32 + 0.5);
        expect(y - x / 2).toBeLessThanOrEqual(32 + 0.5);
        expect(y).toBeGreaterThanOrEqual(-36 - 16 * reach);
      }
    }
    expect(drawn.size).toBeGreaterThanOrEqual(PARK_LOOKS.length + 4 * BLOCK_LOOKS.length);
  });

  it('has three boats on a great lake and two on a small one, which are gone with the ducks while there is ice', () => {
    const lakeOf = (size: number) => Array.from({ length: size * size }, (_, i) => drawCivicBuilding('park', 0, 'away', { look: 'lake', joins: [true, true, true, true], part: { x: i % size, y: Math.floor(i / size), size } }).shapes).flat();
    for (const [size, boats] of [[2, 2], [3, 3]]) {
      const afloat = lakeOf(size).filter((shape) => shape.afloat);
      expect(afloat.filter(({ outline }) => outline)).toHaveLength(boats);
      expect(afloat.length).toBe(boats * 4 + 6 * 2);
    }
    expect(drawCivicBuilding('park', 0, 'away', { look: 'pond', joins: [false, false, false, false] }).shapes.filter((shape) => shape.afloat)).toHaveLength(2 * 2 + 1);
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

  it('has a bolt that shines at night on every coal plant, one for each street, and slim chimneys beside the cooling tower of the nuclear one', () => {
    const wide = Math.min(...draw('nuclear_plant', 0, 'SW').chimneys.map(({ radius }) => radius));
    for (let form = 0; form < formCount('power_plant'); form++) for (const [street, count] of [['away', 0], ['SW', 1], ['SE', 1], ['SW+SE', 2]] as const) {
      const { shapes, chimneys } = draw('power_plant', form, street);
      expect(shapes.filter(({ lit, color }) => lit && color === POWER_PLANT.bolt)).toHaveLength(count);
      for (const { radius } of chimneys) expect(radius).toBeLessThan(wide / 3);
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
