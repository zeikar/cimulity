/** What the subway does to a whole city, beside the trains and the buses. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { canCarryStop } from '../core/buses';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { METROPOLIS } from '../core/milestones';
import { createRng } from '../core/prng';
import { subwayAt } from '../core/subway';
import { DAYS_PER_MONTH, FARE, SUBWAY_UPKEEP } from '../core/World';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick, lineRidersNow, planAction, subwayForecast } from './CommandDispatcher';
import { flatWorld, place, run, servicedTown } from './happinessTestTown';

afterEach(() => {
  vi.restoreAllMocks();
});

type Cell = readonly [number, number];

/** A grown town whose streets run along every fifth row and column from 1 to 21, with two central stations. */
const grown = (() => {
  let text: string | null = null;
  return (): World => {
    if (text === null) {
      const world = flatWorld();
      servicedTown(world, 12);
      for (const [x, y] of [[3, 17], [17, 17]]) place(world, Tool.CENTRAL_STATION, x, y);
      run(world, 300);
      text = serializeWorld(world);
    }
    return reloaded(text);
  };
})();

function reloaded(text: string): World {
  const copy = flatWorld();
  expect(deserializeWorldInto(copy, text)).toBe(true);
  return copy;
}

function dig(world: World, on: boolean, ...cells: Cell[]): void {
  for (const [x, y] of cells) world.getEntrances().set(x, y, on);
  world.markTrafficDirty();
}

function busStops(world: World, ...cells: Cell[]): void {
  for (const [x, y] of cells) world.getBusStops().set(x, y, true);
  world.markTrafficDirty();
}

function joinStations(world: World): void {
  for (let x = 5; x < 17; x++) world.getRails().set(x, 17, true);
  world.markTrafficDirty();
}

const ENTRANCES: Cell[] = [[4, 6], [18, 6], [6, 12]];
const STOPS: Cell[] = [[5, 6], [11, 6], [16, 7], [6, 11]];
const count = (flows: readonly { count: number }[]) => flows.reduce((sum, flow) => sum + flow.count, 0);
const streets = (world: World) => [...world.getMap().iterateTiles()].filter(({ x, y }) => canCarryStop(world.getMap(), (cx, cy) => world.isWater(cx, cy), x, y));

describe('a city with a subway', () => {
  it('has fewer cars on its roads and the same jobs, and gets them all back without the entrances', () => {
    const world = grown();
    const traffic = () => ({ roads: [...world.getTrafficMap().getRaw()], index: world.getTrafficMap().getCongestionIndex() });
    const before = traffic();
    const jobs = [world.getEmployed(), world.getUnemployed(), world.getJobsCapacity(), world.getDemand()];
    expect([world.getSubwayRiders().riders, world.getSubwayRiders().drivers]).toEqual([0, world.getLaborMarket().getFlows()]);

    dig(world, true, ...ENTRANCES);
    const { riders, drivers } = world.getSubwayRiders();
    expect(riders).toBeGreaterThan(0);
    expect(riders + count(drivers)).toBe(world.getEmployed());
    const now = traffic();
    now.roads.forEach((c, i) => expect(c).toBeLessThanOrEqual(before.roads[i]));
    expect(now.index).toBeLessThan(before.index);
    expect([world.getEmployed(), world.getUnemployed(), world.getJobsCapacity(), world.getDemand()]).toEqual(jobs);

    dig(world, false, ...ENTRANCES);
    expect(world.getSubwayRiders().riders).toBe(0);
    expect(traffic()).toEqual(before);
  });

  it('lets the trains take theirs first and leaves the rest to the buses', () => {
    const world = grown();
    joinStations(world);
    busStops(world, ...STOPS);
    const [trains, bus] = [world.getRiders(), world.getBuses().riders];
    dig(world, true, ...ENTRANCES);
    const [subway, buses] = [world.getSubwayRiders(), world.getBuses()];
    expect(world.getRiders()).toEqual(trains);
    expect(Math.min(trains.riders, subway.riders, buses.riders)).toBeGreaterThan(0);
    expect(buses.riders).toBeLessThan(bus);
    expect(subway.riders + buses.riders).toBeGreaterThan(bus);
    expect(trains.riders + subway.riders + buses.riders + count(buses.drivers)).toBe(world.getEmployed());
  });

  it('is the same city after a save and a load, and a new city has none', () => {
    const world = grown();
    dig(world, true, ...ENTRANCES);
    const copy = reloaded(serializeWorld(world));
    expect(copy.getSubwayRiders()).toEqual(world.getSubwayRiders());
    run(world, 60);
    run(copy, 60);
    expect(serializeWorld(copy)).toBe(serializeWorld(world));

    copy.reset({ regenerate: false });
    expect([copy.getEntrances().count(), copy.getSubwayRiders().riders, copy.monthlyFares(), copy.monthlyUpkeep()]).toEqual([0, 0, 0, 0]);
  });

  it('asks for upkeep by the entrance and the fare of the trains, and settles both with the month', () => {
    const world = grown();
    joinStations(world);
    const [upkeep, trains] = [world.monthlyUpkeep(), world.monthlyFares()];
    dig(world, true, ...ENTRANCES);
    expect(world.monthlyUpkeep()).toBe(upkeep + ENTRANCES.length * SUBWAY_UPKEEP);
    expect(world.monthlyFares()).toBe(trains + world.getSubwayRiders().riders * FARE);
    expect(world.monthlyFares()).toBeGreaterThan(trains);

    run(world, DAYS_PER_MONTH - 1 - (world.getElapsedDays() % DAYS_PER_MONTH));
    const [money, income, due] = [world.getMoney(), world.monthlyTaxIncome() + world.monthlyFares(), world.monthlyUpkeep()];
    run(world, 1);
    expect(world.getMoney()).toBe(money + income - due);
  });
});

describe('one more entrance', () => {
  it('never loses a rider, never raises the congestion index, and brings what the forecast says, beside trains and buses', () => {
    let gained = 0;
    for (const seed of [3, 4, 5]) {
      const rand = createRng(seed);
      const world = grown();
      joinStations(world);
      busStops(world, ...STOPS);
      const roads = streets(world).filter(({ x, y }) => !world.getBusStops().has(x, y));
      const all = () => world.getRiders().riders + world.getSubwayRiders().riders + world.getBuses().riders;
      let [riders, everyone, index] = [0, all(), world.getTrafficMap().getCongestionIndex()];
      for (let i = 0; i < 40; i++) {
        const [{ x, y }] = roads.splice(Math.floor(rand() * roads.length), 1);
        const { kind, more } = subwayForecast(world, x, y);
        dig(world, true, [x, y]);
        const now = lineRidersNow(world).subway;
        expect(more).toBe(now - riders);
        expect(more).toBeGreaterThanOrEqual(0);
        if (kind !== 'joined') expect(more).toBe(0);
        expect(all()).toBeGreaterThanOrEqual(everyone);
        expect(world.getTrafficMap().getCongestionIndex()).toBeLessThanOrEqual(index);
        [riders, everyone, index] = [now, all(), world.getTrafficMap().getCongestionIndex()];
        if (more > 0) gained++;
      }
    }
    expect(gained).toBeGreaterThan(20);
  });

  it('brings by a click what the plan of it says, for the price it says', () => {
    const world = grown();
    world.setMilestone(METROPOLIS);
    world.setMoney(1_000_000);
    const riders: number[] = [];
    for (const [x, y] of ENTRANCES) {
      const [before, money] = [world.getSubwayRiders().riders, world.getMoney()];
      const { subway, cost } = planAction(Tool.SUBWAY, { x, y }, { x, y }, world);
      executeClick(Tool.SUBWAY, { x, y }, world);
      expect(money - world.getMoney()).toBe(cost);
      riders.push(world.getSubwayRiders().riders - before);
      expect(subway!.more).toBe(riders.at(-1));
    }
    expect(riders[0]).toBe(0);
    expect(riders[1]).toBeGreaterThan(0);
  });

  it('is the first, too near to ride to, or joined, and digs to the nearest one', () => {
    const world = grown();
    // Two stations stand at 3,17 and 17,17: too far from here to belong.
    expect(subwayForecast(world, 1, 1)).toEqual({ kind: 'first', more: 0, tunnel: null });
    dig(world, true, [1, 1]);
    expect(subwayForecast(world, 6, 1)).toEqual({ kind: 'near', more: 0, tunnel: { to: { x: 1, y: 1 }, tiles: 5 } });
    expect(subwayForecast(world, 7, 1)).toMatchObject({ kind: 'joined', tunnel: { to: { x: 1, y: 1 }, tiles: 6 } });
    expect(subwayAt(world, 7, 1)).toEqual({ entrances: 1, stations: 0, usable: true });
    expect(subwayAt(world, 1, 1)).toEqual({ entrances: 0, stations: 0, usable: false });
  });

  it('beside a station is alone until tracks join that one to another', () => {
    const world = grown();
    expect(subwayAt(world, 1, 16)).toEqual({ entrances: 0, stations: 1, usable: false });
    expect(subwayForecast(world, 1, 16).kind).toBe('first');
    joinStations(world);
    expect(subwayAt(world, 1, 16)).toEqual({ entrances: 0, stations: 2, usable: true });
    expect(subwayForecast(world, 1, 16)).toMatchObject({ kind: 'joined', tunnel: null });
  });

  it('leaves the forecast of a bus stop exact', () => {
    const world = grown();
    dig(world, true, ...ENTRANCES);
    busStops(world, ...STOPS);
    let gained = 0;
    for (const { x, y } of streets(world)) {
      if (world.getBusStops().has(x, y) || world.getEntrances().has(x, y)) continue;
      const before = world.getBuses().riders;
      const { more } = planAction(Tool.BUS_STOP, { x, y }, { x, y }, world).bus!;
      busStops(world, [x, y]);
      expect(more).toBe(world.getBuses().riders - before);
      if (more > 0) gained++;
      world.getBusStops().set(x, y, false);
      world.markTrafficDirty();
    }
    expect(gained).toBeGreaterThan(0);
  });
});
