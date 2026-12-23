// sampleStats: pure reducer for the time series behind the statistics panel and the warnings that wait until something lasts.
//
// Display only, never saved: it starts again with each visit to a city.

export const STATS_HISTORY_CAPACITY = 240;

export type StatsSample = {
  tick: number;
  population: number;
  money: number;
  happiness: number;
  congestion: number;
  unemploymentRate: number;
  /** See MigrationStatus. */
  slowed: boolean;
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
