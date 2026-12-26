import { describe, expect, it, vi } from 'vitest';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';
import { Tool } from '../tools/Tool';
import { BLACKOUT_HAPPINESS } from './blackout';
import { buildingCapacity } from './buildingCapacity';
import { COAL_OUTPUT, isNearlyShort, isShort, PEOPLE_PER_MW, powerUse } from './powerPlants';
import { World, ZONE_GROWTH_INTERVAL } from './World';
import { footprintCells } from './zoneGrowth';

/** A road with a plant and zones beside it, so that homes and shops start. */
function town(): World {
  const world = new World(24, 24, { regenerate: false });
  world.setMoney(100_000);
  executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 23, y: 5 }, world);
  executeClick(Tool.POWER_PLANT, { x: 0, y: 3 }, world);
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 6 }, { x: 14, y: 7 }, world);
  executeDrag(Tool.ZONE_COMMERCIAL, { x: 3, y: 3 }, { x: 10, y: 4 }, world);
  return world;
}

function pass(world: World, n = 1): void {
  for (let i = 0; i < n * ZONE_GROWTH_INTERVAL; i++) world.tick();
}

/** Skyscrapers beside a second road, which need more than one plant makes. */
function outgrow(world: World): void {
  executeDrag(Tool.ROAD, { x: 23, y: 5 }, { x: 23, y: 12 }, world);
  executeDrag(Tool.ROAD, { x: 0, y: 12 }, { x: 23, y: 12 }, world);
  executeDrag(Tool.ZONE_COMMERCIAL, { x: 0, y: 13 }, { x: 23, y: 16 }, world);
  for (let x = 0; x < 24; x += 4) {
    const rect = { x, y: 13, w: 4, h: 4 };
    world.getMap().getBuildings().addBuilding({ type: 'commercial', level: 5, density: 2, age: 0, abandoned: false, frontage: 'N', footprint: footprintCells(rect), anchor: { x, y: 13 }, structureRect: rect });
  }
  expect(isShort(powerUse(world))).toBe(true);
}

describe('powerUse', () => {
  it('counts the people and jobs in buildings with power, and the plants that a road touches', () => {
    const world = town();
    pass(world, 4);
    const capacity = [...world.getMap().getBuildings().iterBuildings()].reduce((sum, building) => sum + buildingCapacity(building), 0);
    expect(capacity).toBeGreaterThan(0);
    expect(powerUse(world)).toEqual({ need: Math.ceil(capacity / PEOPLE_PER_MW), supply: COAL_OUTPUT });
    executeClick(Tool.POWER_PLANT, { x: 20, y: 15 }, world);
    expect(powerUse(world).supply, 'a plant without a road').toBe(COAL_OUTPUT);
    executeClick(Tool.POWER_PLANT, { x: 20, y: 3 }, world);
    expect(powerUse(world).supply).toBe(2 * COAL_OUTPUT);
    executeClick(Tool.BULLDOZE, { x: 0, y: 3 }, world);
    executeClick(Tool.BULLDOZE, { x: 20, y: 3 }, world);
    expect(powerUse(world), 'buildings in the dark need none').toEqual({ need: 0, supply: 0 });
  });

  it('is nearly short from nine tenths on, and short only when more is needed than made', () => {
    const at = (need: number) => [isNearlyShort({ need, supply: 400 }), isShort({ need, supply: 400 })];
    expect([360, 361, 400, 401].map(at)).toEqual([[false, false], [true, false], [true, false], [false, true]]);
    expect(isShort({ need: 0, supply: 0 }), 'an empty map').toBe(false);
  });
});

describe('a city short of power', () => {
  it('starts and grows nothing, loses happiness but nobody and no tax, and goes on once there is enough', () => {
    const world = town();
    pass(world);
    outgrow(world);
    vi.spyOn(world.getLandValue(), 'getValueBeforeLosses').mockReturnValue(1);
    vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 1, industrial: 1 });
    const state = () => [...world.getMap().getBuildings().iterBuildings()].map(({ id, level, density, structureRect }) => ({ id, level, density, structureRect }));
    const before = state();
    executeDrag(Tool.ZONE_INDUSTRIAL, { x: 14, y: 3 }, { x: 18, y: 4 }, world);
    const people = world.getPopulation(), income = world.monthlyTaxIncome();
    pass(world, 6);
    expect(state()).toEqual(before);
    expect(world.getPopulation()).toBe(people);
    expect(world.monthlyTaxIncome()).toBe(income);
    const { need, supply } = powerUse(world);
    expect(world.getHappinessParts()!.power).toBeCloseTo(-BLACKOUT_HAPPINESS * (1 - supply / need), 9);

    executeClick(Tool.POWER_PLANT, { x: 21, y: 3 }, world);
    expect(world.getHappinessParts()!.power).toBeCloseTo(0, 9);
    pass(world, 3);
    expect(state().length).toBeGreaterThan(before.length);
  });
});
