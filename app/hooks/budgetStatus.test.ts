import { describe, expect, it } from 'vitest';
import { budgetStatus } from './budgetStatus';
import { FUNDING_FULL_PER_MILLE } from '@/game/core/serviceFunding';

const REST = { spare: 'roads and services', plantToSpare: false, help: null };
/** With money, which is the help of a small town or of a blackout, a zone can be paid too. */
const unpaid = (percent: number) => `Upkeep only ${percent}% paid: no growth. Zone shops and industry or bulldoze spare roads and services.`;
/** With a net at or above 0 the next month is paid without the player. */
const unpaidOnce = (percent: number) => `Upkeep only ${percent}% paid: no growth until a full month is paid.`;
const SHORT = 'Next month goes unpaid and stops growth. Zone shops and industry or cut spare roads and services.';

describe('budgetStatus', () => {
  it.each([
    // money, monthlyIncome, monthlyUpkeep, serviceFundingPerMille, netFlow, fundedPercent, underfunded, runwayMonths, warning
    [0, 0, 0, 1000, 0, 100, false, null, null], // empty city, no NaN
    [2000, 1000, 800, 1000, 200, 100, false, null, null], // surplus with money, no warning
    [5000, 500, 1500, 1000, -1000, 100, false, 5, 'The money runs out in about 5 months. Zone shops and industry or cut spare roads and services.'], // deficit with money
    [5001, 1000, 1500, 1000, -500, 100, false, 11, 'The money runs out in about 11 months. Zone shops and industry or cut spare roads and services.'], // ceil case: 5001/500 = 10.002 -> 11
    [500, 1000, 1500, 1000, -500, 100, false, 1, 'The money runs out in about 1 month. Zone shops and industry or cut spare roads and services.'], // singular month: money exactly covers one deficit, so the next settlement still pays in full
    [50, 0, 200, 1000, -200, 100, false, 1, SHORT], // money > 0 but below one month's deficit: the next settlement comes up short
    [12000, 0, 1000, 1000, -1000, 100, false, 12, 'The money runs out in about 12 months. Zone shops and industry or cut spare roads and services.'], // at the warning horizon
    [13000, 0, 1000, 1000, -1000, 100, false, 13, null], // beyond the warning horizon: runway still reported, no alarm
    [0, 700, 1000, 1000, -300, 100, false, 0, SHORT], // zero-treasury deficit, still fully funded per-mille
    [0, 0, 0, 545, 0, 54, true, null, unpaidOnce(54)], // active shortfall, no deficit in play
    [100, 400, 500, 800, -100, 80, true, 1, unpaid(80)], // shortfall wins over a computed runway of 1
    [1000, 1000, 800, 999, 200, 99, true, null, unpaidOnce(99)], // fundedPercent floors: 999/10 -> 99, still underfunded
    [1000, 1000, 800, 500, 200, 50, true, null, unpaidOnce(50)], // recovered net flow but freeze is live until the next settlement
  ])(
    'money=%i income=%i upkeep=%i perMille=%i → netFlow=%i fundedPercent=%i underfunded=%s',
    (money, monthlyIncome, monthlyUpkeep, serviceFundingPerMille, netFlow, fundedPercent, underfunded, runwayMonths, warning) => {
      const result = budgetStatus({ population: 100, money, monthlyIncome, monthlyFees: 0, monthlyUpkeep, serviceFundingPerMille, taxCanRise: false, zone: 'shops and industry', ...REST });
      // Full-object assertion: catches a transposed return literal that a partial
      // check on runwayMonths/warning alone would miss.
      expect(result).toEqual({
        netFlow,
        fundedPercent,
        underfunded,
        runwayMonths,
        warning,
      });
    },
  );

  it('counts the train fares as income', () => {
    const base = { population: 900, money: 5000, monthlyIncome: 500, monthlyUpkeep: 1500, serviceFundingPerMille: 1000, taxCanRise: true, zone: 'shops and industry', ...REST };
    expect(budgetStatus({ ...base, monthlyFees: 1000 })).toMatchObject({ netFlow: 0, runwayMonths: null, warning: null });
    expect(budgetStatus({ ...base, monthlyFees: 500 })).toMatchObject({ netFlow: -500, runwayMonths: 10 });
  });

  it('asks for a higher tax where there is one', () => {
    const warning = (money: number, serviceFundingPerMille = 1000) => budgetStatus({ population: 900, money, monthlyIncome: 500, monthlyFees: 0, monthlyUpkeep: 1500, serviceFundingPerMille, taxCanRise: true, zone: 'shops and industry', ...REST }).warning;
    expect(warning(5000)).toBe('The money runs out in about 5 months. Raise the tax or cut spare roads and services.');
    expect(warning(999)).toBe('Next month goes unpaid and stops growth. Raise the tax or cut spare roads and services.');
    expect(warning(0, 800)).toBe('Upkeep only 80% paid: no growth. Raise the tax or bulldoze spare roads and services.');
  });

  it('asks to zone only what the city wants and can pay for', () => {
    const warning = (zone: string | null, money: number) => budgetStatus({ population: 900, money, monthlyIncome: 500, monthlyFees: 0, monthlyUpkeep: 1500, serviceFundingPerMille: 1000, taxCanRise: false, zone, ...REST }).warning;
    expect(warning('homes', 5000)).toBe('The money runs out in about 5 months. Zone homes or cut spare roads and services.');
    expect(warning(null, 5000)).toBe('The money runs out in about 5 months. Cut spare roads and services.');
    expect(warning(null, 0)).toBe('Next month goes unpaid and stops growth. Cut spare roads and services.');
  });

  it('in an unpaid month asks to zone while there is money, and without any names what the month will bring', () => {
    const warning = (money: number, zone: string | null, rest: { spare?: string; plantToSpare?: boolean; help?: string | null } = {}) =>
      budgetStatus({ population: 5, money, monthlyIncome: 150, monthlyFees: 0, monthlyUpkeep: 218, serviceFundingPerMille: 688, taxCanRise: false, zone, spare: 'roads', plantToSpare: false, help: "The month's end brings 1,000.", ...rest }).warning;
    const lead = 'Upkeep only 68% paid: no growth.';
    expect(warning(0, null)).toBe(`${lead} Bulldoze spare roads. The month's end brings 1,000.`);
    expect(warning(0, null, { spare: 'plants and roads' })).toBe(`${lead} Bulldoze spare plants and roads. The month's end brings 1,000.`);
    expect(warning(0, null, { help: null })).toBe(`${lead} Bulldoze spare roads.`);
    expect(warning(932, 'homes')).toBe(`${lead} Zone homes or bulldoze spare roads.`);
    // One zone brings less than a plant costs, so the plant goes first.
    expect(warning(932, 'homes', { spare: 'plants and roads', plantToSpare: true })).toBe(`${lead} Bulldoze spare plants and roads, or zone homes.`);
    // This month can still be paid from what is left.
    expect(warning(932, null)).toBe(`${lead} Bulldoze spare roads.`);
  });

  it('blames having no people for a city without any, and gives no advice that would not help', () => {
    const empty = (money: number, serviceFundingPerMille = 1000) => budgetStatus({ population: 0, money, monthlyIncome: 0, monthlyFees: 0, monthlyUpkeep: 200, serviceFundingPerMille, taxCanRise: true, zone: 'shops and industry', ...REST }).warning;
    expect(empty(2401)).toBeNull();
    expect(empty(2400)).toBe('Nobody lives here to pay tax: the money runs out in about 12 months.');
    expect(empty(200)).toBe('Nobody lives here to pay tax: the money runs out in about 1 month.');
    expect(empty(199)).toBe('Nobody lives here to pay tax, so the upkeep goes unpaid.');
    expect(empty(5000, 500)).toBe('Nobody lives here to pay tax, so the upkeep goes unpaid.');
  });
});

// budgetStatus.ts keeps a local copy of the full-funding per-mille so the helper stays free of
// game/core imports; this pins the copy to the core constant.
describe('budgetStatus — full-funding constant', () => {
  it('reads exactly FUNDING_FULL_PER_MILLE as fully funded and one less as underfunded', () => {
    const base = { population: 100, money: 0, monthlyIncome: 0, monthlyFees: 0, monthlyUpkeep: 0, taxCanRise: false, zone: 'shops and industry', ...REST };
    expect(budgetStatus({ ...base, serviceFundingPerMille: FUNDING_FULL_PER_MILLE }).underfunded).toBe(false);
    expect(budgetStatus({ ...base, serviceFundingPerMille: FUNDING_FULL_PER_MILLE - 1 }).underfunded).toBe(true);
  });
});
