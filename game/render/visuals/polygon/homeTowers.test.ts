import { describe, expect, it, vi } from 'vitest';
import { GLASSES, HOME_ROOFS, HOME_TOWER_WALLS, OFFICE_GLASSES } from '../style/buildingColors';
import { LIT_SHARE } from '../style/daylight';
import { CREAM, LAWN, LEAF, WOOD } from '../style/sharedColors';
import { LIGHT, SHADOW_COLOR, inShade } from '../style/tone';
import { BuildingKit } from './buildingKit';
import { ROUND_WALLS } from './recipeParts';
import { drawZoneBuilding, FORMS, LOOK_VARIANTS, QUARTERS, silhouetteTopPx, type ZoneLook } from './zoneBuildings';

const SIZES = [[2, 1], [1, 2], [3, 1], [1, 3], [2, 2], [2, 3], [3, 2], [3, 3], [4, 4]] as const;
/** Every form on every size in every quarter. */
const TOWERS: ZoneLook[] = SIZES.flatMap(([w, h]) => Array.from({ length: FORMS * QUARTERS }, (_, i): ZoneLook => (
  { type: 'residential', level: 5, density: 2, w, h, form: i % FORMS, quarter: Math.floor(i / FORMS), variant: (i * 3) % LOOK_VARIANTS, condition: 'normal' })));
const nameOf = ({ w, h, form, quarter }: ZoneLook) => `${w}x${h} form ${form} quarter ${quarter}`;
const rows = (ys: number[]) => new Set(ys.map((y) => Math.round(y))).size;

describe('towers of homes', () => {
  it.each(TOWERS.map((look) => [nameOf(look), look] as const))('%s: as high as the look says, balconies all the way up, a coloured roof', (_, look) => {
    const kit = drawZoneBuilding(look);
    const top = silhouetteTopPx(look);
    expect(Math.abs(kit.top - top)).toBeLessThanOrEqual(3);

    const colors = new Set(kit.shapes.map(({ color }) => color));
    expect(HOME_ROOFS[look.quarter].some((roof) => colors.has(roof))).toBe(true);
    // The glass of offices is theirs alone.
    for (const glass of [GLASSES, OFFICE_GLASSES].flat(2)) expect(colors.has(glass)).toBe(false);

    // A round tower has rings instead, which have no shadow of their own.
    if (look.form === 2) return;
    const shadows = kit.shapes.filter(({ color, alpha }) => color === SHADOW_COLOR && alpha !== undefined);
    expect(rows(shadows.map(({ points }) => Math.min(...points.map(({ y }) => y))))).toBeGreaterThanOrEqual(8);
  });

  it('each quarter has walls and a top of its own on every form and lot: a wooden drum, a lawn, arches, a lantern room', () => {
    const lantern = vi.spyOn(BuildingKit.prototype, 'drum');
    const arches = HOME_TOWER_WALLS[2].flatMap((wall) => [LIGHT.left, LIGHT.right].map((light) => inShade(wall, light * 0.5)));
    for (const look of TOWERS) {
      lantern.mockClear();
      const kit = drawZoneBuilding(look);
      // The upper half: there is grass on the entrance halls of all quarters.
      const colors = new Set(kit.shapes.map(({ color }) => color));
      const high = new Set(kit.shapes.filter(({ points }) => points.every(({ y }) => y < kit.badge.y + 40)).map(({ color }) => color));
      const has = (list: readonly number[], among = colors) => list.some((color) => among.has(color));
      expect([has([WOOD]), has([LAWN], high), has(arches), lantern.mock.calls.length > 0], nameOf(look)).toEqual(Array.from({ length: QUARTERS }, (_, i) => i === look.quarter));
      expect(HOME_TOWER_WALLS.map((walls) => has(walls)), nameOf(look)).toEqual(HOME_TOWER_WALLS.map((_, i) => i === look.quarter));
    }
    lantern.mockRestore();
  });

  it('a round one has light behind as many garden doors as windows, and behind none without power', () => {
    /** For every garden door of 200 round towers, whether a lamp lies over its pane. */
    const doors = (condition: ZoneLook['condition']) => Array.from({ length: 200 }, (_, variant) => {
      const { shapes } = drawZoneBuilding({ type: 'residential', level: 5, density: 2, w: 2, h: 2, form: 2, quarter: 0, variant, condition });
      const frames = new Set<number>(ROUND_WALLS.map(([, , light]) => inShade(CREAM, light)));
      return shapes.flatMap(({ points, color }, i) => {
        if (points.length !== 4 || !frames.has(color)) return [];
        const [pane, lamp] = shapes.slice(i + 1);
        return [lamp?.points === pane.points && lamp.lamp !== undefined];
      });
    }).flat();
    const lit = doors('normal');
    expect(lit).toHaveLength(400);
    expect(Math.abs(lit.filter(Boolean).length / lit.length - LIT_SHARE)).toBeLessThan(0.08);
    const dark = doors('unpowered');
    expect(dark).toHaveLength(400);
    expect(dark).not.toContain(true);
  });

  it('a hedge is a low strip along its balcony, also round a round tower', () => {
    const paints: number[] = [LEAF.line, LEAF.light];
    for (const look of TOWERS.filter(({ quarter }) => quarter === 1)) {
      // The other plants are round and have few corners.
      const hedges = drawZoneBuilding(look).shapes.filter(({ points, color }) => paints.includes(color) && points.length > 14);
      expect(hedges.length, nameOf(look)).toBeGreaterThan(16);
      for (const { points } of hedges) for (const { x } of points) {
        const ys = points.flatMap((a, i) => {
          const b = points[(i + 1) % points.length];
          if (a.x === b.x) return a.x === x ? [a.y, b.y] : [];
          return x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) ? [a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)] : [];
        });
        expect(Math.max(...ys) - Math.min(...ys), nameOf(look)).toBeLessThan(4);
      }
    }
  });

  it('the bushes on a round roof stand on it, also on a long lot', () => {
    const [bodies, bushes] = [vi.spyOn(BuildingKit.prototype, 'roundBody'), vi.spyOn(BuildingKit.prototype, 'bush')];
    for (const look of TOWERS.filter(({ form, quarter }) => form === 2 && quarter === 1)) {
      bodies.mockClear();
      bushes.mockClear();
      drawZoneBuilding(look);
      for (const [x, y, sections] of bodies.mock.calls) {
        const [top, radius] = sections[sections.length - 1];
        const above = bushes.mock.calls.filter(([, , z]) => z === top);
        expect(above, nameOf(look)).toHaveLength(3);
        for (const [bx, by] of above) expect(Math.hypot(bx - x, by - y), nameOf(look)).toBeLessThan(radius * 0.86);
      }
    }
    bodies.mockRestore();
    bushes.mockRestore();
  });

  it('the badge stands on the highest roof', () => {
    for (const look of TOWERS) {
      const { badge } = drawZoneBuilding(look);
      const ground = ((look.w + look.h) / 2) * 16;
      expect(badge.y, nameOf(look)).toBeLessThan(ground - silhouetteTopPx(look) * 0.75);
    }
  });
});
