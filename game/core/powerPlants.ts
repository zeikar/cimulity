/**
 * How much power the plants of a city make and how much it uses, as one sum for the whole city. PowerMap says which
 * buildings a plant reaches; this says whether there is enough. A city that needs more is short of power: nobody goes dark
 * and all tax is paid, but nothing starts or grows, and happiness falls. A blackout would punish a city for having grown.
 */

import { buildingCapacity } from './buildingCapacity';
import { isBuildingPowered } from './PowerMap';
import { touchesRoad } from './roadGraph';
import { propagateThroughRoadNetwork } from './roadNetworkPropagation';
import { isPowerPlant } from './StructureMap';
import type { PlantType, Structure, StructureType } from './StructureMap';
import { TileType } from './Tile';
import type { World } from './World';

/** People and jobs, as the population counts them, that one MW is enough for. */
export const PEOPLE_PER_MW = 10;

/** In MW. One coal plant lasts until 4,000 people, long after a city can pay for another. */
export const COAL_OUTPUT = 400;

/** From this share of what the plants make on, the city is told that it needs another one. */
const NEARLY_SHORT = 0.9;

/** In MW: what the buildings with power use, and what the plants beside a road make. */
export interface PowerUse { readonly need: number; readonly supply: number }

/** Per step that a wind turbine stands above the sea, and one more for its own height. */
export const WIND_OUTPUT_PER_STEP = 10;

/** Of a plant whose ground lies `height` steps above the sea, which only the wind cares about; wherever its road is. */
export function plantOutput(type: PlantType, height: number): number {
  switch (type) {
    case 'power_plant':
      return COAL_OUTPUT;
    case 'wind_turbine':
      return WIND_OUTPUT_PER_STEP * (1 + height);
    case 'solar_farm':
      return 240;
    case 'nuclear_plant':
      return 2000;
    case 'fusion_plant':
      return 10_000;
  }
}

/** How far a plant takes land value from homes, as industry does; 0 for a clean one. */
export function plantHarmRadius(type: StructureType): number {
  return type === 'power_plant' ? 4 : type === 'nuclear_plant' ? 8 : 0;
}

/** Of a plant that stands. */
export function outputOf(world: World, { type, anchor }: Structure): number {
  return isPowerPlant(type) ? plantOutput(type, world.getTerrain().getTileElevation(anchor.x, anchor.y)) : 0;
}

/** Counted anew on every call, which takes no longer than counting the population. */
export function powerUse(world: World): PowerUse {
  const map = world.getMap(), power = world.getPowerMap();
  let people = 0;
  for (const building of map.getBuildings().iterBuildings()) if (!building.abandoned && isBuildingPowered(building, power)) people += buildingCapacity(building);
  let supply = 0;
  for (const structure of world.getStructureMap().iterStructures()) if (isPowerPlant(structure.type) && touchesRoad(map, structure.footprint)) supply += outputOf(world, structure);
  return { need: Math.ceil(people / PEOPLE_PER_MW), supply };
}

export const isShort = ({ need, supply }: PowerUse): boolean => need > supply;

/** Not short yet, but soon. */
export const isNearlyShort = (use: PowerUse): boolean => !isShort(use) && use.need > NEARLY_SHORT * use.supply;

/** Whether one of the plants could go: the others beside a road make enough, so that the city need not soon build one again, and still reach every building. */
export function canSparePlant(world: World): boolean {
  const map = world.getMap(), structures = world.getStructureMap(), power = world.getPowerMap();
  const lit = [...map.getBuildings().iterBuildings()].filter((building) => isBuildingPowered(building, power));
  const { need, supply } = powerUse(world);
  return structures.getAllStructures().filter(({ type }) => isPowerPlant(type)).some((plant) => {
    const rest = supply - (touchesRoad(map, plant.footprint) ? outputOf(world, plant) : 0);
    if (rest === 0 || need > NEARLY_SHORT * rest) return false;
    const reached = propagateThroughRoadNetwork(map, structures, (type) => type === TileType.ROAD, (other) => isPowerPlant(other.type) && other !== plant);
    return lit.every(({ footprint }) => footprint.some(({ x, y }) => reached[y * map.getWidth() + x] === 1));
  });
}
