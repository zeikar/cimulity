/**
 * Which tiles and buildings get something from a building, standing or only planned. Worked out with
 * the functions of the simulation: once for this building and once for all others of its kind. Pure.
 */

import { lotBboxOf } from './buildingFootprint';
import type { Rect } from './buildingFootprint';
import { doorOf } from './Building';
import type { Building } from './Building';
import { BUS_WALK, busNetworkAt, busSeats } from './buses';
import { SUBWAY_WALK } from './subway';
import { centralStations, isDowntown } from './downtown';
import { workingAirports } from './airport';
import { isNear, workingHarbours } from './harbour';
import { amenityScores, noiseScores, parkRadius, plantHarmScores, waterScores, workplaceLots, workplaceScores } from './LandValueMap';
import { propagateThroughRoadNetwork } from './roadNetworkPropagation';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from './ServiceCoverageMap';
import { propagateServiceCoverage } from './serviceCoveragePropagation';
import { plantHarmRadius } from './powerPlants';
import { isPowerPlant } from './StructureMap';
import type { Structure } from './StructureMap';
import { TileType } from './Tile';
import type { World } from './World';

type Cell = { readonly x: number; readonly y: number };

/** Nothing on open water has a use for what a building gives. */
const isOpenWater = (world: World, x: number, y: number) => world.isWater(x, y) && !world.isBridge(x, y);

export interface Reach {
  /** Industry takes land value from the homes it reaches; everything else does good. */
  readonly harms: boolean;
  /** Tiles that have it from this building alone, or more of it than from the others. For shops and industry only land for homes. */
  readonly gains: readonly Cell[];
  /** The other tiles it reaches: they have as much already, or enough cover of a service, whose degree does not count here. */
  readonly shared: readonly Cell[];
  /** Ids of the zone buildings that gain. */
  readonly buildings: ReadonlySet<number>;
  /** Ids of the other ones it reaches: they have as much already. */
  readonly served: ReadonlySet<number>;
  /** Only of a central station and the Sky Tower; see stationLand. */
  readonly fresh?: readonly Cell[];
  /** Land that gets a line round it and no tint, because nothing on it gains by the plan alone. `gains` then has a tint and no line. */
  readonly around?: readonly Cell[];
  /** The same where homes lose land value to something that also does good: an airport, or a coal or nuclear plant. */
  readonly harmed?: readonly Cell[];
}

/** From where people walk to one of these central stations. A track changes no land value, so nothing gains. */
export function walkTo(world: World, stations: readonly Structure[]): Reach {
  const around = [...world.getMap().iterateTiles()].filter(({ x, y }) => isDowntown({ iterStructures: () => stations }, x, y) && !isOpenWater(world, x, y));
  return { harms: false, gains: [], shared: [], buildings: new Set(), served: new Set(), around };
}

/** The land within `tiles` of this road tile. */
const landWithin = (world: World, { x, y }: Cell, tiles: number): Cell[] =>
  [...world.getMap().iterateTiles()].filter((cell) => Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) <= tiles && !isOpenWater(world, cell.x, cell.y));

/** From where people walk to the subway entrance on this road tile, standing or planned. */
export function reachOfEntrance(world: World, at: Cell): Reach {
  return { harms: false, gains: [], shared: [], buildings: new Set(), served: new Set(), around: landWithin(world, at, SUBWAY_WALK) };
}

/** From where people walk to the bus stop on this road tile, standing or planned. What gains is the road that its buses take, or, while it is alone, where the stop that it needs can stand. */
export function reachOfBusStop(world: World, { x, y }: Cell): Reach {
  const width = world.getMap().getWidth();
  const { others, ways } = busNetworkAt(world, x, y);
  const roads = new Set(ways.flatMap(({ cells }) => cells));
  const gains = others.length === 0 ? busSeats(world, x, y) : [...roads].map((cell) => ({ x: cell % width, y: Math.floor(cell / width) }));
  return { harms: false, gains, shared: [], buildings: new Set(), served: new Set(), around: landWithin(world, { x, y }, BUS_WALK) };
}

/** The land that `own`, a central station or the Sky Tower, reaches: `fresh` where no other station does, so where traffic is not halved yet. */
export function stationLand(world: World, own: Structure): { fresh: Cell[]; shared: Cell[] } {
  const others = centralStations(world.getStructureMap().iterStructures()).filter(({ id }) => id !== own.id);
  const land = { fresh: [] as Cell[], shared: [] as Cell[] };
  for (const { x, y } of world.getMap().iterateTiles()) {
    if (!isDowntown({ iterStructures: () => [own] }, x, y) || isOpenWater(world, x, y)) continue;
    land[isDowntown({ iterStructures: () => others }, x, y) ? 'shared' : 'fresh'].push({ x, y });
  }
  return land;
}

/** How much a tile gets; 0 out of reach. */
type Strength = (x: number, y: number) => number;

const isRoad = (type: TileType) => type === TileType.ROAD;
const atDoor = (building: Building): readonly Cell[] => [doorOf(building)];

/** `decides`: the cells of a building of which one is enough. */
function compare(world: World, mine: Strength, others: Strength, harms = false, decides: (building: Building) => readonly Cell[] = atDoor): Reach {
  const map = world.getMap();
  const gains: Cell[] = [];
  const shared: Cell[] = [];
  for (let y = 0; y < map.getHeight(); y++) {
    for (let x = 0; x < map.getWidth(); x++) {
      const strength = mine(x, y);
      if (strength === 0 || isOpenWater(world, x, y)) continue;
      (strength > others(x, y) ? gains : shared).push({ x, y });
    }
  }
  const buildings = new Set<number>();
  const served = new Set<number>();
  for (const building of map.getBuildings().iterBuildings()) {
    const best = (strength: Strength) => Math.max(...decides(building).map(({ x, y }) => strength(x, y)));
    if (best(mine) > best(others)) buildings.add(building.id);
    else if (best(mine) > 0) served.add(building.id);
  }
  return { harms, gains, shared, buildings, served };
}

/** With the buildings of one use alone. */
function ofUse(world: World, reach: Reach, use: Building['type']): Reach {
  const pick = (ids: ReadonlySet<number>) => new Set([...ids].filter((id) => world.getMap().getBuildings().getBuilding(id)!.type === use));
  return { ...reach, buildings: pick(reach.buildings), served: pick(reach.served) };
}

const landWith = (world: World, harm: Float32Array): Cell[] =>
  [...world.getMap().iterateTiles()].filter(({ x, y }) => harm[y * world.getMap().getWidth() + x] > 0 && !isOpenWater(world, x, y));

/** What `own`, standing or planned, reaches; null for the Botanical Garden, which changes every park wherever it stands. */
export function reachOfStructure(world: World, own: Structure): Reach | null {
  const map = world.getMap();
  const width = map.getWidth();
  const { type } = own;
  const others = world.getStructureMap().getAllStructures().filter(({ id }) => id !== own.id);
  const groups = [[own], others];
  const all = { iterStructures: () => [...others, own] };
  const sources = [(s: Structure) => s === own, (s: Structure) => s !== own && (s.type === type || (isPowerPlant(type) && isPowerPlant(s.type)))];
  switch (type) {
    case 'botanical_garden':
      return null;
    case 'sky_tower': {
      const [mine, theirs] = groups.map((group): Strength => (x, y) => Number(isDowntown({ iterStructures: () => group }, x, y)));
      return { ...compare(world, mine, theirs), fresh: stationLand(world, own).fresh };
    }
    case 'harbour':
    case 'ferry_terminal': {
      const [mine, theirs] = [[own], workingHarbours(world, type).filter(({ id }) => id !== own.id)]
        .map((group): Strength => (x, y) => Number(isNear(group, x, y)));
      return ofUse(world, compare(world, mine, theirs), type === 'harbour' ? 'industrial' : 'commercial');
    }
    case 'airport': {
      // It serves the shops of the whole city, so a tint on the ground would say nothing.
      const shops = new Set([...map.getBuildings().iterBuildings()].filter((building) => building.type === 'commercial').map(({ id }) => id));
      const isFirst = workingAirports(world).every(({ id }) => id === own.id);
      return { harms: false, gains: [], shared: [], buildings: isFirst ? shops : new Set(), served: isFirst ? new Set() : shops, harmed: landWith(world, noiseScores([own], width, map.getHeight())) };
    }
    case 'power_plant':
    case 'wind_turbine':
    case 'solar_farm':
    case 'nuclear_plant':
    case 'fusion_plant':
    case 'water_tower': {
      const [mine, theirs] = sources.map((isSource) => {
        const supplied = propagateThroughRoadNetwork(map, all, isRoad, isSource);
        return (x: number, y: number) => supplied[y * width + x];
      });
      const harm = plantHarmRadius(type) === 0 ? null : plantHarmScores([own], width, map.getHeight());
      const harmed = harm && landWith(world, harm);
      return { ...compare(world, mine, theirs, false, ({ footprint }) => footprint), ...(harmed && { harmed }) };
    }
    case 'park':
    case 'central_station': {
      const [planned, standing] = groups.map((group) => amenityScores(group, width, map.getHeight(), parkRadius(others)));
      const shores = waterScores((x, y) => world.isWater(x, y), width, map.getHeight());
      const mine: Strength = (x, y) => planned[y * width + x];
      const theirs: Strength = (x, y) => Math.max(standing[y * width + x], shores[y * width + x]);
      if (type === 'park') return compare(world, mine, theirs);
      // Land that becomes downtown gains even where a park or water gives it as much land value.
      return { ...compare(world, mine, (x, y) => (isDowntown({ iterStructures: () => others }, x, y) ? theirs(x, y) : 0)), fresh: stationLand(world, own).fresh };
    }
    default: {
      const [mine, theirs] = sources.map((isSource) => {
        const cover = propagateServiceCoverage(map, all, isRoad, isSource, world.serviceRange());
        return (x: number, y: number) => Number(cover[y * width + x] >= SERVICE_COVERAGE_THRESHOLD_RAW);
      });
      return compare(world, mine, theirs);
    }
  }
}

/** What shops or industry on the lots `own` do to homes, and to land zoned for them, beside those on `others`. */
export function reachOfWorkplaces(world: World, type: 'commercial' | 'industrial', own: readonly Rect[], others: readonly Rect[]): Reach {
  const map = world.getMap();
  const [mine, theirs] = [own, others].map((lots): Strength => {
    const scores = workplaceScores(lots, map.getWidth(), map.getHeight());
    return (x, y) => {
      if (map.getTile(x, y)?.type !== TileType.ZONE_RESIDENTIAL) return 0;
      // A lot has one land value, the one at the street corner of its building.
      const building = map.getBuildings().getBuildingAt(x, y);
      const at = building === null ? { x, y } : doorOf(building);
      return scores[at.y * map.getWidth() + at.x];
    };
  });
  return compare(world, mine, theirs, type === 'industrial');
}

/** The reach of what stands on this tile; null for homes, the Botanical Garden and open ground. */
export function reachAt(world: World, { x, y }: Cell): Reach | null {
  const structure = world.getStructureMap().getStructureAt(x, y);
  if (structure !== null) return reachOfStructure(world, structure);
  if (world.getBusStops().has(x, y)) return reachOfBusStop(world, { x, y });
  if (world.getEntrances().has(x, y)) return reachOfEntrance(world, { x, y });
  const building = world.getMap().getBuildings().getBuildingAt(x, y);
  if (building === null || building.type === 'residential') return null;
  const own = lotBboxOf(building.footprint);
  const others = workplaceLots(world.getMap(), building.type).filter((lot) => lot.x !== own.x || lot.y !== own.y);
  return reachOfWorkplaces(world, building.type, [own], others);
}
