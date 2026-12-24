// happinessText: what the happiness figure is made of, for Stats, and the part that costs most, for the goal card.
// Pure, and World computes the parts, so the text cannot drift from the simulation.

import { HAPPINESS_W_BUDGET, HAPPINESS_W_JOBS, HAPPINESS_W_LAND } from '@/game/core/World';
import type { HappinessParts } from '@/game/core/World';
import type { TickUpdate } from '@/game/engine';

const LABELS: Record<keyof HappinessParts, string> = { land: 'Land value', jobs: 'Jobs', budget: 'Budget', traffic: 'Traffic', power: 'No power', tax: 'Tax' };
/** The most that a part can add; the others only take away, or are a choice. */
const MOST: Partial<Record<keyof HappinessParts, number>> = { land: HAPPINESS_W_LAND, jobs: HAPPINESS_W_JOBS, budget: HAPPINESS_W_BUDGET };

export type HappinessRow = { label: string; value: string };

/** Whole percentages that add up to the figure in the bar, which is rounded down. Null in a city without homes and jobs. */
export function happinessRows({ happiness, happinessParts }: Pick<TickUpdate, 'happiness' | 'happinessParts'>): HappinessRow[] | null {
  if (happinessParts === null) return null;
  const exact = (Object.keys(LABELS) as (keyof HappinessParts)[]).map((part) => ({ part, value: 100 * happinessParts[part] }));
  const sum = exact.reduce((total, { value }) => total + value, 0);
  // Low tax can take a perfect city past 100%, and a hopeless one can fall below 0%.
  const whole = sum >= 0 && sum <= 100 ? Math.floor(100 * happiness) : Math.round(sum);
  const missing = whole - exact.reduce((total, { value }) => total + Math.floor(value), 0);
  // The parts nearest to the next whole number are rounded up. Rounding errors can leave the figure 1 short of whole parts, so `missing` can be -1.
  const byFraction = [...exact].sort((a, b) => (b.value - Math.floor(b.value)) - (a.value - Math.floor(a.value)));
  const rows = exact.flatMap((entry) => {
    const { part, value } = entry;
    const rank = byFraction.indexOf(entry);
    const shown = Math.floor(value) + (rank < missing ? 1 : 0) - (rank >= exact.length + missing ? 1 : 0);
    const most = MOST[part];
    if (most !== undefined) return [{ label: LABELS[part], value: `${shown}/${100 * most}` }];
    return shown === 0 ? [] : [{ label: LABELS[part], value: signed(shown) }];
  });
  const limit = Math.floor(100 * happiness) - whole;
  return limit === 0 ? rows : [...rows, { label: limit < 0 ? 'Over 100%' : 'Under 0%', value: signed(limit) }];
}

function signed(n: number): string {
  return `${n > 0 ? '+' : ''}${n}`;
}

/** People without power are left out: while there are any, the card speaks of nothing else. */
export type HappinessLack = Exclude<keyof HappinessParts, 'power'>;

/** The part that costs the most happiness; the tax only if it can be lowered. */
export function largestLack(parts: HappinessParts | null, taxCanFall: boolean): HappinessLack | null {
  if (parts === null) return null;
  const lacks: [HappinessLack, number][] = [
    ['land', HAPPINESS_W_LAND - parts.land],
    ['jobs', HAPPINESS_W_JOBS - parts.jobs],
    ['budget', HAPPINESS_W_BUDGET - parts.budget],
    ['traffic', -parts.traffic],
    ['tax', taxCanFall ? -parts.tax : 0],
  ];
  return lacks.reduce((most, lack) => (lack[1] > most[1] ? lack : most))[0];
}
