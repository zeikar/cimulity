// cityStatus: everything the game's panels derive from one TickUpdate and the samples so far.
// Pure and in one place, so the tests play the same card as the player sees.

import type { BuildingType } from '@/game/core/Building';
import { BUILDING_TYPES, wantedTypes } from '@/game/core/nextStep';
import type { NextStep } from '@/game/core/nextStep';
import { landHolds } from '@/game/core/landHeld';
import { CITY } from '@/game/core/milestones';
import { isShort } from '@/game/core/powerPlants';
import { TAX } from '@/game/core/taxes';
import { HELPED_BELOW, POWER_PLANT_COST, ZONE_COST, ZONE_GROWTH_INTERVAL } from '@/game/core/World';
import type { TickUpdate } from '@/game/engine';
import { budgetStatus } from './budgetStatus';
import type { BudgetStatus } from './budgetStatus';
import { largestLack } from './happinessText';
import type { HappinessLack } from './happinessText';
import { WARNING_MIN_WORKFORCE, laborStatus, laborWarning } from './laborStatus';
import type { LaborStatus } from './laborStatus';
import { migrationStatus, slowedLately } from './migrationStatus';
import type { MigrationStatus } from './migrationStatus';
import { canLowerTax, fewServices, milestoneStatus, pastLastGoal } from './milestoneStatus';
import type { MilestoneStatus } from './milestoneStatus';
import { lastSpell } from './sampleStats';
import type { StatsSample } from './sampleStats';
import { DEMAND_NOUNS, formatNumber, listNames } from './toolInfo';

/** Demand moves at every growth pass, and nobody could follow advice that changed with it. */
const WANTED_TICKS = 2 * ZONE_GROWTH_INTERVAL;
/** So do the jobs, and with them what costs the most happiness. */
const LACK_TICKS = 4 * ZONE_GROWTH_INTERVAL;
/** From this share of workers without a job on, the city needs workplaces. */
const JOBS_SHORT = 0.05;
const WORKPLACES: readonly BuildingType[] = ['commercial', 'industrial'];

/** Demand goes on asking for homes while up to a fifth of the workers have no job, and more homes would only add to them. */
function jobsShort({ workforce, rate, openings }: LaborStatus): boolean {
  return workforce >= WARNING_MIN_WORKFORCE && openings === 0 && rate >= JOBS_SHORT;
}

function wantedLately(samples: readonly StatsSample[]): readonly BuildingType[] {
  const spell = lastSpell(samples, ({ wanted }) => wanted.join(), WANTED_TICKS) ?? samples[samples.length - 1];
  const lately = spell.wanted;
  // From homes to jobs or back the old advice would do harm, so ask for both until one side lasts.
  const opposite = samples.slice(samples.indexOf(spell)).find(({ wanted }) => !wanted.some((type) => lately.includes(type)));
  return opposite === undefined ? lately : BUILDING_TYPES.filter((type) => lately.includes(type) || opposite.wanted.includes(type));
}

/** The first step that matters while `wanted` is what the city asks for. Land of a type of which nothing stands matters also as soon as demand asks for it. */
function stepOf({ milestone, nextSteps, demand }: TickUpdate, wanted: readonly BuildingType[]): NextStep | null {
  const now = wantedTypes(demand);
  // A few tiles left over that are too steep do not hold a City back, and the marks on the map name them.
  const steps = milestone < CITY ? nextSteps : nextSteps.filter(({ what, partly }) => what !== 'slope' || !partly);
  // About homes a step without `partly` is what the whole city waits for.
  return steps.find(({ types: [type], partly }) => milestone === 0 || wanted.includes(type) || (!partly && (type === 'residential' || now.includes(type)))) ?? null;
}

/** Zoned workplaces that only lack a road: where jobs are missing, more of the same zone would not help before that. */
function roadlessWorkplaces({ nextSteps }: TickUpdate): NextStep | null {
  return nextSteps.find(({ what, types: [type] }) => what === 'road' && WORKPLACES.includes(type)) ?? null;
}

function budgetOf(sim: TickUpdate, wanted: readonly BuildingType[]): BudgetStatus {
  // All three names would take a line more than the card has.
  const what = wanted.length === BUILDING_TYPES.length ? 'more land' : listNames(wanted.map((type) => DEMAND_NOUNS[type]));
  return budgetStatus({
    ...sim,
    taxCanRise: sim.milestone >= CITY && sim.nextTaxRate !== 'high',
    zone: what !== '' && sim.money >= ZONE_COST ? what : null,
    // Two at most, or the card needs a line more than it has. A plant costs as much as a hundred tiles of road, and a Settlement has no services.
    spare: listNames([...(sim.plantToSpare ? ['plants'] : []), ...(sim.plantToSpare && sim.milestone > 0 ? [] : ['roads']), ...(sim.milestone > 0 ? ['services'] : [])]),
    help: sim.population < HELPED_BELOW ? `The month's end brings ${formatNumber(POWER_PLANT_COST)}.` : null,
  });
}

function migrationOf(sim: TickUpdate): MigrationStatus {
  const { netFlow, underfunded } = budgetOf(sim, []);
  return migrationStatus({ happiness: sim.happiness, monthlyNet: netFlow, residentialDemand: sim.demand.residential, growthBuildingsStanding: sim.missingForGrowth.length === 0, underfunded, withoutPower: isShort(sim.power) || (sim.blackout?.homesDark ?? false), taxPace: TAX[sim.taxRate].pace });
}

/** Only High tax costs happiness, and only while it is still chosen can the player do something about it. */
function taxCanFall(sim: TickUpdate): boolean {
  return sim.taxRate === 'high' && sim.nextTaxRate === 'high' && canLowerTax(sim);
}

function lackOf(sim: TickUpdate): HappinessLack | null {
  return largestLack(sim.happinessParts, taxCanFall(sim));
}

/** `last` is the sample before it in this visit. */
export function sampleOf(sim: TickUpdate, last?: StatsSample): StatsSample {
  const { tick, population, money, happiness, congestion } = sim;
  const { slowed } = migrationOf(sim);
  const labor = laborStatus(sim);
  return { tick, population, pastGoals: pastLastGoal(population, sim.mapTiles, last?.pastGoals ?? false), fewServices: fewServices(sim.unserved, last?.fewServices ?? false), landHolds: landHolds(sim.landHeld, last?.landHolds ?? false), money, happiness, congestion, unemploymentRate: labor.rate, slowed, lack: slowed ? lackOf(sim) : null, wanted: jobsShort(labor) ? WORKPLACES : wantedTypes(sim.demand) };
}

/** What cost the most happiness while homes were slowed; a part that is the largest only for a moment does not change the advice. */
function lackLately(sim: TickUpdate, samples: readonly StatsSample[]): HappinessLack | null {
  const slowed = samples.filter(({ lack }) => lack !== null);
  const lack = (lastSpell(slowed, (sample) => sample.lack, LACK_TICKS) ?? slowed[slowed.length - 1])?.lack ?? null;
  // Once the player lowers the tax, that advice is done.
  return lack === 'tax' && !taxCanFall(sim) ? lackOf(sim) : lack;
}

/** `samples` end with the present. */
export function cityStatus(sim: TickUpdate, samples: readonly StatsSample[]): { labor: LaborStatus; budget: BudgetStatus; migration: MigrationStatus; milestone: MilestoneStatus } {
  const labor = laborStatus(sim);
  const wanted = wantedLately(samples);
  const budget = budgetOf(sim, wanted);
  const slowed = slowedLately(samples);
  const lack = lackLately(sim, samples);
  const stepForJobs = stepOf(sim, wantedTypes(sim.demand)) ?? roadlessWorkplaces(sim);
  const milestone = milestoneStatus({
    ...sim,
    pastGoals: samples[samples.length - 1].pastGoals,
    fewServices: samples[samples.length - 1].fewServices,
    landHolds: samples[samples.length - 1].landHolds,
    budgetWarning: budget.warning,
    laborWarning: laborWarning(labor, samples, stepForJobs, sim.roadsFull),
    // While jobs are open, the warning speaks of them and not of the step.
    laborAt: labor.openings === 0 ? stepForJobs?.at : undefined,
    slowed,
    lack,
    wanted,
    nextStep: (slowed && lack === 'jobs' ? roadlessWorkplaces(sim) : null) ?? stepOf(sim, wanted),
  });
  return { labor, budget, migration: migrationOf(sim), milestone };
}
