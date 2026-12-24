/** Happiness moves migration: it changes how long homes wait, and nothing else. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { World } from '../core/World';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { Tool } from '../tools/Tool';
import { executeClick } from './CommandDispatcher';
import { BLOCKS, buildings, derelicts, flatWorld, pin, place, run, servicedTown, size, zoneBlock } from './happinessTestTown';

/** The score each growth pass used. The real migrationPace still answers. */
const seen = vi.hoisted((): number[] => []);
vi.mock('../core/migrationPace', async (importOriginal) => {
  const real = await importOriginal<typeof import('../core/migrationPace')>();
  return {
    ...real,
    migrationPace: (happiness: number, monthlyNet: number) => {
      seen.push(happiness);
      return real.migrationPace(happiness, monthlyNet);
    },
  };
});
afterEach(() => {
  seen.length = 0;
});

describe('happiness moves migration', () => {
  it('of two towns that differ only in treasury, the poorer and so unhappier one fills its homes later', () => {
    const tickHomesFilled = (poor: boolean) => {
      const world = flatWorld();
      servicedTown(world, 0);
      for (const i of [1, 3, 6, 7, 10, 12, 0, 2]) zoneBlock(world, i);
      let filledAt = Infinity;
      run(world, 300, (w) => {
        if (poor) w.setMoney(0);
        // Income alone covers upkeep, so the funding freeze plays no part in the difference.
        expect(w.getServiceFundingPerMille()).toBe(1000);
        const homes = buildings(w).filter((b) => b.type === 'residential').reduce((sum, b) => sum + size(b), 0);
        if (homes >= 48) filledAt = Math.min(filledAt, w.getTick());
      });
      return filledAt;
    };
    const rich = tickHomesFilled(false);
    const poor = tickHomesFilled(true);
    expect(poor).toBeLessThan(Infinity);
    expect(poor).toBeGreaterThan(rich);
  });

  it('changes the wait of homes only: workplaces take their first step on the same ticks at any happiness', () => {
    const firstSteps = (happiness: number, homes: boolean) => {
      pin.happiness = () => happiness;
      const world = flatWorld();
      servicedTown(world, BLOCKS.length);
      const sizes = new Map<number, number>();
      const steps = new Map<number, number>();
      run(world, 96, (w) => {
        for (const b of buildings(w)) {
          if ((b.type === 'residential') !== homes) continue;
          if (size(b) > (sizes.get(b.id) ?? size(b)) && !steps.has(b.id)) steps.set(b.id, w.getTick());
          sizes.set(b.id, size(b));
        }
      });
      return steps;
    };
    const workplaces = firstSteps(0, false);
    expect(workplaces.size).toBeGreaterThan(0);
    expect(firstSteps(1, false)).toEqual(workplaces);
    expect(firstSteps(0, true).size).toBe(0);
    expect(firstSteps(1, true).size).toBeGreaterThan(0);
  });

  it('losing a service that empties homes lowers happiness, and rebuilding it brings happiness back', () => {
    const world = flatWorld();
    servicedTown(world, 7);
    run(world, 600);
    const before = world.getHappiness();
    executeClick(Tool.BULLDOZE, { x: 7, y: 7 }, world);
    run(world, 16);
    expect(derelicts(world)).toBeGreaterThan(0);
    expect(world.getHappiness()).toBeLessThan(before - 0.1);
    place(world, Tool.POLICE_STATION, 7, 7);
    run(world, 16);
    expect(world.getHappiness()).toBeGreaterThan(before - 0.05);
  });

  it('gives the same city whether or not the HUD reads happiness between ticks', () => {
    const play = (hud: boolean) => {
      seen.length = 0;
      const world = flatWorld();
      servicedTown(world, 8);
      const read = hud ? (w: World) => void w.getHappiness() : undefined;
      run(world, 300, read);
      executeClick(Tool.BULLDOZE, { x: 7, y: 7 }, world);
      run(world, 100, read);
      place(world, Tool.POLICE_STATION, 7, 7);
      run(world, 300, read);
      return { save: serializeWorld(world), seen: [...seen] };
    };
    expect(play(true)).toEqual(play(false));
  });

  it('a reloaded city continues exactly like the unsaved one', () => {
    const world = flatWorld();
    servicedTown(world, BLOCKS.length);
    run(world, 300);
    const copy = flatWorld();
    expect(deserializeWorldInto(copy, serializeWorld(world))).toBe(true);
    run(world, 400);
    run(copy, 400);
    expect(serializeWorld(copy)).toBe(serializeWorld(world));
  });
});
