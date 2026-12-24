import { describe, expect, it } from 'vitest';
import { taxText } from './taxText';
import { CITY } from '@/game/core/milestones';
import { TAX } from '@/game/core/taxes';
import type { TaxRate } from '@/game/core/taxes';

const RATES = Object.keys(TAX) as TaxRate[];
/** 810 people with power. */
const city = { milestone: CITY, taxRate: 'normal' as TaxRate, nextTaxRate: 'normal' as TaxRate, monthlyIncome: 810 * 30, monthlyFares: 0, monthlyUpkeep: 12_448 };

describe('taxText', () => {
  it('is null below City', () => {
    expect(taxText({ ...city, milestone: CITY - 1 })).toBeNull();
  });

  it('names the three rates with the net income of a month at each, and marks the chosen one', () => {
    expect(taxText({ ...city, nextTaxRate: 'high' })!.buttons).toEqual([
      { rate: 'low', name: 'Low', net: 6992, chosen: false },
      { rate: 'normal', name: 'Normal', net: 11_852, chosen: false },
      { rate: 'high', name: 'High', net: 16_712, chosen: true },
    ]);
  });

  it('adds the same fares at every rate', () => {
    expect(taxText({ ...city, monthlyFares: 1000 })!.buttons.map(({ net }) => net)).toEqual([7992, 12_852, 17_712]);
  });

  it('gives the same whole numbers whatever the rate in force, also with half of the tax of one person', () => {
    for (const people of [0.5, 1, 7.5, 1234.5]) {
      const nets = RATES.map((taxRate) => taxText({ ...city, taxRate, monthlyIncome: people * TAX[taxRate].perPerson, monthlyUpkeep: 100 })!.buttons.map(({ net }) => net));
      expect(nets[0]).toEqual([people * 24 - 100, people * 30 - 100, people * 36 - 100]);
      expect(nets[1]).toEqual(nets[0]);
      expect(nets[2]).toEqual(nets[0]);
    }
  });

  it('says what all three do, whichever is chosen', () => {
    for (const nextTaxRate of RATES) {
      expect(taxText({ ...city, nextTaxRate })!.lines).toEqual([
        'Low: 24 a person, buildings grow a third faster, happiness +10%.',
        'Normal: 30 a person.',
        'High: 36 a person, buildings grow half as fast, happiness -15%.',
      ]);
    }
  });

  it.each<[TaxRate, string]>([['low', 'Low'], ['normal', 'Normal'], ['high', 'High']])('says when %s starts, until it is in force', (rate, name) => {
    expect(taxText({ ...city, taxRate: rate, nextTaxRate: rate })!.starts).toBeNull();
    expect(taxText({ ...city, taxRate: rate === 'normal' ? 'low' : 'normal', nextTaxRate: rate })!.starts).toBe(`${name} starts next month.`);
  });

  it('states what the simulation does', () => {
    expect(TAX).toEqual({
      low: { perPerson: 24, happiness: 0.1, pace: 4 / 3 },
      normal: { perPerson: 30, happiness: 0, pace: 1 },
      high: { perPerson: 36, happiness: -0.15, pace: 1 / 2 },
    });
  });
});
