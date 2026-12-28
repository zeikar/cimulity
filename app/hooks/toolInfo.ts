// toolInfo: what the interface says about each tool, in one table: its name, group, price,
// upkeep and what it does. The numbers come from the constants the simulation uses.

import type { BuildingType } from '@/game/core/Building';
import { GARDEN_PARK_RADIUS, PARK_RADIUS, WORKPLACE_RADIUS } from '@/game/core/LandValueMap';
import { NOISE_RADIUS } from '@/game/core/airport';
import { HARBOUR_RADIUS } from '@/game/core/harbour';
import { CENTRAL_STATION_RADIUS, SKY_TOWER_RADIUS } from '@/game/core/downtown';
import type { LandmarkProgress } from '@/game/core/landmarks';
import { BUS_JOIN, BUS_RIDE } from '@/game/core/buses';
import { PEOPLE_PER_MW, plantHarmRadius, plantOutput } from '@/game/core/powerPlants';
import type { PowerUse } from '@/game/core/powerPlants';
import { METROPOLIS } from '@/game/core/milestones';
import { isLandmark, isPowerPlant, isStructureType } from '@/game/core/StructureMap';
import type { LandmarkType } from '@/game/core/StructureMap';
import { MAX_ELEVATION } from '@/game/core/Terrain';
import { BRIDGE_COST, BULLDOZE_COST, BUS_STOP_COST, BUS_STOP_UPKEEP, RAIL_COST, RAIL_UPKEEP, ROAD_COST, ROAD_UPKEEP, SUBWAY_COST, SUBWAY_UPKEEP, TUNNEL_COST, ZONE_COST, structureCost, structureUpkeep, terrainPrice } from '@/game/core/World';
import { Tool } from '@/game/tools';

/** How far a service covers enough for buildings beside a road to grow, in steps along it from its tile at the building; toolInfo.test.ts measures it. */
export function serviceReach(milestone: number): number {
  return milestone >= METROPOLIS ? 27 : 18;
}

export type ToolGroup = 'Select' | 'Road' | 'Zones' | 'Power' | 'Buildings' | 'Transit' | 'Terrain' | 'Bulldoze';

/** What the city decides about its tools; TickUpdate has it. */
export interface ToolCity {
  /** How many stand. */
  centralStations: number;
  /** Tier, an index into MILESTONES. */
  milestone: number;
  population: number;
  /** Those that stand. */
  landmarks: readonly LandmarkType[];
  landmarkProgress: LandmarkProgress;
  /** How many stand. */
  subwayEntrances: number;
  /** Who takes the train; nobody before tracks join two stations. */
  railRiders: number;
}

export interface ToolInfo {
  name: string;
  /** For a toolbar button, where the whole name does not fit. */
  short?: string;
  /** The same in a window under 80rem, where not even that fits. */
  tight?: string;
  group: ToolGroup;
  /** Price of a tile (for a terrain tool, of one that changes), or of a whole building. */
  cost: (city: ToolCity) => number;
  /** A month, for each of the same. */
  upkeep: number;
  /** Price and effect, as the strip above the toolbar says them; empty for Select, which has no strip. */
  description: (city: ToolCity) => string;
  /** Of a building or the subway: what it does, as the description says it after the price. */
  effect?: (city: ToolCity) => string;
  /** The last sentence of the description, which gives way to what the place under the pointer has to say, and to the hint on a touch screen. */
  more?: (city: ToolCity) => string;
}

export function formatNumber(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

/** "372 of 400 MW". */
export function powerText({ need, supply }: PowerUse): string {
  return `${formatNumber(need)} of ${formatNumber(supply)} MW`;
}

/** Rounded down, never to nearest: a number must not read as passing a threshold that it misses. */
export function percentDown(share: number): string {
  return `${Math.floor(share * 100)}%`;
}

/** "Police, Fire and School". */
export function listNames(names: readonly string[]): string {
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A price on a toolbar button, where ten buildings on a phone leave room for five characters: "4,000", then "36K", "108K" and "2.2M". */
export function shortPrice(cost: number): string {
  return cost < 10_000 ? formatNumber(cost) : cost.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
}

/** What a tool costs: "5" or "800, then 160 a month", with `unit` after the price. */
export function priceText(cost: number, upkeep: number, unit = ''): string {
  return `${formatNumber(cost)}${unit}${upkeep === 0 ? '' : `, then ${formatNumber(upkeep)} a month`}`;
}

/** A description that ends with `last` where there is a mouse, see `more`. */
function withLast(description: ToolInfo['description'], last?: string): Pick<ToolInfo, 'description' | 'more'> {
  return last === undefined ? { description } : { description: (city) => `${description(city)} ${last}`, more: () => last };
}

function zone(name: string, use: string): ToolInfo {
  return { name, group: 'Zones', cost: () => ZONE_COST, upkeep: 0, description: () => `${ZONE_COST} a tile. ${use} Needs a road and power.` };
}

function building(tool: Tool, name: string, effect: (city: ToolCity) => string, more?: (city: ToolCity) => string): ToolInfo {
  if (!isStructureType(tool)) throw new Error(`${tool} does not place a building`);
  const cost = ({ centralStations, landmarks }: ToolCity) => structureCost(tool, centralStations, landmarks.length);
  const upkeep = structureUpkeep(tool);
  return { name, group: 'Buildings', cost, upkeep, effect, more, description: (city) => `${priceText(cost(city), upkeep)}. ${effect(city)}${more ? ` ${more(city)}` : ''}` };
}

/** `makes`: where its place decides how much. */
function plant(tool: Tool, name: string, short: string, makes?: string): ToolInfo {
  if (!isPowerPlant(tool)) throw new Error(`${tool} makes no power`);
  const output = plantOutput(tool, 0), harm = plantHarmRadius(tool);
  const effect = makes ?? `Makes ${formatNumber(output)} MW for ${formatNumber(output * PEOPLE_PER_MW)} people.`;
  return { ...building(tool, name, () => effect, () => (harm === 0 ? 'Homes do not mind it.' : `Homes within ${harm} tiles lose land value.`)), short, group: 'Power' };
}

function port(tool: Tool, name: string, short: string, effect: string): ToolInfo {
  return { ...building(tool, name, () => effect, () => 'Needs a straight shore that ships can reach.'), short, group: 'Transit' };
}

function terrain(name: string, effect: string, last?: string): ToolInfo {
  const cost = ({ milestone, population }: ToolCity) => terrainPrice(milestone, population);
  return { name, group: 'Terrain', cost, upkeep: 0, ...withLast((city) => `${cost(city)} a tile that changes. ${effect}`, last) };
}

const service = (tool: Tool, name: string) => building(tool, name, () => 'Buildings need it to grow past level 1.', ({ milestone }) => `Reaches ${serviceReach(milestone)} tiles along the road.`);

/** In the order of the toolbar. */
export const TOOL_INFO: Record<Tool, ToolInfo> = {
  [Tool.SELECT]: { name: 'Select', group: 'Select', cost: () => 0, upkeep: 0, description: () => '' },
  [Tool.ROAD]: {
    name: 'Road',
    group: 'Road',
    cost: () => ROAD_COST,
    upkeep: ROAD_UPKEEP,
    description: () => `${ROAD_COST} a tile, ${BRIDGE_COST} over water. Drag a street; it carries power, water and services.`,
  },
  [Tool.ZONE_RESIDENTIAL]: zone('Residential', 'People live here. Drag to fill a block.'),
  // Road, all three zones and Level fill two lines with the touch hint on a phone 390 px wide; one more word makes it three.
  [Tool.ZONE_COMMERCIAL]: zone('Commercial', `Jobs. Homes within ${WORKPLACE_RADIUS} tiles gain land value.`),
  [Tool.ZONE_INDUSTRIAL]: zone('Industrial', `Jobs. Homes within ${WORKPLACE_RADIUS} tiles lose land value.`),
  [Tool.POWER_PLANT]: plant(Tool.POWER_PLANT, 'Coal Plant', 'Coal'),
  [Tool.WIND_TURBINE]: plant(Tool.WIND_TURBINE, 'Wind Turbine', 'Wind', `Makes ${plantOutput('wind_turbine', 1)} MW by the sea, ${plantOutput('wind_turbine', MAX_ELEVATION)} on the highest hill.`),
  [Tool.SOLAR_FARM]: plant(Tool.SOLAR_FARM, 'Solar Farm', 'Solar'),
  [Tool.NUCLEAR_PLANT]: plant(Tool.NUCLEAR_PLANT, 'Nuclear Plant', 'Nuclear'),
  [Tool.FUSION_PLANT]: plant(Tool.FUSION_PLANT, 'Fusion Plant', 'Fusion'),
  [Tool.WATER_TOWER]: { ...building(Tool.WATER_TOWER, 'Water Tower', () => 'Buildings need water to grow past level 1.'), tight: 'Water' },
  [Tool.POLICE_STATION]: service(Tool.POLICE_STATION, 'Police'),
  [Tool.FIRE_STATION]: service(Tool.FIRE_STATION, 'Fire'),
  [Tool.HOSPITAL]: service(Tool.HOSPITAL, 'Hospital'),
  [Tool.SCHOOL]: service(Tool.SCHOOL, 'School'),
  [Tool.PARK]: building(Tool.PARK, 'Park', ({ landmarks }) => `Raises land value within ${landmarks.includes('botanical_garden') ? GARDEN_PARK_RADIUS : PARK_RADIUS} tiles.`),
  [Tool.CENTRAL_STATION]: { ...building(Tool.CENTRAL_STATION, 'Central Station', () => `Halves traffic within ${CENTRAL_STATION_RADIUS} tiles.`, () => 'Fully grown buildings there can grow denser.'), short: 'Station' },
  [Tool.BOTANICAL_GARDEN]: { ...building(Tool.BOTANICAL_GARDEN, 'Botanical Garden', () => `Parks then reach ${GARDEN_PARK_RADIUS} tiles instead of ${PARK_RADIUS}.`), short: 'Garden' },
  [Tool.SKY_TOWER]: { ...building(Tool.SKY_TOWER, 'Sky Tower', () => `Buildings within ${SKY_TOWER_RADIUS} tiles can grow denser.`), tight: 'Tower' },
  [Tool.BUS_STOP]: {
    name: 'Bus Stop',
    short: 'Bus',
    group: 'Transit',
    cost: () => BUS_STOP_COST,
    upkeep: BUS_STOP_UPKEEP,
    // Most of those who could change live far from the rails, so the stop there does nothing without one out there.
    description: ({ subwayEntrances, railRiders }) => {
      const place = subwayEntrances > 0 ? 'beside the subway' : railRiders > 0 ? 'beside a station' : null;
      return `${priceText(BUS_STOP_COST, BUS_STOP_UPKEEP)}. One near homes, one ${place ?? 'near jobs'}, ${BUS_RIDE} to ${BUS_JOIN} tiles apart${place === null ? ' by road' : ''}.`;
    },
  },
  [Tool.RAIL]: {
    name: 'Rail',
    group: 'Transit',
    cost: () => RAIL_COST,
    upkeep: RAIL_UPKEEP,
    ...withLast(() => `${RAIL_COST} a tile, then ${RAIL_UPKEEP} a month. Drag from one Central Station to another.`, 'It runs above roads, water and hills.'),
  },
  [Tool.SUBWAY]: {
    name: 'Subway',
    group: 'Transit',
    cost: () => SUBWAY_COST,
    upkeep: SUBWAY_UPKEEP,
    ...withLast(() => `${priceText(SUBWAY_COST, SUBWAY_UPKEEP, ` and ${formatNumber(TUNNEL_COST)} a tile of tunnel`)}. One near homes, one near jobs.`, 'It takes people off the roads.'),
  },
  [Tool.HARBOUR]: port(Tool.HARBOUR, 'Harbour', 'Harbour', `Industry within ${HARBOUR_RADIUS} tiles can grow denser.`),
  [Tool.FERRY_TERMINAL]: port(Tool.FERRY_TERMINAL, 'Ferry Terminal', 'Ferry', `Brings visitors to shops within ${HARBOUR_RADIUS} tiles.`),
  [Tool.AIRPORT]: { ...building(Tool.AIRPORT, 'Airport', () => 'Lets shops in the whole city grow denser.', () => `Homes within ${NOISE_RADIUS} tiles lose land value.`), group: 'Transit' },
  [Tool.TERRAIN_UP]: terrain('Raise', 'Lifts the ground one step.'),
  [Tool.TERRAIN_DOWN]: terrain('Lower', 'Digs the ground one step.', 'At sea level it becomes water.'),
  [Tool.TERRAIN_LEVEL]: terrain('Level', 'Drag from the height you want.'),
  [Tool.BULLDOZE]: {
    name: 'Bulldoze',
    group: 'Bulldoze',
    cost: () => BULLDOZE_COST,
    upkeep: 0,
    ...withLast(() => `${BULLDOZE_COST} a tile, or ${BULLDOZE_COST} for a whole placed building.`, 'Works without money too.'),
  },
};

export const ZONE_NAMES: Record<BuildingType, string> = {
  residential: TOOL_INFO[Tool.ZONE_RESIDENTIAL].name,
  commercial: TOOL_INFO[Tool.ZONE_COMMERCIAL].name,
  industrial: TOOL_INFO[Tool.ZONE_INDUSTRIAL].name,
};

/** What stands in each zone, in a sentence. */
export const DEMAND_NOUNS: Record<BuildingType, string> = { residential: 'homes', commercial: 'shops', industrial: 'industry' };

/** Whether the treasury cannot pay for even one of what `tool` builds. Bulldoze works without money. */
export function tooDear(tool: Tool, city: ToolCity, money: number): boolean {
  return TOOL_INFO[tool].cost(city) > money && tool !== Tool.BULLDOZE;
}

/** The groups of the toolbar, each with its tools, in order. */
export const TOOL_GROUPS: readonly { name: ToolGroup; tools: readonly Tool[] }[] = (() => {
  const groups = new Map<ToolGroup, Tool[]>();
  for (const tool of Object.keys(TOOL_INFO) as Tool[]) {
    const { group } = TOOL_INFO[tool];
    groups.set(group, [...(groups.get(group) ?? []), tool]);
  }
  return [...groups].map(([name, tools]) => ({ name, tools }));
})();

/** Whether `tool` is a landmark that stands. It has no price then: a city has only one, and the cost would count it as the other. */
export function standsAlready(tool: Tool, { landmarks }: ToolCity): boolean {
  return isLandmark(tool) && landmarks.includes(tool);
}

/** What a screen reader says for the button of `tool`; `lockedUntil` is the tier that unlocks it. */
export function toolLabel(tool: Tool, city: ToolCity, lockedUntil: string | null): string {
  const { name, cost, upkeep } = TOOL_INFO[tool];
  if (standsAlready(tool, city)) return `${name}, stands already`;
  const price = tool === Tool.SELECT ? '' : `, ${priceText(cost(city), upkeep, tool === Tool.RAIL ? ' a tile' : '')}`;
  return `${name}${price}${lockedUntil === null ? '' : `, unlocks at ${lockedUntil}`}`;
}
