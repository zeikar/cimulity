/** What the railway does to a whole city: nothing without a track, and riders, emptier roads and fares with one. */

import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuildingMap, type BuildingType } from '../core/Building';
import type { Frontage } from '../core/buildingFootprint';
import { computeLaborMarket } from '../core/laborMarket';
import { GameMap } from '../core/Map';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import * as migration from '../core/migrationPace';
import { createRng } from '../core/prng';
import { railNetworks, railLines, ridersIfJoined, splitRiders } from '../core/railway';
import { FUNDING_FULL_PER_MILLE } from '../core/serviceFunding';
import { StructureMap } from '../core/StructureMap';
import { TileType, createTile } from '../core/Tile';
import { TileLayer } from '../core/TileLayer';
import { TrafficMap } from '../core/TrafficMap';
import { DAYS_PER_MONTH, FARE, HAPPINESS_W_BUDGET, HAPPINESS_W_TRAFFIC, RAIL_UPKEEP, ZONE_GROWTH_INTERVAL, budgetHealthScore } from '../core/World';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag, planAction } from './CommandDispatcher';
import { inspectTile } from './inspectTile';
import { BLOCKS, CITY, flatWorld, place, run, servicedTown } from './happinessTestTown';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A grown town of `blocks` blocks with two central stations. */
function town(blocks: number, stations: readonly (readonly [number, number])[]): World {
  const world = flatWorld();
  servicedTown(world, blocks);
  for (const [x, y] of stations) place(world, Tool.CENTRAL_STATION, x, y);
  run(world, 300);
  return world;
}

function reloaded(world: World): World {
  const copy = flatWorld();
  expect(deserializeWorldInto(copy, serializeWorld(world))).toBe(true);
  return copy;
}

describe('a city without a track', () => {
  it('plays as it did before there were railways', () => {
    const world = reloaded(town(BLOCKS.length, [[22, 2], [2, 22]]));
    run(world, 240);
    // First made on the last commit without railways, and anew when lots and joining got their rules of today and when shops needed less land value. A later change of the rules that does move a city needs a new one.
    expect(createHash('sha256').update(serializeWorld(world)).digest('hex')).toBe('a05ab3485e143a2ce1a43b36df08d4929187c68ae937f4875dfc3b68fbc9be11');
  });
});

/** The free blocks at the south end hold the stations, 12 tiles of road and grass apart. */
const joinable = () => town(12, [[3, 17], [17, 17]]);
const LINE = Array.from({ length: 12 }, (_, i) => [5 + i, 17] as const);

function lay(world: World, on: boolean, cells: readonly (readonly [number, number])[] = LINE): void {
  for (const [x, y] of cells) world.getRails().set(x, y, on);
  world.markTrafficDirty();
}

describe('a joined city', () => {
  it('sends the riders off the roads and leaves the jobs alone', () => {
    const world = joinable();
    const before = { roads: [...world.getTrafficMap().getRaw()], index: world.getTrafficMap().getCongestionIndex(), happiness: world.getHappiness() };
    const jobs = [world.getEmployed(), world.getUnemployed(), world.getJobsCapacity(), world.getDemand()];
    const stations = [...world.getStructureMap().iterStructures()].filter((s) => s.type === 'central_station');
    const forecast = ridersIfJoined(stations, world.getLaborMarket().getFlows(), world.getMap().getWidth());
    expect(world.getRiders().riders).toBe(0);

    lay(world, true);
    const { riders, drivers } = world.getRiders();
    expect(riders).toBeGreaterThan(0);
    expect(riders).toBe(forecast);
    expect(riders + drivers.reduce((sum, flow) => sum + flow.count, 0)).toBe(world.getEmployed());
    world.getTrafficMap().getRaw().forEach((c, i) => expect(c).toBeLessThanOrEqual(before.roads[i]));
    expect(world.getTrafficMap().getCongestionIndex()).toBeLessThan(before.index);
    expect(world.getHappinessParts()!.traffic).toBe(-HAPPINESS_W_TRAFFIC * world.getTrafficMap().getCongestionIndex());
    expect([world.getEmployed(), world.getUnemployed(), world.getJobsCapacity(), world.getDemand()]).toEqual(jobs);

    lay(world, false, [LINE[4]]);
    expect(world.getRiders().riders).toBe(0);
    expect([...world.getTrafficMap().getRaw()]).toEqual(before.roads);
    expect(world.getTrafficMap().getCongestionIndex()).toBe(before.index);
  });

  it('is the same city after a save and a load, and a new city has no track', () => {
    const world = joinable();
    lay(world, true);
    const copy = reloaded(world);
    expect(copy.getRails().cells()).toEqual(world.getRails().cells());
    expect(copy.getRiders().riders).toBe(world.getRiders().riders);
    run(world, 60);
    run(copy, 60);
    expect(serializeWorld(copy)).toBe(serializeWorld(world));

    copy.reset({ regenerate: false });
    expect([copy.getRails().count(), copy.getRiders().riders, copy.monthlyFares(), copy.monthlyUpkeep()]).toEqual([0, 0, 0, 0]);
  });
});

describe('ground under a track', () => {
  const at = (x: number, y: number) => ({ x, y });
  /** The line that joins the stations, and a loose one from 6 to 11 at y 23. */
  const LOOSE = Array.from({ length: 6 }, (_, i) => [6 + i, 23] as const);
  const railway = (world: World) => ({
    tracks: world.getRails().cells(),
    lines: railLines(world.getRails(), [...world.getStructureMap().iterStructures()].filter((s) => s.type === 'central_station')),
    riders: world.getRiders().riders,
    fares: world.monthlyFares(),
  });

  // Every bump lies under the track and under what is built.
  it.each([
    ['a street across it', Tool.ROAD, at(8, 22), at(8, 25), [8, 23], 0],
    ['a building beside it', Tool.POLICE_STATION, at(8, 24), at(8, 24), [9, 24], 0],
    ['a building at its end', Tool.POLICE_STATION, at(12, 23), at(12, 23), [12, 24], 0],
    ['a Central Station beside it', Tool.CENTRAL_STATION, at(8, 24), at(8, 24), [9, 24], 1],
    ['a Central Station at its end', Tool.CENTRAL_STATION, at(12, 23), at(12, 23), [12, 24], 1],
  ] as const)('moves for %s, and the trains run on as over flat ground', (_, tool, start, end, [vx, vy], stops) => {
    const world = joinable();
    lay(world, true);
    lay(world, true, LOOSE);
    world.setMoney(1_000_000);
    const flat = reloaded(world);
    world.getTerrain().unsafeSetVertexHeight(vx, vy, 3);
    const before = railway(world);
    expect(before.riders).toBeGreaterThan(0);

    const plan = planAction(tool, start, end, world);
    expect(plan).toMatchObject({ reason: null, ground: [{ vx, vy, height: 1 }] });
    executeDrag(tool, start, end, world);
    executeDrag(tool, start, end, flat);
    const now = railway(world);
    expect(now).toEqual(railway(flat));
    expect(now.tracks).toEqual(before.tracks);
    // A station joins the loose track and no other, which brings no one to it.
    expect({ riders: now.riders, fares: now.fares }).toEqual({ riders: before.riders, fares: before.fares });
    expect(now.lines.map((line) => line.stops.length).sort()).toEqual([stops, 2].sort());
    expect(reloaded(world).getRails().cells()).toEqual(before.tracks);
  });
});

describe('what the tools say beforehand', () => {
  const WEST = { x: 3, y: 17 };
  const EAST = { x: 17, y: 17 };
  const at = (x: number, y: number) => ({ x, y });

  it('Rail counts the riders it then has, and tile info tells of the trains', () => {
    const world = joinable();
    const before = inspectTile(world, WEST)!;
    expect(before.structure!.rail).toEqual({ joined: false, riders: 0, others: true, across: false });

    const plan = planAction(Tool.RAIL, WEST, EAST, world);
    expect(plan.rail).toEqual({ more: expect.any(Number), joins: true });
    expect(plan.rail!.more).toBeGreaterThan(0);
    executeDrag(Tool.RAIL, WEST, EAST, world);
    expect(world.getRiders().riders).toBe(plan.rail!.more);
    expect(inspectTile(world, WEST)!.structure!.rail).toEqual({ joined: true, riders: plan.rail!.more, others: true, across: false });
    const track = plan.preview.pathTiles[4];
    expect(inspectTile(world, track)!.rail).toEqual({ trains: true });
    expect(inspectTile(world, at(0, 0))!.rail).toBeNull();

    executeClick(Tool.BULLDOZE, track, world);
    expect(world.getRiders().riders).toBe(0);
    expect(inspectTile(world, plan.preview.pathTiles[0])!.rail).toEqual({ trains: false });
    expect(planAction(Tool.RAIL, track, track, world).rail).toEqual(plan.rail);
  });

  it('tile info knows a station whose next one is a single tile of track away, also on a longer line', () => {
    const across = (stations: [number, number][], ...rails: ReturnType<typeof at>[][]) => {
      const world = flatWorld();
      world.setMilestone(CITY);
      world.setMoney(1_000_000);
      for (const [x, y] of stations) place(world, Tool.CENTRAL_STATION, x, y);
      for (const [from, to] of rails) executeDrag(Tool.RAIL, from, to, world);
      return stations.map(([x, y]) => inspectTile(world, at(x, y))!.structure!.rail!.across);
    };
    expect(across([[3, 17], [6, 17]])).toEqual([false, false]);
    expect(across([[3, 17], [6, 17]], [at(5, 17), at(5, 17)])).toEqual([true, true]);
    expect(across([[3, 17], [7, 17]], [at(5, 17), at(6, 17)])).toEqual([false, false]);
    expect(across([[3, 17], [6, 17], [17, 17]], [at(5, 17), at(5, 19)], [at(5, 19), at(17, 19)])).toEqual([true, true, false]);
  });

  it('a further station counts the riders it has once tracks join them all, and the first one says nothing', () => {
    const world = town(12, [[3, 17]]);
    world.setMoney(1_000_000);
    const empty = flatWorld();
    empty.setMilestone(CITY);
    expect(planAction(Tool.CENTRAL_STATION, EAST, EAST, empty)).toMatchObject({ reason: null, rail: null });
    expect(inspectTile(world, WEST)!.structure!.rail).toEqual({ joined: false, riders: 0, others: false, across: false });
    const { rail } = planAction(Tool.CENTRAL_STATION, EAST, EAST, world);
    expect(rail!.joins).toBe(true);
    expect(rail!.more).toBeGreaterThan(0);
    executeClick(Tool.CENTRAL_STATION, EAST, world);
    executeDrag(Tool.RAIL, WEST, EAST, world);
    expect(world.getRiders().riders).toBe(rail!.more);
  });

  it('beside a line with riders, both count only what is added, and a loose track apart from it has no trains', () => {
    const world = joinable();
    world.setMoney(1_000_000);
    executeDrag(Tool.RAIL, WEST, EAST, world);
    const first = world.getRiders().riders;
    expect(first).toBeGreaterThan(0);

    // Some commuters live or work as near to this one as to the station in the east.
    const third = at(23, 5);
    const { rail: station } = planAction(Tool.CENTRAL_STATION, third, third, world);
    expect(station!.more).toBeGreaterThan(0);
    executeClick(Tool.CENTRAL_STATION, third, world);
    expect(world.getRiders().riders).toBe(first);

    const loose = [at(8, 23), at(12, 23)] as const;
    expect(planAction(Tool.RAIL, ...loose, world).rail).toEqual({ more: 0, joins: false });
    executeDrag(Tool.RAIL, ...loose, world);
    expect(inspectTile(world, loose[0])!.rail).toEqual({ trains: false });

    const { rail: line } = planAction(Tool.RAIL, EAST, third, world);
    executeDrag(Tool.RAIL, EAST, third, world);
    expect(line).toEqual({ more: world.getRiders().riders - first, joins: true });
    expect(line!.more).toBe(station!.more);
  });
});

describe('the money of the railway', () => {
  /** On the last day of a month. */
  function joined(): World {
    const world = joinable();
    lay(world, true);
    run(world, DAYS_PER_MONTH - 1);
    expect(world.monthlyFares()).toBeGreaterThan(0);
    return world;
  }

  it('asks for upkeep by the tile, and the same fare at every tax rate and without power', () => {
    const world = joinable();
    const upkeep = world.monthlyUpkeep();
    expect(world.monthlyFares()).toBe(0);
    lay(world, true);
    expect(world.monthlyUpkeep()).toBe(upkeep + LINE.length * RAIL_UPKEEP);
    const fares = world.getRiders().riders * FARE;
    for (const rate of ['low', 'normal', 'high'] as const) {
      world.setTaxRates(rate, rate);
      expect(world.monthlyFares()).toBe(fares);
    }
    const tax = world.monthlyTaxIncome();
    world.getPowerMap().clear();
    expect(world.monthlyTaxIncome()).toBeLessThan(tax);
    expect(world.monthlyFares()).toBe(fares);
  });

  it('settles both with the month', () => {
    const world = joined();
    const [money, tax, fares, due] = [world.getMoney(), world.monthlyTaxIncome(), world.monthlyFares(), world.monthlyUpkeep()];
    run(world, 1);
    expect(world.getMoney()).toBe(money + tax + fares - due);
  });

  it('counts the fares as own income after an unpaid month', () => {
    const fundingWith = (missing: number) => {
      const world = joined();
      world.setServiceFundingPerMille(500);
      // Savings do not count after an unpaid month, so the tax and the fares alone must pay the upkeep.
      vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(world.monthlyUpkeep() - world.monthlyFares() - missing);
      expect(world.getMoney()).toBeGreaterThan(world.monthlyUpkeep());
      run(world, 1);
      return world.getServiceFundingPerMille();
    };
    expect(fundingWith(0)).toBe(FUNDING_FULL_PER_MILLE);
    expect(fundingWith(1)).toBeLessThan(FUNDING_FULL_PER_MILLE);
  });

  it('counts them after a month with help for a blackout too', () => {
    const fundingWith = (missing: number) => {
      const world = joined();
      world.setMoney(0);
      // Without a plant every building is dark, and an empty treasury is filled up.
      const plant = [...world.getStructureMap().iterStructures()].find((s) => s.type === 'power_plant')!;
      world.getStructureMap().removeStructure(plant.id);
      world.markPowerDirty();
      vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(world.monthlyUpkeep() - world.monthlyFares() - missing);
      run(world, 1);
      return world.getServiceFundingPerMille();
    };
    expect(fundingWith(0)).toBe(FUNDING_FULL_PER_MILLE);
    expect(fundingWith(1)).toBeLessThan(FUNDING_FULL_PER_MILLE);
  });

  it('puts the fares into the happiness and into the pace of the homes', () => {
    const world = joined();
    const [fares, due] = [world.monthlyFares(), world.monthlyUpkeep()];
    vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(due - fares - 100);
    world.setMoney(5000);
    expect(world.getHappinessParts()!.budget).toBe(HAPPINESS_W_BUDGET * budgetHealthScore(5000, due - 100, due));

    const pace = vi.spyOn(migration, 'migrationPace');
    run(world, ZONE_GROWTH_INTERVAL - (world.getTick() % ZONE_GROWTH_INTERVAL));
    expect(pace.mock.calls.map(([, net]) => net)).toEqual([-100]);
  });
});

/**
 * Random towns with stations on a 3 by 3 grid, 8 tiles apart, and a straight line between every two neighbours. No two
 * of those lines touch, so they can come in any order.
 */
describe('joining a random city line by line', () => {
  const SIZE = 18;
  const LINKS = [0, 8, 16].flatMap((along) => [0, 8].flatMap((from) => {
    const steps = [2, 3, 4, 5, 6, 7].map((i) => from + i);
    return [steps.map((x) => [x, along] as const), steps.map((y) => [along, y] as const)];
  }));

  it('never loses a rider, never raises the congestion index, and gives every road back when it is cut', () => {
    const rand = createRng(5);
    const int = (n: number) => Math.floor(rand() * n);
    let grew = 0;
    let fell = 0;
    let whole = 0;
    for (let city = 0; city < 20; city++) {
      const map = new GameMap(SIZE, SIZE);
      const structures = new StructureMap(SIZE, SIZE);
      const buildings = new BuildingMap(SIZE, SIZE);
      for (const x of [0, 8, 16]) for (const y of [0, 8, 16]) {
        if (rand() < 0.75) structures.addStructure({ type: 'central_station', anchor: { x, y }, footprint: [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }] });
      }
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        if (structures.getStructureAt(x, y) !== null) continue;
        if (x % 3 === 2 || y % 3 === 2) {
          if (rand() < 0.95) map.setTile(x, y, createTile(x, y, TileType.ROAD));
          continue;
        }
        const type: BuildingType = rand() < 0.5 ? 'residential' : rand() < 0.5 ? 'commercial' : 'industrial';
        buildings.addBuilding({
          type, level: 1 + int(5), density: int(3) as 0 | 1 | 2, age: 0, abandoned: false,
          frontage: (['N', 'S', 'W', 'E'] as Frontage[])[int(4)],
          footprint: [{ x, y }], anchor: { x, y }, structureRect: { x, y, w: 1, h: 1 },
        });
      }
      const { flows } = computeLaborMarket(map, structures, buildings);
      const stations = [...structures.iterStructures()];
      const roads = new TrafficMap(SIZE, SIZE);
      const measure = (rails: TileLayer) => {
        const { riders, drivers } = splitRiders(rails, stations, flows);
        roads.recompute(map, structures, flows, () => drivers);
        return { riders, index: roads.getCongestionIndex(), roads: [...roads.getRaw()] };
      };
      for (let order = 0; order < 3; order++) {
        const links = [...LINKS];
        for (let i = links.length - 1; i > 0; i--) {
          const j = int(i + 1);
          [links[i], links[j]] = [links[j], links[i]];
        }
        const rails = new TileLayer(SIZE, SIZE);
        const steps = [measure(rails)];
        for (const link of links) {
          for (const [x, y] of link) rails.set(x, y, true);
          const [last, now] = [steps[steps.length - 1], measure(rails)];
          expect(now.riders).toBeGreaterThanOrEqual(last.riders);
          expect(now.index).toBeLessThanOrEqual(last.index);
          if (now.riders > last.riders) grew++;
          if (now.index < last.index) fell++;
          steps.push(now);
        }
        // All joined: the forecast of the same city.
        const networks = railNetworks(railLines(rails, stations));
        if (networks.size === stations.length && new Set(networks.values()).size === 1) {
          expect(steps[steps.length - 1].riders).toBe(ridersIfJoined(stations, flows, SIZE));
          whole++;
        }
        for (const link of links.reverse()) {
          steps.pop();
          const [x, y] = link[int(link.length)];
          rails.set(x, y, false);
          expect(measure(rails)).toEqual(steps[steps.length - 1]);
        }
      }
    }
    // So that the cities above cannot pass by having no riders.
    expect(grew).toBeGreaterThan(100);
    expect(fell).toBeGreaterThan(100);
    expect(whole).toBeGreaterThan(10);
  });
});
