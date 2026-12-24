import { describe, expect, it } from 'vitest';
import { GLASSES, GLASS_LIT, HOME_ROOFS } from '../style/buildingColors';
import { SHADOW_COLOR } from '../style/tone';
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

  it('the badge stands on the highest roof', () => {
    for (const look of TOWERS) {
      const { badge } = drawZoneBuilding(look);
      const ground = ((look.w + look.h) / 2) * 16;
      expect(badge.y, nameOf(look)).toBeLessThan(ground - silhouetteTopPx(look) * 0.75);
    }
  });
});
