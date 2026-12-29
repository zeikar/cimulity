import { afterEach, describe, expect, it, vi } from 'vitest';
import { growthBlockers, unserved } from './growthBlockers';
import type { GrowthBlocker } from './growthBlockers';
import type { Building } from './Building';
import { DENSITY_DEMAND_BAR } from './Demand';
import * as airport from './airport';
import * as harbour from './harbour';
import { footprintCells } from './zoneGrowth';
import { World, DAYS_PER_MONTH, ZONE_GROWTH_INTERVAL } from './World';
import { TileType, createTile } from './Tile';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';

afterEach(() => vi.restoreAllMocks());

const SIZE = 12;
const PLANT = { x: 9, y: 9 };

/** A home at (5, 5) beside a road, with everything it needs written straight into the maps. */
function readyHome(over: Partial<Building> = {}): { world: World; home: Building } {
  const world = new World(SIZE, SIZE, { regenerate: false });
  const at = 5 * SIZE + 5;
  world.getMap().setTile(5, 5, createTile(5, 5, TileType.ZONE_RESIDENTIAL));
  world.getMap().setTile(5, 6, createTile(5, 6, TileType.ROAD));
  world.getPowerMap().getRaw()[at] = 1;
  world.getWaterMap().getRaw()[at] = 1;
  for (const cover of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) cover.getRaw()[at] = 64;
  // Far away on a road of its own: what the maps above say decides whether power gets here.
  world.getMap().setTile(9, 11, createTile(9, 11, TileType.ROAD));
  world.getStructureMap().addStructure({ type: 'power_plant', anchor: PLANT, footprint: footprintCells({ ...PLANT, w: 2, h: 2 }) });
  vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(0.85);
  vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 1, industrial: 1 });
  const home = world.getMap().getBuildings().addBuilding({
    type: 'residential', footprint: [{ x: 5, y: 5 }], anchor: { x: 5, y: 5 }, level: 3, density: 0, age: 0,
    abandoned: false, frontage: 'S', structureRect: { x: 5, y: 5, w: 1, h: 1 }, ...over,
  })!;
  return { world, home };
}

describe('growthBlockers', () => {
  it('finds nothing in the way of a home that has everything', () => {
    const { world, home } = readyHome();
    expect(growthBlockers(world, home)).toEqual([]);
  });

  const at = 5 * SIZE + 5;
  it.each<[GrowthBlocker, (world: World, home: Building) => void]>([
    ['abandoned', (_, home) => { home.abandoned = true; }],
    ['road', (world) => world.getMap().setTile(5, 6, createTile(5, 6, TileType.GRASS))],
    ['power', (world) => { world.getPowerMap().getRaw()[at] = 0; }],
    ['shortage', (world) => { world.getStructureMap().removeStructure(world.getStructureMap().getStructureAt(PLANT.x, PLANT.y)!.id); }],
    ['unpaid', (world) => { vi.spyOn(world, 'getServiceFundingPerMille').mockReturnValue(999); }],
    ['water', (world) => { world.getWaterMap().getRaw()[at] = 0; }],
    ['police', (world) => { world.getServiceCoverageMap().getRaw()[at] = 63; }],
    ['fire', (world) => { world.getFireCoverageMap().getRaw()[at] = 63; }],
    ['hospital', (world) => { world.getHospitalCoverageMap().getRaw()[at] = 63; }],
    ['school', (world) => { world.getSchoolCoverageMap().getRaw()[at] = 63; }],
    ['land-value', (world) => { vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(0.649); }],
    ['demand', (world) => { vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0, commercial: 1, industrial: 1 }); }],
  ])('finds %s alone', (blocker, take) => {
    const { world, home } = readyHome();
    take(world, home);
    expect(growthBlockers(world, home)).toEqual([blocker]);
  });

  it('lists every reason, the most fundamental first', () => {
    const { world, home } = readyHome({ abandoned: true });
    world.getMap().setTile(5, 6, createTile(5, 6, TileType.GRASS));
    for (const map of [world.getPowerMap(), world.getWaterMap(), world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) map.getRaw()[at] = 0;
    vi.spyOn(world, 'getServiceFundingPerMille').mockReturnValue(0);
    vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(0);
    vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0, commercial: 0, industrial: 0 });
    expect(growthBlockers(world, home)).toEqual(['abandoned', 'road', 'power', 'unpaid', 'water', 'police', 'fire', 'hospital', 'school', 'land-value', 'demand']);
  });

  it('counts a building once however many services it lacks', () => {
    const { world, home } = readyHome();
    world.getMap().getBuildings().addBuilding({ ...home, footprint: [{ x: 6, y: 5 }], anchor: { x: 6, y: 5 }, structureRect: { x: 6, y: 5, w: 1, h: 1 } });
    expect(unserved(world)).toEqual({ lacking: 1, total: 2, empty: 0 });
    world.getSchoolCoverageMap().getRaw()[at] = 63;
    expect(unserved(world)).toEqual({ lacking: 2, total: 2, empty: 0 });
    [...world.getMap().getBuildings().iterBuildings()][0].abandoned = true;
    expect(unserved(world)).toEqual({ lacking: 2, total: 2, empty: 1 });
    expect(unserved(new World(SIZE, SIZE, { regenerate: false }))).toEqual({ lacking: 0, total: 0, empty: 0 });
  });

  it.each([['central_station', 2], ['sky_tower', 3]] as const)('asks for more demand before the last level gets denser, unless a %s is near', (type, side) => {
    const { world, home } = readyHome({ level: 5 });
    const bar = DENSITY_DEMAND_BAR.residential;
    const demand = vi.spyOn(world, 'getDemand').mockReturnValue({ residential: bar, commercial: 0, industrial: 0 });
    expect(growthBlockers(world, home)).toEqual([]);
    demand.mockReturnValue({ residential: bar - 0.01, commercial: 0, industrial: 0 });
    expect(growthBlockers(world, home)).toEqual(['density-demand']);
    world.getStructureMap().addStructure({ type, anchor: { x: 0, y: 0 }, footprint: footprintCells({ x: 0, y: 0, w: side, h: side }) });
    expect(growthBlockers(world, home)).toEqual([]);
  });

  it('asks industry for no more demand near a harbour that works, but homes as before', () => {
    const { world, home } = readyHome({ level: 5 });
    vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0.1, commercial: 0.1, industrial: 0.1 });
    const mine = world.getStructureMap().addStructure({ type: 'harbour', anchor: { x: 0, y: 0 }, footprint: footprintCells({ x: 0, y: 0, w: 3, h: 3 }) })!;
    const near = vi.spyOn(harbour, 'workingHarbours').mockReturnValue([mine]);
    expect(growthBlockers(world, home)).toEqual(['density-demand']);
    world.getMap().setTile(5, 5, createTile(5, 5, TileType.ZONE_INDUSTRIAL));
    const works: Building = { ...home, type: 'industrial' };
    expect(growthBlockers(world, works)).toEqual([]);
    near.mockReturnValue([]);
    expect(growthBlockers(world, works)).toEqual(['density-demand']);
  });

  it('asks shops for no more demand in a city with an airport that works, but homes and industry as before', () => {
    const { world, home } = readyHome({ level: 5 });
    vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0.1, commercial: 0.1, industrial: 0.1 });
    const mine = world.getStructureMap().addStructure({ type: 'airport', anchor: { x: 0, y: 0 }, footprint: footprintCells({ x: 0, y: 0, w: 5, h: 5 }) })!;
    const near = vi.spyOn(airport, 'workingAirports').mockReturnValue([mine]);
    const as = (type: 'commercial' | 'industrial', tile: TileType) => {
      world.getMap().setTile(5, 5, createTile(5, 5, tile));
      return growthBlockers(world, { ...home, type });
    };
    expect(growthBlockers(world, home)).toEqual(['density-demand']);
    expect(as('industrial', TileType.ZONE_INDUSTRIAL)).toEqual(['density-demand']);
    expect(as('commercial', TileType.ZONE_COMMERCIAL)).toEqual([]);
    near.mockReturnValue([]);
    expect(as('commercial', TileType.ZONE_COMMERCIAL)).toEqual(['density-demand']);
  });

  it('calls a building at its last level and density full whatever else it lacks, but abandoned first', () => {
    const { world, home } = readyHome({ level: 5, density: 1 });
    world.getPowerMap().getRaw()[at] = 0;
    expect(growthBlockers(world, home)).toEqual(['full']);
    // On two tiles in an older city: denser than its land allows now.
    const tower: Building = { ...home, density: 2, footprint: [{ x: 5, y: 5 }, { x: 6, y: 5 }], structureRect: { x: 5, y: 5, w: 2, h: 1 } };
    expect(growthBlockers(world, tower)).toEqual(['full']);
    home.abandoned = true;
    expect(growthBlockers(world, home)[0]).toBe('abandoned');
  });
});

const TOWER = { x: 5, y: 3 };
const SERVICES = [['police', Tool.POLICE_STATION, 6], ['fire', Tool.FIRE_STATION, 8], ['hospital', Tool.HOSPITAL, 10], ['school', Tool.SCHOOL, 12]] as const;

function place(world: World, tool: Tool, at: { x: number; y: number }): void {
  expect(executeClick(tool, at, world).changedTiles.length).toBeGreaterThan(0);
}

/**
 * Two blocks of homes, one of shops and one of industry, with every service beside the upper road. Behind that road
 * also a row of lots 4 deep, because in a block with a road on both sides no building of one lot grows in size.
 */
function town(): World {
  const world = new World(40, 24, { regenerate: false });
  world.setMilestone(3);
  world.setMoney(200_000);
  for (const y of [4, 9, 14, 19]) executeDrag(Tool.ROAD, { x: 2, y }, { x: 26, y }, world);
  for (const x of [2, 14, 26]) executeDrag(Tool.ROAD, { x, y: 4 }, { x, y: 19 }, world);
  place(world, Tool.POWER_PLANT, { x: 3, y: 2 });
  place(world, Tool.WATER_TOWER, TOWER);
  for (const [, tool, x] of SERVICES) place(world, tool, { x, y: 2 });
  place(world, Tool.PARK, { x: 8, y: 7 });
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 5 }, { x: 13, y: 8 }, world);
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 10 }, { x: 13, y: 13 }, world);
  executeDrag(Tool.ZONE_COMMERCIAL, { x: 15, y: 5 }, { x: 25, y: 8 }, world);
  executeDrag(Tool.ZONE_INDUSTRIAL, { x: 15, y: 15 }, { x: 25, y: 18 }, world);
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 15, y: 0 }, { x: 18, y: 3 }, world);
  executeDrag(Tool.ZONE_COMMERCIAL, { x: 19, y: 0 }, { x: 21, y: 3 }, world);
  executeDrag(Tool.ZONE_INDUSTRIAL, { x: 22, y: 0 }, { x: 25, y: 3 }, world);
  return world;
}

describe('growthBlockers and World.tick agree', () => {
  // The longest wait is 28 growth passes: 14 for the slowest home, doubled by the unhappiest city.
  const LONGEST_WAIT = 32;
  const STOP_JOINING: ReadonlySet<GrowthBlocker> = new Set(['abandoned', 'road', 'power', 'shortage', 'unpaid', 'water', 'demand']);

  /**
   * Lets the city run and compares every building at every growth pass. Returns what happened, because
   * neither check may pass for want of a case: the steps taken, and the blockers that were the only one
   * of some building, where nothing but their own gate can have stopped it.
   */
  function play(world: World, ticks: number, beforeTick = () => {}) {
    const waited = new Map<number, number>();
    const steps = { level: 0, size: 0, density: 0 };
    const alone = new Set<GrowthBlocker>();
    let joined = 0;
    for (let i = 0; i < ticks; i++) {
      beforeTick();
      const next = world.getTick() + 1;
      const pass = next % ZONE_GROWTH_INTERVAL === 0;
      // The settlement of the same tick decides whether that pass may grow.
      const payday = (world.getElapsedDays() + 1) % DAYS_PER_MONTH === 0;
      // The tick refreshes these before its growth pass; inspectTile does the same before it asks.
      world.recomputeLandValueIfDirty();
      const before = pass && !payday
        ? [...world.getMap().getBuildings().iterBuildings()].map((b) => ({ was: { ...b }, blockers: growthBlockers(world, b) }))
        : [];
      world.tick();
      for (const { was, blockers } of before) {
        const b = world.getMap().getBuildings().getBuilding(was.id);
        if (b === null) { // merged
          joined++;
          expect(blockers.filter((blocker) => STOP_JOINING.has(blocker)), `building ${was.id} joined at tick ${next}`).toEqual([]);
          continue;
        }
        const grew = {
          level: b.level !== was.level,
          size: JSON.stringify(b.structureRect) !== JSON.stringify(was.structureRect),
          density: b.density !== was.density,
        };
        for (const kind of ['level', 'size', 'density'] as const) if (grew[kind]) steps[kind]++;
        const stepped = grew.level || grew.size || grew.density;
        if (blockers.length === 1) alone.add(blockers[0]);
        if (blockers.length > 0) expect(stepped, `building ${b.id} grew at tick ${next} despite ${blockers.join()}`).toBe(false);
        waited.set(b.id, stepped || blockers.length > 0 ? 0 : (waited.get(b.id) ?? 0) + 1);
        expect(waited.get(b.id)).toBeLessThanOrEqual(LONGEST_WAIT);
      }
    }
    return { steps, alone, joined };
  }

  it('in a paid town', () => {
    const { steps, alone } = play(town(), 400);
    expect(steps.level).toBeGreaterThan(50);
    expect(steps.size).toBeGreaterThan(5);
    expect(alone).toContain('demand');
    expect(alone).toContain('land-value');
  });

  it('in a town that cannot pay its upkeep', () => {
    const world = town();
    // Tax is far above the upkeep of such a town, so it takes this many central stations to spend more.
    // Not placed with the tool, because each one triples the price of the next.
    for (let x = 28; x < 36; x += 2) {
      for (let y = 0; y < 16; y += 2) {
        world.getStructureMap().addStructure({ type: 'central_station', anchor: { x, y }, footprint: footprintCells({ x, y, w: 2, h: 2 }) });
      }
    }
    world.markTrafficDirty();
    const broke = () => void world.setMoney(0);
    play(world, DAYS_PER_MONTH, broke);
    const { steps, alone } = play(world, 370, broke);
    expect(alone).toContain('unpaid');
    expect(steps).toEqual({ level: 0, size: 0, density: 0 });
  });

  it('in a town with buildings at the last level', () => {
    const world = town();
    // Of each type one lot that is full, and one that merging made wide enough for its building to go deeper.
    for (const [type, full, wide] of [['residential', { x: 7, y: 5 }, 15], ['commercial', { x: 19, y: 5 }, 19], ['industrial', { x: 19, y: 15 }, 22]] as const) {
      const [small, large] = [{ ...full, w: 1, h: 2 }, { x: wide, y: 0, w: 3, h: 4 }];
      for (const [lot, frontage, structureRect] of [[small, 'N', small], [large, 'S', { x: wide, y: 2, w: 3, h: 2 }]] as const) {
        expect(world.getMap().getBuildings().addBuilding({
          type, footprint: footprintCells(lot), anchor: { x: lot.x, y: lot.y }, level: 5, density: 0, age: 0, abandoned: false, frontage, structureRect,
        })).not.toBeNull();
      }
    }
    // Land value and demand by hand: a small town does not reach what these steps ask for.
    vi.spyOn(world.getLandValue(), 'getValueBeforeLosses').mockReturnValue(0.85);
    const value = vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(0.85);
    const { residential, commercial, industrial } = DENSITY_DEMAND_BAR;
    const demand = vi.spyOn(world, 'getDemand').mockReturnValue({ residential: residential - 0.01, commercial: commercial - 0.01, industrial: industrial - 0.01 });

    const calm = play(world, 320);
    expect(calm.steps.size).toBeGreaterThanOrEqual(3);
    expect(calm.steps.density).toBe(0);
    expect(calm.alone).toContain('density-demand');

    // Everything has waited long enough now, so only the one thing that is missing holds it back.
    demand.mockReturnValue(DENSITY_DEMAND_BAR);
    value.mockReturnValue(0.84);
    const denser = () => [...world.getMap().getBuildings().iterBuildings()].filter(({ density }) => density > 0).map(({ type }) => type);
    expect(denser()).toEqual([]);
    expect(play(world, 40).alone).toContain('land-value');
    // That is enough for shops and industry, which need only 75% and 65%.
    expect(new Set(denser())).toEqual(new Set(['commercial', 'industrial']));
    value.mockReturnValue(0.85);
    expect(play(world, 40, () => void world.setServiceFundingPerMille(999)).alone).toContain('unpaid');
    world.setServiceFundingPerMille(1000);
    for (const [blocker, tool, at] of [['water', Tool.WATER_TOWER, TOWER], ...SERVICES.map(([name, station, x]) => [name, station, { x, y: 2 }] as const)] as const) {
      executeClick(Tool.BULLDOZE, at, world);
      expect(play(world, 40).alone).toContain(blocker);
      place(world, tool, at);
    }

    expect(play(world, 40).steps.density).toBeGreaterThanOrEqual(6);
  });
});
