/**
 * Happiness cannot cause a death spiral, part 2: a whole game, a town in debt, and recoveries.
 * Each plays the same script at the lowest possible happiness, at the real score, and at neutral.
 */

import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag } from './CommandDispatcher';
import {
  BLOCKS, CITY, derelicts, flatWorld, type Forced, lowest, neutral, pin, place, run, servicedTown, STATIONS, streets, zoneBlock,
} from './happinessTestTown';

/** A fixed player from an empty map, through the real locks and prices. Returns the tick each tier was reached. */
function playToCity(): number[] {
  const world = flatWorld();
  const reached: number[] = [0];
  const stations = [...STATIONS];
  let blocks = 4;
  let park = false;
  streets(world);
  for (let i = 0; i < blocks; i++) zoneBlock(world, i);
  while (world.getMilestone() < CITY && world.getTick() < 2000) {
    world.tick();
    reached[world.getMilestone()] ??= world.getTick();
    if (world.getMilestone() >= 1 && stations.length > 0 && world.getMoney() >= 800) {
      const [tool, x, y] = stations.shift()!;
      place(world, tool, x, y);
    }
    if (world.getTick() % 24 === 0 && blocks < BLOCKS.length) zoneBlock(world, blocks++);
    if (world.getMilestone() === 2 && !park) {
      park = true;
      executeClick(Tool.BULLDOZE, { x: 3, y: 3 }, world);
      world.tick();
      place(world, Tool.PARK, 3, 3);
    }
  }
  return reached;
}

describe('happiness cannot cause a death spiral', () => {
  it('a player whose city is as unhappy as possible for the whole game still reaches City, every tier at most 35% later', () => {
    pin.happiness = neutral;
    const usual = playToCity();
    pin.happiness = lowest;
    const unhappy = playToCity();
    pin.happiness = null;
    const real = playToCity();

    expect(usual).toHaveLength(CITY + 1);
    expect(unhappy).toHaveLength(CITY + 1);
    expect(real).toHaveLength(CITY + 1);
    for (let tier = 1; tier <= CITY; tier++) expect(unhappy[tier]).toBeLessThanOrEqual(usual[tier] * 1.35);
    expect(real[CITY]).toBeLessThanOrEqual(unhappy[CITY]);
  });

  it('a town that outgrows its upkeep before the money runs out does so at any happiness', () => {
    // $1,170 is just enough at neutral happiness. A slower town would run out first, and unpaid upkeep freezes growth for good.
    const populationAfter = (forced: Forced) => {
      pin.happiness = forced;
      const world = new World(30, 30, { regenerate: false });
      world.setMilestone(CITY);
      world.setMoney(200_000);
      executeDrag(Tool.ROAD, { x: 4, y: 5 }, { x: 28, y: 5 }, world);
      place(world, Tool.POWER_PLANT, 4, 3);
      place(world, Tool.WATER_TOWER, 6, 4);
      place(world, Tool.POLICE_STATION, 8, 3);
      place(world, Tool.FIRE_STATION, 10, 3);
      place(world, Tool.HOSPITAL, 8, 6);
      place(world, Tool.SCHOOL, 10, 6);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 13, y: 3 }, { x: 19, y: 4 }, world);
      executeDrag(Tool.ZONE_COMMERCIAL, { x: 13, y: 6 }, { x: 15, y: 7 }, world);
      executeDrag(Tool.ZONE_INDUSTRIAL, { x: 16, y: 6 }, { x: 18, y: 7 }, world);
      for (let x = 2; x <= 14; x += 2) place(world, Tool.POLICE_STATION, x, 25);
      world.setMoney(1170);
      run(world, 900);
      expect(world.getServiceFundingPerMille()).toBe(1000);
      return world.getPopulation();
    };
    const usual = populationAfter(neutral);
    expect(usual).toBeGreaterThan(200);
    expect(populationAfter(lowest)).toBeGreaterThanOrEqual(usual * 0.95);
    expect(populationAfter(null)).toBeGreaterThanOrEqual(usual * 0.95);
  });

  it.each([
    ['homes stand 400 ticks before the first job', 1200, (w: World) => {
      servicedTown(w, 0);
      for (const i of [0, 2, 4]) zoneBlock(w, i);
      run(w, 400);
      for (const i of [1, 3, 6, 7]) zoneBlock(w, i);
    }],
    ['a broke town that cannot pay for twenty extra stations until it removes them', 1200, (w: World) => {
      servicedTown(w, 2);
      run(w, 16);
      for (let x = 1; x < 25; x += 2) place(w, Tool.POLICE_STATION, x, 23);
      for (const y of [1, 3, 5, 7, 13, 15, 17, 19]) place(w, Tool.POLICE_STATION, 23, y);
      w.setMoney(0);
      run(w, 600);
      expect(w.getServiceFundingPerMille()).toBeLessThan(1000);
      executeDrag(Tool.BULLDOZE, { x: 1, y: 23 }, { x: 24, y: 24 }, w);
      executeDrag(Tool.BULLDOZE, { x: 23, y: 1 }, { x: 24, y: 8 }, w);
      executeDrag(Tool.BULLDOZE, { x: 23, y: 13 }, { x: 24, y: 20 }, w);
    }],
    ['police missing for 240 ticks', 800, (w: World) => {
      servicedTown(w, 8);
      run(w, 600);
      executeClick(Tool.BULLDOZE, { x: 7, y: 7 }, w);
      run(w, 240);
      expect(derelicts(w)).toBeGreaterThan(0);
      place(w, Tool.POLICE_STATION, 7, 7);
    }],
  ] as const)('recovers: %s', (_name, ticks, script) => {
    const populationAfter = (forced: Forced) => {
      pin.happiness = forced;
      const world = flatWorld();
      script(world);
      run(world, ticks);
      return world.getPopulation();
    };
    const usual = populationAfter(neutral);
    expect(usual).toBeGreaterThan(300);
    expect(populationAfter(lowest)).toBeGreaterThanOrEqual(usual * 0.95);
    expect(populationAfter(null)).toBeGreaterThanOrEqual(usual * 0.95);
  });
});
