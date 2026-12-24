// cityStatus: everything the game's panels derive from one TickUpdate and the samples so far.
// Pure and in one place, so the tests play the same card as the player sees.

import type { BuildingType } from '@/game/core/Building';
import { BUILDING_TYPES, wantedTypes } from '@/game/core/nextStep';
import type { NextStep } from '@/game/core/nextStep';
import { CITY } from '@/game/core/milestones';
import { TAX } from '@/game/core/taxes';
import { ZONE_GROWTH_INTERVAL } from '@/game/core/World';
import type { TickUpdate } from '@/game/engine';
import { budgetStatus } from './budgetStatus';
import type { BudgetStatus } from './budgetStatus';
import { laborStatus, laborWarning } from './laborStatus';
import type { LaborStatus } from './laborStatus';
import { migrationStatus, slowedLately } from './migrationStatus';
import type { MigrationStatus } from './migrationStatus';
import { milestoneStatus } from './milestoneStatus';
import type { MilestoneStatus } from './milestoneStatus';
import { lastSpell } from './sampleStats';
import type { StatsSample } from './sampleStats';

/** Demand moves at every growth pass, and nobody could follow advice that changed with it. */
const WANTED_TICKS = 2 * ZONE_GROWTH_INTERVAL;

function wantedLately(samples: readonly StatsSample[]): readonly BuildingType[] {
  const spell = lastSpell(samples, ({ wanted }) => wanted.join(), WANTED_TICKS) ?? samples[samples.length - 1];
  const lately = spell.wanted;
  // From homes to jobs or back the old advice would do harm, so ask for both until one side lasts.
  const opposite = samples.slice(samples.indexOf(spell)).find(({ wanted }) => !wanted.some((type) => lately.includes(type)));
  return opposite === undefined ? lately : BUILDING_TYPES.filter((type) => lately.includes(type) || opposite.wanted.includes(type));
}

/** The first step that matters while `wanted` is what demand asks for. Only land left over beside buildings depends on it. */
function stepOf({ milestone, nextSteps }: TickUpdate, wanted: readonly BuildingType[]): NextStep | null {
  return nextSteps.find(({ types, partly }) => milestone === 0 || !partly || wanted.includes(types[0])) ?? null;
}

function budgetOf(sim: TickUpdate): BudgetStatus {
  return budgetStatus({ ...sim, taxCanRise: sim.milestone >= CITY && sim.nextTaxRate !== 'high' });
}

function migrationOf(sim: TickUpdate): MigrationStatus {
  const { netFlow, underfunded } = budgetOf(sim);
  return migrationStatus({ happiness: sim.happiness, monthlyNet: netFlow, residentialDemand: sim.demand.residential, growthBuildingsStanding: sim.missingForGrowth.length === 0, underfunded, homesDark: sim.blackout?.homesDark ?? false, taxPace: TAX[sim.taxRate].pace });
}

export function sampleOf(sim: TickUpdate): StatsSample {
  const { tick, population, money, happiness, congestion } = sim;
  return { tick, population, money, happiness, congestion, unemploymentRate: laborStatus(sim).rate, slowed: migrationOf(sim).slowed, wanted: wantedTypes(sim.demand) };
}

/** `samples` end with the present. */
export function cityStatus(sim: TickUpdate, samples: readonly StatsSample[]): { labor: LaborStatus; budget: BudgetStatus; migration: MigrationStatus; milestone: MilestoneStatus } {
  const labor = laborStatus(sim);
  const budget = budgetOf(sim);
  const wanted = wantedLately(samples);
  const milestone = milestoneStatus({
    ...sim,
    budgetWarning: budget.warning,
    laborWarning: laborWarning(labor, samples, stepOf(sim, wantedTypes(sim.demand))),
    slowed: slowedLately(samples),
    wanted,
    nextStep: stepOf(sim, wanted),
  });
  return { labor, budget, migration: migrationOf(sim), milestone };
}
