import { describe, expect, it } from 'vitest';
import { happinessRows, largestLack } from './happinessText';
import { percentDown } from './toolInfo';
import { createRng } from '@/game/core/prng';
import type { HappinessParts } from '@/game/core/World';

const FULL: HappinessParts = { land: 0.5, jobs: 0.3, budget: 0.2, traffic: 0, power: 0, tax: 0 };
/** The city that World would score with these parts. */
const city = (change: Partial<HappinessParts>) => {
  const p = { ...FULL, ...change };
  return { happiness: Math.min(1, Math.max(0, p.land + p.jobs + p.budget + p.traffic + p.power + p.tax)), happinessParts: p };
};
const rows = (change: Partial<HappinessParts>) => Object.fromEntries(happinessRows(city(change))!.map(({ label, value }) => [label, value]));

describe('happinessRows', () => {
  it('says how much of the most each part gives, and what else takes or adds', () => {
    expect(rows({ land: 0.28, jobs: 0.05, traffic: -0.02 })).toEqual({ 'Land value': '28/50', Jobs: '5/30', Budget: '20/20', Traffic: '-2' });
    expect(rows({ power: -0.12, tax: -0.15 })).toEqual({ 'Land value': '50/50', Jobs: '30/30', Budget: '20/20', 'No power': '-12', Tax: '-15' });
    expect(rows({ land: 0.3, tax: 0.1 })).toMatchObject({ Tax: '+10' });
  });

  it('names what goes past the ends of the scale', () => {
    expect(rows({ traffic: -0.03, tax: 0.1 })).toMatchObject({ Traffic: '-3', Tax: '+10', 'Over 100%': '-7' });
    expect(rows({ land: 0, jobs: 0, budget: 0.05, tax: -0.15 })).toMatchObject({ Tax: '-15', 'Under 0%': '+10' });
  });

  it('has nothing to add up in an empty city', () => {
    expect(happinessRows({ happiness: 0.5, happinessParts: null })).toBeNull();
  });

  it('always adds up to the figure in the bar', () => {
    const next = createRng(11);
    for (let i = 0; i < 20_000; i++) {
      // Every third city has whole percentages, where rounding errors show.
      const share = (most: number) => (i % 3 === 0 ? Math.round(100 * most * next()) / 100 : most * next());
      const change = { land: share(0.5), jobs: share(0.3), budget: share(0.2), traffic: -share(0.15), power: -share(0.2), tax: [-0.15, 0, 0.1][i % 7 % 3] };
      const sum = happinessRows(city(change))!.reduce((total, { value }) => total + parseInt(value, 10), 0);
      expect(`${sum}%`, JSON.stringify(change)).toBe(percentDown(city(change).happiness));
    }
  });
});

describe('largestLack', () => {
  it('is the part furthest from its most, and the tax only while it can fall', () => {
    expect(largestLack({ ...FULL, land: 0.4, jobs: 0.05 }, true)).toBe('jobs');
    expect(largestLack({ ...FULL, land: 0.2, jobs: 0.05 }, true)).toBe('land');
    expect(largestLack({ ...FULL, land: 0.4, budget: 0.05 }, true)).toBe('budget');
    expect(largestLack({ ...FULL, land: 0.45, traffic: -0.1 }, true)).toBe('traffic');
    expect(largestLack({ ...FULL, land: 0.4, tax: -0.15 }, true)).toBe('tax');
    expect(largestLack({ ...FULL, land: 0.4, tax: -0.15 }, false)).toBe('land');
    expect(largestLack(null, true)).toBeNull();
  });
});
