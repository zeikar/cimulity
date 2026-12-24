/**
 * Why a building does not take its next growth step, most fundamental reason first. Read-only: World.tick
 * keeps its own gates, and growthBlockers.test.ts plays whole cities to prove that the two agree.
 */

import { doorOf } from './Building';
import type { Building, BuildingType } from './Building';
import type { World } from './World';
import { DENSITY_DEMAND_BAR, GROWTH_DEMAND_THRESHOLD } from './Demand';
import { isBuildingPowered } from './PowerMap';
import { isBuildingWatered } from './WaterMap';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from './ServiceCoverageMap';
import { FUNDING_FULL_PER_MILLE } from './serviceFunding';
import { ZONE_MAX_LEVEL, landValueNeeded } from './growthConstants';
import { lotBboxOf } from './buildingFootprint';
import { canExtendStructure, hasFrontageRoadAccess, maxDensityForLot } from './zoneGrowth';
import { isDowntown } from './downtown';

export type GrowthBlocker =
  | 'abandoned' | 'full' | 'road' | 'power' | 'unpaid' | 'water'
  | 'police' | 'fire' | 'hospital' | 'school' | 'land-value' | 'demand' | 'density-demand';

/** Land value the next step of an occupied building needs. */
export function landValueForNextStep(type: BuildingType, level: number): number {
  return landValueNeeded(type, Math.min(level + 1, ZONE_MAX_LEVEL));
}

/** Empty when nothing is in the way: the building then grows once it has waited long enough. */
export function growthBlockers(world: World, building: Building): GrowthBlocker[] {
  const { x, y } = doorOf(building);
  const lot = lotBboxOf(building.footprint);
  const densifying = building.level >= ZONE_MAX_LEVEL && !canExtendStructure(building.structureRect, lot, building.frontage);
  if (!building.abandoned && densifying && building.density >= maxDensityForLot(lot, building.frontage)) return ['full'];

  const blockers: GrowthBlocker[] = [];
  if (building.abandoned) blockers.push('abandoned');
  if (!hasFrontageRoadAccess(building, world)) blockers.push('road');
  if (!isBuildingPowered(building, world.getPowerMap())) blockers.push('power');
  if (world.getServiceFundingPerMille() !== FUNDING_FULL_PER_MILLE) blockers.push('unpaid');
  if (!isBuildingWatered(building, world.getWaterMap())) blockers.push('water');
  if (world.getServiceCoverageMap().getCoverage(x, y) < SERVICE_COVERAGE_THRESHOLD_RAW) blockers.push('police');
  if (world.getFireCoverageMap().getCoverage(x, y) < SERVICE_COVERAGE_THRESHOLD_RAW) blockers.push('fire');
  if (world.getHospitalCoverageMap().getCoverage(x, y) < SERVICE_COVERAGE_THRESHOLD_RAW) blockers.push('hospital');
  if (world.getSchoolCoverageMap().getCoverage(x, y) < SERVICE_COVERAGE_THRESHOLD_RAW) blockers.push('school');
  if (world.getLandValue().getValue(x, y) < landValueForNextStep(building.type, building.level)) blockers.push('land-value');
  const demand = world.getDemand()[building.type];
  if (demand <= GROWTH_DEMAND_THRESHOLD) blockers.push('demand');
  else if (densifying && demand < DENSITY_DEMAND_BAR[building.type] && !isDowntown(world.getStructureMap(), x, y)) blockers.push('density-demand');
  return blockers;
}
