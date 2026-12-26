import { describe, expect, it } from 'vitest';
import { GLASSES, GLASS_LIT, HOME_ROOFS } from '../style/buildingColors';
import { LIT_SHARE } from '../style/daylight';
import { CREAM } from '../style/sharedColors';
import { SHADOW_COLOR, inShade } from '../style/tone';
import { ROUND_WALLS } from './recipeParts';
import { drawZoneBuilding, FORMS, silhouetteTopPx, type ZoneLook } from './zoneBuildings';

const SIZES = [[2, 1], [1, 2], [3, 1], [1, 3], [2, 2], [2, 3], [3, 2], [3, 3], [4, 4]] as const;
/** Every form on every size, each in its own quarter. */
const TOWERS: ZoneLook[] = SIZES.flatMap(([w, h]) => Array.from({ length: FORMS }, (_, form): ZoneLook => (
  { type: 'residential', level: 5, density: 2, w, h, form, quarter: form % 4, variant: form * 3, condition: 'normal' })));
const nameOf = ({ w, h, form }: ZoneLook) => `${w}x${h} form ${form}`;
const rows = (ys: number[]) => new Set(ys.map((y) => Math.round(y))).size;

describe('towers of homes', () => {
  it.each(TOWERS.map((look) => [nameOf(look), look] as const))('%s: as high as the look says, balconies all the way up, a coloured roof', (_, look) => {
    const kit = drawZoneBuilding(look);
    const top = silhouetteTopPx(look);
    expect(Math.abs(kit.top - top)).toBeLessThanOrEqual(3);

    const colors = new Set(kit.shapes.map(({ color }) => color));
    expect(HOME_ROOFS[look.quarter].some((roof) => colors.has(roof))).toBe(true);
    // The glass of offices is theirs alone.
    for (const glass of [...GLASSES.flat(), GLASS_LIT]) expect(colors.has(glass)).toBe(false);

    // A round tower has rings instead, which have no shadow of their own.
    if (look.form === 2) return;
    const shadows = kit.shapes.filter(({ color, alpha }) => color === SHADOW_COLOR && alpha !== undefined);
    expect(rows(shadows.map(({ points }) => Math.min(...points.map(({ y }) => y))))).toBeGreaterThanOrEqual(8);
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

  it('the badge stands on the highest roof', () => {
    for (const look of TOWERS) {
      const { badge } = drawZoneBuilding(look);
      const ground = ((look.w + look.h) / 2) * 16;
      expect(badge.y, nameOf(look)).toBeLessThan(ground - silhouetteTopPx(look) * 0.75);
    }
  });
});
