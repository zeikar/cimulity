import { afterEach, describe, expect, it, vi } from 'vitest';
import { growthBlockers } from './growthBlockers';
import type { GrowthBlocker } from './growthBlockers';
import type { Building } from './Building';
import { DENSITY_DEMAND_BAR } from './Demand';
import { World, DAYS_PER_MONTH, ZONE_GROWTH_INTERVAL } from './World';
import { TileType, createTile } from './Tile';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';

afterEach(() => vi.restoreAllMocks());

const SIZE = 12;

/** A home at (5, 5) beside a road, with everything it needs written straight into the maps. */
function readyHome(over: Partial<Building> = {}): { world: World; home: Building } {
  const world = new World(SIZE, SIZE, { regenerate: false });
  const at = 5 * SIZE + 5;
  world.getMap().setTile(5, 5, createTile(5, 5, TileType.ZONE_RESIDENTIAL));
  world.getMap().setTile(5, 6, createTile(5, 6, TileType.ROAD));
  world.getPowerMap().getRaw()[at] = 1;
  world.getWaterMap().getRaw()[at] = 1;
  for (const cover of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) cover.getRaw()[at] = 64;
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

  it('asks for more demand before the last level gets denser, unless a central station is near', () => {
    const { world, home } = readyHome({ level: 5 });
    const bar = DENSITY_DEMAND_BAR.residential;
    const demand = vi.spyOn(world, 'getDemand').mockReturnValue({ residential: bar, commercial: 0, industrial: 0 });
    expect(growthBlockers(world, home)).toEqual([]);
    demand.mockReturnValue({ residential: bar - 0.01, commercial: 0, industrial: 0 });
    expect(growthBlockers(world, home)).toEqual(['density-demand']);
    world.getStructureMap().addStructure({ type: 'central_station', anchor: { x: 0, y: 0 }, footprint: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] });
    expect(growthBlockers(world, home)).toEqual([]);
  });

  it('calls a building at its last level and density full whatever else it lacks, but abandoned first', () => {
    const { world, home } = readyHome({ level: 5, density: 1 });
    world.getPowerMap().getRaw()[at] = 0;
    expect(growthBlockers(world, home)).toEqual(['full']);
    home.abandoned = true;
    expect(growthBlockers(world, home)[0]).toBe('abandoned');
  });
});

/** Two blocks of homes, one of shops and one of industry, with every service beside the upper road. */
function town(money: number): World {
  const world = new World(40, 24, { regenerate: false });
  world.setMilestone(3);
  world.setMoney(200_000);
  for (const y of [4, 9, 14, 19]) executeDrag(Tool.ROAD, { x: 2, y }, { x: 26, y }, world);
  for (const x of [2, 14, 26]) executeDrag(Tool.ROAD, { x, y: 4 }, { x, y: 19 }, world);
  for (const [tool, x, y] of [[Tool.POWER_PLANT, 3, 2], [Tool.WATER_TOWER, 5, 3], [Tool.POLICE_STATION, 6, 2], [Tool.FIRE_STATION, 8, 2], [Tool.HOSPITAL, 10, 2], [Tool.SCHOOL, 12, 2], [Tool.PARK, 8, 7]] as const) {
    expect(executeClick(tool, { x, y }, world).changedTiles.length).toBeGreaterThan(0);
  }
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 5 }, { x: 13, y: 8 }, world);
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 10 }, { x: 13, y: 13 }, world);
  executeDrag(Tool.ZONE_COMMERCIAL, { x: 15, y: 5 }, { x: 25, y: 8 }, world);
  executeDrag(Tool.ZONE_INDUSTRIAL, { x: 15, y: 15 }, { x: 25, y: 18 }, world);
  world.setMoney(money);
  return world;
}

describe('growthBlockers and World.tick agree', () => {
  // The longest wait is 28 growth passes: 14 for the slowest home, doubled by the unhappiest city.
  const LONGEST_WAIT = 32;

  it.each([['a paid town', 200_000], ['a town without money', 0]])('%s', (_, money) => {
    const world = town(money);
    const waited = new Map<number, number>();
    let steps = 0;
    let blocked = 0;
    for (let i = 0; i < 400; i++) {
      const next = world.getTick() + 1;
      const pass = next % ZONE_GROWTH_INTERVAL === 0;
      // The settlement of the same tick decides whether that pass may grow.
      const payday = (world.getElapsedDays() + 1) % DAYS_PER_MONTH === 0;
      // The tick refreshes these before its growth pass; inspectTile does the same before it asks.
      world.recomputeLandValueIfDirty();
      const before = pass && !payday
        ? [...world.getMap().getBuildings().iterBuildings()].map((b) => ({ id: b.id, was: JSON.stringify([b.level, b.density, b.structureRect]), blockers: growthBlockers(world, b) }))
        : [];
      world.tick();
      for (const { id, was, blockers } of before) {
        const b = world.getMap().getBuildings().getBuilding(id);
        if (b === null) continue; // merged
        const grew = JSON.stringify([b.level, b.density, b.structureRect]) !== was;
        if (grew) steps++;
        if (blockers.length > 0) blocked++;
        if (blockers.length > 0) expect(grew, `building ${id} grew at tick ${next} despite ${blockers.join()}`).toBe(false);
        waited.set(id, grew || blockers.length > 0 ? 0 : (waited.get(id) ?? 0) + 1);
        expect(waited.get(id)).toBeLessThanOrEqual(LONGEST_WAIT);
      }
    }
    // Neither check may pass because nothing happened.
    expect(blocked).toBeGreaterThan(100);
    if (money > 0) expect(steps).toBeGreaterThan(50);
  });
});
