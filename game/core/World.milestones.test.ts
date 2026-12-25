import { describe, it, expect, vi } from 'vitest';
import { World, ZONE_GROWTH_INTERVAL } from './World';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';
import { earnLandmarks } from '../engine/happinessTestTown';
import { Tool } from '../tools/Tool';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from './ServiceCoverageMap';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';

const VILLAGE = 1;
const TOWN = 2;
const CITY = 3;
const METROPOLIS = 4;
const MEGACITY = 5;

const SERVICES = [Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL];

function growthPass(world: World): void {
  for (let i = 0; i < ZONE_GROWTH_INTERVAL; i++) world.tick();
}

function place(world: World, tool: Tool, x: number, y: number): void {
  expect(executeClick(tool, { x, y }, world).changedTiles.length).toBeGreaterThan(0);
}

/**
 * 7x7 blocks of homes on a flat map, zoned first and powered last: the fastest rush to a big population. One home tile
 * in three fills at once, the others then wait for work.
 */
function rushedHomes(): World {
  const world = new World(40, 40, { regenerate: false });
  world.setMoney(1_000_000);
  for (let i = 0; i <= 7; i++) {
    executeDrag(Tool.ROAD, { x: 0, y: 5 * i }, { x: 35, y: 5 * i }, world);
    executeDrag(Tool.ROAD, { x: 5 * i, y: 0 }, { x: 5 * i, y: 35 }, world);
  }
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 0 }, { x: 35, y: 35 }, world);
  growthPass(world);
  expect(world.getPopulation()).toBe(0);
  place(world, Tool.POWER_PLANT, 36, 0);
  growthPass(world);
  expect(world.getPopulation()).toBeGreaterThanOrEqual(800);
  return world;
}

describe('World milestone', () => {
  it('rises on a growth pass, not between them', () => {
    const world = new World(8, 8, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 2 }, { x: 7, y: 2 }, world);
    place(world, Tool.POWER_PLANT, 0, 0);
    // One 4x4 home already holds a Village's population, so only the timing is under test.
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 3 }, { x: 5, y: 6 }, world);
    const footprint = [2, 3, 4, 5].flatMap((x) => [3, 4, 5, 6].map((y) => ({ x, y })));
    world.getMap().getBuildings().addBuilding({
      type: 'residential', footprint, anchor: { x: 2, y: 3 }, level: 1, density: 0, age: 0,
      abandoned: false, frontage: 'N', structureRect: { x: 2, y: 3, w: 4, h: 4 },
    });
    expect(world.getPopulation()).toBeGreaterThanOrEqual(60);

    for (let i = 1; i < ZONE_GROWTH_INTERVAL; i++) world.tick();
    expect(world.getMilestone()).toBe(0);
    world.tick();
    expect(world.getMilestone()).toBe(VILLAGE);
  });

  it('a rushed homes-only city needs every unlocked building, tier by tier', () => {
    const world = rushedHomes();
    expect(world.getMilestone()).toBe(VILLAGE);

    SERVICES.forEach((tool, i) => {
      growthPass(world);
      expect(world.getMilestone()).toBe(VILLAGE);
      place(world, tool, 36, 4 + 4 * i);
    });
    growthPass(world);
    expect(world.getMilestone()).toBe(TOWN);

    growthPass(world);
    expect(world.getMilestone()).toBe(TOWN);
    place(world, Tool.PARK, 39, 0);
    growthPass(world);
    expect(world.getMilestone()).toBe(CITY);
  });

  it('stays after the population falls and after a required building is demolished', () => {
    const world = rushedHomes();
    executeClick(Tool.BULLDOZE, { x: 36, y: 0 }, world);
    executeDrag(Tool.BULLDOZE, { x: 0, y: 0 }, { x: 35, y: 35 }, world);
    growthPass(world);
    expect(world.getPopulation()).toBe(0);
    expect(world.getMilestone()).toBe(VILLAGE);
  });

  it('is raised while upkeep goes unpaid: the funding freeze stops growth, not the milestone', () => {
    const world = rushedHomes();
    SERVICES.forEach((tool, i) => place(world, tool, 36, 4 + 4 * i));
    world.setServiceFundingPerMille(0);
    growthPass(world);
    expect(world.getServiceFundingPerMille()).toBe(0);
    expect(world.getMilestone()).toBe(TOWN);
  });

  it.each([true, false])('reset({ regenerate: %s }) returns to Settlement', (regenerate) => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(CITY);
    world.reset({ regenerate });
    expect(world.getMilestone()).toBe(0);
  });

  it('setMilestone accepts a tier index and rejects anything else without changing it', () => {
    const world = new World(8, 8, { regenerate: false });
    expect(world.setMilestone(TOWN)).toBe(true);
    for (const bad of [-1, 6, 1.5, NaN]) expect(world.setMilestone(bad)).toBe(false);
    expect(world.getMilestone()).toBe(TOWN);
  });
});

describe('Metropolis and Megacity', () => {
  /** A City with all four services at the left end of a long road, and as many central stations as asked. */
  function longRoad(stations: number): World {
    const world = new World(40, 24, { regenerate: false });
    world.setMilestone(CITY);
    world.setMoney(10_000_000);
    executeDrag(Tool.ROAD, { x: 2, y: 2 }, { x: 39, y: 2 }, world);
    // Both sides of the first road tiles; each touches the road at x 2 or 3.
    for (const [tool, x, y] of [[Tool.POLICE_STATION, 0, 2], [Tool.FIRE_STATION, 1, 0], [Tool.HOSPITAL, 3, 0], [Tool.SCHOOL, 2, 3]] as const) place(world, tool, x, y);
    for (let i = 0; i < stations; i++) place(world, Tool.CENTRAL_STATION, 2 * i, 20);
    return world;
  }
  const covers = (world: World, x: number) =>
    [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()].map((map) => map.getCoverage(x, 2));

  it('the rise to Metropolis lengthens the reach of all four services, also after a load', () => {
    const world = longRoad(0);
    vi.spyOn(world, 'getPopulation').mockReturnValue(2500);
    growthPass(world);
    expect(world.getMilestone()).toBe(CITY);
    place(world, Tool.CENTRAL_STATION, 0, 20);
    // Well before the periodic recompute, which would hide a missing dirty mark.
    growthPass(world);
    expect(world.getMilestone()).toBe(METROPOLIS);
    world.tick();
    for (const cover of covers(world, 28)) expect(cover).toBeGreaterThanOrEqual(SERVICE_COVERAGE_THRESHOLD_RAW);
    for (const cover of covers(world, 32)) expect(cover).toBeGreaterThan(0);

    const loaded = new World(40, 24, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(covers(loaded, 32)).toEqual(covers(world, 32));
  });

  it('a City covers nothing 30 road tiles away', () => {
    const world = longRoad(0);
    growthPass(world);
    expect(covers(world, 32)).toEqual([0, 0, 0, 0]);
  });

  it.each([[0.749, 5, 1, METROPOLIS], [0.75, 4, 1, METROPOLIS], [0.75, 6, 0, METROPOLIS], [0.75, 5, 1, MEGACITY]])('happiness %f, %i stations and %i landmarks give tier %i, which stays without them', (happiness, stations, landmarks, tier) => {
    const world = longRoad(stations);
    world.setMilestone(METROPOLIS);
    earnLandmarks(world, 20, 8);
    if (landmarks > 0) place(world, Tool.SKY_TOWER, 30, 15);
    vi.spyOn(world, 'getPopulation').mockReturnValue(8000);
    world['recomputeHappiness'] = () => {
      world['happiness'] = happiness;
    };
    growthPass(world);
    expect(world.getMilestone()).toBe(tier);
    executeDrag(Tool.BULLDOZE, { x: 0, y: 15 }, { x: 39, y: 21 }, world);
    expect(world.getStructureMap().getAllStructures().filter(({ type }) => type === 'central_station' || type === 'sky_tower')).toEqual([]);
    growthPass(world);
    expect(world.getMilestone()).toBe(tier);
    // As in a save from before landmarks.
    const loaded = new World(40, 24, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(loaded.getMilestone()).toBe(tier);
  });
});
