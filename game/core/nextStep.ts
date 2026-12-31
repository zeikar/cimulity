/**
 * What a city must do next. It changes nothing in the simulation, and it asks what the spawn branch of
 * World.tick asks: demand, power and ground that carries a lot. cityStatus.test.ts plays cities to prove it.
 */

import type { World } from './World';
import type { BuildingType } from './Building';
import { GROWTH_DEMAND_THRESHOLD } from './Demand';
import type { DemandVector } from './Demand';
import { isBuildingPowered } from './PowerMap';
import { touchesRoad } from './roadGraph';
import { DIRECTIONS, canStartLot, standsFromStreet } from './zoneGrowth';
import { isPowerPlant } from './StructureMap';
import { TileType } from './Tile';
import type { Tile } from './Tile';
import type { TileCoord } from '../types/coordinates';

export interface NextStep {
  /** No home stands yet. */
  readonly firstHome: boolean;
  /**
   * 'first-road': no road and no zone for homes yet. 'zone': zone more land. 'plant-road': no road
   * touches a plant. 'join': the roads of the zone and of the plant do not meet. 'wait': buildings
   * start by themselves at the next growth pass, homes within three.
   */
  readonly what: 'first-road' | 'zone' | 'slope' | 'road' | 'plant' | 'plant-road' | 'join' | 'wait';
  /** The zones it is about. */
  readonly types: readonly BuildingType[];
  /** The step is about empty land while buildings of the same type stand. */
  readonly partly: boolean;
  /** With 'road', a tile of the zone that lacks one: it can be anywhere on the map. Not for homes that stand, which blackout.ts shows. */
  readonly at?: TileCoord;
}

export const BUILDING_TYPES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

/** Never empty. */
export function wantedTypes(demand: DemandVector): BuildingType[] {
  // Demand for the others can be a trace left over beside the one that holds the city back.
  const least = Math.max(...BUILDING_TYPES.map((type) => demand[type])) / 3;
  return BUILDING_TYPES.filter((type) => demand[type] > GROWTH_DEMAND_THRESHOLD && demand[type] >= least);
}

export function missingPower(world: World): 'plant' | 'plant-road' | 'join' {
  const plants = world.getStructureMap().getAllStructures().filter(({ type }) => isPowerPlant(type));
  if (plants.length === 0) return 'plant';
  return plants.some(({ footprint }) => touchesRoad(world.getMap(), footprint)) ? 'join' : 'plant-road';
}

/** With up to so many places for a field of 2 by 2 tiles far from the roads a map is nearly full: 60 played cities had at most 78, or 530 and more. */
const FEW_FIELDS = 200;

const isOpen = (type: TileType | undefined) => type === TileType.GRASS || type === TileType.DIRT;

/** Whether no lot could begin on free land beside any road: then "zone beside a road" can only be done after another road. */
export function roadsFull(world: World): boolean {
  const map = world.getMap(), rails = world.getRails();
  for (const { x, y, type } of map.iterateTiles()) if (isOpen(type) && !rails.has(x, y) && canStartLot({ x, y }, world)) return false;
  return true;
}

/** Whether only gaps are left to zone: no free, dry field of 2 by 2 tiles that lots can take lies beside a road, and few anywhere else. */
export function littleLand(world: World): boolean {
  const map = world.getMap(), rails = world.getRails();
  const isFree = ({ x, y }: TileCoord) => isOpen(map.getTile(x, y)?.type) && !rails.has(x, y) && !world.isWater(x, y);
  const takesLot = ({ x, y }: TileCoord) => [0, 1].some((steps) => DIRECTIONS.some(({ side, dx, dy }) =>
    map.getTile(x + dx * (steps + 1), y + dy * (steps + 1))?.type === TileType.ROAD && standsFromStreet(x, y, side, steps, world)));
  let fields = 0;
  for (const { x, y } of map.iterateTiles()) {
    const field = [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];
    if (!field.every(isFree)) continue;
    if (touchesRoad(map, field) ? field.every(takesLot) : ++fields > FEW_FIELDS) return false;
  }
  return true;
}

/** What new buildings of this type need. `stands`: some do already. */
function stepFor(world: World, type: BuildingType, stands: boolean): Pick<NextStep, 'what' | 'at'> {
  const map = world.getMap();
  const zoneType = `zone_${type}`;
  const zoned = [...map.iterateTiles()].filter((tile) => tile.type === zoneType);
  const empty = zoned.filter(({ x, y }) => map.getBuildings().getBuildingAt(x, y) === null);
  if (empty.length === 0) return { what: 'zone' };
  const canStart = (tile: Tile) => canStartLot(tile, world);
  if (empty.some((tile) => world.getPowerMap().isPowered(tile.x, tile.y) && canStart(tile))) return { what: 'wait' };

  // A building starts on a tile beside a road, so land further back in the same zone does not help.
  const served = new Set(zoned.filter((tile) => touchesRoad(map, [tile])));
  const besideRoad = empty.filter((tile) => served.has(tile));
  if (besideRoad.some(canStart)) return { what: missingPower(world) };
  // From here on `served` grows to the land behind it, which is only left over. Tiles that take no zone leave gaps in a
  // zoned area, so one tile between does not end it.
  for (const { x, y } of served) {
    for (let i = 0; i < 25; i++) {
      const next = map.getTile(x - 2 + (i % 5), y - 2 + Math.floor(i / 5));
      if (next?.type === zoneType) served.add(next);
    }
  }
  const roadless = empty.filter((tile) => !served.has(tile));
  const [far] = roadless;
  // With nothing standing, "the zone" would be taken for the one that has a road.
  if ((stands || besideRoad.length === 0) && far) return { what: 'road', at: { x: far.x, y: far.y } };
  return { what: besideRoad.length + roadless.length === 0 ? 'zone' : 'slope' };
}

/**
 * Exactly one step while the city has no home with power or is a Settlement. Later one for each type that has zoned land
 * but cannot fill it, whether the type is wanted now or not, because demand moves faster than advice may.
 */
export function nextSteps(world: World): readonly NextStep[] {
  const buildings = [...world.getMap().getBuildings().iterBuildings()];
  const homes = buildings.filter(({ type }) => type === 'residential');
  if (homes.length === 0) {
    const step = stepFor(world, 'residential', false);
    // Whoever zones first draws the street beside or through it later, but "beside a road" sends a beginner to look for one.
    const what = step.what === 'zone' && ![...world.getMap().iterateTiles()].some(({ type }) => type === TileType.ROAD) ? 'first-road' : step.what;
    return [{ firstHome: true, ...step, what, types: ['residential'], partly: false }];
  }
  if (!homes.some((home) => isBuildingPowered(home, world.getPowerMap()))) {
    const haveRoad = homes.some(({ footprint }) => touchesRoad(world.getMap(), footprint));
    return [{ firstHome: false, what: haveRoad ? missingPower(world) : 'road', types: ['residential'], partly: false }];
  }

  const wanted = wantedTypes(world.getDemand());
  const settlement = world.getMilestone() === 0;
  const steps = BUILDING_TYPES.flatMap((type): NextStep[] => {
    if (settlement && !wanted.includes(type)) return [];
    const stands = buildings.some((b) => b.type === type);
    return [{ firstHome: false, ...stepFor(world, type, stands), types: [type], partly: stands }];
  });
  const stuck = steps.filter(({ what }) => what !== 'wait' && what !== 'zone');
  if (!settlement) return stuck;
  return [steps.find(({ what }) => what === 'wait') ?? stuck[0] ?? { firstHome: false, what: 'zone', types: wanted, partly: false }];
}
