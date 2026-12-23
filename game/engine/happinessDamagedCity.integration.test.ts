/**
 * Happiness cannot cause a death spiral, part 1: randomly damaged cities left alone.
 */

import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import { Tool } from '../tools/Tool';
import { executeDrag } from './CommandDispatcher';
import { BLOCKS, derelicts, flatWorld, type Forced, lowest, neutral, pin, run, servicedTown } from './happinessTestTown';

const alternating = (): Forced => {
  let pass = 0;
  return () => pass++ % 2;
};

describe('happiness cannot cause a death spiral: damaged cities', () => {
  it.each([1, 2, 4])('randomly damaged city %i, left alone, never loses people and rests where neutral happiness would leave it', (seed) => {
    for (const forced of [lowest, alternating(), null]) {
      const random = createRng(seed);
      const int = (n: number) => Math.floor(random() * n);
      const tools = [Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL, Tool.BULLDOZE, Tool.BULLDOZE];
      pin.happiness = forced;
      const world = flatWorld();
      servicedTown(world, BLOCKS.length);
      run(world, 400);
      for (let edit = 0; edit < 12; edit++) {
        const x = int(22);
        const y = int(22);
        executeDrag(tools[int(tools.length)], { x, y }, { x: x + int(4), y: y + int(4) }, world);
        if (seed % 2 === 0) world.setMoney(0);
        run(world, int(40));
      }
      // The abandonment sweep answers the last edit once, on the next growth pass.
      run(world, 9);

      let population = world.getPopulation();
      const empty = derelicts(world);
      let losses = 0;
      let flips = 0;
      run(world, 800, (w) => {
        if (w.getPopulation() < population) losses++;
        population = w.getPopulation();
        if (w.getTick() % 8 === 0 && derelicts(w) !== empty) flips++;
      });
      expect({ losses, flips }).toEqual({ losses: 0, flips: 0 });
      expect(population).toBeGreaterThan(500);

      pin.happiness = neutral;
      run(world, 240);
      expect(world.getPopulation()).toBe(population);
    }
  });
});
