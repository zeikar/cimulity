/**
 * Population milestones: the city's tiers and which structures each one unlocks.
 * Pure rules only; `World` owns the current tier and ToolActions enforces the locks.
 */

import type { Structure, StructureType } from './StructureMap';

export interface Milestone {
  readonly name: string;
  readonly population: number;
  readonly unlocks: readonly StructureType[];
}

/** Index into MILESTONES at which each type unlocks. A Record, so a new StructureType does not compile without a tier. */
const REQUIRED_MILESTONE: Record<StructureType, number> = {
  power_plant: 0,
  water_tower: 1,
  police_station: 1,
  fire_station: 1,
  hospital: 1,
  school: 1,
  park: 2,
  central_station: 3,
};

export function requiredMilestone(type: StructureType): number {
  return REQUIRED_MILESTONE[type];
}

/**
 * Village at 60: enough tax to carry the plant and all five services. Those five unlock
 * together because growth past level 1 needs every one of them, so splitting them would
 * hand out a reward that does nothing.
 */
export const MILESTONES: readonly Milestone[] = [
  { name: 'Settlement', population: 0 },
  { name: 'Village', population: 60 },
  { name: 'Town', population: 300 },
  { name: 'City', population: 800 },
].map((tier, index) => ({
  ...tier,
  unlocks: (Object.keys(REQUIRED_MILESTONE) as StructureType[]).filter((type) => REQUIRED_MILESTONE[type] === index),
}));

export function isValidMilestone(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) < MILESTONES.length;
}

/** Buildings the current tier unlocked that are not standing; the next tier waits for them. Empty at the last tier. */
export function missingForNext(milestone: number, structures: Iterable<Structure>): StructureType[] {
  if (milestone >= MILESTONES.length - 1) return [];
  const standing = new Set<StructureType>();
  for (const s of structures) standing.add(s.type);
  return MILESTONES[milestone].unlocks.filter((type) => !standing.has(type));
}

/**
 * What the city lacks of the buildings without which nothing can grow past level 1: the
 * power plant, the water tower and the four services. The same at every tier, unlike
 * `missingForNext`, because a Town or City can lose them again.
 */
export function missingForGrowth(structures: Iterable<Structure>): StructureType[] {
  const standing = new Set<StructureType>();
  for (const s of structures) standing.add(s.type);
  return [...MILESTONES[0].unlocks, ...MILESTONES[1].unlocks].filter((type) => !standing.has(type));
}

/**
 * The tier after this check: the same one, or one higher. Never lower, because re-locking
 * would trap a city that shrank by losing the very building it now needs. Population alone
 * is not enough, since zoning first and powering last fills a whole city in one growth pass.
 */
export function nextMilestone(milestone: number, population: number, structures: Iterable<Structure>): number {
  const next = MILESTONES[milestone + 1];
  if (next === undefined || population < next.population) return milestone;
  return missingForNext(milestone, structures).length === 0 ? milestone + 1 : milestone;
}
