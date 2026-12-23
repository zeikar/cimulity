// milestoneStatus: every player-facing sentence about population milestones and locked
// tools (goal card, toolbar tooltip, strip). Pure, so the wording stays under test.

import { MILESTONES, requiredMilestone } from '@/game/core/milestones';
import { isStructureType } from '@/game/core/StructureMap';
import type { StructureType } from '@/game/core/StructureMap';
import type { Tool } from '@/game/tools';
import { TOOL_INFO, formatNumber } from './toolInfo';

/** One per tier below City. The goal card has room for two lines of 35 characters, so keep each within that. */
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
  'Build all five near your homes. Buildings only grow past level 1 where power, water and at least 25% of all four services reach them, and services reach two tiles from a road. Need flat ground? The Level tool is free.',
  'Bulldoze a tile in the middle of a built-up block and put a park there. Nearby buildings can then reach level 5.',
  'Put it by your busiest roads: within 8 tiles it halves traffic and buildings can grow denser. Each further station costs three times as much. Tall buildings cost more to serve, so income slows as the city grows up.',
];

export type MilestoneInput = {
  population: number;
  milestone: number;
  /** See missingForNext and missingForGrowth in milestones.ts. */
  missingForNext: readonly StructureType[];
  missingForGrowth: readonly StructureType[];
  budgetWarning: string | null;
  laborWarning: string | null;
  /** Happiness slows homes; see migrationStatus. */
  slowed: boolean;
};

export type MilestoneStatus = {
  tier: string;
  /** Null at City. */
  goal: { name: string; progress: number; count: string } | null;
  /** The most pressing problem. */
  notice: { tone: 'bad' | 'warn'; text: string } | null;
  /** What the next tier still waits for; it also explains a full bar that does not advance. */
  needs: string | null;
  /** Only when there is nothing more pressing to say. */
  advice: string | null;
};

export type MilestoneMessage = { title: string; unlocked: string; body: string };

function buildingList(types: readonly StructureType[]): string {
  return types.map((type) => TOOL_INFO[type].name).join(', ');
}

/** Null when nothing is missing. */
function missingLine(milestone: number, missing: readonly StructureType[]): string | null {
  return missing.length === 0 ? null : `${MILESTONES[milestone + 1].name} also needs: ${buildingList(missing)}.`;
}

/**
 * Jobs come before services: without them homes stop at 35 people however many services stand,
 * and with them the same city reaches hundreds.
 */
function noticeOf({ milestone, missingForNext, missingForGrowth, budgetWarning, laborWarning }: MilestoneInput): MilestoneStatus['notice'] {
  if (budgetWarning !== null) return { tone: 'bad', text: budgetWarning };
  if (laborWarning !== null) return { tone: 'warn', text: laborWarning };
  // A Settlement cannot build most of them yet. The rest of the time the "also needs" line may already name them.
  const lost = milestone === 0 ? [] : missingForGrowth.filter((type) => !missingForNext.includes(type));
  return lost.length === 0 ? null : { tone: 'bad', text: `Buildings cannot grow without: ${buildingList(lost)}.` };
}

function adviceOf({ population, milestone, slowed }: MilestoneInput): string | null {
  if (slowed && milestone >= UNHAPPY_ADVICE_FROM) return UNHAPPY_ADVICE;
  return milestone === 0 && population === 0 ? EMPTY_CITY_ADVICE : ADVICE[milestone] ?? null;
}

export function milestoneStatus(input: MilestoneInput): MilestoneStatus {
  const { population, milestone, missingForNext } = input;
  const next = MILESTONES[milestone + 1];
  const notice = noticeOf(input);
  const needs = missingLine(milestone, missingForNext);
  return {
    tier: MILESTONES[milestone].name,
    goal: next === undefined ? null : {
      name: next.name,
      progress: Math.min(1, population / next.population),
      count: `${formatNumber(population)} / ${formatNumber(next.population)}`,
    },
    notice,
    needs,
    advice: notice === null && needs === null ? adviceOf(input) : null,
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
  const label = TOOL_INFO[tool].name;
  const required = requiredMilestone(tool);
  if (required > milestone + 1) return `${label} unlocks at ${tier}, after ${MILESTONES[required - 1].name}.`;
  const progress = `${label} unlocks at ${tier}: population ${formatNumber(population)} / ${formatNumber(MILESTONES[required].population)}.`;
  const needs = missingLine(milestone, missing);
  return needs === null ? progress : `${progress} ${needs}`;
}
