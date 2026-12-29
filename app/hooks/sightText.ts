/** The page of sights: their groups, names, and how a city gets each; and what tile info calls a building by its look. Pure. */

import { LONG_BRIDGES, type LongBridge } from '@/game/core/bridgeSpans';
import { GIANT } from '@/game/core/growthConstants';
import { HIGH_NEEDS } from '@/game/core/landAllowance';
import { PARK_RESIDENTS_NEEDED, SKYSCRAPER_JOBS_NEEDED } from '@/game/core/landmarks';
import { STORE_LEVEL, type BuildingName, type Sight } from '@/game/render/sights';
import { Tool } from '@/game/tools';
import { toolLockedUntil } from './milestoneStatus';
import { formatNumber, TOOL_INFO } from './toolInfo';

export interface SightText { name: string; /** For one that the city does not have. */ how: string }
export interface SightGroup { name: string; note?: string; /** Px of its pictures: bridges are flat, towers tall. */ height: number; sights: readonly Sight[] }

export const SIGHT_GROUPS: readonly SightGroup[] = [
  { name: 'Streets and parks', height: 92, sights: ['cinema', 'hotel', 'store', 'bank', 'fair', 'lake'] },
  { name: 'Bridges and ports', height: 72, sights: ['truss', 'cable-stayed', 'suspension', 'harbour', 'ferry_terminal', 'airport'] },
  { name: 'Landmarks', height: 104, sights: ['botanical_garden', 'sky_tower', 'fusion_plant'] },
  {
    name: 'Skyscrapers',
    note: `Shops that join on ${HIGH_NEEDS.long} by ${HIGH_NEEDS.short} tiles or more can become one, most easily near a central station or in a city with an airport.`,
    height: 124,
    sights: ['gables', 'terraces', 'jar', 'liner', 'pagoda', 'crown', 'cylinders', 'twist', 'boxes', 'hole', 'bud', 'twins', 'garden_tower'],
  },
];

function bridge(name: string, kind: LongBridge): SightText {
  const i = LONG_BRIDGES.findIndex(([, other]) => other === kind);
  const least = LONG_BRIDGES[i][0];
  return { name, how: i === 0 ? `A straight bridge of ${least} tiles or more` : `A straight bridge of ${least} to ${LONG_BRIDGES[i - 1][0] - 1} tiles` };
}
const placed = (tool: Tool, where: string): SightText => ({ name: TOOL_INFO[tool].name, how: `${where}, from ${toolLockedUntil(tool, 0)} on` });
const shop = (name: string, level = 2): SightText => ({ name, how: `Some shops from level ${level} on` });
const among = (name: string, homes: string): SightText => ({ name, how: `Some skyscrapers among ${homes}` });
const large = (name: string): SightText => ({ name, how: 'Some skyscrapers on 3 by 3 tiles' });
const GIANT_LAND = `${GIANT.short} by ${GIANT.long} tiles`;

export const SIGHT_TEXT: Record<Sight, SightText> = {
  cinema: shop('Cinema'),
  hotel: shop('Hotel'),
  store: shop('Department store', STORE_LEVEL),
  bank: shop('Bank'),
  fair: { name: 'Funfair', how: 'Some parks of 2 by 2 tiles or more' },
  lake: { name: 'Great lake', how: 'Most flat parks of 6 by 6 tiles' },
  truss: bridge('Truss bridge', 'truss'),
  'cable-stayed': bridge('Cable-stayed bridge', 'cable-stayed'),
  suspension: bridge('Suspension bridge', 'suspension'),
  harbour: placed(Tool.HARBOUR, 'On a straight shore'),
  ferry_terminal: placed(Tool.FERRY_TERMINAL, 'On a straight shore'),
  airport: placed(Tool.AIRPORT, 'On 5 by 5 tiles'),
  botanical_garden: placed(Tool.BOTANICAL_GARDEN, `With ${formatNumber(PARK_RESIDENTS_NEEDED)} residents near parks`),
  sky_tower: placed(Tool.SKY_TOWER, `With ${SKYSCRAPER_JOBS_NEEDED} jobs in skyscrapers`),
  fusion_plant: placed(Tool.FUSION_PLANT, 'On 3 by 3 tiles'),
  gables: among('Copper gables', 'old brick houses'),
  terraces: among('Green terraces', 'white garden houses'),
  jar: among('Clay jar', 'terracotta houses'),
  liner: among('Ocean liner', 'painted harbour houses'),
  pagoda: large('Pagoda'),
  crown: large('Golden crown'),
  cylinders: large('Four round towers'),
  twist: large('Twisted tower'),
  boxes: large('Shifted boxes'),
  hole: large('Round window'),
  bud: large('Glass bud'),
  twins: { name: 'Lantern towers', how: `The first two skyscrapers to join on ${GIANT_LAND}` },
  garden_tower: { name: 'Garden spiral', how: `The next two skyscrapers to join on ${GIANT_LAND}` },
};

export const BUILDING_NAMES: Record<BuildingName, string> = {
  ...(Object.fromEntries(Object.entries(SIGHT_TEXT).map(([sight, { name }]) => [sight, name])) as Record<Sight, string>),
  market: 'Market hall',
  machine_works: 'Machine works',
  brewery: 'Brewery',
  sawmill: 'Sawmill',
  grain_mill: 'Grain mill',
  assembly_plant: 'Assembly plant',
  turret: 'House with a tower',
  timber: 'Half-timbered house',
  boat: 'House with a boat',
  winterGarden: 'House with a winter garden',
  ivy: 'House in ivy',
  bakery: 'Bakery',
};
