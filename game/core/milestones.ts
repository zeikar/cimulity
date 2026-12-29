/**
 * Population milestones: the city's tiers, what each one asks for and which structures it unlocks.
 * Pure rules only; `World` owns the current tier and ToolActions enforces the locks.
 */

import { centralStationCount } from './downtown';
import type { GameMap } from './Map';
import { MAP_SIZES } from './mapSizes';
import { touchesRoad } from './roadGraph';
import { isHarbour, isLandmark, isPowerPlant, landmarksIn } from './StructureMap';
import type { Structure, StructureType } from './StructureMap';

export interface Milestone {
  readonly name: string;
  readonly population: number;
  /** Least city happiness to rise to this tier. */
  readonly happiness?: number;
  /** Least number of central stations standing to rise to this tier. */
  readonly centralStations?: number;
  /** Least number of landmarks standing to rise to this tier, of either kind. */
  readonly landmarks?: number;
  /** The next tier waits for all of these. No landmark is among them, or it would wait for both, no plant but the first: any other kind serves a city as well, no harbour of either type, for which a map may have no place, and no airport. */
  readonly unlocks: readonly StructureType[];
}

/** Index into MILESTONES at which each type unlocks. A Record, so a new StructureType does not compile without a tier. */
const REQUIRED_MILESTONE: Record<StructureType, number> = {
  power_plant: 0,
  wind_turbine: 2,
  solar_farm: 3,
  nuclear_plant: 4,
  fusion_plant: 5,
  water_tower: 1,
  police_station: 1,
  fire_station: 1,
  hospital: 1,
  school: 1,
  park: 2,
  central_station: 3,
  harbour: 3,
  ferry_terminal: 3,
  airport: 4,
  botanical_garden: 4,
  sky_tower: 4,
};

/** What a building counts as where a city needs one of a kind: every plant makes power. */
const kindOf = (type: StructureType): StructureType => (isPowerPlant(type) ? 'power_plant' : type);

export function requiredMilestone(type: StructureType): number {
  return REQUIRED_MILESTONE[type];
}

/** Index of the tier from which the player chooses the tax; see World.chooseTaxRate. */
export const CITY = 3;

/** Index of the tier from which tracks can be laid. Not in `unlocks`, or the next tier would ask for one. */
export const RAIL_FROM = CITY;

/** Index of the tier from which the city has a feast at New Year. */
export const TOWN = 2;

/** Index of the tier from which bus stops can be placed. Not in `unlocks` for the same reason. */
export const BUS_FROM = TOWN;

/** Index of the tier from which services reach further; see World.serviceRange. */
export const METROPOLIS = 4;

/** Index of the tier from which subway entrances can be placed. Not in `unlocks` for the same reason as the tracks. */
export const SUBWAY_FROM = METROPOLIS;

/**
 * Village at 60: enough tax to carry the plant and all five services. Those five unlock
 * together because growth past level 1 needs every one of them, so splitting them would
 * hand out a reward that does nothing.
 * Megacity asks for more than size, so that growing fast and badly is not enough. After five stations its
 * money goes into a landmark for 400,000: a sixth station for 972,000 was a wait of up to 260 days with nothing to do.
 */
export const MILESTONES: readonly Milestone[] = [
  { name: 'Settlement', population: 0 },
  { name: 'Village', population: 60 },
  { name: 'Town', population: 300 },
  { name: 'City', population: 800 },
  { name: 'Metropolis', population: 2500 },
  { name: 'Megacity', population: 8000, happiness: 0.75, centralStations: 5, landmarks: 1 },
].map((tier, index) => ({
  ...tier,
  unlocks: (Object.keys(REQUIRED_MILESTONE) as StructureType[]).filter((type) => REQUIRED_MILESTONE[type] === index && !isLandmark(type) && !isHarbour(type) && type !== 'airport' && !(isPowerPlant(type) && kindOf(type) !== type)),
}));

/** What is left to aim for at the last tier. They are no tiers: nothing is unlocked or saved. Nearer to each other at first, because from 8,000 to 24,000 people a city takes longest. */
const PEOPLE_AFTER_THE_LAST_TIER: readonly number[] = [12_000, 16_000, 20_000, 24_000, 32_000, 40_000];
/** One half as wide again holds about half as many more. */
const PEOPLE_ON_A_WIDER_MAP: readonly number[] = [...PEOPLE_AFTER_THE_LAST_TIER, 50_000];
/** A large map holds about twice as many. */
const PEOPLE_ON_A_LARGE_MAP: readonly number[] = [...PEOPLE_AFTER_THE_LAST_TIER, 60_000, 75_000];

export function peopleToAimFor(mapTiles: number): readonly number[] {
  if (mapTiles >= MAP_SIZES.large ** 2) return PEOPLE_ON_A_LARGE_MAP;
  return mapTiles > MAP_SIZES.normal ** 2 ? PEOPLE_ON_A_WIDER_MAP : PEOPLE_AFTER_THE_LAST_TIER;
}

export function isValidMilestone(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) < MILESTONES.length;
}

const kindsOf = (structures: Iterable<Structure>): ReadonlySet<StructureType> => new Set([...structures].map(({ type }) => kindOf(type)));

/** Whether a building like this gives nothing until a road touches it. */
export const worksThroughRoad = (type: StructureType): boolean => NEEDED_TO_GROW.includes(kindOf(type)) || isHarbour(type) || type === 'airport';

/** Buildings the current tier unlocked that are not standing; the next tier waits for them. Empty at the last tier. */
export function missingForNext(milestone: number, structures: Iterable<Structure>): StructureType[] {
  if (milestone >= MILESTONES.length - 1) return [];
  const standing = kindsOf(structures);
  return MILESTONES[milestone].unlocks.filter((type) => !standing.has(type));
}

/** The power plant, the water tower and the four services: without one of each nothing grows past level 1, and each works through a road. */
export const NEEDED_TO_GROW: readonly StructureType[] = [...MILESTONES[0].unlocks, ...MILESTONES[1].unlocks];

/**
 * What the city lacks of the buildings without which nothing can grow past level 1. The same at every tier, unlike
 * `missingForNext`, because a city of any later tier can lose them again.
 */
export function missingForGrowth(structures: Iterable<Structure>): StructureType[] {
  const standing = kindsOf(structures);
  return NEEDED_TO_GROW.filter((type) => !standing.has(type));
}

/** Those of the same buildings that stand but do nothing, because no road touches any of their kind. They still count for the next tier. */
export function offRoad(map: GameMap, structures: readonly Structure[]): StructureType[] {
  return NEEDED_TO_GROW.filter((type) => {
    const standing = structures.filter((s) => kindOf(s.type) === type);
    return standing.length > 0 && !standing.some(({ footprint }) => touchesRoad(map, footprint));
  });
}

/**
 * The tier after this check: the same one, or one higher. Never lower, because re-locking
 * would trap a city that shrank by losing the very building it now needs. Population alone
 * is not enough, since zoning first and powering last fills a whole city in three growth passes.
 */
export function nextMilestone(milestone: number, population: number, happiness: number, structures: Iterable<Structure>): number {
  const next = MILESTONES[milestone + 1];
  if (next === undefined || population < next.population || happiness < (next.happiness ?? 0)) return milestone;
  // Copied, because it is read twice and an iterator can be read only once.
  const standing = [...structures];
  if (centralStationCount(standing) < (next.centralStations ?? 0) || landmarksIn(standing).length < (next.landmarks ?? 0)) return milestone;
  return missingForNext(milestone, standing).length === 0 ? milestone + 1 : milestone;
}
