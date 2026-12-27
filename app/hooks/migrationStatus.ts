// migrationStatus: what Stats says about the effect of happiness and tax on homes. Pure, and it calls
// migrationPace, so the text cannot drift from the simulation.

import { migrationPace } from '@/game/core/migrationPace';
import { ZONE_GROWTH_INTERVAL } from '@/game/core/World';
import { lastSpell } from './sampleStats';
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
  /** No home has power, or the city is short of it, so none grows. */
  withoutPower: boolean;
  /** How fast the tax rate in force lets buildings grow; see TAX in taxes.ts. */
  taxPace: number;
};

export type MigrationStatus = {
  /** Completes "Homes fill ...". */
  text: string;
  /** Happiness slows homes now, enough to tell the player what to do about it once it lasts. */
  slowed: boolean;
};

export function migrationStatus({ happiness, monthlyNet, residentialDemand, growthBuildingsStanding, underfunded, withoutPower, taxPace }: MigrationInput): MigrationStatus {
  if (residentialDemand <= 0 || !growthBuildingsStanding || underfunded || withoutPower) return { text: 'not now', slowed: false };
  const pace = migrationPace(happiness, monthlyNet);
  const percent = (of: number) => Math.round((of - 1) * 100);
  const change = percent(pace * taxPace);
  const text = change === 0 ? 'at the usual pace' : `${Math.abs(change)}% ${change < 0 ? 'slower' : 'faster'}`;
  // The advice is against unhappiness, which a player who chose a slow rate may not have.
  return { text, slowed: percent(pace) <= ADVICE_PERCENT };
}

/** Whether the last lasting spell was a slowdown. `samples` end with the present. */
export function slowedLately(samples: readonly StatsSample[]): boolean {
  return lastSpell(samples, ({ slowed }) => slowed, SPELL_TICKS)?.slowed ?? false;
}
