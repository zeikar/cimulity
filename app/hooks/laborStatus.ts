// laborStatus: the numbers and the warning about jobs, from the three labor scalars (employed,
// unemployed, jobsCapacity) that World already tracks. Display only, no simulation effect.

import { ZONE_GROWTH_INTERVAL } from '@/game/core/World';
import type { NextStep } from '@/game/core/nextStep';
import { stepText } from './milestoneStatus';
import type { StatsSample } from './sampleStats';
import { formatNumber } from './toolInfo';

/** Unemployment at or above this is worth a warning. */
export const UNEMPLOYMENT_WARNING_RATE = 0.2;

/** Below this many workers a city is too small for the rate to mean anything. */
export const WARNING_MIN_WORKFORCE = 20;

/** In a new mixed city homes fill one growth pass before shops, which is no reason to warn. */
export const WARNING_AFTER_TICKS = 2 * ZONE_GROWTH_INTERVAL;

export type LaborInput = {
  employed: number;
  unemployed: number;
  jobsCapacity: number;
};

export type LaborStatus = {
  workforce: number;
  withoutJobs: number;
  jobsCapacity: number;
  openings: number;
  rate: number;
  ratePercent: number;
};

export function laborStatus({ employed, unemployed, jobsCapacity }: LaborInput): LaborStatus {
  const workforce = employed + unemployed;
  const rate = workforce === 0 ? 0 : unemployed / workforce;
  return {
    workforce,
    withoutJobs: unemployed,
    jobsCapacity,
    // Not clamped: employed <= jobsCapacity by construction (see laborMarket.ts), so this is never negative.
    openings: jobsCapacity - employed,
    rate,
    ratePercent: Math.round(rate * 100),
  };
}

/** Whether every sample back to WARNING_AFTER_TICKS ago is high. Counted in ticks, because at 3x a sample can cover several; a shorter history counts as no. */
function lasted(samples: readonly StatsSample[]): boolean {
  const now = samples[samples.length - 1]?.tick;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (samples[i].unemploymentRate < UNEMPLOYMENT_WARNING_RATE) return false;
    if (samples[i].tick <= now - WARNING_AFTER_TICKS) return true;
  }
  return false;
}

/** `samples` end with the present. Without `nextStep` it takes for granted that zoned land can fill. */
export function laborWarning(labor: LaborStatus, samples: readonly StatsSample[], nextStep: NextStep | null = null, roadsFull = false): string | null {
  if (labor.workforce < WARNING_MIN_WORKFORCE || !lasted(samples)) return null;
  const share = `${labor.ratePercent}% of workers have no job.`;
  if (labor.openings === 0 && nextStep !== null && nextStep.what !== 'zone') return `${share} ${stepText(nextStep, labor.jobsCapacity > 0, roadsFull)}`;
  if (labor.openings === 0) return `${share} ${roadsFull ? 'Draw a road, zone commercial or industrial land beside it' : 'Zone commercial or industrial land beside a road'}.`;
  if (labor.openings === 1) return `${share} 1 job is open, but no road joins it.`;
  return `${share} ${formatNumber(labor.openings)} jobs are open, but no road joins them.`;
}
