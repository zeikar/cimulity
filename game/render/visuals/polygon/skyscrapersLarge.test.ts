import { describe, expect, it } from 'vitest';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { CROWN_LIGHT } from '../style/buildingColors';
import { CONTACT, SHADOW_LAYERS } from '../style/tone';
import type { BuildingKit, Condition, Shape } from './buildingKit';
import { footprints, shadowPolygons } from './cubeDropShadow';
import { drawZoneBuilding, FORMS, GARDEN_TOWER, LARGE_FORMS, LOOK_VARIANTS, QUARTERS, silhouetteTopPx, TWINS, type ZoneLook } from './zoneBuildings';

const numbers = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const LAND = [
  { w: 3, h: 3, forms: numbers(FORMS, LARGE_FORMS) },
  { w: 3, h: 4, forms: [TWINS, GARDEN_TOWER] },
  { w: 4, h: 3, forms: [TWINS, GARDEN_TOWER] },
];
/** Every form that only the largest land has, in all quarters and variants and with its street on either side. */
const LOOKS: ZoneLook[] = LAND.flatMap(({ forms, w, h }) => forms.flatMap((form) => numbers(0, LOOK_VARIANTS).flatMap((variant) => (['x', 'y'] as const).map((street): ZoneLook => (
  { type: 'commercial', level: 5, density: 2, w, h, form, quarter: variant % QUARTERS, variant, street, condition: 'normal' })))));
const nameOf = ({ form, w, h, variant, street }: ZoneLook) => `form ${form}, ${w}x${h}, variant ${variant}, ${street}`;
/** Without the lamps, which are on by night only. */
const outline = (shapes: readonly Shape[]) => JSON.stringify(shapes.filter(({ lamp }) => lamp === undefined).map(({ points }) => points));

describe('the skyscrapers of the largest land', () => {
  it('stand inside their lot, with their masses too', () => {
    const problems = new Set<string>();
    for (const look of LOOKS) {
      const { w, h } = look;
      const { shapes, masses } = drawZoneBuilding(look);
      for (const { x, y } of shapes.flatMap(({ points }) => points)) if (!(x <= w * 32 && x >= -h * 32 && x / 2 + y <= w * 32 + 0.5 && y - x / 2 <= h * 32 + 0.5)) problems.add(nameOf(look));
      for (const { rect } of masses) if (rect.x0 < 0 || rect.y0 < 0 || rect.x1 > w || rect.y1 > h) problems.add(`mass of ${nameOf(look)}`);
    }
    expect([...problems]).toEqual([]);
  });

  it('are as high as their state says but for a spire, with the badge near the top, and never higher than the view is widened for', () => {
    for (const look of LOOKS) {
      const { top, badge } = drawZoneBuilding(look);
      const over = top - silhouetteTopPx(look);
      expect(over, nameOf(look)).toBeGreaterThanOrEqual(-1);
      expect(over, nameOf(look)).toBeLessThanOrEqual(20);
      expect(top, nameOf(look)).toBeLessThan(MAX_BUILDING_LIFT_PX);
      expect(-badge.y, nameOf(look)).toBeGreaterThan(top * 0.6);
    }
  });

  it('shine at the top with power, and nowhere without', () => {
    const lit = (look: ZoneLook, condition: Condition) => drawZoneBuilding({ ...look, condition }).shapes.filter((shape) => shape.color === CROWN_LIGHT || shape.lit || shape.lamp !== undefined).length;
    for (const look of LOOKS) {
      expect(lit(look, 'normal'), nameOf(look)).toBeGreaterThan(0);
      for (const condition of ['unpowered', 'derelict'] as const) expect(lit(look, condition), nameOf(look)).toBe(0);
    }
  });

  it('keep their shape without power, and their height without tenants', () => {
    for (const look of LOOKS) {
      const [normal, dark, derelict] = (['normal', 'unpowered', 'derelict'] as const).map((condition) => drawZoneBuilding({ ...look, condition }));
      expect(outline(dark.shapes) === outline(normal.shapes), nameOf(look)).toBe(true);
      expect(derelict.top, nameOf(look)).toBe(normal.top);
    }
  });

  it('are all different, and have shops at every street', () => {
    for (const { forms, w, h } of LAND) {
      const looks = LOOKS.filter((look) => look.w === w && look.h === h && look.variant === 1 && look.street === 'x');
      expect(new Set(looks.map((look) => outline(drawZoneBuilding(look).shapes))).size).toBe(forms.length);
    }
    for (const look of LOOKS) {
      const fronts = new Set(drawZoneBuilding(look).shapes.flatMap(({ front }) => (front === undefined ? [] : [front])));
      expect(fronts.size, nameOf(look)).toBeGreaterThan(1);
    }
  });

  it('take no more points than Pixi draws fast', () => {
    const most = Math.max(...LOOKS.map((look) => drawZoneBuilding(look).shapes.reduce((sum, { points }) => sum + points.length, 0)));
    expect(most).toBeLessThan(6500);
    const shadowOf = ({ masses }: BuildingKit) => [...SHADOW_LAYERS.map(({ grow }) => shadowPolygons(masses, grow)), footprints(masses, CONTACT.grow)].flat(2).length;
    expect(Math.max(...LOOKS.map((look) => shadowOf(drawZoneBuilding(look))))).toBeLessThan(700);
  });
});
