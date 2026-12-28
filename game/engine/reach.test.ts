/**
 * What the map shows before a building is placed must be what the simulation gives once it stands. So
 * every reach is compared with the maps of the simulation before and after the real click.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { doorOf, type Building } from '../core/Building';
import { busForecast } from '../core/buses';
import { isDowntown } from '../core/downtown';
import * as landmarks from '../core/landmarks';
import { reachAt, reachOfStructure, stationLand } from '../core/reach';
import type { Reach } from '../core/reach';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from '../core/ServiceCoverageMap';
import { TileType, createTile } from '../core/Tile';
import { isBuildingPowered } from '../core/PowerMap';
import { isBuildingWatered } from '../core/WaterMap';
import { METROPOLIS, MILESTONES } from '../core/milestones';
import { World } from '../core/World';
import { Tool } from '../tools/Tool';
import type { TileCoord } from '../types/coordinates';
import { executeClick, executeDrag, planAction } from './CommandDispatcher';
import { CITY, buildings, earnLandmarks, flatWorld, place, run, streets, zoneBlock } from './happinessTestTown';
import { plannedReach } from './reach';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Streets with power and small buildings on most blocks; no water, service, park or station. */
function town(milestone = CITY): World {
  const world = flatWorld();
  world.setMilestone(milestone);
  world.setMoney(10_000_000);
  streets(world);
  for (let i = 0; i < 16; i++) zoneBlock(world, i);
  run(world, 40);
  expect(buildings(world).length).toBeGreaterThan(30);
  return world;
}

/** Open ground with a home every third tile of a row, and land zoned for one more. */
function homes(): World {
  const world = flatWorld();
  world.setMoney(10_000);
  for (const x of [2, 5, 8, 11]) addBuilding(world, 'residential', x, 10);
  world.getMap().setTile(8, 7, createTile(8, 7, TileType.ZONE_RESIDENTIAL));
  return world;
}

/** On a lot two tiles deep. */
function addBuilding(world: World, type: 'residential' | 'commercial' | 'industrial', x: number, y: number): number {
  const footprint = [{ x, y }, { x, y: y + 1 }];
  const zone = { residential: TileType.ZONE_RESIDENTIAL, commercial: TileType.ZONE_COMMERCIAL, industrial: TileType.ZONE_INDUSTRIAL }[type];
  for (const cell of footprint) world.getMap().setTile(cell.x, cell.y, createTile(cell.x, cell.y, zone));
  const building = world.getMap().getBuildings().addBuilding({
    type, footprint, anchor: { x, y }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y, w: 1, h: 2 },
  });
  world.markLandValueDirty();
  world.recomputeLandValueIfDirty();
  return building!.id;
}

/** Along the lower side of the homes. Land value needs something to add to and take from. */
function layRoad(world: World): void {
  for (let x = 0; x < 20; x++) world.getMap().setTile(x, 12, createTile(x, 12, TileType.ROAD));
  world.markTrafficDirty();
  world.markLandValueDirty();
}

/** The corner of the town, beside its roads, and a place on the other side of it. */
const NEAR = { x: 22, y: 1 };
const FAR = { x: 2, y: 22 };

const planned = (world: World, tool: Tool, start: TileCoord, end = start) => plannedReach(world, planAction(tool, start, end, world), [start, end]);
/** `rule` for a building, which counts at its street corner. */
const atDoor = (rule: (x: number, y: number) => boolean) => (b: Building) => rule(doorOf(b).x, doorOf(b).y);
const keys = (cells: Iterable<TileCoord>) => [...cells].map(({ x, y }) => `${x},${y}`).sort();

/** Every tile where `rule` holds. */
function tilesWhere(world: World, rule: (x: number, y: number) => boolean): TileCoord[] {
  const tiles: TileCoord[] = [];
  for (let y = 0; y < world.getMap().getHeight(); y++) for (let x = 0; x < world.getMap().getWidth(); x++) if (rule(x, y)) tiles.push({ x, y });
  return tiles;
}

/** Tiles and buildings that have something, by `tile` and `building`, only since the click with `tool` at `at`. */
function sinceClick(world: World, tool: Tool, at: TileCoord, tile: (x: number, y: number) => boolean, building: (b: Building) => boolean) {
  const tiles = new Set(keys(tilesWhere(world, tile)));
  const ids = new Set(buildings(world).filter(building).map(({ id }) => id));
  place(world, tool, at.x, at.y);
  return {
    gains: keys(tilesWhere(world, tile)).filter((key) => !tiles.has(key)),
    buildings: buildings(world).filter((b) => building(b) && !ids.has(b.id)).map(({ id }) => id),
  };
}

function expectSame(reach: Reach | null, real: { gains: string[]; buildings: number[] }): void {
  expect(real.gains.length).toBeGreaterThan(0);
  expect(real.buildings.length).toBeGreaterThan(0);
  expect(keys(reach!.gains)).toEqual(real.gains);
  expect([...reach!.buildings]).toEqual(real.buildings);
}

describe('services', () => {
  it.each([
    [Tool.POLICE_STATION, CITY, (w: World) => w.getServiceCoverageMap()],
    [Tool.FIRE_STATION, CITY, (w: World) => w.getFireCoverageMap()],
    [Tool.HOSPITAL, CITY, (w: World) => w.getHospitalCoverageMap()],
    [Tool.SCHOOL, CITY, (w: World) => w.getSchoolCoverageMap()],
    [Tool.SCHOOL, METROPOLIS, (w: World) => w.getSchoolCoverageMap()],
  ])('%s at tier %i reaches what it then covers', (tool, milestone, mapOf) => {
    const world = town(milestone);
    const covered = (x: number, y: number) => mapOf(world).getCoverage(x, y) >= SERVICE_COVERAGE_THRESHOLD_RAW;
    const first = planned(world, tool, NEAR);
    expectSame(first, sinceClick(world, tool, NEAR, covered, atDoor(covered)));
    expect(first).toMatchObject({ harms: false, shared: [] });

    const before = new Set(keys(tilesWhere(world, covered)));
    const second = planned(world, tool, FAR)!;
    expect(second.shared.length).toBeGreaterThan(0);
    expect(keys(second.shared).every((key) => before.has(key))).toBe(true);
    const others = buildings(world).filter((b) => second.served.has(b.id));
    expect(others.length).toBe(second.served.size);
    expect(others.every(atDoor(covered))).toBe(true);
    const real = sinceClick(world, tool, FAR, covered, atDoor(covered));
    expect(keys(second.gains)).toEqual(real.gains);
    expect([...second.buildings]).toEqual(real.buildings);
  });

  it('reach nothing without a road beside them', () => {
    expect(planned(town(), Tool.POLICE_STATION, { x: 24, y: 24 })).toEqual({ harms: false, gains: [], shared: [], buildings: new Set(), served: new Set() });
  });

  it('give nobody anything new where one in the middle covers the town, and reach nobody on streets without buildings', () => {
    const world = town(METROPOLIS);
    place(world, Tool.POLICE_STATION, 9, 9);
    const again = planned(world, Tool.POLICE_STATION, NEAR)!;
    expect(again.buildings.size).toBe(0);
    expect(again.served.size).toBeGreaterThan(0);
    const empty = flatWorld();
    empty.setMilestone(CITY);
    streets(empty);
    const early = planned(empty, Tool.POLICE_STATION, NEAR)!;
    expect(early.gains.length).toBeGreaterThan(0);
    expect([early.buildings.size, early.served.size]).toEqual([0, 0]);
  });

  it('have a reach also where they are refused, but not beyond the map', () => {
    const world = town();
    const onRoad = planAction(Tool.SCHOOL, { x: 5, y: 6 }, { x: 5, y: 6 }, world);
    expect(onRoad.reason).toBe('road');
    expect(planned(world, Tool.SCHOOL, { x: 5, y: 6 })!.gains.length).toBeGreaterThan(0);
    expect(() => planned(world, Tool.SCHOOL, { x: 25, y: 25 })).not.toThrow();
    expect(planned(world, Tool.SCHOOL, { x: 99, y: 99 })).toBeNull();
  });
});

describe('a power plant', () => {
  const powered = (world: World) => (x: number, y: number) => world.getPowerMap().isPowered(x, y);
  const lit = (world: World) => (b: Building) => isBuildingPowered(b, world.getPowerMap());

  it('reaches what then has power on the network it touches, and nothing off the road', () => {
    const world = homes();
    layRoad(world);
    // A second street with a home of its own.
    addBuilding(world, 'residential', 20, 20);
    for (let x = 17; x < 24; x++) world.getMap().setTile(x, 22, createTile(x, 22, TileType.ROAD));
    world.markTrafficDirty();
    const [south, east] = [{ x: 3, y: 13 }, { x: 17, y: 23 }];
    const first = planned(world, Tool.POWER_PLANT, south);
    expectSame(first, sinceClick(world, Tool.POWER_PLANT, south, powered(world), lit(world)));
    expect(first).toMatchObject({ harms: false, shared: [] });
    expect(first!.buildings.size).toBe(4);
    expectSame(planned(world, Tool.POWER_PLANT, east), sinceClick(world, Tool.POWER_PLANT, east, powered(world), lit(world)));
    expect(planned(world, Tool.POWER_PLANT, { x: 10, y: 20 })).toMatchObject({ gains: [], shared: [], buildings: new Set(), served: new Set() });
  });

  it('reaches the bridges of a street too', () => {
    const world = homes();
    for (const x of [12, 13]) world.getTerrain().unsafeSetVertexHeight(x, 12, 0);
    layRoad(world);
    expect(world.isBridge(12, 12)).toBe(true);
    const { gains } = planned(world, Tool.POWER_PLANT, { x: 3, y: 13 })!;
    expect(gains).toContainEqual({ x: 12, y: 12 });
    // Open water beside it.
    expect(gains).not.toContainEqual({ x: 12, y: 11 });
  });

  it('gives nobody anything new where another one stands already', () => {
    const world = town();
    const second = planned(world, Tool.POWER_PLANT, NEAR)!;
    expect(second.gains).toEqual([]);
    expect(second.buildings.size).toBe(0);
    expect(second.served.size).toBe(buildings(world).length);
    expect(second.shared.length).toBeGreaterThan(100);
    expect(reachAt(world, { x: 22, y: 10 })!.buildings.size).toBe(buildings(world).length);
  });
});

describe('a plant of another kind', () => {
  it('shares what any plant powers already, and has a line round the homes it harms', () => {
    const world = town();
    world.setMilestone(MILESTONES.length - 1);
    world.setMoney(1_000_000);
    const nuclear = planned(world, Tool.NUCLEAR_PLANT, NEAR)!;
    expect(nuclear.gains).toEqual([]);
    expect(nuclear.served.size).toBe(buildings(world).length);
    const far = (tiles: Iterable<TileCoord>) => Math.max(...[...tiles].map(({ x, y }) => Math.max(NEAR.x - x, NEAR.y - y, x - NEAR.x - 2, y - NEAR.y - 2)));
    expect(far(nuclear.harmed!)).toBe(8);
    expect(planned(world, Tool.SOLAR_FARM, NEAR)!.harmed).toBeUndefined();
  });
});

describe('a water tower', () => {
  it('reaches what then has water, and a second one only what has it already', () => {
    const world = town();
    const watered = (x: number, y: number) => world.getWaterMap().isWatered(x, y);
    expectSame(planned(world, Tool.WATER_TOWER, NEAR), sinceClick(world, Tool.WATER_TOWER, NEAR, watered, (b) => isBuildingWatered(b, world.getWaterMap())));
    const second = planned(world, Tool.WATER_TOWER, FAR)!;
    expect(second.gains).toEqual([]);
    expect(second.buildings.size).toBe(0);
    expect(second.served.size).toBe(buildings(world).length);
    expect(second.shared.length).toBeGreaterThan(100);
  });

  it('reaches a building of which only the far tile is beside the road', () => {
    const world = homes();
    world.setMilestone(CITY);
    layRoad(world);
    const reach = planned(world, Tool.WATER_TOWER, { x: 0, y: 13 })!;
    place(world, Tool.WATER_TOWER, 0, 13);
    expect(world.getWaterMap().isWatered(2, 10)).toBe(false);
    expect(buildings(world).every((b) => isBuildingWatered(b, world.getWaterMap()))).toBe(true);
    expect([...reach.buildings]).toEqual(buildings(world).map(({ id }) => id));
  });
});

describe('parks and stations', () => {
  it('a park reaches where land value then rises, also between others, and a drag only from where one can stand', () => {
    const world = town();
    const value = (x: number, y: number) => {
      world.recomputeLandValueIfDirty();
      return world.getLandValue().getValueBeforeLosses(x, y);
    };
    // The last one crosses a road and ends among homes.
    for (const [start, end] of [[{ x: 0, y: 8 }], [{ x: 0, y: 11 }], [{ x: 0, y: 18 }, { x: 4, y: 19 }]]) {
      const reach = planned(world, Tool.PARK, start, end)!;
      const before = new Map(tilesWhere(world, () => true).map(({ x, y }) => [`${x},${y}`, value(x, y)]));
      expect(executeDrag(Tool.PARK, start, end ?? start, world).changedTiles).toHaveLength(end ? 2 : 1);
      const rose = (x: number, y: number) => value(x, y) > before.get(`${x},${y}`)!;
      expect(keys(reach.gains)).toEqual(keys(tilesWhere(world, rose)));
      expect([...reach.buildings]).toEqual(buildings(world).filter(atDoor(rose)).map(({ id }) => id));
    }
    expect(planned(world, Tool.PARK, { x: 0, y: 9 })!.shared.length).toBeGreaterThan(0);
    // Where none can stand, the player still looks for a place.
    expect(planned(world, Tool.PARK, { x: 21, y: 2 }, { x: 21, y: 4 })!.gains.length).toBeGreaterThan(0);
  });

  it('water has no use for a park', () => {
    const world = flatWorld();
    world.setMilestone(CITY);
    place(world, Tool.TERRAIN_DOWN, 12, 7);
    const { gains, shared } = planned(world, Tool.PARK, { x: 12, y: 10 })!;
    const dry = tilesWhere(world, (x, y) => Math.max(Math.abs(x - 12), Math.abs(y - 10)) <= 4 && !world.isWater(x, y));
    expect(dry.length).toBeLessThan(9 * 9);
    expect(keys([...gains, ...shared])).toEqual(keys(dry));
  });

  it('a park gives nothing to land that is as near to water', () => {
    const world = new World(20, 20, { regenerate: false });
    for (let y = 0; y <= 20; y++) world.getTerrain().unsafeSetVertexHeight(0, y, 0); // Column 0 is water.
    const { gains, shared } = reachOfStructure(world, { id: -1, type: 'park', anchor: { x: 6, y: 10 }, footprint: [{ x: 6, y: 10 }] })!;
    expect([gains, shared].map((cells) => cells.filter(({ y }) => y === 10).map(({ x }) => x))).toEqual([[4, 5, 6, 7, 8, 9, 10], [2, 3]]);
  });

  it('a row of parks reaches as one', () => {
    const world = flatWorld();
    world.setMoney(10_000);
    world.setMilestone(CITY);
    expect(planned(world, Tool.PARK, { x: 10, y: 10 }, { x: 12, y: 10 })!.gains).toHaveLength(11 * 9);
  });

  it('a central station reaches what is then downtown', () => {
    const world = town();
    const downtown = (x: number, y: number) => isDowntown(world.getStructureMap(), x, y);
    expectSame(planned(world, Tool.CENTRAL_STATION, NEAR), sinceClick(world, Tool.CENTRAL_STATION, NEAR, downtown, atDoor(downtown)));
  });

  it('a second central station reaches what is then downtown, or has more land value than the first one or a park gave it', () => {
    const world = town();
    place(world, Tool.CENTRAL_STATION, NEAR.x, NEAR.y);
    place(world, Tool.PARK, 22, 13);
    const at = { x: 22, y: 8 };
    const reach = planned(world, Tool.CENTRAL_STATION, at)!;
    const read = (x: number, y: number) => {
      world.recomputeLandValueIfDirty();
      return { downtown: isDowntown(world.getStructureMap(), x, y), value: world.getLandValue().getValueBeforeLosses(x, y) };
    };
    const before = new Map(tilesWhere(world, () => true).map(({ x, y }) => [`${x},${y}`, read(x, y)]));
    place(world, Tool.CENTRAL_STATION, at.x, at.y);
    const gained = (x: number, y: number) => {
      const [was, is] = [before.get(`${x},${y}`)!, read(x, y)];
      return is.value > was.value || (is.downtown && !was.downtown);
    };
    expect(keys(reach.gains)).toEqual(keys(tilesWhere(world, gained)));
    const gainers = buildings(world).filter(atDoor(gained));
    expect([...reach.buildings]).toEqual(gainers.map(({ id }) => id));
    // Each case is there: more value inside the first downtown, new downtown with no more value, and neither.
    expect(gainers.some(atDoor((x, y) => before.get(`${x},${y}`)!.downtown))).toBe(true);
    expect(reach.gains.some(({ x, y }) => read(x, y).value === before.get(`${x},${y}`)!.value)).toBe(true);
    expect(reach.shared.length).toBeGreaterThan(0);
  });

  it('a station halves the traffic on its fresh land alone, and the plan says where no busy road is left to it', () => {
    const world = town();
    const traffic = () => new Map(tilesWhere(world, () => true).map(({ x, y }) => [`${x},${y}`, world.getTrafficMap().getCongestion(x, y)]));
    const halvedBy = (at: TileCoord) => {
      const plan = planAction(Tool.CENTRAL_STATION, at, at, world);
      const fresh = plannedReach(world, plan, [at])!.fresh!;
      const before = traffic();
      place(world, Tool.CENTRAL_STATION, at.x, at.y);
      const after = traffic();
      expect(reachAt(world, at)!.fresh).toEqual(fresh);
      const isFresh = new Set(keys(fresh));
      for (const [key, was] of before) expect(after.get(key)).toBe(isFresh.has(key) ? Math.round(was / 2) : was);
      return { traffic: plan.station!.traffic, fresh: fresh.length, busy: keys(fresh).filter((key) => before.get(key)! > 0).length };
    };
    const [first, second, third, inside, below] = [{ x: 22, y: 5 }, { x: 7, y: 7 }, { x: 22, y: 13 }, { x: 24, y: 5 }, { x: 22, y: 16 }].map(halvedBy);
    for (const { traffic: said, busy } of [first, second, third]) expect([said, busy > 0]).toEqual(['halves', true]);
    expect(inside).toEqual({ traffic: 'halved', fresh: 0, busy: 0 });
    // Land was left to this one, but only below the last street.
    expect(below).toEqual({ traffic: 'halved', fresh: 12 * 3, busy: 0 });
    expect(planAction(Tool.PARK, { x: 24, y: 9 }, { x: 24, y: 9 }, world).station).toBeNull();
  });

  it('a station halves the traffic on bridges', () => {
    const world = town();
    const busy = tilesWhere(world, (x, y) => world.getTrafficMap().getCongestion(x, y) > 0);
    const [{ x, y }] = busy;
    const own = { id: 99, type: 'central_station', anchor: { x, y: y + 1 }, footprint: [{ x, y: y + 1 }] } as const;
    expect(stationLand(world, own).fresh).toContainEqual({ x, y });
    world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    expect(world.isBridge(x, y)).toBe(true);
    expect(stationLand(world, own).fresh).toContainEqual({ x, y });
  });

  it('a station promises nothing for traffic where there is none, and nothing for buildings where none gains', () => {
    const world = homes();
    world.setMilestone(CITY);
    world.setMoney(1_000_000);
    const forecast = (x: number, y: number) => planAction(Tool.CENTRAL_STATION, { x, y }, { x, y }, world).station;
    expect(forecast(FAR.x, FAR.y)).toEqual({ traffic: 'none', buildingsGain: false });
    expect(forecast(6, 5)).toEqual({ traffic: 'none', buildingsGain: true });
    place(world, Tool.CENTRAL_STATION, 6, 5);
    // It reaches the homes too, but the first one is nearer to them.
    expect(forecast(6, 1)).toEqual({ traffic: 'none', buildingsGain: false });
  });
});

describe('a track', () => {
  const [WEST, EAST] = [{ x: 2, y: 5 }, { x: 18, y: 5 }];
  /** Two stations 14 tiles apart, a home and a lake of one tile between them. */
  function joinable(): World {
    const world = homes();
    world.setMilestone(CITY);
    world.setMoney(1_000_000);
    for (const [vx, vy] of [[6, 2], [7, 2], [6, 3], [7, 3]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    for (const { x, y } of [WEST, EAST]) place(world, Tool.CENTRAL_STATION, x, y);
    return world;
  }
  /** Within walking distance of one of these stations. */
  const near = (world: World, ...stations: TileCoord[]) => {
    const all = stations.map(({ x, y }) => world.getStructureMap().getStructureAt(x, y)!);
    return keys(tilesWhere(world, (x, y) => isDowntown({ iterStructures: () => all }, x, y) && !world.isWater(x, y)));
  };
  const around = (reach: Reach | null) => reach && keys(reach.around!);

  it('has a line round the land of the stations it joins, and tints nothing', () => {
    const world = joinable();
    const both = planned(world, Tool.RAIL, WEST, EAST)!;
    expect(around(both)).toEqual(near(world, WEST, EAST));
    expect(both).toEqual({ harms: false, gains: [], shared: [], buildings: new Set(), served: new Set(), around: both.around });
    expect(planAction(Tool.RAIL, WEST, WEST, world).reason).toBe('one-station');
    expect(around(planned(world, Tool.RAIL, WEST))).toEqual(near(world, WEST));
  });

  it('counts a station that only one end is at or beside, also while no track can be laid, but none that a refused tile lies beside', () => {
    const world = joinable();
    const open = { x: 10, y: 6 };
    expect(around(planned(world, Tool.RAIL, WEST, open))).toEqual(near(world, WEST));
    expect(around(planned(world, Tool.RAIL, { x: 17, y: 6 }, open))).toEqual(near(world, EAST));
    expect(planAction(Tool.RAIL, WEST, { x: 5, y: 10 }, world).reason).toBe('building');
    expect(around(planned(world, Tool.RAIL, WEST, { x: 5, y: 10 }))).toEqual(near(world, WEST));
    expect(around(planned(world, Tool.RAIL, { x: 17, y: 6 }, { x: 5, y: 10 }))).toEqual(near(world, EAST));
    expect(around(planned(world, Tool.RAIL, { x: 17, y: 6 }, { x: 99, y: 6 }))).toEqual(near(world, EAST));
    // A loose end beside the station, wherever the new track leaves it.
    world.getRails().set(17, 6, true);
    for (const end of [{ x: 14, y: 6 }, { x: 17, y: 10 }, { x: 5, y: 10 }]) expect(around(planned(world, Tool.RAIL, { x: 17, y: 6 }, end))).toEqual(near(world, EAST));
    expect(planned(world, Tool.RAIL, open, { x: 12, y: 14 })).toBeNull();
    place(world, Tool.PARK, 4, 5);
    expect(planned(world, Tool.RAIL, { x: 4, y: 5 })).toBeNull();
  });
});

describe('a bus stop', () => {
  /** An L of road, with water beside it. */
  function road(): World {
    const world = flatWorld();
    world.setMilestone(CITY);
    world.setMoney(1_000_000);
    for (const [vx, vy] of [[6, 2], [7, 2], [6, 3], [7, 3]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    executeDrag(Tool.ROAD, { x: 2, y: 5 }, { x: 20, y: 5 }, world);
    executeDrag(Tool.ROAD, { x: 20, y: 6 }, { x: 20, y: 16 }, world);
    return world;
  }
  const walk = (world: World, at: TileCoord) => keys(tilesWhere(world, (x, y) => Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) <= 4 && !world.isWater(x, y)));
  const along = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ x: from + i, y: 5 }));

  it('has a line round the land one walks from, and tints the road its buses take, or, while it is alone, where the next stop can stand, planned and standing', () => {
    const world = road();
    const [west, middle, east, far] = [{ x: 3, y: 5 }, { x: 10, y: 5 }, { x: 18, y: 5 }, { x: 20, y: 16 }];
    const alone = planned(world, Tool.BUS_STOP, west)!;
    expect(keys(alone.around!)).toEqual(walk(world, west));
    expect(keys(alone.around!)).not.toContain('6,2');
    expect(alone).toEqual({ harms: false, gains: along(9, 15), shared: [], buildings: new Set(), served: new Set(), around: alone.around });
    // An entrance of the subway keeps its tile, so no stop is offered there.
    world.getEntrances().set(12, 5, true);
    expect(planned(world, Tool.BUS_STOP, west)!.gains).toEqual([...along(9, 11), ...along(13, 15)]);
    world.getEntrances().set(12, 5, false);
    place(world, Tool.BUS_STOP, west.x, west.y);
    // 13 steps from the nearest one, so a network of its own.
    place(world, Tool.BUS_STOP, far.x, far.y);
    const second = planned(world, Tool.BUS_STOP, middle)!;
    expect(keys(second.gains)).toEqual(keys(along(3, 10)));
    place(world, Tool.BUS_STOP, middle.x, middle.y);
    expect(reachAt(world, middle)).toEqual(second);
    expect(keys(reachAt(world, west)!.gains)).toEqual(keys(second.gains));
    // Round the corner: 6 tiles away at least, and 12 steps at most.
    expect(keys(reachAt(world, far)!.gains)).toEqual(keys([...along(19, 20), ...Array.from({ length: 5 }, (_, i) => ({ x: 20, y: 6 + i }))]));
    expect(reachAt(world, far)!.gains.every(({ x, y }) => ['near', 'far'].every((kind) => busForecast(world, x, y).kind !== kind))).toBe(true);
    // The whole network, not only the ways from here.
    const third = planned(world, Tool.BUS_STOP, east)!;
    expect(keys(third.gains)).toEqual(keys(along(3, 18)));
  });

  it('shows none where no stop can be, and still one where the money is short', () => {
    const world = road();
    expect(planned(world, Tool.BUS_STOP, { x: 3, y: 8 })).toBeNull();
    world.setMoney(0);
    expect(planned(world, Tool.BUS_STOP, { x: 3, y: 5 })!.around!.length).toBeGreaterThan(0);
    expect(reachAt(world, { x: 3, y: 5 })).toBeNull();
  });
});

describe('a subway entrance', () => {
  const street = () => {
    const world = new World(20, 20, { regenerate: false });
    world.setMilestone(5);
    world.setMoney(1_000_000);
    for (let x = 0; x < 20; x++) world.getMap().setTile(x, 8, createTile(x, 8, TileType.ROAD));
    return world;
  };

  it('has a line round the land one walks from, 5 tiles each way without the open water, the same planned and standing', () => {
    const world = street();
    for (const [vx, vy] of [[3, 3], [4, 3], [3, 4], [4, 4]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    expect(world.isWater(3, 3)).toBe(true);
    const land = tilesWhere(world, (x, y) => Math.max(Math.abs(x - 8), Math.abs(y - 8)) <= 5 && !world.isWater(x, y));
    expect(land.length).toBeLessThan(121);
    const plan = planned(world, Tool.SUBWAY, { x: 8, y: 8 })!;
    expect(keys(plan.around!)).toEqual(keys(land));
    expect([plan.harms, plan.gains, plan.shared, plan.buildings.size]).toEqual([false, [], [], 0]);
    executeClick(Tool.SUBWAY, { x: 8, y: 8 }, world);
    expect(reachAt(world, { x: 8, y: 8 })).toEqual(plan);
    expect(reachAt(world, { x: 9, y: 8 })).toBeNull();
  });

  it('shows none where it cannot stand, and still one where the money is short', () => {
    const world = street();
    expect(planned(world, Tool.SUBWAY, { x: 3, y: 12 })).toBeNull();
    executeClick(Tool.BUS_STOP, { x: 3, y: 8 }, world);
    executeClick(Tool.SUBWAY, { x: 12, y: 8 }, world);
    expect([planned(world, Tool.SUBWAY, { x: 3, y: 8 }), planned(world, Tool.BUS_STOP, { x: 12, y: 8 })]).toEqual([null, null]);
    world.setMoney(0);
    expect(planned(world, Tool.SUBWAY, { x: 6, y: 8 })!.around!.length).toBeGreaterThan(0);
  });
});

describe('landmarks', () => {
  it('a Sky Tower reaches what is then downtown, also once it stands, and shares what a station reaches', () => {
    // This town is too small to earn one.
    vi.spyOn(landmarks, 'landmarkReady').mockReturnValue(true);
    const world = town(METROPOLIS);
    const at = { x: 22, y: 5 };
    const downtown = (x: number, y: number) => isDowntown(world.getStructureMap(), x, y);
    const plan = planned(world, Tool.SKY_TOWER, at);
    expectSame(plan, sinceClick(world, Tool.SKY_TOWER, at, downtown, atDoor(downtown)));
    expect(keys(plan!.gains)).toContain('10,5');
    expect(keys(plan!.gains)).not.toContain('9,5');
    expect(reachAt(world, at)).toEqual(plan);
    place(world, Tool.CENTRAL_STATION, 22, 1);
    const { shared, gains, fresh } = reachAt(world, at)!;
    expect(shared.length).toBeGreaterThan(0);
    expect(keys(fresh!)).toEqual(keys(gains));
    // The tower halves no traffic, so all the land of the station is fresh.
    expect(keys(reachAt(world, { x: 22, y: 1 })!.fresh!)).toEqual(keys(tilesWhere(world, (x, y) => x >= 14 && y <= 10)));
  });

  it('a Botanical Garden colours nothing itself, and every park then reaches 6 tiles, planned or standing', () => {
    const world = flatWorld();
    world.setMoney(10_000_000);
    earnLandmarks(world, 0, 0);
    const [at, park] = [{ x: 22, y: 0 }, { x: 14, y: 16 }];
    expect(planned(world, Tool.PARK, park)!.gains).toHaveLength(9 * 9);
    expect(planned(world, Tool.BOTANICAL_GARDEN, at)).toBeNull();
    place(world, Tool.BOTANICAL_GARDEN, at.x, at.y);
    expect(reachAt(world, at)).toBeNull();
    const reach = planned(world, Tool.PARK, park);
    expect(reach!.gains).toHaveLength(13 * 13);
    place(world, Tool.PARK, park.x, park.y);
    expect(reachAt(world, park)).toEqual(reach);
  });
});

describe('shops and industry', () => {
  it.each([
    [Tool.ZONE_COMMERCIAL, 'commercial', false] as const,
    [Tool.ZONE_INDUSTRIAL, 'industrial', true] as const,
  ])('%s reaches the homes whose land value it then changes', (tool, type, harms) => {
    const world = homes();
    layRoad(world);
    const has = atDoor((x, y) => (harms ? world.getLandValue().getIndustryLoss(x, y) : world.getLandValue().getShopGain(x, y)) > 0);
    const reach = planned(world, tool, { x: 7, y: 13 }, { x: 7, y: 14 })!;
    addBuilding(world, type, 7, 13);
    const changed = buildings(world).filter(has);
    expect(changed).toHaveLength(3);
    expect(reach.harms).toBe(harms);
    expect([...reach.buildings]).toEqual(changed.map(({ id }) => id));
    expect(keys(reach.gains)).toEqual(keys(changed.flatMap(({ footprint }) => footprint)));
    expect(reach.shared).toEqual([]);
    // A second one does nothing for a home that has a nearer one.
    const next = planned(world, tool, { x: 12, y: 13 })!;
    expect(keys(next.shared)).toEqual(keys(buildings(world)[2].footprint));
    expect(next.buildings).toEqual(new Set([buildings(world)[3].id]));
  });

  it('land zoned for homes counts too, but not where the zone replaces it', () => {
    expect(keys(planned(homes(), Tool.ZONE_COMMERCIAL, { x: 8, y: 3 })!.gains)).toEqual(['8,7']);
    for (const tool of [Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL]) {
      const { gains, shared } = planned(homes(), tool, { x: 8, y: 7 }, { x: 9, y: 7 })!;
      expect(keys(gains)).toEqual(['11,10', '11,11', '5,10', '5,11', '8,10', '8,11']);
      expect(shared).toEqual([]);
    }
  });

  it('a home counts by its street corner alone, not by the tile behind it that is nearer', () => {
    expect(planned(homes(), Tool.ZONE_COMMERCIAL, { x: 3, y: 6 })).toMatchObject({ gains: [], shared: [] });
    expect(planned(homes(), Tool.ZONE_COMMERCIAL, { x: 3, y: 15 })!.buildings.size).toBe(2);
  });

  it('leaves out refused tiles and the homes that make way', () => {
    const world = homes();
    layRoad(world);
    expect(planned(world, Tool.ZONE_COMMERCIAL, { x: 7, y: 12 })).toMatchObject({ gains: [], shared: [] });
    const [, second, third] = buildings(world);
    const reach = planned(world, Tool.ZONE_INDUSTRIAL, { x: 5, y: 10 })!;
    expect(reach.buildings.has(second.id)).toBe(false);
    expect(keys(reach.gains)).not.toContain('5,11');
    expect(reach.buildings.has(third.id)).toBe(true);
    // Also when a shop beside the home already gives as much as the new one would.
    addBuilding(world, 'commercial', 6, 10);
    expect(keys(planned(world, Tool.ZONE_COMMERCIAL, { x: 5, y: 11 })!.shared)).not.toContain('5,10');
  });
});

describe('what stands already', () => {
  it('reaches what only it serves, and shares the rest', () => {
    const world = town();
    const plan = planned(world, Tool.POLICE_STATION, NEAR);
    place(world, Tool.POLICE_STATION, NEAR.x, NEAR.y);
    expect(reachAt(world, NEAR)).toEqual(plan);
    const second = planned(world, Tool.POLICE_STATION, FAR);
    place(world, Tool.POLICE_STATION, FAR.x, FAR.y);
    expect(reachAt(world, FAR)).toEqual(second);
    expect(reachAt(world, NEAR)!.shared).toEqual(second!.shared);
  });

  it('a shop shares the homes that have another one as near, also in its own column', () => {
    const world = homes();
    addBuilding(world, 'commercial', 5, 13);
    expect(reachAt(world, { x: 5, y: 14 })!.buildings.size).toBe(3);
    addBuilding(world, 'commercial', 5, 8);
    expect(reachAt(world, { x: 5, y: 14 })).toMatchObject({ gains: [], buildings: new Set() });
    expect(reachAt(world, { x: 5, y: 14 })!.shared).toHaveLength(6);
  });

  it('shops and industry reach homes; homes and open ground reach nothing', () => {
    const world = town();
    for (const { type, anchor } of buildings(world)) {
      const reach = reachAt(world, anchor);
      if (type === 'residential') expect(reach).toBeNull();
      else expect(reach).toMatchObject({ harms: type === 'industrial' });
    }
    expect(reachAt(world, { x: 25, y: 25 })).toBeNull();
    for (const tool of [Tool.ROAD, Tool.ZONE_RESIDENTIAL, Tool.BULLDOZE, Tool.TERRAIN_UP]) expect(planned(world, tool, FAR)).toBeNull();
  });
});
