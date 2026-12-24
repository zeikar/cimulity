// taxText: the three tax buttons in Stats and the lines under them. Pure, so the wording stays under test.

import { CITY } from '@/game/core/milestones';
import { TAX } from '@/game/core/taxes';
import type { TaxRate } from '@/game/core/taxes';
import type { TickUpdate } from '@/game/engine';

const NAMES: Record<TaxRate, string> = { low: 'Low', normal: 'Normal', high: 'High' };
const EFFECTS: Record<TaxRate, string> = {
  low: ', buildings grow a third faster, happiness +10%',
  normal: '',
  high: ', buildings grow half as fast, happiness -15%',
};
const RATES = Object.keys(TAX) as TaxRate[];

export type TaxText = {
  buttons: { rate: TaxRate; name: string; net: number; chosen: boolean }[];
  /** What each rate takes and does: all three, to compare before one is chosen. */
  lines: string[];
  /** Null while the chosen rate is in force. */
  starts: string | null;
};

/** Null below City, where there is no choice. */
export function taxText({ milestone, taxRate, nextTaxRate, monthlyIncome, monthlyFares, monthlyUpkeep }: Pick<TickUpdate, 'milestone' | 'taxRate' | 'nextTaxRate' | 'monthlyIncome' | 'monthlyFares' | 'monthlyUpkeep'>): TaxText | null {
  if (milestone < CITY) return null;
  return {
    buttons: RATES.map((rate) => ({
      rate,
      name: NAMES[rate],
      // Multiplied first, or the division could leave a fraction.
      net: monthlyIncome * TAX[rate].perPerson / TAX[taxRate].perPerson + monthlyFares - monthlyUpkeep,
      chosen: rate === nextTaxRate,
    })),
    lines: RATES.map((rate) => `${NAMES[rate]}: ${TAX[rate].perPerson} a person${EFFECTS[rate]}.`),
    starts: nextTaxRate === taxRate ? null : `${NAMES[nextTaxRate]} starts next month.`,
  };
}
