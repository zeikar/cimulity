/**
 * The one thing a young city must do next. It changes nothing in the simulation, and it asks what the spawn branch of
 * World.tick asks: demand, power and flat ground. cityStatus.test.ts plays cities to prove it.
 */

import type { World } from './World';
import type { BuildingType } from './Building';
import { GROWTH_DEMAND_THRESHOLD } from './Demand';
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
}

const TYPES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

function missingPower(world: World): NextStep['what'] {
  const plants = world.getStructureMap().getAllStructures().filter(({ type }) => type === 'power_plant');
  if (plants.length === 0) return 'plant';
  return plants.some(({ footprint }) => touchesRoad(world.getMap(), footprint)) ? 'join' : 'plant-road';
}

/** What new buildings of this type need. `stands`: some do already, so what is still empty is only left over. */
function stepFor(world: World, type: BuildingType, stands: boolean): NextStep['what'] {
  const map = world.getMap();
  const empty = [];
  for (const { x, y, type: tileType } of map.iterateTiles()) {
    if (tileType !== `zone_${type}` || map.getBuildings().getBuildingAt(x, y) !== null) continue;
    const flat = world.getTerrain().isFlatTile(x, y, (cx, cy) => world.isWater(cx, cy)); // Zones may lie on a slope, buildings not.
    if (flat && world.getPowerMap().isPowered(x, y)) return 'wait';
    empty.push({ flat, besideRoad: touchesRoad(map, [{ x, y }]) });
  }
  if (stands || empty.length === 0) return 'zone';
  // A building starts on a tile beside a road, so flat ground further back does not help once there is a road.
  const besideRoad = empty.filter((tile) => tile.besideRoad);
  if (!(besideRoad.length > 0 ? besideRoad : empty).some(({ flat }) => flat)) return 'slope';
  return besideRoad.length === 0 ? 'road' : missingPower(world);
}

/** Null once the city has people and is past Settlement. */
export function nextStep(world: World): NextStep | null {
  world.recomputePowerIfDirty(); // A loaded city has no power map before its first tick.
  const buildings = [...world.getMap().getBuildings().iterBuildings()];
  const homes = buildings.filter(({ type }) => type === 'residential');
  if (homes.length === 0) return { firstHome: true, what: stepFor(world, 'residential', false), types: ['residential'] };
  if (world.getMilestone() > 0) return null;
  if (!homes.some((home) => isBuildingPowered(home, world.getPowerMap()))) return { firstHome: false, what: missingPower(world), types: ['residential'] };

  const demand = world.getDemand();
  // Demand for the others can be a trace left over beside the one that holds the city back.
  const least = Math.max(...TYPES.map((type) => demand[type])) / 3;
  const wanted = TYPES.filter((type) => demand[type] > GROWTH_DEMAND_THRESHOLD && demand[type] >= least);
  const steps = wanted.map((type) => ({ firstHome: false, what: stepFor(world, type, buildings.some((b) => b.type === type)), types: [type] }));
  return steps.find(({ what }) => what === 'wait')
    ?? steps.find(({ what }) => what !== 'zone')
    ?? { firstHome: false, what: 'zone', types: wanted };
}
