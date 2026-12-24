/** The player's choice of the tax: who has it, when it starts, and what it does to money and happiness. */

import { describe, expect, it } from 'vitest';
import { CITY } from '../core/milestones';
import { TAX } from '../core/taxes';
import type { TaxRate } from '../core/taxes';
import { DAYS_PER_MONTH } from '../core/World';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { BLOCKS, buildings, flatWorld, place, run, servicedTown } from './happinessTestTown';
import { inspectTile } from './inspectTile';

const RATES = Object.keys(TAX) as TaxRate[];

/** A grown city on the last tick of a month. */
function city(): World {
  const world = flatWorld();
  servicedTown(world, BLOCKS.length);
  run(world, 9 * DAYS_PER_MONTH);
  expect(world.monthlyTaxIncome()).toBeGreaterThan(world.monthlyUpkeep());
  return world;
}

const rates = (world: World) => [world.getTaxRate(), world.getNextTaxRate()];

describe('choosing the tax', () => {
  it('is refused below City, and starts at Normal', () => {
    const world = flatWorld();
    for (let milestone = 0; milestone < CITY; milestone++) {
      world.setMilestone(milestone);
      expect(world.chooseTaxRate('high')).toBe(false);
    }
    expect(rates(world)).toEqual(['normal', 'normal']);
    world.setMilestone(CITY);
    expect(world.chooseTaxRate('high')).toBe(true);
    expect(rates(world)).toEqual(['normal', 'high']);
  });

  it('leaves the growth of the running month alone', () => {
    const [normal, low, high] = [city(), city(), city()];
    expect(low.chooseTaxRate('low')).toBe(true);
    expect(high.chooseTaxRate('high')).toBe(true);
    const cities = [normal, low, high];
    // The three passes of this month include one on which Low would add 2 to every age, and two on which High would add 0.
    for (const world of cities) run(world, DAYS_PER_MONTH - 1);
    expect(buildings(low)).toEqual(buildings(normal));
    expect(buildings(high)).toEqual(buildings(normal));
    for (const world of cities) run(world, DAYS_PER_MONTH);
    expect(buildings(low)).not.toEqual(buildings(normal));
    expect(buildings(high)).not.toEqual(buildings(normal));
  });

  it('on the last day of a month leaves the tax and the happiness of that month alone', () => {
    const world = city();
    run(world, DAYS_PER_MONTH - 1);
    const [happiness, income, money, due] = [world.getHappiness(), world.monthlyTaxIncome(), world.getMoney(), world.monthlyUpkeep()];
    expect(world.chooseTaxRate('high')).toBe(true);
    expect(world.getHappiness()).toBe(happiness);
    expect(world.monthlyTaxIncome()).toBe(income);
    run(world, 1);
    expect(world.getMoney()).toBe(money + income - due);
    expect(rates(world)).toEqual(['high', 'high']);
    expect(world.monthlyTaxIncome()).toBe(world.getPopulation() * 36);
  });

  it('can be taken back before the month ends, also without money', () => {
    const world = city();
    world.setMoney(0);
    world.chooseTaxRate('low');
    world.chooseTaxRate('normal');
    run(world, DAYS_PER_MONTH);
    expect(rates(world)).toEqual(['normal', 'normal']);
  });

  it('ends with a new city', () => {
    const world = city();
    world.setTaxRates('high', 'low');
    world.reset({ regenerate: false });
    expect(rates(world)).toEqual(['normal', 'normal']);
  });
});

describe('what a rate does', () => {
  it('sets the tax of every person, and Normal is 30', () => {
    const world = city();
    expect(world.monthlyTaxIncome()).toBe(world.getPopulation() * 30);
    expect(RATES.map((rate) => (world.setTaxRates(rate, rate), world.monthlyTaxIncome() / world.getPopulation()))).toEqual([24, 30, 36]);
  });

  it('adds its happiness at once, whatever is chosen for next month', () => {
    const world = city();
    const at = (now: TaxRate, next: TaxRate) => (world.setTaxRates(now, next), world.getHappiness());
    const normal = at('normal', 'high');
    // Far enough from both ends that nothing is cut off.
    expect(normal).toBeGreaterThan(0.2);
    expect(normal).toBeLessThan(0.9);
    expect(at('low', 'normal') - normal).toBeCloseTo(0.1, 8);
    expect(at('high', 'low') - normal).toBeCloseTo(-0.15, 8);
  });

  it('shows in tile info: the tax of all buildings adds up to the income of the city, with and without power', () => {
    const world = city();
    for (const cut of [false, true]) {
      // One road keeps its power, the rest of the city loses it.
      if (cut) for (const y of [10, 11, 13]) place(world, Tool.BULLDOZE, 21, y);
      const dark = buildings(world).filter(({ anchor }) => !inspectTile(world, anchor)!.powered).length;
      expect(dark > 0).toBe(cut);
      for (const rate of RATES) {
        // Another rate is chosen for next month, which must not show yet.
        world.setTaxRates(rate, rate === 'low' ? 'high' : 'low');
        expect(buildings(world).reduce((sum, { anchor }) => sum + inspectTile(world, anchor)!.building!.tax, 0)).toBe(world.monthlyTaxIncome());
      }
    }
  });
});
