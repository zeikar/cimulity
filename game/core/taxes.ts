/** What a building pays, by tax rate. Pure rules only; `World` settles the months. */

import type { Building } from './Building';
import { buildingCapacity } from './buildingCapacity';

export type TaxRate = 'low' | 'normal' | 'high';

/**
 * `perPerson` is for a month, `happiness` is added to the city's, and `pace` is how fast buildings age.
 * 24 is what serving a level 5 building costs (BUILDING_UPKEEP_PER_LEVEL in World.ts), so no building with power
 * ever costs more than it pays. All three are even, or half of one could be a fraction, which the treasury refuses.
 */
export const TAX: Record<TaxRate, { perPerson: number; happiness: number; pace: number }> = {
  low: { perPerson: 24, happiness: 0.1, pace: 4 / 3 },
  normal: { perPerson: 30, happiness: 0, pace: 1 },
  high: { perPerson: 36, happiness: -0.15, pace: 1 / 2 },
};

export function isTaxRate(value: unknown): value is TaxRate {
  return value === 'low' || value === 'normal' || value === 'high';
}

/** What growth pass number `pass` adds to a building's age: `pace` on average, but always whole, because ages are saved. */
export function ageStep(rate: TaxRate, pass: number): number {
  if (rate === 'low') return pass % 3 === 0 ? 2 : 1;
  if (rate === 'high') return pass % 2 === 0 ? 0 : 1;
  return 1;
}

/** What one building pays a month. */
export function buildingTax(b: Building, rate: TaxRate, powered: boolean): number {
  if (b.abandoned) return 0;
  const full = buildingCapacity(b) * TAX[rate].perPerson;
  return powered ? full : full / 2;
}
