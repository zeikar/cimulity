/**
 * Why a building does not take its next growth step, most fundamental reason first. Read-only: World.tick
 * keeps its own gates, and growthBlockers.test.ts plays whole cities to prove that the two agree.
 * Joining is not a step of one building (mergePolicy.ts): it can come when the building is 'full', and before that while
 * its density waits for high demand, land value or a service, which joining does not need.
 */

import { doorOf } from './Building';
import type { Building, BuildingType } from './Building';
import type { World } from './World';
import { DENSITY_DEMAND_BAR, GROWTH_DEMAND_THRESHOLD } from './Demand';
import { isBuildingPowered } from './PowerMap';
import { isShort, powerUse } from './powerPlants';
import { isBuildingWatered } from './WaterMap';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from './ServiceCoverageMap';
import { FUNDING_FULL_PER_MILLE } from './serviceFunding';
import { ZONE_MAX_LEVEL, landValueNeeded } from './growthConstants';
import { lotBboxOf } from './buildingFootprint';
import { canExtendStructure, hasFrontageRoadAccess } from './zoneGrowth';
import { maxDensityForLot } from './landAllowance';
import { isDowntown } from './downtown';
import { workingAirports } from './airport';
import { isNear, workingHarbours } from './harbour';

export type GrowthBlocker =
  | 'abandoned' | 'full' | 'road' | 'power' | 'shortage' | 'unpaid' | 'water'
  | 'police' | 'fire' | 'hospital' | 'school' | 'land-value' | 'demand' | 'density-demand';

/** Land value the next step of an occupied building needs. */
export function landValueForNextStep(type: BuildingType, level: number): number {
  return landValueNeeded(type, Math.min(level + 1, ZONE_MAX_LEVEL));
}

/** The services that do not reach a building well enough for it to grow. */
export function missingServices(world: World, building: Building): ('police' | 'fire' | 'hospital' | 'school')[] {
  const { x, y } = doorOf(building);
  const covers = { police: world.getServiceCoverageMap(), fire: world.getFireCoverageMap(), hospital: world.getHospitalCoverageMap(), school: world.getSchoolCoverageMap() };
  return (['police', 'fire', 'hospital', 'school'] as const).filter((service) => covers[service].getCoverage(x, y) < SERVICE_COVERAGE_THRESHOLD_RAW);
}

/** How many of all `total` zone buildings are `lacking` at least one service, as the Services view shows them, and how many stand `empty` for want of land value. */
export interface Unserved { readonly lacking: number; readonly total: number; readonly empty: number }

export function unserved(world: World): Unserved {
  const buildings = [...world.getMap().getBuildings().iterBuildings()];
  return { lacking: buildings.filter((building) => missingServices(world, building).length > 0).length, total: buildings.length, empty: buildings.filter(({ abandoned }) => abandoned).length };
}

/** Empty when nothing is in the way: the building then grows once it has waited long enough. `short` spares a caller with many buildings to add up all plants for each. */
export function growthBlockers(world: World, building: Building, short = isShort(powerUse(world))): GrowthBlocker[] {
  const { x, y } = doorOf(building);
  const lot = lotBboxOf(building.footprint);
  const densifying = building.level >= ZONE_MAX_LEVEL && !canExtendStructure(building.structureRect, lot, building.frontage);
  if (!building.abandoned && densifying && building.density >= maxDensityForLot(lot, building.frontage)) return ['full'];

  const blockers: GrowthBlocker[] = [];
  if (building.abandoned) blockers.push('abandoned');
  if (!hasFrontageRoadAccess(building, world)) blockers.push('road');
  if (!isBuildingPowered(building, world.getPowerMap())) blockers.push('power');
  if (short) blockers.push('shortage');
  if (world.getServiceFundingPerMille() !== FUNDING_FULL_PER_MILLE) blockers.push('unpaid');
  if (!isBuildingWatered(building, world.getWaterMap())) blockers.push('water');
  blockers.push(...missingServices(world, building));
  if (world.getLandValue().getValue(x, y) < landValueForNextStep(building.type, building.level)) blockers.push('land-value');
  const demand = world.getDemand()[building.type];
  if (demand <= GROWTH_DEMAND_THRESHOLD) blockers.push('demand');
  else if (densifying && demand < DENSITY_DEMAND_BAR[building.type] && !isDowntown(world.getStructureMap(), x, y)
    && !(building.type === 'industrial' && isNear(workingHarbours(world, 'harbour'), x, y))
    && !(building.type === 'commercial' && workingAirports(world).length > 0)) blockers.push('density-demand');
  return blockers;
}
