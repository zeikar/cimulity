/**
 * How much power the plants of a city make and how much it uses, as one sum for the whole city. PowerMap says which
 * buildings a plant reaches; this says whether there is enough. A city that needs more is short of power: nobody goes dark
 * and all tax is paid, but nothing starts or grows, and happiness falls. A blackout would punish a city for having grown.
 */

import { buildingCapacity } from './buildingCapacity';
import { isBuildingPowered } from './PowerMap';
import { touchesRoad } from './roadGraph';
import { isPowerPlant } from './StructureMap';
import type { PlantType } from './StructureMap';
import type { World } from './World';

/** People and jobs, as the population counts them, that one MW is enough for. */
export const PEOPLE_PER_MW = 10;

/** In MW. One coal plant lasts until 4,000 people, long after a city can pay for another. */
export const COAL_OUTPUT = 400;

/** From this share of what the plants make on, the city is told that it needs another one. */
const NEARLY_SHORT = 0.9;

/** In MW: what the buildings with power use, and what the plants beside a road make. */
export interface PowerUse { readonly need: number; readonly supply: number }

/** Of a plant that stands or is only planned, wherever its road is. */
export function plantOutput(type: PlantType): number {
  switch (type) {
    case 'power_plant':
      return COAL_OUTPUT;
  }
}

/** Counted anew on every call, which takes no longer than counting the population. */
export function powerUse(world: World): PowerUse {
  const map = world.getMap(), power = world.getPowerMap();
  let people = 0;
  for (const building of map.getBuildings().iterBuildings()) if (!building.abandoned && isBuildingPowered(building, power)) people += buildingCapacity(building);
  let supply = 0;
  for (const { type, footprint } of world.getStructureMap().iterStructures()) if (isPowerPlant(type) && touchesRoad(map, footprint)) supply += plantOutput(type);
  return { need: Math.ceil(people / PEOPLE_PER_MW), supply };
}

export const isShort = ({ need, supply }: PowerUse): boolean => need > supply;

/** Not short yet, but soon. */
export const isNearlyShort = (use: PowerUse): boolean => !isShort(use) && use.need > NEARLY_SHORT * use.supply;
