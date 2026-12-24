// taxText: the three tax buttons in Stats and the line under them. Pure, so the wording stays under test.

import { CITY } from '@/game/core/milestones';
import { TAX } from '@/game/core/taxes';
import type { TaxRate } from '@/game/core/taxes';
import type { TickUpdate } from '@/game/engine';

const NAMES: Record<TaxRate, string> = { low: 'Low', normal: 'Normal', high: 'High' };
const EFFECTS: Record<TaxRate, string> = {
  low: ' Buildings grow a third faster, happiness +10%.',
  normal: '',
  high: ' Buildings grow half as fast, happiness -15%.',
};

export type TaxText = {
  buttons: { rate: TaxRate; name: string; net: number; chosen: boolean }[];
  /** What the chosen rate does, and whether it still has to start. */
  line: string;
};

/** Null below City, where there is no choice. */
export function taxText({ milestone, taxRate, nextTaxRate, monthlyIncome, monthlyUpkeep }: Pick<TickUpdate, 'milestone' | 'taxRate' | 'nextTaxRate' | 'monthlyIncome' | 'monthlyUpkeep'>): TaxText | null {
  if (milestone < CITY) return null;
  return {
    buttons: (Object.keys(TAX) as TaxRate[]).map((rate) => ({
      rate,
      name: NAMES[rate],
      // Multiplied first, or the division could leave a fraction.
      net: monthlyIncome * TAX[rate].perPerson / TAX[taxRate].perPerson - monthlyUpkeep,
      chosen: rate === nextTaxRate,
    })),
    line: `${TAX[nextTaxRate].perPerson} a person a month.${EFFECTS[nextTaxRate]}${nextTaxRate === taxRate ? '' : ' Starts next month.'}`,
  };
}
