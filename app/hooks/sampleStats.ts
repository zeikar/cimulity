// sampleStats: pure reducer for the time series behind the statistics panel and the warnings that wait until something lasts.
//
// Display only, never saved: it starts again with each visit to a city.

import type { BuildingType } from '@/game/core/Building';
import type { HappinessLack } from './happinessText';

export const STATS_HISTORY_CAPACITY = 240;

export type StatsSample = {
  tick: number;
  population: number;
  /** Past the last goal of the card; see pastLastGoal in milestoneStatus.ts. */
  pastGoals: boolean;
  /** Too many buildings lack a service; see fewServices in milestoneStatus.ts. */
  fewServices: boolean;
  /** Too many buildings wait for land value alone, and a park helps; see landHolds in landHeld.ts. */
  landHolds: boolean;
  money: number;
  happiness: number;
  congestion: number;
  unemploymentRate: number;
  /** See MigrationStatus. */
  slowed: boolean;
  /** What costs the most happiness, while that slows homes. */
  lack: HappinessLack | null;
  /** What demand asks for (wantedTypes), but workplaces while jobs are short; see jobsShort in cityStatus.ts. */
  wanted: readonly BuildingType[];
};

/**
 * The history after one more sample. Never mutates `prev`.
 *
 * A paused tool-spend reports the same tick again, so it replaces the last sample: appending
 * would put two points at one x. A lower tick is a dev-console reset, so the series starts again.
 */
export function nextHistory(
  prev: readonly StatsSample[],
  sample: StatsSample,
  capacity = STATS_HISTORY_CAPACITY,
): StatsSample[] {
  const last = prev[prev.length - 1];
  if (last === undefined || sample.tick < last.tick) return [sample];
  if (sample.tick === last.tick) return [...prev.slice(0, -1), sample];
  return [...prev, sample].slice(-capacity);
}

/**
 * The last sample of the last spell in which `value` stayed the same for `ticks`, so that a sentence about it neither
 * comes nor goes for a short one. Counted in ticks, because at 3x a sample can cover several.
 */
export function lastSpell(samples: readonly StatsSample[], value: (sample: StatsSample) => unknown, ticks: number): StatsSample | undefined {
  let end = samples.length - 1;
  for (let i = end; i >= 0; i--) {
    if (value(samples[i]) !== value(samples[end])) end = i;
    if (samples[end].tick - samples[i].tick >= ticks) return samples[end];
  }
  return undefined;
}
