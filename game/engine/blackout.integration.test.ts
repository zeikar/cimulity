/**
 * What a blackout costs, the help at the end of its months and of the unpaid ones of a small town, and that every city can come back.
 */

import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../core/Building';
import { BLACKOUT_HAPPINESS, blackout } from '../core/blackout';
import { FUNDING_FULL_PER_MILLE, fundingPerMille } from '../core/serviceFunding';
import type { TaxRate } from '../core/taxes';
import { TileType, createTile } from '../core/Tile';
import { DAYS_PER_MONTH, HAPPINESS_W_BUDGET, HAPPINESS_W_JOBS, HELPED_BELOW, POWER_PLANT_COST, budgetHealthScore } from '../core/World';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag } from './CommandDispatcher';
import { BLOCKS, flatWorld, place, run, servicedTown } from './happinessTestTown';

let nextId = 1;
/** `count` level 1 buildings in a row, for five people each, south of the road above them. */
function build(world: World, left: number, y: number, { type = 'commercial', count = 1, abandoned = false }: { type?: BuildingType; count?: number; abandoned?: boolean } = {}): void {
  for (let x = left; x < left + count; x++) {
    const at = { x, y };
    expect(world.getMap().getBuildings().addExistingBuilding({ id: nextId++, type, footprint: [at], anchor: at, level: 1, density: 0, age: 0, abandoned, frontage: 'N', structureRect: { ...at, w: 1, h: 1 } })).toBe(true);
  }
  world.markLaborDirty();
}

/** Shops with 10 people beside the plant, and with 30 on a second road that `join` connects. */
function shops({ join }: { join: boolean }): World {
  const world = flatWorld();
  executeDrag(Tool.ROAD, { x: 2, y: 5 }, { x: 9, y: 5 }, world);
  executeDrag(Tool.ROAD, { x: 11, y: 5 }, { x: 18, y: 5 }, world);
  if (join) place(world, Tool.ROAD, 10, 5);
  place(world, Tool.POWER_PLANT, 2, 3);
  build(world, 4, 6, { count: 2 });
  build(world, 12, 6, { count: 6 });
  return world;
}

describe('happiness in a blackout', () => {
  /** Without homes only the budget moves the rest of the score. */
  const expected = (world: World, darkShare: number) =>
    HAPPINESS_W_JOBS + HAPPINESS_W_BUDGET * budgetHealthScore(world.getMoney(), world.monthlyTaxIncome(), world.monthlyUpkeep()) - BLACKOUT_HAPPINESS * darkShare;

  it('falls with the share of the people in the dark, and on the next read after a cut', () => {
    const world = shops({ join: true });
    expect(world.monthlyTaxIncome()).toBe(40 * 30);
    const lit = world.getHappiness();
    expect(lit).toBeCloseTo(expected(world, 0), 8);

    place(world, Tool.BULLDOZE, 10, 5);
    expect(world.monthlyTaxIncome()).toBe(10 * 30 + 30 * 15);
    const some = world.getHappiness();
    expect(some).toBeCloseTo(expected(world, 0.75), 8);

    place(world, Tool.BULLDOZE, 2, 3);
    expect(world.monthlyTaxIncome()).toBe(40 * 15);
    expect(world.getHappiness()).toBeCloseTo(expected(world, 1), 8);
    expect(world.getHappiness()).toBeLessThan(some);
    expect(some).toBeLessThan(lit);
  });

  it('does not change with a zone or an abandoned building in the dark', () => {
    const world = shops({ join: false });
    const before = world.getHappiness();
    world.getMap().setTile(11, 6, createTile(11, 6, TileType.ZONE_RESIDENTIAL));
    build(world, 18, 6, { abandoned: true });
    // Marks the score as stale, so that it is computed again.
    world.setMoney(world.getMoney());
    expect(world.getHappiness()).toBe(before);
    expect(world.getHappiness()).toBeCloseTo(expected(world, 0.75), 8);
  });

  it('is never below 0', () => {
    const world = flatWorld();
    // No road and no job, so only the budget adds something, and less than the dark takes.
    build(world, 5, 6, { type: 'residential', count: 4 });
    world.setMoney(0);
    expect(HAPPINESS_W_BUDGET * budgetHealthScore(0, world.monthlyTaxIncome(), world.monthlyUpkeep())).toBeLessThan(BLACKOUT_HAPPINESS);
    expect(world.getHappiness()).toBe(0);
  });

  it('is a number in a city that has nothing but empty homes in the dark', () => {
    const world = flatWorld();
    place(world, Tool.ROAD, 5, 5);
    build(world, 5, 6, { type: 'residential', abandoned: true });
    expect(world.getPopulation()).toBe(0);
    expect(world.getHappiness()).toBeCloseTo(expected(world, 0), 8);
  });
});

describe('the help at the end of a month', () => {
  /** Settles one month, from `savings` after a paid month if they are given, else from what the last month left. */
  const settle = (world: World, savings?: number) => {
    if (savings !== undefined) {
      world.setMoney(savings);
      world.setServiceFundingPerMille(FUNDING_FULL_PER_MILLE);
    }
    // Not on a growth pass, which could change the buildings.
    expect(world.setElapsedDays(DAYS_PER_MONTH - 1)).toBe(true);
    world.tick();
    return { money: world.getMoney(), funding: world.getServiceFundingPerMille() };
  };

  /** One shop, by default in the dark; its 75 a month do not cover the plant. */
  const shop = (options: Parameters<typeof build>[3] = {}, x = 12): World => {
    const world = flatWorld();
    executeDrag(Tool.ROAD, { x: 2, y: 5 }, { x: 6, y: 5 }, world);
    executeDrag(Tool.ROAD, { x: 11, y: 5 }, { x: 18, y: 5 }, world);
    place(world, Tool.POWER_PLANT, 2, 3);
    build(world, x, 6, options);
    return world;
  };

  it('comes to a town with power only below 60 people, for a month that went unpaid, and does not count as upkeep paid', () => {
    const world = shop({ count: 3 }, 3);
    place(world, Tool.POWER_PLANT, 11, 3);
    place(world, Tool.POWER_PLANT, 13, 3);
    executeDrag(Tool.ROAD, { x: 7, y: 5 }, { x: 10, y: 5 }, world);
    expect(blackout(world)).toBeNull();
    const [tax, due] = [world.monthlyTaxIncome(), world.monthlyUpkeep()];
    expect(tax).toBeLessThan(due);
    expect(settle(world, 0)).toEqual({ money: POWER_PLANT_COST, funding: fundingPerMille(tax, due) });
    // The next month is paid from the help, brings none, and still counts as unpaid.
    expect(settle(world)).toEqual({ money: POWER_PLANT_COST + tax - due, funding: fundingPerMille(tax, due) });
    expect(settle(world, due - tax)).toEqual({ money: 0, funding: FUNDING_FULL_PER_MILLE });
    expect(settle(world, due - tax - 1).money).toBe(POWER_PLANT_COST);

    for (let x = 6; world.getPopulation() < HELPED_BELOW; x++) build(world, x, 6);
    world.setMoney(20_000);
    for (let x = 0; x < 20; x += 2) place(world, Tool.POWER_PLANT, x, 10);
    expect(world.getPopulation()).toBe(HELPED_BELOW);
    expect(blackout(world)).toBeNull();
    expect(world.monthlyTaxIncome()).toBeLessThan(world.monthlyUpkeep());
    expect(settle(world, 0).money).toBe(0);
  });

  it('never comes to an empty map: without a building a new city is the way out', () => {
    const world = flatWorld();
    executeDrag(Tool.ROAD, { x: 2, y: 5 }, { x: 6, y: 5 }, world);
    expect(settle(world, 0).money).toBe(0);
  });

  it('fills the treasury up to the price of a plant, and not beyond', () => {
    const world = shop();
    const net = world.monthlyTaxIncome() - world.monthlyUpkeep();
    expect(net).toBeLessThan(0);
    expect(settle(world, POWER_PLANT_COST - 1 - net).money).toBe(POWER_PLANT_COST);
    expect(settle(world, POWER_PLANT_COST - net)).toEqual({ money: POWER_PLANT_COST, funding: FUNDING_FULL_PER_MILLE });
    expect(settle(world, POWER_PLANT_COST + 1 - net).money).toBe(POWER_PLANT_COST + 1);
    expect(settle(world, 0).money).toBe(POWER_PLANT_COST);
  });

  it('comes to a city whose buildings all stand empty', () => {
    expect(settle(shop({ type: 'residential', abandoned: true }), 0)).toEqual({ money: POWER_PLANT_COST, funding: 0 });
  });

  it('does not count as upkeep paid, also when the help of the month before paid it', () => {
    const world = shop();
    const ownTax = fundingPerMille(world.monthlyTaxIncome(), world.monthlyUpkeep());
    expect(ownTax).toBeLessThan(FUNDING_FULL_PER_MILLE);
    expect(settle(world, 0)).toEqual({ money: POWER_PLANT_COST, funding: ownTax });
    expect(settle(world)).toEqual({ money: POWER_PLANT_COST, funding: ownTax });
  });

  it('does not count as upkeep paid in the month after the power is back either, until the tax covers it', () => {
    const world = shop();
    expect(settle(world, 0).money).toBe(POWER_PLANT_COST);
    executeDrag(Tool.ROAD, { x: 7, y: 5 }, { x: 10, y: 5 }, world);
    expect(blackout(world)).toBeNull();
    const [tax, due] = [world.monthlyTaxIncome(), world.monthlyUpkeep()];
    expect(tax).toBeLessThan(due);
    expect(settle(world).funding).toBe(fundingPerMille(tax, due));
    expect(world.getMoney()).toBeGreaterThan(0);
    build(world, 13, 6, { count: 5 });
    expect(settle(world).funding).toBe(FUNDING_FULL_PER_MILLE);
  });

  it('leaves the upkeep fully paid where the tax covers it', () => {
    const world = shop({ count: 6 });
    expect(world.monthlyTaxIncome()).toBeGreaterThan(world.monthlyUpkeep());
    expect(settle(world, 0)).toEqual({ money: POWER_PLANT_COST, funding: FUNDING_FULL_PER_MILLE });
  });
});

describe.each<TaxRate>(['low', 'normal', 'high'])('a city without money always comes back from a blackout, at the %s tax', (rate) => {
  /** A finished town at 0 money; `demolish` takes its plant, and maybe more. */
  const broken = (demolish: (world: World) => void) => {
    const world = flatWorld();
    servicedTown(world, BLOCKS.length);
    run(world, 400);
    world.setTaxRates(rate, rate);
    const people = world.getPopulation();
    expect(people).toBeGreaterThan(500);
    demolish(world);
    world.setMoney(0);
    return { world, people, since: world.getTick() };
  };
  const expectNextMonthPaid = (world: World) => {
    run(world, DAYS_PER_MONTH - world.getElapsedDays() % DAYS_PER_MONTH);
    run(world, DAYS_PER_MONTH);
    expect(world.getServiceFundingPerMille()).toBe(FUNDING_FULL_PER_MILLE);
  };

  it('without its plant: within a month, with everyone', () => {
    const { world, people, since } = broken((w) => place(w, Tool.BULLDOZE, 22, 10));
    while (world.getMoney() < POWER_PLANT_COST) run(world, 1);
    expect(world.getTick() - since).toBeLessThanOrEqual(DAYS_PER_MONTH);
    place(world, Tool.POWER_PLANT, 22, 10);
    expect(blackout(world)).toBeNull();
    expect(world.getPopulation()).toBe(people);
    expectNextMonthPaid(world);
  });

  it('without its plant and every road: within 389 days, and everyone is back when the land has recovered', () => {
    const roads: { x: number; y: number }[] = [];
    const { world, people, since } = broken((w) => {
      for (const { x, y, type } of w.getMap().iterateTiles()) if (type === TileType.ROAD) roads.push({ x, y });
      for (const { x, y } of roads) place(w, Tool.BULLDOZE, x, y);
      place(w, Tool.BULLDOZE, 22, 10);
    });
    let left = roads;
    let hasPlant = false;
    while (left.length > 0) {
      run(world, 1);
      if (!hasPlant) hasPlant = executeClick(Tool.POWER_PLANT, { x: 22, y: 10 }, world).changedTiles.length > 0;
      if (hasPlant) left = left.filter((at) => executeClick(Tool.ROAD, at, world).changedTiles.length === 0);
      expect(world.getTick() - since).toBeLessThanOrEqual(389);
    }
    expect(blackout(world)).toBeNull();
    expectNextMonthPaid(world);
    run(world, 240);
    expect(world.getPopulation()).toBeGreaterThanOrEqual(people);
  });
});
