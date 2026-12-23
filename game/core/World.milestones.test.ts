import { describe, it, expect } from 'vitest';
import { World, ZONE_GROWTH_INTERVAL } from './World';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';
import { Tool } from '../tools/Tool';

const VILLAGE = 1;
const TOWN = 2;
const CITY = 3;

const SERVICES = [Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL];

function growthPass(world: World): void {
  for (let i = 0; i < ZONE_GROWTH_INTERVAL; i++) world.tick();
}

function place(world: World, tool: Tool, x: number, y: number): void {
  expect(executeClick(tool, { x, y }, world).changedTiles.length).toBeGreaterThan(0);
}

/** 5x5 blocks of homes on a flat map, zoned first and powered last: the fastest rush to a big population. */
function rushedHomes(): World {
  const world = new World(40, 40, { regenerate: false });
  world.setMoney(1_000_000);
  for (let i = 0; i <= 5; i++) {
    executeDrag(Tool.ROAD, { x: 0, y: 5 * i }, { x: 25, y: 5 * i }, world);
    executeDrag(Tool.ROAD, { x: 5 * i, y: 0 }, { x: 5 * i, y: 25 }, world);
  }
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 0 }, { x: 25, y: 25 }, world);
  growthPass(world);
  expect(world.getPopulation()).toBe(0);
  place(world, Tool.POWER_PLANT, 26, 0);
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
      place(world, tool, 26, 4 + 4 * i);
    });
    growthPass(world);
    expect(world.getMilestone()).toBe(TOWN);

    growthPass(world);
    expect(world.getMilestone()).toBe(TOWN);
    place(world, Tool.PARK, 30, 0);
    growthPass(world);
    expect(world.getMilestone()).toBe(CITY);
  });

  it('stays after the population falls and after a required building is demolished', () => {
    const world = rushedHomes();
    executeClick(Tool.BULLDOZE, { x: 26, y: 0 }, world);
    executeDrag(Tool.BULLDOZE, { x: 0, y: 0 }, { x: 25, y: 25 }, world);
    growthPass(world);
    expect(world.getPopulation()).toBe(0);
    expect(world.getMilestone()).toBe(VILLAGE);
  });

  it('is raised while upkeep goes unpaid: the funding freeze stops growth, not the milestone', () => {
    const world = rushedHomes();
    SERVICES.forEach((tool, i) => place(world, tool, 26, 4 + 4 * i));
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
    for (const bad of [-1, 4, 1.5, NaN]) expect(world.setMilestone(bad)).toBe(false);
    expect(world.getMilestone()).toBe(TOWN);
  });
});
