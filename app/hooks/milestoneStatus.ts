// milestoneStatus: every player-facing sentence about population milestones and locked
// tools (HUD goal, toolbar tooltip, banner). Pure, so the wording stays under test.

import { MILESTONES, requiredMilestone } from '@/game/core/milestones';
import { isStructureType } from '@/game/core/StructureMap';
import type { StructureType } from '@/game/core/StructureMap';
import type { Tool } from '@/game/tools';

/** Short building names, shared with the toolbar so a sentence always names the button to press. */
export const STRUCTURE_LABELS: Record<StructureType, string> = {
  power_plant: 'Power Plant',
  water_tower: 'Water Tower',
  police_station: 'Police',
  fire_station: 'Fire',
  hospital: 'Hospital',
  school: 'School',
  park: 'Park',
  central_station: 'Central Station',
};

/** One per tier below City. The HUD is sized for two lines of 35 characters, so keep each within that. */
const ADVICE: readonly string[] = [
  'Homes need jobs: zone commercial and industrial too.',
  'To grow past level 1, buildings need water and all four services.',
  'Zone more blocks, and give them all four services.',
];

/** Replaces the first advice while nobody lives here: the usual cause is a road that misses the plant, not missing jobs. */
const EMPTY_CITY_ADVICE = 'People move in where a road links the zones to a power plant.';

/** Replaces the tier advice from Town on, where every building it names is unlocked. */
const UNHAPPY_ADVICE = 'Unhappy cities fill slowly: add jobs, services and parks.';
/** First tier whose advice gives way to it. */
const UNHAPPY_ADVICE_FROM = 2;

const REWARD: readonly string[] = [
  'Build all five near your homes. Buildings only grow past level 1 where power, water and all four services reach them, and services reach two tiles from a road. Need flat ground? The Level tool is free.',
  'Bulldoze a tile in the middle of a built-up block and put a park there. Nearby buildings can then reach level 5.',
  'Build one in a district that has all four services, and buildings within 8 tiles can grow denser. Expect more traffic.',
];

export type MilestoneStatus = {
  tier: string;
  /** Null at City, and while two warnings already fill the HUD's space above the toolbar. */
  goal: { name: string; progress: number; count: string } | null;
  hint: string | null;
};

export type MilestoneMessage = { title: string; unlocked: string; body: string };

function buildingList(types: readonly StructureType[]): string {
  return types.map((type) => STRUCTURE_LABELS[type]).join(', ');
}

/** Null when nothing is missing. */
function missingLine(milestone: number, missing: readonly StructureType[]): string | null {
  return missing.length === 0 ? null : `${MILESTONES[milestone + 1].name} also needs: ${buildingList(missing)}.`;
}

/** `warningCount` is how many of the HUD's budget and labor warnings are showing. */
export function milestoneStatus(
  population: number,
  milestone: number,
  missing: readonly StructureType[],
  warningCount: number,
  slowed: boolean,
): MilestoneStatus {
  const tier = MILESTONES[milestone].name;
  const next = MILESTONES[milestone + 1];
  if (warningCount >= 2) return { tier, goal: null, hint: null };
  const unhappyAdvice = slowed && milestone >= UNHAPPY_ADVICE_FROM ? UNHAPPY_ADVICE : null;
  if (next === undefined) return { tier, goal: null, hint: warningCount === 0 ? unhappyAdvice : null };
  const advice = unhappyAdvice ?? (milestone === 0 && population === 0 ? EMPTY_CITY_ADVICE : ADVICE[milestone]);
  return {
    tier,
    goal: {
      name: next.name,
      progress: Math.min(1, population / next.population),
      count: `${population} / ${next.population}`,
    },
    // The missing list outranks a warning because it is what explains a full bar that does not advance.
    hint: missingLine(milestone, missing) ?? (warningCount === 0 ? advice : null),
  };
}

/** The message for reaching tier `to` (1 or higher). */
export function milestoneMessage(to: number): MilestoneMessage {
  const { name, unlocks } = MILESTONES[to];
  return {
    title: `Your ${MILESTONES[to - 1].name.toLowerCase()} is now a ${name}!`,
    unlocked: `Unlocked: ${buildingList(unlocks)}.`,
    body: REWARD[to - 1],
  };
}

/** Name of the tier that unlocks `tool`, or null when it can be used now. */
export function toolLockedUntil(tool: Tool, milestone: number): string | null {
  if (!isStructureType(tool)) return null;
  const required = requiredMilestone(tool);
  return required > milestone ? MILESTONES[required].name : null;
}

/** Why `tool` cannot be placed yet, or null when it is not locked. */
export function lockedToolMessage(
  tool: Tool,
  population: number,
  milestone: number,
  missing: readonly StructureType[],
): string | null {
  const tier = toolLockedUntil(tool, milestone);
  if (tier === null || !isStructureType(tool)) return null;
  const label = STRUCTURE_LABELS[tool];
  const required = requiredMilestone(tool);
  if (required > milestone + 1) return `${label} unlocks at ${tier}, after ${MILESTONES[required - 1].name}.`;
  const progress = `${label} unlocks at ${tier}: population ${population} / ${MILESTONES[required].population}.`;
  const needs = missingLine(milestone, missing);
  return needs === null ? progress : `${progress} ${needs}`;
}
