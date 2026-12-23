// tileText: what the panel for a clicked tile says, by kind of tile. Pure, so the wording stays under test.

import type { BuildingType } from '@/game/core/Building';
import { CENTRAL_STATION_RADIUS } from '@/game/core/downtown';
import { landValueForNextStep } from '@/game/core/growthBlockers';
import type { GrowthBlocker } from '@/game/core/growthBlockers';
import { LEVEL_THRESHOLDS, ZONE_MAX_LEVEL } from '@/game/core/growthConstants';
import { PARK_RADIUS } from '@/game/core/LandValueMap';
import { SERVICE_COVERAGE_THRESHOLD } from '@/game/core/ServiceCoverageMap';
import type { StructureType } from '@/game/core/StructureMap';
import { TileType } from '@/game/core/Tile';
import { structureUpkeep } from '@/game/core/World';
import type { TileBuildingInfo, TileInfo } from '@/game/engine';
import { Tool } from '@/game/tools';
import { toolLockedUntil } from './milestoneStatus';
import { TOOL_INFO, formatNumber, percentDown, serviceReach } from './toolInfo';

export interface TileCheck {
  label: string;
  value: string;
  passed: boolean;
}

export interface TileText {
  title: string;
  note: string;
  lines: { tone: 'good' | 'warn' | 'plain'; text: string }[];
  /** What a building needs; empty for everything else. */
  checks: { utilities: TileCheck[]; servicesHeading: string; services: TileCheck[]; landValue: TileCheck } | null;
  facts: { label: string; value: string }[];
}

/** Thresholds are whole percents, but 0.57 * 100 is not 57. */
function neededPercent(threshold: number): string {
  return `${Math.round(threshold * 100)}%`;
}

const NEEDED_COVER = neededPercent(SERVICE_COVERAGE_THRESHOLD);

const SERVICES = ['police', 'fire', 'hospital', 'school'] as const satisfies readonly GrowthBlocker[];
const SERVICE_NAMES: Record<(typeof SERVICES)[number], string> = {
  police: TOOL_INFO[Tool.POLICE_STATION].name,
  fire: TOOL_INFO[Tool.FIRE_STATION].name,
  hospital: TOOL_INFO[Tool.HOSPITAL].name,
  school: TOOL_INFO[Tool.SCHOOL].name,
};

const BUILDING_NAMES: Record<BuildingType, string> = {
  residential: TOOL_INFO[Tool.ZONE_RESIDENTIAL].name,
  commercial: TOOL_INFO[Tool.ZONE_COMMERCIAL].name,
  industrial: TOOL_INFO[Tool.ZONE_INDUSTRIAL].name,
};

const DEMAND_NOUNS: Record<BuildingType, string> = { residential: 'homes', commercial: 'shops', industrial: 'industry' };

const DENSITY_NAMES = ['Low', 'Medium', 'High'] as const;

function serviceEffect(milestone: number): string {
  const { besideRoad, secondRow } = serviceReach(milestone);
  return `Buildings need ${NEEDED_COVER} cover from it to grow. Cover runs along roads and fades: it is enough up to ${besideRoad} tiles away beside the road, and ${secondRow} in the row behind.`;
}

const STRUCTURE_EFFECTS: Record<StructureType, (milestone: number) => string> = {
  power_plant: () => 'Powers buildings beside every road connected to it.',
  water_tower: () => 'Brings water to buildings beside every road connected to it.',
  police_station: serviceEffect,
  fire_station: serviceEffect,
  hospital: serviceEffect,
  school: serviceEffect,
  park: () => `Raises land value within ${PARK_RADIUS} tiles, most right beside it. Buildings need high land value for levels 4 and 5.`,
  central_station: () => `Within ${CENTRAL_STATION_RADIUS} tiles it halves traffic and fully grown buildings can grow denser on ordinary demand. It also raises land value there like a park.`,
};

/** The reach of these two is a distance; everything else works through a road. */
const WORKS_WITHOUT_ROAD: ReadonlySet<StructureType> = new Set<StructureType>(['park', 'central_station']);

function listNames(names: readonly string[]): string {
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Null when traffic takes nothing. Never "0%", which would say so. */
function trafficLoss({ congestionPenalty }: TileInfo): string | null {
  return congestionPenalty > 0 ? percentDown(Math.max(0.01, congestionPenalty)) : null;
}

function landValueHint(info: TileInfo, needed: number, milestone: number): string {
  if (info.landValue + info.congestionPenalty >= needed) return `Traffic takes ${trafficLoss(info)} of it: add a second road.`;
  if (toolLockedUntil(Tool.PARK, milestone) === null) return `A park within ${PARK_RADIUS} tiles raises it.`;
  return 'Better service cover raises it.';
}

/** The first thing in the way of the next step. */
function growthLine(info: TileInfo, { type, level, blockers }: TileBuildingInfo, milestone: number): TileText['lines'][number] {
  const warn = (text: string) => ({ tone: 'warn' as const, text });
  const plain = (text: string) => ({ tone: 'plain' as const, text });
  switch (blockers[0]) {
    case undefined: return { tone: 'good', text: 'Growing. The next step comes by itself.' };
    case 'abandoned': return warn(`Abandoned. Level ${level} needs ${neededPercent(LEVEL_THRESHOLDS[level])} land value. It fills again when the value recovers.`);
    case 'full': return plain('Fully grown for this lot.');
    case 'road': return warn('Not growing. It has no road in front.');
    case 'power': return warn('Not growing. Join its road to a power plant.');
    case 'unpaid': return warn("Not growing. Last month's upkeep was not fully paid.");
    case 'water': {
      const tier = toolLockedUntil(Tool.WATER_TOWER, milestone);
      return warn(tier === null ? 'Not growing. Join its road to a water tower.' : `Buildings need water to grow. ${TOOL_INFO[Tool.WATER_TOWER].name} unlocks at ${tier}.`);
    }
    case 'police':
    case 'fire':
    case 'hospital':
    case 'school':
      return warn(`Not growing. Needs more ${listNames(SERVICES.filter((service) => blockers.includes(service)).map((service) => SERVICE_NAMES[service]))} cover.`);
    case 'land-value': {
      const needed = landValueForNextStep(level);
      return warn(`Not growing. ${level < ZONE_MAX_LEVEL ? `Level ${level + 1}` : 'It'} needs ${neededPercent(needed)} land value. ${landValueHint(info, needed, milestone)}`);
    }
    case 'demand': return plain(`Not growing. There is no demand for more ${DEMAND_NOUNS[type]} now.`);
    case 'density-demand': return plain('Fully grown for now. It gets denser when demand is high, or near a Central Station.');
  }
}

function buildingText(info: TileInfo, building: TileBuildingInfo, milestone: number): Omit<TileText, 'note'> {
  const { type, level, density, maxDensity, lotWidth, abandoned, tax, upkeep } = building;
  const needed = abandoned ? LEVEL_THRESHOLDS[level] : landValueForNextStep(level);
  const yesNo = (label: string, passed: boolean): TileCheck => ({ label, value: passed ? 'yes' : 'no', passed });
  const loss = trafficLoss(info);
  return {
    title: `${BUILDING_NAMES[type]}, level ${level} of ${ZONE_MAX_LEVEL}`,
    lines: [growthLine(info, building, milestone)],
    checks: {
      utilities: [yesNo('Power', info.powered), yesNo('Water', info.watered)],
      servicesHeading: `Services, ${NEEDED_COVER} needed`,
      services: [
        { label: SERVICE_NAMES.police, value: percentDown(info.coverage), passed: info.serviceCovered },
        { label: SERVICE_NAMES.fire, value: percentDown(info.fireCoverage), passed: info.fireServiceCovered },
        { label: SERVICE_NAMES.hospital, value: percentDown(info.hospitalCoverage), passed: info.hospitalServiceCovered },
        { label: SERVICE_NAMES.school, value: percentDown(info.schoolCoverage), passed: info.schoolServiceCovered },
      ],
      landValue: { label: `Land value, ${neededPercent(needed)} needed`, value: percentDown(info.landValue), passed: info.landValue >= needed },
    },
    facts: [
      ...(loss === null ? [] : [{ label: 'Lost to traffic', value: loss }]),
      { label: 'Density', value: density < maxDensity ? `${DENSITY_NAMES[density]}, up to ${DENSITY_NAMES[maxDensity]}` : DENSITY_NAMES[density] },
      { label: 'Lot width', value: `${lotWidth} tile${lotWidth === 1 ? '' : 's'}` },
      { label: 'Tax income', value: `${formatNumber(tax)} a month` },
      { label: 'Upkeep', value: `${formatNumber(upkeep)} a month` },
    ],
  };
}

function emptyZoneLine(state: NonNullable<TileInfo['emptyZone']>, type: BuildingType): TileText['lines'][number] {
  switch (state) {
    case 'road': return { tone: 'warn', text: 'No road reaches this zone.' };
    case 'power': return { tone: 'warn', text: 'No power. Join the road to a power plant.' };
    case 'slope': return { tone: 'warn', text: 'Buildings need flat ground. Bulldoze, then use Level.' };
    case 'demand': return { tone: 'plain', text: `There is no demand for more ${DEMAND_NOUNS[type]} now.` };
    case 'soon': return { tone: 'plain', text: 'A building will start here soon.' };
  }
}

function structureText({ type, connected }: NonNullable<TileInfo['structure']>, milestone: number): Omit<TileText, 'note'> {
  return {
    title: TOOL_INFO[type].name,
    lines: [
      ...(connected || WORKS_WITHOUT_ROAD.has(type) ? [] : [{ tone: 'warn' as const, text: 'Not connected. Put a road next to it.' }]),
      { tone: 'plain', text: STRUCTURE_EFFECTS[type](milestone) },
    ],
    checks: null,
    facts: [{ label: 'Upkeep', value: `${formatNumber(structureUpkeep(type))} a month` }],
  };
}

function groundText(info: TileInfo): Omit<TileText, 'note'> {
  if (info.type === TileType.ROAD) {
    return {
      title: TOOL_INFO[Tool.ROAD].name,
      lines: info.traffic >= 0.5 ? [{ tone: 'plain', text: 'Busy. Traffic lowers land value nearby; a second road helps.' }] : [],
      checks: null,
      facts: [
        { label: 'Traffic', value: percentDown(info.traffic) },
        { label: 'Power', value: info.powered ? 'yes' : 'no' },
        { label: 'Water', value: info.watered ? 'yes' : 'no' },
      ],
    };
  }
  if (info.ground === 'water') return { title: 'Water', lines: [{ tone: 'plain', text: 'Raise the ground to build here.' }], checks: null, facts: [] };
  const facts = [{ label: 'Land value', value: percentDown(info.landValue) }];
  if (info.emptyZone !== null) {
    const type = info.type.replace('zone_', '') as BuildingType;
    return { title: `${BUILDING_NAMES[type]} zone`, lines: [emptyZoneLine(info.emptyZone, type)], checks: null, facts };
  }
  return {
    title: info.type === TileType.DIRT ? 'Cleared ground' : 'Open land',
    lines: info.ground === 'slope' ? [{ tone: 'plain', text: 'Buildings need flat ground. Use Level.' }] : [],
    checks: null,
    facts,
  };
}

/** `milestone` is the current tier: a sentence must not send the player to a tool that is still locked, and it decides how far services reach. */
export function tileText(info: TileInfo, milestone: number): TileText {
  const { building, structure } = info;
  const at = `Tile ${info.x}, ${info.y}`;
  if (building === null) return { note: at, ...(structure === null ? groundText(info) : structureText(structure, milestone)) };
  // An abandoned building keeps its capacity, but nobody is in it.
  const people = `${formatNumber(building.abandoned ? 0 : building.capacity)} ${building.type === 'residential' ? 'residents' : 'jobs'}`;
  return { note: `${at}. ${people}`, ...buildingText(info, building, milestone) };
}
