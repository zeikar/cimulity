import { describe, expect, it, vi } from 'vitest';
import { BuildingKit } from './buildingKit';
import { POOL } from '../style/sharedColors';
import type { FracRect } from './massingGeometry';
import { facesStreet, furnishCourt, siteOf } from './shopCourts';
import { drawZoneBuilding } from './zoneBuildings';
import { FORMS, LOOK_VARIANTS, type ZoneLook } from './zoneLooks';

const numbers = (n: number) => Array.from({ length: n }, (_, i) => i);
const LOTS = [[1, 1], [2, 1], [1, 2], [2, 2], [3, 2], [2, 4]] as const;
const area = (r: FracRect) => (r.x1 - r.x0) * (r.y1 - r.y0);

const looksOn = (w: number, h: number, density: 0 | 1): ZoneLook[] =>
  numbers(FORMS).flatMap((form) => numbers(LOOK_VARIANTS).flatMap((variant) => (['x', 'y'] as const).flatMap((street) =>
    ([undefined, 'bank'] as const).map((trade) => ({ type: 'commercial' as const, level: 5, density, w, h, form, quarter: 0, variant, trade, street, condition: 'normal' as const })))));
const ALL = LOTS.flatMap(([w, h]) => ([0, 1] as const).flatMap((density) => looksOn(w, h, density)));

describe('siteOf', () => {
  it('keeps building, wing and court inside the lot and apart', () => {
    for (const look of ALL) {
      const { body, wing, court } = siteOf(look);
      const parts = [body, wing, court].filter((r) => r !== undefined);
      for (const r of parts) {
        expect(Math.min(r.x0, r.y0, look.w - r.x1, look.h - r.y1)).toBeGreaterThanOrEqual(0.05);
        expect(Math.min(r.x1 - r.x0, r.y1 - r.y0)).toBeGreaterThan(0.1);
      }
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
        const overlap = [Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)];
        expect(Math.min(...overlap)).toBeLessThan(1e-9);
      }));
    }
  });

  it('has the court before the building, where the viewer sees it', () => {
    for (const look of ALL) {
      const { body, court } = siteOf(look);
      if (court) expect(court.x0 >= body.x1 - 1e-9 || court.y0 >= body.y1 - 1e-9).toBe(true);
    }
  });

  it('has a plain court along the street', () => {
    const plain = looksOn(2, 2, 0).filter(({ form, variant }) => form === 0 && variant % 4 !== 0);
    for (const look of plain) {
      const court = siteOf(look).court!;
      expect(court.x1 - court.x0 > court.y1 - court.y0).toBe(look.street === 'x');
    }
  });

  it('leaves some at the street, and covers about half of the ground on average', () => {
    for (const density of [0, 1] as const) {
      const sites = looksOn(1, 1, density).map(siteOf);
      const tight = sites.filter(({ court }) => !court).length / sites.length;
      expect(tight).toBeGreaterThan(0.1);
      expect(tight).toBeLessThan(0.4);
      const covered = sites.reduce((sum, { body, wing }) => sum + area(body) + (wing ? area(wing) : 0), 0) / sites.length;
      expect(covered).toBeGreaterThan(0.4);
      expect(covered).toBeLessThan(0.55);
    }
  });
});

describe('facesStreet', () => {
  it('is true for the shops that are drawn differently along each street, and for no other', () => {
    const states = [{ level: 1, density: 0 }, { level: 3, density: 0 }, { level: 5, density: 1 }, { level: 5, density: 2 }] as const;
    const wrong: string[] = [];
    for (const [w, h] of [[1, 1], [2, 1], [2, 2]]) for (const state of states) for (const { street, trade, ...look } of looksOn(w, h, 0)) {
      if (street === 'y' || (trade && (state.level === 1 || state.density === 2))) continue;
      const [x, y] = (['x', 'y'] as const).map((way) => JSON.stringify(drawZoneBuilding({ ...look, ...state, trade, street: way }).shapes));
      if ((x !== y) !== facesStreet({ ...look, ...state, trade })) wrong.push(`${w}x${h} L${state.level}D${state.density} form ${look.form} v${look.variant} ${trade}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('furnishCourt', () => {
  const furnish = (w: number, h: number, variant: number) => {
    const k = new BuildingKit('normal', variant);
    const prop = vi.spyOn(k, 'prop');
    furnishCourt(k, { x0: 0, y0: 0, x1: w, y1: h }, variant);
    return { shapes: k.shapes, beds: prop.mock.calls.map(([r]) => r) };
  };

  it('leaves the strip before a slim building bare but for one bed', () => {
    for (const variant of numbers(LOOK_VARIANTS)) expect(furnish(0.82, 0.14, variant).beds).toHaveLength(1);
  });

  it('has a fountain or a bed of trees in the middle of every large plaza', () => {
    for (const variant of numbers(LOOK_VARIANTS)) for (const [w, h] of [[2.8, 1.3], [1.1, 1], [3.8, 2.3], [2.3, 3.8]]) {
      const { shapes, beds } = furnish(w, h, variant);
      const hasFountain = shapes.some(({ color }) => color === POOL);
      expect(hasFountain || beds.some((r) => r.x0 > 0 && r.y0 > 0 && r.x1 < w && r.y1 < h), `${w}x${h} v${variant}`).toBe(true);
    }
  });

  it('keeps its beds in the court and apart', () => {
    for (const variant of numbers(LOOK_VARIANTS)) for (const [w, h] of [[0.82, 0.14], [0.4, 0.35], [0.82, 0.27], [1.1, 1], [2.8, 1.3], [3.8, 0.29], [3.8, 2.3]]) {
      const { beds } = furnish(w, h, variant);
      for (const r of beds) expect(Math.min(r.x0, r.y0, w - r.x1, h - r.y1)).toBeGreaterThan(-1e-9);
      beds.forEach((a, i) => beds.slice(i + 1).forEach((b) => expect(Math.min(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)), `${w}x${h} v${variant}`).toBeLessThan(1e-9)));
    }
  });
});
