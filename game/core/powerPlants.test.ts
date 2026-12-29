import { describe, expect, it, vi } from 'vitest';
import { executeClick, executeDrag, planAction } from '../engine/CommandDispatcher';
import { Tool } from '../tools/Tool';
import { BLACKOUT_HAPPINESS } from './blackout';
import { buildingCapacity } from './buildingCapacity';
import { MILESTONES } from './milestones';
import { COAL_OUTPUT, canSparePlant, isNearlyShort, isShort, outputOf, PEOPLE_PER_MW, plantOutput, powerUse } from './powerPlants';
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

  it('adds up every kind, and a wind turbine makes more the higher it stands, as its plan says on a slope too', () => {
    const world = new World(24, 24, { regenerate: false });
    world.setMoney(1_000_000);
    world.setMilestone(MILESTONES.length - 1);
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 23, y: 5 }, world);
    const low = plantOutput('wind_turbine', world.getTerrain().getTileElevation(10, 4));
    executeClick(Tool.WIND_TURBINE, { x: 10, y: 4 }, world);
    expect(powerUse(world).supply).toBe(low);
    for (let i = 0; i < 3; i++) executeClick(Tool.TERRAIN_UP, { x: 16, y: 10 }, world);
    let onSlopes = 0;
    // The top first: a turbine levels its tile, and would take the hill from under the next one.
    for (const x of [16, 15, 17, 14, 18, 13, 19]) {
      const at = { x, y: 10 };
      const plan = planAction(Tool.WIND_TURBINE, at, at, world);
      if (plan.reason !== null) continue;
      if (plan.ground.length > 0) onSlopes++;
      executeClick(Tool.WIND_TURBINE, at, world);
      expect(outputOf(world, world.getStructureMap().getStructureAt(x, 10)!)).toBe(plan.output);
    }
    expect(onSlopes).toBeGreaterThan(0);
    const [top] = [...world.getStructureMap().iterStructures()].map((s) => outputOf(world, s)).sort((a, b) => b - a);
    expect(top).toBeGreaterThan(low);
    executeClick(Tool.SOLAR_FARM, { x: 0, y: 2 }, world);
    expect(powerUse(world).supply).toBe(low + 240);
  });

  it('is nearly short from nine tenths on, and short only when more is needed than made', () => {
    const at = (need: number) => [isNearlyShort({ need, supply: 400 }), isShort({ need, supply: 400 })];
    expect([360, 361, 400, 401].map(at)).toEqual([[false, false], [true, false], [true, false], [false, true]]);
    expect(isShort({ need: 0, supply: 0 }), 'an empty map').toBe(false);
  });
});

describe('a plant to spare', () => {
  it('is one without which the others beside a road make enough and still reach every building', () => {
    const world = town();
    pass(world, 4);
    expect(canSparePlant(world), 'the only one').toBe(false);
    executeClick(Tool.POWER_PLANT, { x: 20, y: 15 }, world);
    expect(canSparePlant(world), 'one without a road, which helps nobody').toBe(true);
    executeClick(Tool.BULLDOZE, { x: 20, y: 15 }, world);

    // A second street with homes and a plant of its own: neither plant reaches the other street.
    executeDrag(Tool.ROAD, { x: 0, y: 14 }, { x: 10, y: 14 }, world);
    executeClick(Tool.POWER_PLANT, { x: 0, y: 12 }, world);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 15 }, { x: 8, y: 15 }, world);
    pass(world, 4);
    expect(canSparePlant(world)).toBe(false);
    executeDrag(Tool.ROAD, { x: 23, y: 5 }, { x: 23, y: 14 }, world);
    executeDrag(Tool.ROAD, { x: 11, y: 14 }, { x: 23, y: 14 }, world);
    expect(canSparePlant(world), 'once the streets meet').toBe(true);
  });

  it('is none where the city would soon need another one again', () => {
    const world = town();
    outgrow(world);
    const seen = [];
    for (let x = 14; x < 22; x += 2) {
      executeClick(Tool.POWER_PLANT, { x, y: 3 }, world);
      const { need, supply } = powerUse(world), rest = { need, supply: supply - COAL_OUTPUT };
      expect(canSparePlant(world)).toBe(!isShort(rest) && !isNearlyShort(rest));
      seen.push(canSparePlant(world));
    }
    expect(seen).toContain(true);
    expect(seen).toContain(false);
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
