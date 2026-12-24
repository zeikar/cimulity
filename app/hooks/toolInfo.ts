// toolInfo: what the interface says about each tool, in one table: its name, group, price,
// upkeep and what it does. The numbers come from the constants the simulation uses.

import type { BuildingType } from '@/game/core/Building';
import { PARK_RADIUS, WORKPLACE_RADIUS } from '@/game/core/LandValueMap';
import { CENTRAL_STATION_RADIUS } from '@/game/core/downtown';
import { METROPOLIS } from '@/game/core/milestones';
import { isStructureType } from '@/game/core/StructureMap';
import { BULLDOZE_COST, RAIL_COST, RAIL_UPKEEP, ROAD_COST, ROAD_UPKEEP, ZONE_COST, structureCost, structureUpkeep, terrainPrice } from '@/game/core/World';
import { Tool } from '@/game/tools';

/** How far a service covers enough for buildings to grow, in steps along a road from its tile at the building; toolInfo.test.ts measures it. */
export function serviceReach(milestone: number): { besideRoad: number; secondRow: number } {
  return milestone >= METROPOLIS ? { besideRoad: 27, secondRow: 18 } : { besideRoad: 18, secondRow: 12 };
}

export type ToolGroup = 'Select' | 'Road' | 'Zones' | 'Buildings' | 'Terrain' | 'Bulldoze';

/** What the city decides about its tools; TickUpdate has it. */
export interface ToolCity {
  /** How many stand. */
  centralStations: number;
  /** Tier, an index into MILESTONES. */
  milestone: number;
  population: number;
}

export interface ToolInfo {
  name: string;
  /** For a toolbar button, where the whole name does not fit. */
  short?: string;
  group: ToolGroup;
  /** Price of a tile (for a terrain tool, of one that changes), or of a whole building. */
  cost: (city: ToolCity) => number;
  /** A month, for each of the same. */
  upkeep: number;
  /** Price and effect, as the strip above the toolbar says them; empty for Select, which has no strip. */
  description: (city: ToolCity) => string;
}

export function formatNumber(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

/** Rounded down, never to nearest: a number must not read as passing a threshold that it misses. */
export function percentDown(share: number): string {
  return `${Math.floor(share * 100)}%`;
}

/** "Police, Fire and School". */
export function listNames(names: readonly string[]): string {
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A price on a toolbar button, which has room for six characters: "81,000", then "243K" and "2.2M". */
export function shortPrice(cost: number): string {
  return cost < 100_000 ? formatNumber(cost) : cost.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
}

/** What a tool costs: "5" or "800, then 160 a month", with `unit` after the price. */
export function priceText(cost: number, upkeep: number, unit = ''): string {
  return `${formatNumber(cost)}${unit}${upkeep === 0 ? '' : `, then ${formatNumber(upkeep)} a month`}`;
}

function zone(name: string, use: string): ToolInfo {
  return { name, group: 'Zones', cost: () => ZONE_COST, upkeep: 0, description: () => `${ZONE_COST} a tile. ${use} Needs a road and power.` };
}

function building(tool: Tool, name: string, effect: (city: ToolCity) => string): ToolInfo {
  if (!isStructureType(tool)) throw new Error(`${tool} does not place a building`);
  const cost = ({ centralStations }: ToolCity) => structureCost(tool, centralStations);
  const upkeep = structureUpkeep(tool);
  return { name, group: 'Buildings', cost, upkeep, description: (city) => `${priceText(cost(city), upkeep)}. ${effect(city)}` };
}

function terrain(name: string, effect: string): ToolInfo {
  const cost = ({ milestone, population }: ToolCity) => terrainPrice(milestone, population);
  return { name, group: 'Terrain', cost, upkeep: 0, description: (city) => `${cost(city)} a tile that changes. ${effect}` };
}

const service = ({ milestone }: ToolCity) => {
  const { besideRoad, secondRow } = serviceReach(milestone);
  return `Buildings need it to grow past level 1. Reaches ${besideRoad} tiles beside the road, and ${secondRow} in the row behind.`;
};

/** In the order of the toolbar. */
export const TOOL_INFO: Record<Tool, ToolInfo> = {
  [Tool.SELECT]: { name: 'Select', group: 'Select', cost: () => 0, upkeep: 0, description: () => '' },
  [Tool.ROAD]: {
    name: 'Road',
    group: 'Road',
    cost: () => ROAD_COST,
    upkeep: ROAD_UPKEEP,
    description: () => `${ROAD_COST} a tile, then ${ROAD_UPKEEP} a month. Carries power, water and services.`,
  },
  [Tool.RAIL]: {
    name: 'Rail',
    group: 'Road',
    cost: () => RAIL_COST,
    upkeep: RAIL_UPKEEP,
    description: () => `${RAIL_COST} a tile, then ${RAIL_UPKEEP} a month. Drag from one Central Station to another, above roads, water and hills.`,
  },
  [Tool.ZONE_RESIDENTIAL]: zone('Residential', 'People live here.'),
  [Tool.ZONE_COMMERCIAL]: zone('Commercial', `Shops and jobs. Raises the land value of homes within ${WORKPLACE_RADIUS} tiles.`),
  // Three lines with the touch hint on a phone 390 px wide, like the services; one more word makes it four.
  [Tool.ZONE_INDUSTRIAL]: zone('Industrial', `Jobs. Fine on cheap land. Homes within ${WORKPLACE_RADIUS} tiles lose land value.`),
  [Tool.POWER_PLANT]: building(Tool.POWER_PLANT, 'Power Plant', () => 'Powers buildings beside its roads.'),
  [Tool.WATER_TOWER]: building(Tool.WATER_TOWER, 'Water Tower', () => 'Buildings need water to grow past level 1.'),
  [Tool.POLICE_STATION]: building(Tool.POLICE_STATION, 'Police', service),
  [Tool.FIRE_STATION]: building(Tool.FIRE_STATION, 'Fire', service),
  [Tool.HOSPITAL]: building(Tool.HOSPITAL, 'Hospital', service),
  [Tool.SCHOOL]: building(Tool.SCHOOL, 'School', service),
  [Tool.PARK]: building(Tool.PARK, 'Park', () => `Raises land value within ${PARK_RADIUS} tiles.`),
  [Tool.CENTRAL_STATION]: { ...building(Tool.CENTRAL_STATION, 'Central Station', () => `Halves traffic within ${CENTRAL_STATION_RADIUS} tiles. Fully grown buildings there can grow denser.`), short: 'Station' },
  [Tool.TERRAIN_UP]: terrain('Raise', 'Lifts the ground one step.'),
  [Tool.TERRAIN_DOWN]: terrain('Lower', 'Digs the ground one step; at sea level it becomes water.'),
  [Tool.TERRAIN_LEVEL]: terrain('Level', 'Drag from the height you want, also from a road.'),
  [Tool.BULLDOZE]: {
    name: 'Bulldoze',
    group: 'Bulldoze',
    cost: () => BULLDOZE_COST,
    upkeep: 0,
    description: () => `${BULLDOZE_COST} a tile, or ${BULLDOZE_COST} for a whole placed building. Works without money too.`,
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

/** What a screen reader says for the button of `tool`; `lockedUntil` is the tier that unlocks it. */
export function toolLabel(tool: Tool, city: ToolCity, lockedUntil: string | null): string {
  const { name, cost, upkeep } = TOOL_INFO[tool];
  const price = tool === Tool.SELECT ? '' : `, ${priceText(cost(city), upkeep)}`;
  return `${name}${price}${lockedUntil === null ? '' : `, unlocks at ${lockedUntil}`}`;
}
