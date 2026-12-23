// migrationStatus: what Stats says about the effect of happiness on homes. Pure, and it calls
// migrationPace, so the text cannot drift from the simulation.

import { migrationPace } from '@/game/core/migrationPace';
import { ZONE_GROWTH_INTERVAL } from '@/game/core/World';
import type { StatsSample } from './sampleStats';

/** Any milder slowdown adds at most one growth pass to a wait: too little to advise on. */
const ADVICE_PERCENT = -10;

/** Demand for homes often rests for two or three growth passes, and a slowdown is not over for that. */
export const SPELL_TICKS = 4 * ZONE_GROWTH_INTERVAL;

export type MigrationInput = {
  happiness: number;
  /** Next month's tax income minus upkeep. */
  monthlyNet: number;
  /** R demand. At 0 no home is built or grows, whatever the happiness. */
  residentialDemand: number;
  /** Power plant, water tower and four services all stand; without one of them no home grows. */
  growthBuildingsStanding: boolean;
  /** Last month's upkeep was not paid in full, so no building grows. */
  underfunded: boolean;
};

export type MigrationStatus = {
  /** Completes "Homes fill ...". */
  text: string;
  /** Happiness slows homes now, enough to tell the player what to do about it once it lasts. */
  slowed: boolean;
};

export function migrationStatus({ happiness, monthlyNet, residentialDemand, growthBuildingsStanding, underfunded }: MigrationInput): MigrationStatus {
  if (residentialDemand <= 0 || !growthBuildingsStanding || underfunded) return { text: 'not now', slowed: false };
  const percent = Math.round((migrationPace(happiness, monthlyNet) - 1) * 100);
  const text = percent === 0 ? 'at the usual pace' : `${Math.abs(percent)}% ${percent < 0 ? 'slower' : 'faster'}`;
  return { text, slowed: percent <= ADVICE_PERCENT };
}

/**
 * Whether the last spell that lasted SPELL_TICKS was a slowdown, so that the advice neither comes nor
 * goes for a short one. Counted in ticks, because at 3x a sample can cover several. `samples` end with the present.
 */
export function slowedLately(samples: readonly StatsSample[]): boolean {
  let end = samples.length - 1;
  for (let i = end; i >= 0; i--) {
    if (samples[i].slowed !== samples[end].slowed) end = i;
    if (samples[end].tick - samples[i].tick >= SPELL_TICKS) return samples[end].slowed;
  }
  return false;
}
