// milestoneStatus: every player-facing sentence about population milestones and locked
// tools (goal card, toolbar tooltip, strip). Pure, so the wording stays under test.

import { LANDMARKS, PARK_RESIDENTS_NEEDED, SKYSCRAPER_JOBS_NEEDED, landmarkReady } from '@/game/core/landmarks';
import type { LandmarkProgress } from '@/game/core/landmarks';
import { BUS_FROM, CITY, METROPOLIS, MILESTONES, RAIL_FROM, SUBWAY_FROM, peopleToAimFor, requiredMilestone } from '@/game/core/milestones';
import { LAND_FROM, TRACT_DEPTH, offersLand } from '@/game/core/openLand';
import { MAP_SIZES } from '@/game/core/mapSizes';
import { isLandmark, isStructureType, structureFootprintSize } from '@/game/core/StructureMap';
import { PARK_COST, POWER_PLANT_COST, ROAD_COST, leastToStart, structureCost } from '@/game/core/World';
import type { Blackout } from '@/game/core/blackout';
import type { BuildingType } from '@/game/core/Building';
import type { Unserved } from '@/game/core/growthBlockers';
import type { LandHeld } from '@/game/core/landHeld';
import type { NextStep } from '@/game/core/nextStep';
import type { LandmarkType, StructureType } from '@/game/core/StructureMap';
import { isNearlyShort, isShort, plantOutput } from '@/game/core/powerPlants';
import type { PowerUse } from '@/game/core/powerPlants';
import { TAX } from '@/game/core/taxes';
import type { TaxRate } from '@/game/core/taxes';
import { Tool } from '@/game/tools';
import type { TileCoord } from '@/game/types/coordinates';
import type { HappinessLack } from './happinessText';
import type { ToolCity } from './toolInfo';
import { DEMAND_NOUNS, TOOL_INFO, ZONE_NAMES, formatNumber, listNames, percentDown, powerText } from './toolInfo';

/** While homes, shops and industry are all wanted. The goal card has room for two lines of 35 characters, so keep each hint within that. */
const ZONE_BLOCKS = 'Zone more blocks, and give them all four services.';
const ZONE_BLOCKS_AT_CITY = 'Zone more blocks, on the hills and at the water too.';
const ENOUGH_STATIONS = 'Enough stations stand: now zone more blocks for more people.';
/** The same three where no free tile is left beside a road. */
const ROAD_FOR_BLOCKS = 'Draw a road for more blocks, and give them all four services.';
const ROAD_FOR_BLOCKS_AT_CITY = 'Draw a road for more blocks, on the hills and at the water too.';
const ENOUGH_STATIONS_FOR_A_ROAD = 'Enough stations stand: draw a road and zone blocks for more people.';
/** Below the buildings that the next tier needs, where none of them has a place. */
const ROAD_FOR_A_SITE = 'Draw a road first: no place beside the others is large enough.';
/** Where no block fits any more. */
const FILL_GAPS = 'Little land is left: zone the gaps, and put parks near homes with none.';

/** Replaces the tier advice from Town on, where every building it names is unlocked, and names only what costs the most happiness. */
const UNHAPPY_ADVICE: Record<HappinessLack, string> = {
  land: 'Unhappy: land value is low. Add services and parks near homes.',
  jobs: 'Unhappy: too many have no job. Zone shops and industry.',
  budget: 'Unhappy: money is short. Earn more than you spend, and save.',
  traffic: 'Unhappy: roads are too full. Add bus stops or a second way round.',
  tax: 'Unhappy: the tax is high. Lower it in Stats.',
};
/** In place of the one about traffic, once the subway can be built. */
const FULL_ROADS_ADVICE = 'Unhappy: roads are too full. Add bus stops, a subway or more roads.';
/** Once there is nothing left to save for. */
const RICH_ADVICE = 'Your city is rich: choose the Low tax in Stats for happier people.';
const LOWER_TAX_ADVICE = 'High tax halves growth: lower it in Stats to grow faster.';
/** First tier whose advice gives way to it, and to the one about services: below Town the card asks for the first of each. */
const PROBLEM_ADVICE_FROM = 2;

/**
 * What to do first with what each tier gives; the last one gives nothing, and has farCity. At most 35 words, or nobody reads them.
 * What a building does beyond that stands in the strip of its tool.
 */
const REWARD: readonly string[] = [
  'Build all five near your homes. Houses grow taller only where every one of them reaches.',
  'Put a park on a garden in the middle of a built-up block: buildings near it can reach level 5. A bus stop near homes and one near jobs take people off the roads.',
  'Put a Central Station by your busiest roads: it halves traffic, and buildings round it can grow denser. In Stats you can now choose the tax.',
  `A Megacity needs a landmark. Put parks near ${formatNumber(PARK_RESIDENTS_NEEDED)} residents for the Garden, or grow ${SKYSCRAPER_JOBS_NEEDED} jobs in skyscrapers for the Sky Tower.`,
];

export type MilestoneInput = {
  population: number;
  /** See StatsSample. */
  pastGoals: boolean;
  mapTiles: number;
  fewServices: boolean;
  unserved: Unserved;
  /** See StatsSample. */
  landHolds: boolean;
  landHeld: LandHeld;
  milestone: number;
  money: number;
  /** See StatsSample; held for a while by wantedLately in cityStatus.ts. */
  wanted: readonly BuildingType[];
  happiness: number;
  /** How many stand. */
  centralStations: number;
  /** Those that stand. */
  landmarks: readonly LandmarkType[];
  landmarkProgress: LandmarkProgress;
  /** See missingForNext, missingForGrowth and offRoad in milestones.ts. */
  missingForNext: readonly StructureType[];
  missingForGrowth: readonly StructureType[];
  offRoad: readonly StructureType[];
  blackout: Blackout | null;
  power: PowerUse;
  /** In force, and chosen for next month. */
  taxRate: TaxRate;
  nextTaxRate: TaxRate;
  /** Tax alone. The fares do not change with the rate. */
  monthlyIncome: number;
  monthlyFees: number;
  monthlyUpkeep: number;
  /** See stepOf in cityStatus.ts. */
  nextStep: NextStep | null;
  /** See nextStep.ts. */
  littleLand: boolean;
  roadsFull: boolean;
  /** See hasSite in ToolActions.ts. */
  noSite: boolean;
  employed: number;
  unemployed: number;
  /** 0 means that no shop or industry stands. */
  jobsCapacity: number;
  budgetWarning: string | null;
  laborWarning: string | null;
  /** The place it speaks of, if there is one. */
  laborAt?: TileCoord;
  /** Happiness has slowed homes for a while; see slowedLately in migrationStatus.ts. */
  slowed: boolean;
  /** What costs the most happiness; see lackLately in cityStatus.ts. */
  lack: HappinessLack | null;
};

/** The next tier, then a number of people. `name` and `progress` are null past the last of them, where there is nothing left to fill. */
export type Goal = { name: string | null; progress: number | null; count: string };

export type MilestoneStatus = {
  tier: string;
  goal: Goal;
  /** The most pressing problem, and its place on the map if there is one to show: with `to` the other end of a road that is missing. */
  notice: { tone: 'bad' | 'warn'; text: string; at?: TileCoord | null; to?: TileCoord | null } | null;
  /** What the first home or else the next tier still waits for, which also explains a full bar that does not advance. At the last tier, what to build next. */
  needs: string | null;
  /** What to do meanwhile: only without a notice, and before the last tier with `needs` only until that can be built. */
  advice: string | null;
  /** Where the land is, if `needs` or `advice` says that some needs a road. Its own notice has its own place. */
  place?: TileCoord;
  /** The very tile where `advice` would have a park. */
  parkAt?: TileCoord;
};

/** The sentence `lead` ends with `tier`, and `gives` names the `unlocks` too. `at` is the place to show, if there is one. */
export type MilestoneMessage = { lead: string; tier: string; unlocks: readonly Tool[]; gives: string; body: string; at?: TileCoord };

function buildingList(types: readonly StructureType[]): string {
  // Any plant will do.
  return types.map((type) => (type === 'power_plant' ? 'Power Plant' : TOOL_INFO[type].name)).join(', ');
}

/** Whether one of them needs a place that no road has left. A water tower or a park fits any gap. */
function lacksSite(missing: readonly StructureType[], noSite: boolean): boolean {
  return noSite && missing.some((type) => structureFootprintSize(type).w > 1);
}

/** Null when nothing is missing. */
function missingLine(milestone: number, missing: readonly StructureType[]): string | null {
  return missing.length === 0 ? null : `${MILESTONES[milestone + 1].name} also needs: ${buildingList(missing)}.`;
}

/** The same on the card. A city far too large for its tier has earned a smile, where that leaves a line of 35 characters for what is missing. */
function missingOnCard({ population, milestone, missingForNext }: MilestoneInput): string | null {
  const line = missingLine(milestone, missingForNext);
  if (line === null || line.length > 35 || population < 10 * MILESTONES[milestone + 1].population) return line;
  return `The largest ${MILESTONES[milestone].name.toLowerCase()} in the world! ${line}`;
}

/** People without a job beside jobs without people. */
const APART = 'Workers without a job have no road to the open jobs: build one.';

function zoneMore(types: readonly BuildingType[], jobsStand: boolean, roadsFull: boolean, nearServices = false): string {
  // Both do not fit beside "more", nor does either beside the road that has to come first.
  const [zone, where] = roadsFull ? ['draw a road, zone', 'beside it'] : nearServices ? ['zone', 'by a road near services'] : ['zone more', 'beside a road'];
  const homes = types.includes('residential');
  // Workplaces alone are wanted for want of jobs, but shops alone also for want of shops.
  if (!homes && types.includes('industrial')) return jobsStand ? `Homes need jobs: ${zone} shops and industry ${where}.` : `Homes need jobs: ${roadsFull ? 'draw a road, zone commercial and industrial by it' : 'zone commercial and industrial too'}.`;
  if (homes && types.length === 1) return `Shops and industry need workers: ${zone} homes ${where}.`;
  return `To grow, ${zone} ${listNames(types.map((type) => DEMAND_NOUNS[type]))} ${where}.`;
}

/** While so many buildings wait for land value that more blocks would only add to them. */
function parkAdvice({ landHolds, landHeld: { waiting, park } }: MilestoneInput): string | null {
  return landHolds && park !== null ? `${formatNumber(waiting)} buildings need nicer land. A park here helps ${park.helps}.` : null;
}

/** The next step from Village on: what the city asks for most. */
function growMore(input: MilestoneInput): string {
  const { population, milestone, wanted, centralStations, littleLand, roadsFull } = input;
  if (wanted.length < 3) return zoneMore(wanted, true, roadsFull, true);
  const park = parkAdvice(input);
  if (park !== null) return park;
  if (littleLand) return FILL_GAPS;
  if (milestone === METROPOLIS - 1) return roadsFull ? ROAD_FOR_BLOCKS_AT_CITY : ZONE_BLOCKS_AT_CITY;
  const { population: people, centralStations: stations } = MILESTONES[METROPOLIS + 1];
  return milestone === METROPOLIS && population < people && centralStations >= stations! ? (roadsFull ? ENOUGH_STATIONS_FOR_A_ROAD : ENOUGH_STATIONS) : roadsFull ? ROAD_FOR_BLOCKS : ZONE_BLOCKS;
}

export function stepText({ firstHome, what, types, partly }: NextStep, jobsStand: boolean, roadsFull: boolean): string {
  const zone = partly ? `Some ${ZONE_NAMES[types[0]]} land` : `The ${ZONE_NAMES[types[0]]} zone`;
  switch (what) {
    case 'first-road': return 'Draw a road, then zone homes beside it.';
    case 'zone': return firstHome ? `People need homes: ${roadsFull ? 'draw a road, zone Residential beside it' : 'zone Residential beside a road'}.` : zoneMore(types, jobsStand, roadsFull);
    // Only old saves have zones on slopes. Zoned anew, land takes the height of its road where it can.
    // Partly, it can be one tile anywhere; the ground has a mark there (zoneMarks.ts).
    case 'slope': return `${partly ? `Marked ${ZONE_NAMES[types[0]]} land` : zone} is on a slope. Bulldoze it, zone flat land.`;
    case 'road': return `${zone} needs a road beside it.`;
    case 'plant': return 'Homes need power: build a Power Plant beside the road.';
    case 'plant-road': return "No road touches the Power Plant. Join it to the zone's road.";
    case 'join': return `${zone} has no power: join its road to the Power Plant's.`;
    case 'wait': return firstHome ? 'People are about to move in.' : 'More buildings are on the way.';
  }
}

/** What a city without a home waits for. From City on it had hundreds of them, and the words for a new map would sound as if nobody had noticed. */
function firstHomeText({ population, milestone, roadsFull, noSite }: MilestoneInput, step: NextStep): string {
  if (step.what === 'plant' && noSite) return 'Homes need power: build a Power Plant beside a new road.';
  if (milestone >= CITY && step.what === 'zone') {
    // The population counts who works here too, which this explains.
    return population > 0 ? `${formatNumber(population)} work here, nobody sleeps here. Zone Residential by a road.` : 'Very quiet here. Zone Residential beside a road: someone may return.';
  }
  return `${milestone >= CITY && step.what === 'first-road' && population === 0 ? 'Very quiet here. ' : ''}${stepText(step, false, roadsFull)}`;
}

/** How large the blackout is and what it costs, then the way out, then the help that makes sure there is one. */
function blackoutText({ dark, total, lostTax, cause }: Blackout, money: number): string {
  const one = dark === 1;
  const where = `${formatNumber(dark)} of ${formatNumber(total)} building${total === 1 ? '' : 's'}`;
  const size = lostTax === 0
    ? `No power in ${where}, ${one ? 'and it is empty' : 'all of them empty'}.`
    : `No power in ${dark === total ? 'any building' : where}: half tax, less happiness, no growth.`;
  const wayOut = {
    plant: `Build a Power Plant for ${formatNumber(POWER_PLANT_COST)}.`,
    'plant-road': 'No road touches the Power Plant.',
    road: `Put a road beside ${one ? 'it' : 'them'} that joins the Power Plant's.`,
    join: `Join ${one ? 'its' : 'their'} road to the Power Plant's.`,
  }[cause];
  const help = money < POWER_PLANT_COST ? ` Until the power is back, every month ends with at least ${formatNumber(POWER_PLANT_COST)} for repairs.` : '';
  return `${size} ${wayOut}${help}`;
}

/**
 * How many buildings emptied, and what fills them again; null while they are few. `cost` is the least that takes. Seven of eight buildings
 * can go while the card speaks of the jobs that went with them. The loss of a plant or a water tower empties nothing.
 */
function emptiedText({ milestone, unserved: { empty, total }, missingForGrowth, offRoad }: MilestoneInput): { text: string; cost: number } | null {
  if (empty < 10 || empty < 0.1 * total) return null;
  const isService = (type: StructureType) => type !== 'power_plant' && type !== 'water_tower';
  const [lost, unjoined] = [missingForGrowth.filter(isService), offRoad.filter(isService)];
  const [cure, cost] = lost.length > 0 ? [`Build again: ${buildingList(lost)}.`, structureCost(lost[0], 0)]
    : unjoined.length > 0 ? [`No road touches: ${buildingList(unjoined)}.`, ROAD_COST]
    : milestone < requiredMilestone('park') ? ['Add services near them.', structureCost('police_station', 0)] : ['Add services and parks near them.', PARK_COST];
  return { text: `${formatNumber(empty)} of ${formatNumber(total)} buildings are empty: low land value. ${cure}`, cost };
}

/**
 * A blackout comes first: cut roads often cause the other problems, which can also stay true for months.
 * Emptied buildings take the place of the budget warning, which asks to bulldoze services, while the way out can be paid for.
 * Without money trouble they come after a power shortage and a lost water tower, which stop all growth and take one building to end,
 * but before the jobs, which went with them.
 * Jobs come before a lost service: without them homes stop at 35 people however many services stand,
 * and with them the same city reaches hundreds. But a building that stands only waits for a road, which costs next to
 * nothing, while its price is paid and its upkeep goes on.
 * That power runs low comes before them, since work for all takes more power, and one plant is all it needs. Only
 * a lost service is worse, because then nothing grows already.
 */
function noticeOf(input: MilestoneInput): MilestoneStatus['notice'] {
  const { milestone, money, missingForNext, missingForGrowth, offRoad, blackout, power, nextStep, noSite, budgetWarning, laborWarning, laborAt } = input;
  if (blackout !== null) return { tone: 'bad', text: blackoutText(blackout, money), at: blackout.at, to: blackout.to };
  const emptied = nextStep?.firstHome ? null : emptiedText(input);
  if (budgetWarning !== null) return { tone: 'bad', text: emptied !== null && money >= emptied.cost ? emptied.text : budgetWarning };
  if (isShort(power)) return { tone: 'bad', text: `Short of power: ${formatNumber(power.need)} MW needed, ${formatNumber(power.supply)} made. Nothing grows until another plant stands beside a ${noSite ? 'new ' : ''}road.` };
  // The first home waits for one thing only, which the line below names.
  if (nextStep?.firstHome) return null;
  // A Settlement cannot build most of them yet. The rest of the time the "also needs" line may already name them.
  const lost = milestone === 0 ? [] : missingForGrowth.filter((type) => !missingForNext.includes(type));
  const onlyNoWater = [...lost, ...offRoad].join() === 'water_tower';
  if (emptied !== null && !onlyNoWater) return { tone: 'bad', text: emptied.text };
  const low = isNearlyShort(power);
  if (laborWarning !== null && emptied === null && offRoad.length === 0 && !low) return { tone: 'warn', text: laborWarning, at: laborAt };
  if (low && lost.length === 0) return { tone: 'warn', text: `Power is running low: ${powerText(power)} in use. ${milestone >= requiredMilestone('fusion_plant') && money >= structureCost('fusion_plant', 0) ? `A ${TOOL_INFO[Tool.FUSION_PLANT].name} makes ${formatNumber(plantOutput('fusion_plant', 0))}.` : `Build another plant by a ${noSite ? 'new ' : ''}road soon.`}` };
  if (offRoad.length === 0 && lost.length === 0) return null;
  if (offRoad.length === 0) return { tone: 'bad', text: `Buildings cannot grow${lacksSite(lost, noSite) ? '. Draw a road, then build' : ' without'}: ${buildingList(lost)}.` };
  const text = `No road touches: ${buildingList(offRoad)}.`;
  if (lost.length === 0) return { tone: 'bad', text: `${text} ${offRoad.length === 1 ? 'It does' : 'They do'} nothing yet.` };
  return { tone: 'bad', text: `Missing: ${buildingList(lost)}. ${text}` };
}

/** Whether the city is past the last number of people to aim for. `before`: it was a moment ago. A city that swings about that number must not get a bar and lose it again every few days. */
export function pastLastGoal(population: number, mapTiles: number, before: boolean): boolean {
  return population >= peopleToAimFor(mapTiles).at(-1)! - (before ? 1000 : 0);
}

/** Whether so many buildings lack a service that it holds the city back. `before`: they did a moment ago; a building more or less must not turn the advice about. */
export function fewServices({ lacking, total }: Pick<Unserved, 'lacking' | 'total'>, before: boolean): boolean {
  return before ? lacking > 8 && lacking > 0.15 * total : lacking >= 10 && lacking >= 0.2 * total;
}

function goalOf({ population, mapTiles, milestone, pastGoals }: MilestoneInput): Goal {
  const next = MILESTONES[milestone + 1];
  if (next !== undefined) return { name: next.name, progress: Math.min(1, population / next.population), count: `${formatNumber(population)} / ${formatNumber(next.population)}` };
  const targets = peopleToAimFor(mapTiles);
  const people = pastGoals ? undefined : targets.find((target) => population < target);
  if (people === undefined) return { name: null, progress: null, count: `${formatNumber(population)} people` };
  // From the last goal on, or the bar would never look emptier than two thirds again.
  const from = targets.findLast((target) => target <= population) ?? MILESTONES[milestone].population;
  return { name: `${formatNumber(people)} people`, progress: Math.max(0, (population - from) / (people - from)), count: formatNumber(population) };
}

/** The next rate down must pay the bills, or the budget warning would ask to raise the tax again. */
export function canLowerTax({ taxRate, nextTaxRate, monthlyIncome, monthlyFees, monthlyUpkeep }: Pick<MilestoneInput, 'taxRate' | 'nextTaxRate' | 'monthlyIncome' | 'monthlyFees' | 'monthlyUpkeep'>): boolean {
  if (nextTaxRate === 'low') return false;
  const lower = nextTaxRate === 'high' ? 'normal' : 'low';
  return (monthlyIncome * TAX[lower].perPerson) / TAX[taxRate].perPerson + monthlyFees >= monthlyUpkeep;
}

/** Only once the people are there: until then it can still change. */
function missingHappiness(input: MilestoneInput): string | null {
  const { population, milestone, happiness, nextTaxRate, wanted } = input;
  const next = MILESTONES[milestone + 1];
  if (next?.happiness === undefined || population < next.population || happiness >= next.happiness) return null;
  // Where no more homes are wanted, jobs are what is missing. On Low, a building that is too dear would ask to raise the tax again.
  const cut = wanted.includes('residential') && canLowerTax(input) && !(nextTaxRate === 'normal' && missingBuilding(input)?.tooDear);
  return `${next.name} also needs ${percentDown(next.happiness)} happiness (now ${percentDown(happiness)}): ${cut ? 'cut taxes or add parks' : 'add jobs and parks'}.`;
}

/** A building the city should have next. `tooDear`: only the money is missing. */
type Wish = { text: string; tooDear: boolean; canBuild: boolean };

/** Low can delay a Megacity by hundreds of days. From Normal to High gains nothing here: the people come later. */
function raiseTax({ money, nextTaxRate, monthlyIncome, monthlyFees, monthlyUpkeep }: MilestoneInput, cost: number): string {
  // A choice starts next month, too late for what this month's money pays for.
  return nextTaxRate === 'low' && cost - money > monthlyIncome + monthlyFees - monthlyUpkeep ? ': raise the tax in Stats' : '';
}

function missingStations(input: MilestoneInput): Wish | null {
  const { milestone, centralStations, money, noSite } = input;
  const next = MILESTONES[milestone + 1];
  if (next?.centralStations === undefined || centralStations >= next.centralStations) return null;
  const cost = structureCost('central_station', centralStations);
  const tooDear = cost > money;
  const how = tooDear ? `The next costs ${formatNumber(cost)}${raiseTax(input, cost)}.` : noSite ? 'Draw a road for one.' : 'See busy roads in Data.';
  return { text: `${next.name} needs ${next.centralStations} Central Stations (${centralStations} now). ${how}`, tooDear, canBuild: !tooDear };
}

/** "Garden or Sky Tower". */
function landmarkNames(types: readonly LandmarkType[]): string {
  return types.map((type) => TOOL_INFO[type].short ?? TOOL_INFO[type].name).join(' or ');
}

function missingLandmark(input: MilestoneInput): Wish | null {
  const { milestone, landmarks, landmarkProgress, money } = input;
  const next = MILESTONES[milestone + 1];
  if (landmarks.length >= (next?.landmarks ?? 0)) return null;
  const lead = `${next.name} needs a landmark`;
  const earned = LANDMARKS.filter((type) => landmarkReady(type, landmarkProgress));
  // The Garden's way only: a park can be built today, a skyscraper cannot.
  if (earned.length === 0) return { text: `${lead}: put ${landmarkNeeds('botanical_garden', landmarkProgress)}.`, tooDear: false, canBuild: false };
  const cost = structureCost(earned[0], 0, landmarks.length);
  if (cost > money) return { text: `${lead}. The ${landmarkNames(earned)} costs ${formatNumber(cost)}${raiseTax(input, cost)}.`, tooDear: true, canBuild: false };
  return { text: `${lead}: you can build the ${landmarkNames(earned)} now.`, tooDear: false, canBuild: true };
}

/** What the next tier still asks the player to build. The stations come first: they make the city that earns a landmark. */
function missingBuilding(input: MilestoneInput): Wish | null {
  return missingStations(input) ?? missingLandmark(input);
}

/**
 * At the last tier: the landmark that is left. No sixth station for 972,000 and no seventh for 2,916,000: in twelve pairs of played cities one that built the sixth, and
 * mostly the seventh too, had 24,000 people between 2% later and 6% earlier than the one that built neither, and spent much of that time saving for them.
 */
function nextWish({ milestone, landmarks, landmarkProgress, money }: MilestoneInput): Wish | null {
  if (milestone < MILESTONES.length - 1) return null;
  const left = LANDMARKS.filter((type) => !landmarks.includes(type));
  if (left.length === 0) return null;
  const earned = left.filter((type) => landmarkReady(type, landmarkProgress));
  if (earned.length === 0) {
    const text = left[0] === 'sky_tower'
      ? `For the Sky Tower, grow skyscrapers with ${SKYSCRAPER_JOBS_NEEDED} jobs (${formatNumber(landmarkProgress.skyscraperJobs)} now).`
      : `For the Garden, put ${landmarkNeeds('botanical_garden', landmarkProgress)}.`;
    return { text, tooDear: false, canBuild: false };
  }
  const cost = structureCost(earned[0], 0, landmarks.length);
  if (cost > money) return { text: `Save ${formatNumber(cost)} for the ${landmarkNames(earned)}.`, tooDear: true, canBuild: false };
  return { text: `You can build the ${landmarkNames(earned)} now.`, tooDear: false, canBuild: true };
}

function isUnhappy({ milestone, slowed, lack }: MilestoneInput): boolean {
  return slowed && lack !== null && milestone >= PROBLEM_ADVICE_FROM;
}

function adviceOf(input: MilestoneInput): string | null {
  const { wanted, nextStep, employed, unemployed, jobsCapacity, lack } = input;
  const apart = unemployed > 0 && jobsCapacity > employed;
  const unhappy = isUnhappy(input);
  // "Zone shops and industry" would only make more of what already waits for a road.
  const roadForJobs = unhappy && lack === 'jobs' && !apart && nextStep?.what === 'road' && !nextStep.types.includes('residential');
  // High is for saving, and every building that is needed stands.
  const tooHigh = input.nextTaxRate === 'high' && canLowerTax(input) && missingBuilding(input) === null;
  const unserved = input.fewServices && input.milestone >= PROBLEM_ADVICE_FROM;
  // Land left over beside buildings that stand holds a city back less than unhappiness, a high tax or missing services do.
  if (nextStep !== null && (roadForJobs || !((unhappy || tooHigh || unserved) && nextStep.partly))) return nextStep.what === 'zone' && apart ? APART : stepText(nextStep, jobsCapacity > 0, input.roadsFull);
  if (unhappy && lack === 'traffic' && input.milestone >= SUBWAY_FROM) return FULL_ROADS_ADVICE;
  if (unhappy) return lack === 'jobs' && apart ? APART : UNHAPPY_ADVICE[lack!];
  if (tooHigh) return LOWER_TAX_ADVICE;
  if (unserved) return `${formatNumber(input.unserved.lacking)} of ${formatNumber(input.unserved.total)} buildings lack a service: see Services in Data.`;
  // Where homes are wanted too, a few people out of reach of a job are not what holds a big city back.
  if (apart && !wanted.includes('residential')) return APART;
  if (input.milestone === MILESTONES.length - 1 && nextWish(input) === null && canLowerTax(input)) return RICH_ADVICE;
  return growMore(input);
}

/**
 * Without people nothing is earned, and nothing can be sold. While any building stands, also an empty one, an unpaid month
 * brings enough to start; see HELPED_BELOW. With a plant, whatever else is missing takes at least one more tile of zone.
 */
function cannotStart({ unserved, missingForGrowth, nextStep, money }: MilestoneInput): string | null {
  if (unserved.total > 0 || !nextStep?.firstHome || nextStep.what === 'wait') return null;
  const noPlant = missingForGrowth.includes('power_plant');
  if (money >= leastToStart(!noPlant)) return null;
  return `Not enough money left ${noPlant ? 'for a Power Plant' : 'to build anything'}. Start a new city from the Menu.`;
}

export function milestoneStatus(input: MilestoneInput): MilestoneStatus {
  const { milestone, nextStep } = input;
  const dead = cannotStart(input);
  if (dead !== null) return { tier: MILESTONES[milestone].name, goal: goalOf(input), notice: { tone: 'bad', text: dead }, needs: null, advice: null };
  const notice = noticeOf(input);
  const missing = nextStep?.firstHome ? null : missingOnCard(input);
  const first = nextStep?.firstHome ? firstHomeText(input, nextStep) : missing ?? missingHappiness(input);
  // These are a goal for hours, so in an unhappy city they give way to the advice, which a notice hides. A wish has to wait while
  // something is badly wrong; what the next tier needs stays, because it explains the bar.
  const building = first !== null || (notice === null && isUnhappy(input)) ? null : missingBuilding(input) ?? (notice?.tone === 'bad' ? null : nextWish(input));
  const needs = first ?? building?.text ?? null;
  // The missing buildings are a goal for hours too. Beside them, land that waits for power or a road would seem to need them,
  // and where no road has a place for any of them, nobody could build one.
  const waiting = missing === null ? null
    : lacksSite(input.missingForNext, input.noSite) ? ROAD_FOR_A_SITE
    : (nextStep?.what === 'join' || nextStep?.what === 'road') && !(nextStep.partly && isUnhappy(input)) ? stepText(nextStep, false, input.roadsFull) : null;
  // Before the last tier the building is the next thing to do. After it nothing waits for the landmark, and whoever wants none still needs advice.
  const advice = notice !== null || (building?.canBuild && milestone < MILESTONES.length - 1) ? null : first === null ? adviceOf(input) : waiting;
  // The card often says something else than the next step.
  const place = nextStep?.at && [needs, advice].includes(stepText(nextStep, false, input.roadsFull)) ? nextStep.at : undefined;
  const parkAt = advice !== null && advice === parkAdvice(input) ? input.landHeld.park!.at : undefined;
  return { tier: MILESTONES[milestone].name, goal: goalOf(input), notice, needs, advice, place, parkAt };
}

/** Index of the tier from which `tool` can be used. */
function tierOf(tool: Tool): number {
  if (tool === Tool.RAIL) return RAIL_FROM;
  if (tool === Tool.BUS_STOP) return BUS_FROM;
  if (tool === Tool.SUBWAY) return SUBWAY_FROM;
  return isStructureType(tool) ? requiredMilestone(tool) : 0;
}

/** The tools that tier `milestone` (1 or higher) unlocks, in the order of Tool. */
export function toolsUnlockedAt(milestone: number): readonly Tool[] {
  return Object.values(Tool).filter((tool) => tierOf(tool) === milestone);
}

/**
 * Whether `tool` has a button while `held` is in hand. A locked building shows what is to come. The bus stop, Rail, the subway, the harbours and the airport would
 * only make the opening look fuller. A landmark has one from when the city has earned it until it stands.
 */
export function onToolbar(tool: Tool, { milestone, landmarks, landmarkProgress }: ToolCity, held: Tool): boolean {
  if (isLandmark(tool)) return tool === held || (milestone >= tierOf(tool) && !landmarks.includes(tool) && landmarkReady(tool, landmarkProgress));
  return TOOL_INFO[tool].group !== 'Transit' || milestone >= tierOf(tool);
}

/** Those a city has earned, or did before: they stand. */
export function earnedLandmarks(city: ToolCity): Tool[] {
  return Object.values(Tool).filter((tool) => isLandmark(tool) && (city.landmarks.includes(tool) || onToolbar(tool, city, Tool.SELECT)));
}

/** Those of `earned` whose message still holds: "You can build" is wrong of one that stands by now, or whose people have left. */
export function landmarksToAnnounce(earned: readonly Tool[], city: ToolCity): Tool[] {
  return earned.filter((tool) => onToolbar(tool, city, Tool.SELECT));
}

/** What stays on the card above a message: the next goal, and a blackout or unpaid upkeep, which must not wait until it goes. */
export function besideMessage({ tier, goal, notice }: MilestoneStatus): MilestoneStatus {
  return { tier, goal, notice: notice?.tone === 'bad' ? notice : null, needs: null, advice: null };
}

/** Names the same number as the goal on the card above it. */
function farCity(population: number, mapTiles: number): string {
  const target = peopleToAimFor(mapTiles).find((people) => population < people);
  return `Few cities get this far. ${target === undefined ? 'Start' : `Can yours hold ${formatNumber(target)} people? Or start`} another city on a new map from the Menu.`;
}

/** The message for reaching tier `to` (1 or higher). */
export function milestoneMessage(to: number, population: number, mapTiles: number): MilestoneMessage {
  const { name } = MILESTONES[to];
  const unlocks = toolsUnlockedAt(to);
  return {
    lead: `Your ${MILESTONES[to - 1].name.toLowerCase()} is now a`,
    tier: `${name}!`,
    unlocks,
    gives: `Unlocked: ${listNames(unlocks.map((tool) => TOOL_INFO[tool].name))}.`,
    body: REWARD[to - 1] ?? farCity(population, mapTiles),
  };
}

const MOST_WITH_NEW_LAND = peopleToAimFor(MAP_SIZES.normal * (MAP_SIZES.normal + TRACT_DEPTH)).at(-1)!;

/** The message for the number `people` of peopleToAimFor. A city can have so many and be no Megacity yet: then that stays its goal. */
export function peopleMessage(people: number, milestone: number, mapTiles: number): MilestoneMessage {
  const targets = peopleToAimFor(mapTiles), next = targets.find((target) => target > people);
  const isLast = next === undefined && milestone === MILESTONES.length - 1;
  return {
    lead: 'Your city now has',
    tier: `${formatNumber(people)} people!`,
    unlocks: [],
    // The message for the last tier says the second of these too.
    gives: isLast ? 'Your city is complete.' : targets.indexOf(people) % 2 === 0 ? 'People keep moving in.' : 'Few cities get this far.',
    body: isLast ? (offersLand(people, mapTiles, false) ? `Open new land, and it can grow to ${formatNumber(MOST_WITH_NEW_LAND)} people.` : 'Look around, or start another one from the Menu.') : next === undefined ? 'Now make it a Megacity.' : `Can yours hold ${formatNumber(next)} people?`,
  };
}

export const LAND_MESSAGES: Record<'offer' | 'opened', MilestoneMessage> = {
  /** The city can open new land. Also for one that had the people before there was any to open. */
  offer: {
    lead: `With ${formatNumber(LAND_FROM)} people, your city gets`,
    tier: 'New land!',
    unlocks: [],
    gives: 'Choose a side to open. It is free.',
    body: 'You can open one side only.',
  },
  opened: {
    lead: 'Your city now has',
    tier: 'New land!',
    unlocks: [],
    gives: 'Build roads into it.',
    body: `With it, your city can grow to ${formatNumber(MOST_WITH_NEW_LAND)} people.`,
  },
};

/** The message when a city without a skyscraper gets one, on `at`. */
export function skyscraperMessage(at: TileCoord): MilestoneMessage {
  return {
    lead: 'Your city now has a',
    tier: 'Skyscraper!',
    unlocks: [],
    gives: 'Shops and offices on 3 by 2 tiles or more can become one.',
    body: 'The more tiles it stands on, the taller it is. To see behind it, turn the map or draw buildings low: buttons at the lower right. Jobs in skyscrapers earn the Sky Tower.',
    at,
  };
}

/** The message when a city earns a landmark: its button alone is easily missed. */
export function landmarkMessage(tool: Tool, city: ToolCity): MilestoneMessage {
  const { name, cost, effect } = TOOL_INFO[tool];
  return {
    lead: `You can build ${tool === Tool.SKY_TOWER ? 'the' : 'a'}`,
    tier: name,
    unlocks: [tool],
    gives: effect!(city),
    body: `It costs ${formatNumber(cost(city))}.${city.landmarks.length === 0 ? ' The second landmark costs twice as much.' : ''}`,
  };
}

/** How long a message shows: 20 s, and longer the more words it has above 40, which one reads in about that time. */
export function messageMs({ lead, tier, gives, body }: MilestoneMessage): number {
  const words = `${lead} ${tier} ${gives} ${body}`.split(' ').length;
  return Math.min(40_000, 20_000 + 300 * Math.max(0, words - 40));
}

/** Name of the tier that unlocks `tool`, or null when it can be used now. */
export function toolLockedUntil(tool: Tool, milestone: number): string | null {
  const required = tierOf(tool);
  return required > milestone ? MILESTONES[required].name : null;
}

/** What a landmark asks of the city, and how far it is. */
function landmarkNeeds(type: LandmarkType, { skyscraperJobs, parkResidents }: LandmarkProgress): string {
  return type === 'sky_tower'
    ? `${SKYSCRAPER_JOBS_NEEDED} jobs in skyscrapers (${formatNumber(skyscraperJobs)} now)`
    : `parks near ${formatNumber(PARK_RESIDENTS_NEEDED)} residents (${formatNumber(parkResidents)} now)`;
}

/** Why `tool` cannot be placed, by the rule that also refuses the click ('locked'), or null when it is not locked. */
export function lockedToolMessage(
  tool: Tool,
  { population, milestone, landmarks, landmarkProgress }: ToolCity,
  missing: readonly StructureType[],
): string | null {
  const label = TOOL_INFO[tool].name;
  const tier = toolLockedUntil(tool, milestone);
  if (tier === null) {
    if (!isLandmark(tool)) return null;
    if (landmarks.includes(tool)) return `${label} stands already: a city has only one.`;
    return landmarkReady(tool, landmarkProgress) ? null : `${label} needs ${landmarkNeeds(tool, landmarkProgress)}.`;
  }
  const required = tierOf(tool);
  if (required > milestone + 1) return `${label} unlocks at ${tier}, after ${MILESTONES[required - 1].name}.`;
  const progress = `${label} unlocks at ${tier}: population ${formatNumber(population)} / ${formatNumber(MILESTONES[required].population)}.`;
  const needs = missingLine(milestone, missing);
  return needs === null ? progress : `${progress} ${needs}`;
}
