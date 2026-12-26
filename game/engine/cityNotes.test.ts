import { describe, expect, it } from 'vitest';
import { CityNotes } from './cityNotes';
import { executeClick, executeDrag } from './CommandDispatcher';
import { tickUpdate } from './GameSession';
import { World } from '../core/World';
import { Tool } from '../tools/Tool';

/** A street with a plant and homes, before the first of them stands. */
function village(): World {
  const world = new World(16, 16, { regenerate: false });
  executeDrag(Tool.ROAD, { x: 0, y: 3 }, { x: 12, y: 3 }, world);
  executeClick(Tool.POWER_PLANT, { x: 1, y: 1 }, world);
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 4 }, { x: 9, y: 5 }, world);
  return world;
}

/** Every sound of `ticks` days, by its day. */
function listen(world: World, notes: CityNotes, ticks: number): [number, string][] {
  const heard: [number, string][] = [];
  for (let i = 0; i < ticks; i++) {
    world.tick();
    const sound = notes.next(tickUpdate(world));
    if (sound !== null) heard.push([world.getTick(), sound]);
  }
  return heard;
}

describe('CityNotes', () => {
  it('plays for the first building of a city, and for no other', () => {
    const world = village();
    const heard = listen(world, new CityNotes(tickUpdate(world)), 40);
    expect(heard.map(([, sound]) => sound)).toEqual(['firstBuilding']);
    expect(heard[0][0]).toBeLessThanOrEqual(24);
    expect(tickUpdate(world).unserved.total).toBeGreaterThan(1);
  });

  it('is silent about the buildings of a city that is opened with some, or that had them once', () => {
    const world = village();
    for (let i = 0; i < 24; i++) world.tick();
    expect(listen(world, new CityNotes(tickUpdate(world)), 24)).toEqual([]);
    const later = village();
    later.setMilestone(1);
    expect(listen(later, new CityNotes(tickUpdate(later)), 40)).toEqual([]);
  });

  it('warns once when the power goes, also while paused, and again only after it was back', () => {
    const world = village();
    for (let i = 0; i < 24; i++) world.tick();
    const notes = new CityNotes(tickUpdate(world));
    executeClick(Tool.BULLDOZE, { x: 3, y: 3 }, world);
    expect(notes.next(tickUpdate(world))).toBe('warning');
    expect(notes.next(tickUpdate(world))).toBeNull();
    expect(listen(world, notes, 20)).toEqual([]);
    executeClick(Tool.ROAD, { x: 3, y: 3 }, world);
    expect(notes.next(tickUpdate(world))).toBeNull();
    executeClick(Tool.BULLDOZE, { x: 3, y: 3 }, world);
    expect(notes.next(tickUpdate(world))).toBe('warning');
  });

  it('says nothing on opening a city that is dark or unpaid already', () => {
    const world = village();
    for (let i = 0; i < 24; i++) world.tick();
    executeClick(Tool.BULLDOZE, { x: 3, y: 3 }, world);
    expect(new CityNotes(tickUpdate(world)).next(tickUpdate(world))).toBeNull();
    const poor = { ...tickUpdate(village()), serviceFundingPerMille: 400 };
    expect(new CityNotes(poor).next(poor)).toBeNull();
  });

  it('warns once of unpaid upkeep, not of a forecast, and not behind the notice of a blackout', () => {
    const paid = { ...tickUpdate(village()), milestone: 1, money: 0, monthlyIncome: 0, monthlyUpkeep: 500 };
    const unpaid = { ...paid, serviceFundingPerMille: 999 };
    const blackout = { dark: 1, total: 1, homesDark: true, lostTax: 1, cause: 'plant', at: null, to: null } as const;
    const notes = new CityNotes(paid);
    expect([paid, unpaid, unpaid, paid, unpaid].map((state) => notes.next(state))).toEqual([null, 'warning', null, null, 'warning']);
    const dark = new CityNotes(paid);
    expect([{ ...paid, blackout }, { ...unpaid, blackout }, unpaid].map((state) => dark.next(state))).toEqual(['warning', null, 'warning']);
    const power = { need: 401, supply: 400 };
    const short = new CityNotes(paid);
    expect([{ ...paid, power }, { ...paid, power }, { ...unpaid, power }].map((state) => short.next(state))).toEqual(['warning', null, 'warning']);
  });
});
