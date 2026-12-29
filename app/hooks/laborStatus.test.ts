import { describe, expect, it } from 'vitest';
import { WARNING_AFTER_TICKS, laborStatus, laborWarning } from './laborStatus';
import { nextHistory } from './sampleStats';
import type { StatsSample } from './sampleStats';

const sample = (tick: number, unemploymentRate: number): StatsSample => ({ tick, population: 0, money: 0, happiness: 0, pastGoals: false, fewServices: false, landHolds: false, congestion: 0, unemploymentRate, slowed: false, lack: null, wanted: [] });
/** One sample every `step` ticks up to `to`, all at the same rate. */
const steady = (rate: number, to = 40, step = 1) => Array.from({ length: Math.floor(to / step) + 1 }, (_, i) => sample(i * step, rate));

describe('laborStatus', () => {
  it.each([
    // employed, unemployed, jobsCapacity, rate, ratePercent, openings
    [0, 0, 0, 0, 0, 0], // empty city, no NaN
    [90, 10, 100, 0.1, 10, 10],
    [850, 150, 900, 0.15, 15, 50], // all fields differ, so a swap in the return literal cannot pass
    [230, 1030, 230, 1030 / 1260, 82, 0],
  ])('employed=%i unemployed=%i jobsCapacity=%i', (employed, unemployed, jobsCapacity, rate, ratePercent, openings) => {
    expect(laborStatus({ employed, unemployed, jobsCapacity })).toEqual({ workforce: employed + unemployed, withoutJobs: unemployed, jobsCapacity, openings, rate, ratePercent });
  });
});

describe('laborWarning', () => {
  const warning = (employed: number, unemployed: number, jobsCapacity: number) => {
    const labor = laborStatus({ employed, unemployed, jobsCapacity });
    return laborWarning(labor, steady(labor.rate));
  };

  it.each([
    [0, 0, 0, null],
    [0, 19, 0, null], // too few workers
    [81, 19, 100, null], // under 20%
    [0, 20, 0, '100% of workers have no job. Zone commercial or industrial land beside a road.'],
    [80, 20, 80, '20% of workers have no job. Zone commercial or industrial land beside a road.'],
    [38, 12, 50, '24% of workers have no job. 12 jobs are open, but no road joins them.'],
    [80, 20, 81, '20% of workers have no job. 1 job is open, but no road joins it.'],
    [100, 1100, 1300, '92% of workers have no job. 1,200 jobs are open, but no road joins them.'],
  ])('employed=%i unemployed=%i jobsCapacity=%i: %s', (employed, unemployed, jobsCapacity, text) => {
    expect(warning(employed, unemployed, jobsCapacity)).toBe(text);
  });

  it('asks for a road first where no free tile is left beside one', () => {
    const labor = laborStatus({ employed: 80, unemployed: 20, jobsCapacity: 80 });
    expect(laborWarning(labor, steady(labor.rate), null, true)).toBe('20% of workers have no job. Draw a road, zone commercial or industrial land beside it.');
  });

  it('stays away for the 8 ticks homes are ahead of shops, and comes after 16', () => {
    const labor = laborStatus({ employed: 0, unemployed: 30, jobsCapacity: 0 });
    let history = steady(0, 10);
    const shownAt: number[] = [];
    const run = (from: number, to: number, rate: number) => {
      for (let tick = from; tick <= to; tick++) {
        history = nextHistory(history, sample(tick, rate));
        if (laborWarning(labor, history)) shownAt.push(tick);
      }
    };
    run(11, 18, 1); // the spell
    run(19, 30, 0);
    expect(shownAt).toEqual([]);
    run(31, 60, 1);
    expect(shownAt[0]).toBe(31 + WARNING_AFTER_TICKS);
  });

  it('counts ticks, not samples', () => {
    const labor = laborStatus({ employed: 0, unemployed: 30, jobsCapacity: 0 });
    expect(laborWarning(labor, steady(1, 15))).toBeNull(); // 16 samples, 15 ticks
    expect(laborWarning(labor, steady(1, 18, 6))).not.toBeNull(); // 4 samples, 18 ticks
    // What happened between tick 0 and tick 40 is unknown, so it does not count as high.
    expect(laborWarning(labor, [sample(0, 0), sample(40, 1)])).toBeNull();
  });
});
