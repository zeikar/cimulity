/** What the bus stops do to a whole city, beside the railway and by themselves. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUS_JOIN, busForecast } from '../core/buses';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { createRng } from '../core/prng';
import { TileType } from '../core/Tile';
import { BUS_STOP_UPKEEP, DAYS_PER_MONTH, FARE, HAPPINESS_W_TRAFFIC } from '../core/World';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick, planAction } from './CommandDispatcher';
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

function stop(world: World, on: boolean, ...cells: Cell[]): void {
  for (const [x, y] of cells) world.getBusStops().set(x, y, on);
  world.markTrafficDirty();
}

function joinStations(world: World): void {
  for (let x = 5; x < 17; x++) world.getRails().set(x, 17, true);
  world.markTrafficDirty();
}

const STOPS: Cell[] = [[4, 6], [11, 6], [18, 6], [6, 12]];
const count = (flows: readonly { count: number }[]) => flows.reduce((sum, flow) => sum + flow.count, 0);

describe('a city with bus stops', () => {
  it('has fewer cars on its roads and the same jobs, and gets them all back without the stops', () => {
    const world = grown();
    const traffic = () => ({ roads: [...world.getTrafficMap().getRaw()], index: world.getTrafficMap().getCongestionIndex() });
    const before = traffic();
    const jobs = [world.getEmployed(), world.getUnemployed(), world.getJobsCapacity(), world.getDemand()];
    expect([world.getBuses().riders, world.getBuses().drivers]).toEqual([0, world.getLaborMarket().getFlows()]);

    stop(world, true, ...STOPS);
    const { riders, drivers, byStop, networks, ways } = world.getBuses();
    expect(riders).toBeGreaterThan(0);
    expect(riders + count(drivers)).toBe(world.getEmployed());
    expect([...byStop.values()].reduce((sum, n) => sum + n, 0)).toBe(2 * riders);
    expect(new Set(networks.values()).size).toBe(1);
    for (const { cells } of ways) expect(cells.length).toBeLessThanOrEqual(BUS_JOIN + 1);
    const now = traffic();
    now.roads.forEach((c, i) => expect(c).toBeLessThanOrEqual(before.roads[i]));
    expect(now.index).toBeLessThan(before.index);
    expect([...world.getTrafficMap().getUnrelieved()]).toEqual(before.roads);
    expect(world.getHappinessParts()!.traffic).toBe(-HAPPINESS_W_TRAFFIC * now.index);
    expect([world.getEmployed(), world.getUnemployed(), world.getJobsCapacity(), world.getDemand()]).toEqual(jobs);

    stop(world, false, ...STOPS);
    expect(world.getBuses().riders).toBe(0);
    expect(traffic()).toEqual(before);
  });

  it('lets the trains take theirs first', () => {
    const world = grown();
    // None beside a station: who changes there from a car to bus and train would hide what the trains take.
    stop(world, true, ...STOPS, [11, 16]);
    const bus = world.getBuses().riders;
    joinStations(world);
    const alone = grown();
    joinStations(alone);
    const [trains, buses] = [world.getRiders(), world.getBuses()];
    expect(trains.riders).toBeGreaterThan(0);
    expect(trains).toEqual(alone.getRiders());
    expect(buses.riders).toBeGreaterThan(0);
    expect(buses.riders).toBeLessThan(bus);
    expect(trains.riders + buses.riders).toBeGreaterThanOrEqual(bus);
    expect(trains.riders + buses.riders + count(buses.drivers)).toBe(world.getEmployed());
  });

  it('is the same city after a save and a load, and a new city has no stop', () => {
    const world = grown();
    stop(world, true, ...STOPS);
    const copy = reloaded(serializeWorld(world));
    expect(copy.getBuses()).toEqual(world.getBuses());
    run(world, 60);
    run(copy, 60);
    expect(serializeWorld(copy)).toBe(serializeWorld(world));

    copy.reset({ regenerate: false });
    expect([copy.getBusStops().count(), copy.getBuses().riders, copy.monthlyFares(), copy.monthlyUpkeep()]).toEqual([0, 0, 0, 0]);
  });
});

describe('one more stop', () => {
  it('never loses a rider, never raises the congestion index, and brings what the forecast says', () => {
    const kinds = new Set<string>();
    let gained = 0;
    for (const seed of [3, 4, 5]) {
      const rand = createRng(seed);
      const world = grown();
      const roads = [...world.getMap().iterateTiles()].filter(({ type }) => type === TileType.ROAD);
      let [riders, index] = [0, world.getTrafficMap().getCongestionIndex()];
      for (let i = 0; i < 40; i++) {
        const [{ x, y }] = roads.splice(Math.floor(rand() * roads.length), 1);
        const { kind, more } = planAction(Tool.BUS_STOP, { x, y }, { x, y }, world).bus!;
        kinds.add(kind);
        executeClick(Tool.BUS_STOP, { x, y }, world);
        const now = world.getBuses().riders;
        expect(more).toBe(now - riders);
        expect(more).toBeGreaterThanOrEqual(0);
        if (kind !== 'joined') expect(more).toBe(0);
        const risen = world.getTrafficMap().getCongestionIndex();
        expect(risen).toBeLessThanOrEqual(index);
        [riders, index] = [now, risen];
        if (more > 0) gained++;
      }
    }
    expect(gained).toBeGreaterThan(20);
    expect(kinds).toContain('first');
  });

  it('is the first, too far to join, too near to ride to, or joined', () => {
    const world = grown();
    const kind = (x: number, y: number) => busForecast(world, x, y).kind;
    expect(kind(1, 1)).toBe('first');
    stop(world, true, [1, 1]);
    expect(kind(13, 1)).toBe('joined');
    expect(kind(14, 1)).toBe('far');
    expect(kind(6, 1)).toBe('near');
    expect(kind(7, 1)).toBe('joined');
    // Six steps, but only 3 tiles.
    expect(kind(1, 7)).toBe('joined');
    expect(kind(4, 6)).toBe('near');
    // Near to the one, and joined through it to another one that is far enough.
    stop(world, true, [12, 1]);
    expect(kind(3, 1)).toBe('joined');
  });

  it('is not too near when it joins two others to each other', () => {
    const world = grown();
    // 13 steps apart, and 8 tiles.
    stop(world, true, [6, 6], [14, 11]);
    const seats: Cell[] = [];
    for (const { x, y, type } of world.getMap().iterateTiles()) {
      if (type !== TileType.ROAD || world.getBusStops().has(x, y)) continue;
      const near = [[6, 6], [14, 11]].every(([sx, sy]) => Math.max(Math.abs(sx - x), Math.abs(sy - y)) < 6);
      const { kind, more } = busForecast(world, x, y);
      if (near && more > 0) seats.push([x, y]);
      if (near) expect(kind).toBe(more > 0 ? 'joined' : 'near');
    }
    expect(seats.length).toBeGreaterThan(0);
  });
});

describe('the money of the buses', () => {
  it('asks for upkeep by the stop and the fare of the trains, at every tax rate, and settles both with the month', () => {
    const world = grown();
    joinStations(world);
    const [upkeep, trains] = [world.monthlyUpkeep(), world.monthlyFares()];
    expect(trains).toBeGreaterThan(0);
    stop(world, true, ...STOPS);
    expect(world.monthlyUpkeep()).toBe(upkeep + STOPS.length * BUS_STOP_UPKEEP);
    expect(world.monthlyFares()).toBe(trains + world.getBuses().riders * FARE);
    expect(world.monthlyFares()).toBeGreaterThan(trains);
    const fares = world.monthlyFares();
    for (const rate of ['low', 'normal', 'high'] as const) {
      world.setTaxRates(rate, rate);
      expect(world.monthlyFares()).toBe(fares);
    }

    run(world, DAYS_PER_MONTH - 1 - (world.getElapsedDays() % DAYS_PER_MONTH));
    const [money, income, due] = [world.getMoney(), world.monthlyTaxIncome() + world.monthlyFares(), world.monthlyUpkeep()];
    run(world, 1);
    expect(world.getMoney()).toBe(money + income - due);
  });
});
