/**
 * What a city must do next. It changes nothing in the simulation, and it asks what the spawn branch of
 * World.tick asks: demand, power and flat ground. cityStatus.test.ts plays cities to prove it.
 */

import type { World } from './World';
import type { BuildingType } from './Building';
import { GROWTH_DEMAND_THRESHOLD } from './Demand';
import type { DemandVector } from './Demand';
import { isBuildingPowered } from './PowerMap';
import { touchesRoad } from './roadGraph';

export interface NextStep {
  /** No home stands yet. */
  readonly firstHome: boolean;
  /**
   * 'zone': zone more land. 'plant-road': no road touches a plant. 'join': the roads of the zone and
   * of the plant do not meet. 'wait': buildings start by themselves at the next growth pass.
   */
  readonly what: 'zone' | 'slope' | 'road' | 'plant' | 'plant-road' | 'join' | 'wait';
  /** The zones it is about. */
  readonly types: readonly BuildingType[];
  /** The step is about empty land beside buildings of the same type that stand. */
  readonly partly: boolean;
}

export const BUILDING_TYPES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

/** Never empty. */
export function wantedTypes(demand: DemandVector): BuildingType[] {
  // Demand for the others can be a trace left over beside the one that holds the city back.
  const least = Math.max(...BUILDING_TYPES.map((type) => demand[type])) / 3;
  return BUILDING_TYPES.filter((type) => demand[type] > GROWTH_DEMAND_THRESHOLD && demand[type] >= least);
}

function missingPower(world: World): NextStep['what'] {
  const plants = world.getStructureMap().getAllStructures().filter(({ type }) => type === 'power_plant');
  if (plants.length === 0) return 'plant';
  return plants.some(({ footprint }) => touchesRoad(world.getMap(), footprint)) ? 'join' : 'plant-road';
}

/** What new buildings of this type need. `stands`: some do already. */
function stepFor(world: World, type: BuildingType, stands: boolean): NextStep['what'] {
  const map = world.getMap();
  const empty = [];
  for (const { x, y, type: tileType } of map.iterateTiles()) {
    if (tileType !== `zone_${type}` || map.getBuildings().getBuildingAt(x, y) !== null) continue;
    const flat = world.getTerrain().isFlatTile(x, y, (cx, cy) => world.isWater(cx, cy)); // Zones may lie on a slope, buildings not.
    if (flat && world.getPowerMap().isPowered(x, y)) return 'wait';
    empty.push({ flat, besideRoad: touchesRoad(map, [{ x, y }]) });
  }
  // A building starts on a tile beside a road, so flat ground further back does not help once there is a road.
  const besideRoad = empty.filter((tile) => tile.besideRoad);
  // Behind buildings that stand, land without a road is only left over.
  if (empty.length === 0 || (stands && besideRoad.length === 0)) return 'zone';
  if (!(besideRoad.length > 0 ? besideRoad : empty).some(({ flat }) => flat)) return 'slope';
  return besideRoad.length === 0 ? 'road' : missingPower(world);
}

/**
 * Exactly one step while the city has no home with power or is a Settlement. Later one for each type that has zoned land
 * but cannot fill it. Demand moves faster than advice may, so land beside buildings that stand (`partly`) is reported
 * whether its type is wanted now or not.
 */
export function nextSteps(world: World): readonly NextStep[] {
  const buildings = [...world.getMap().getBuildings().iterBuildings()];
  const homes = buildings.filter(({ type }) => type === 'residential');
  if (homes.length === 0) return [{ firstHome: true, what: stepFor(world, 'residential', false), types: ['residential'], partly: false }];
  if (!homes.some((home) => isBuildingPowered(home, world.getPowerMap()))) {
    const haveRoad = homes.some(({ footprint }) => touchesRoad(world.getMap(), footprint));
    return [{ firstHome: false, what: haveRoad ? missingPower(world) : 'road', types: ['residential'], partly: false }];
  }

  const wanted = wantedTypes(world.getDemand());
  const settlement = world.getMilestone() === 0;
  const steps = BUILDING_TYPES.flatMap((type): NextStep[] => {
    const stands = buildings.some((b) => b.type === type);
    if (!wanted.includes(type) && (settlement || !stands)) return [];
    return [{ firstHome: false, what: stepFor(world, type, stands), types: [type], partly: stands }];
  });
  const stuck = steps.filter(({ what }) => what !== 'wait' && what !== 'zone');
  if (!settlement) return stuck;
  return [steps.find(({ what }) => what === 'wait') ?? stuck[0] ?? { firstHome: false, what: 'zone', types: wanted, partly: false }];
}
