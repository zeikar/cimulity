import { describe, expect, it } from 'vitest';
import { budgetStatus } from './budgetStatus';
import { FUNDING_FULL_PER_MILLE } from '@/game/core/serviceFunding';

const UNPAID = "Last month's upkeep was not fully paid, so buildings do not grow. Pay one month in full to end it.";
const SHORT = 'Upkeep is higher than tax income. The next payment will fall short, and buildings will stop growing.';

describe('budgetStatus', () => {
  it.each([
    // money, monthlyIncome, monthlyUpkeep, serviceFundingPerMille, netFlow, fundedPercent, underfunded, runwayMonths, warning
    [0, 0, 0, 1000, 0, 100, false, null, null], // empty city, no NaN
    [2000, 1000, 800, 1000, 200, 100, false, null, null], // surplus with money, no warning
    [5000, 500, 1500, 1000, -1000, 100, false, 5, 'Upkeep is higher than tax income. The money runs out in about 5 months.'], // deficit with money
    [5001, 1000, 1500, 1000, -500, 100, false, 11, 'Upkeep is higher than tax income. The money runs out in about 11 months.'], // ceil case: 5001/500 = 10.002 -> 11
    [500, 1000, 1500, 1000, -500, 100, false, 1, 'Upkeep is higher than tax income. The money runs out in about 1 month.'], // singular month: money exactly covers one deficit, so the next settlement still pays in full
    [50, 0, 200, 1000, -200, 100, false, 1, SHORT], // money > 0 but below one month's deficit: the next settlement comes up short
    [12000, 0, 1000, 1000, -1000, 100, false, 12, 'Upkeep is higher than tax income. The money runs out in about 12 months.'], // at the warning horizon
    [13000, 0, 1000, 1000, -1000, 100, false, 13, null], // beyond the warning horizon: runway still reported, no alarm
    [0, 700, 1000, 1000, -300, 100, false, 0, SHORT], // zero-treasury deficit, still fully funded per-mille
    [0, 0, 0, 545, 0, 54, true, null, UNPAID], // active shortfall, no deficit in play
    [100, 400, 500, 800, -100, 80, true, 1, UNPAID], // shortfall wins over a computed runway of 1
    [1000, 1000, 800, 999, 200, 99, true, null, UNPAID], // fundedPercent floors: 999/10 -> 99, still underfunded
    [1000, 1000, 800, 500, 200, 50, true, null, UNPAID], // recovered net flow but freeze is live until the next settlement
  ])(
    'money=%i income=%i upkeep=%i perMille=%i → netFlow=%i fundedPercent=%i underfunded=%s',
    (money, monthlyIncome, monthlyUpkeep, serviceFundingPerMille, netFlow, fundedPercent, underfunded, runwayMonths, warning) => {
      const result = budgetStatus({ money, monthlyIncome, monthlyUpkeep, serviceFundingPerMille });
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
});

// budgetStatus.ts keeps a local copy of the full-funding per-mille so the helper stays free of
// game/core imports; this pins the copy to the core constant.
describe('budgetStatus — full-funding constant', () => {
  it('reads exactly FUNDING_FULL_PER_MILLE as fully funded and one less as underfunded', () => {
    const base = { money: 0, monthlyIncome: 0, monthlyUpkeep: 0 };
    expect(budgetStatus({ ...base, serviceFundingPerMille: FUNDING_FULL_PER_MILLE }).underfunded).toBe(false);
    expect(budgetStatus({ ...base, serviceFundingPerMille: FUNDING_FULL_PER_MILLE - 1 }).underfunded).toBe(true);
  });
});
