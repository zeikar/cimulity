// cityStatus: everything the game's panels derive from one TickUpdate and the samples so far.
// Pure and in one place, so the tests play the same card as the player sees.

import type { TickUpdate } from '@/game/engine';
import { budgetStatus } from './budgetStatus';
import type { BudgetStatus } from './budgetStatus';
import { laborStatus, laborWarning } from './laborStatus';
import type { LaborStatus } from './laborStatus';
import { migrationStatus } from './migrationStatus';
import type { MigrationStatus } from './migrationStatus';
import { milestoneStatus } from './milestoneStatus';
import type { MilestoneStatus } from './milestoneStatus';
import type { StatsSample } from './sampleStats';

export function sampleOf(update: TickUpdate): StatsSample {
  const { tick, population, money, happiness, congestion } = update;
  return { tick, population, money, happiness, congestion, unemploymentRate: laborStatus(update).rate };
}

/** `samples` end with the present. */
export function cityStatus(sim: TickUpdate, samples: readonly StatsSample[]): { labor: LaborStatus; budget: BudgetStatus; migration: MigrationStatus; milestone: MilestoneStatus } {
  const labor = laborStatus(sim);
  const budget = budgetStatus(sim);
  const migration = migrationStatus({ happiness: sim.happiness, monthlyNet: budget.netFlow, residentialDemand: sim.demand.residential, growthBuildingsStanding: sim.missingForGrowth.length === 0, underfunded: budget.underfunded });
  return { labor, budget, migration, milestone: milestoneStatus({ ...sim, budgetWarning: budget.warning, laborWarning: laborWarning(labor, samples), slowed: migration.slowed }) };
}
