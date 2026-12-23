// migrationStatus: what Stats says about the effect of happiness on homes. Pure, and it calls
// migrationPace, so the text cannot drift from the simulation.

import { migrationPace } from '@/game/core/migrationPace';

/** Any milder slowdown adds at most one growth pass to a wait: too little to advise on. */
const ADVICE_PERCENT = -10;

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
  /** Happiness slows homes enough to tell the player what to do about it. */
  slowed: boolean;
};

export function migrationStatus({ happiness, monthlyNet, residentialDemand, growthBuildingsStanding, underfunded }: MigrationInput): MigrationStatus {
  if (residentialDemand <= 0 || !growthBuildingsStanding || underfunded) return { text: 'not now', slowed: false };
  const percent = Math.round((migrationPace(happiness, monthlyNet) - 1) * 100);
  const text = percent === 0 ? 'at the usual pace' : `${Math.abs(percent)}% ${percent < 0 ? 'slower' : 'faster'}`;
  return { text, slowed: percent <= ADVICE_PERCENT };
}
