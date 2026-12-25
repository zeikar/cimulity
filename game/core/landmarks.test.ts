import { describe, expect, it } from 'vitest';
import { executeClick, executeDrag, planAction } from '../engine/CommandDispatcher';
import { earnLandmarks } from '../engine/happinessTestTown';
import { inspectTile } from '../engine/inspectTile';
import { Tool } from '../tools/Tool';
import type { Building } from './Building';
import { NO_LANDMARK_PROGRESS, PARK_RESIDENTS_NEEDED, SKYSCRAPER_JOBS_NEEDED, landmarkProgress, landmarkReady } from './landmarks';
import { CITY, METROPOLIS, MILESTONES } from './milestones';
import { TileType, createTile } from './Tile';
import { World } from './World';
import { footprintCells } from './zoneGrowth';

const RICH = 10_000_000;

function metropolis(): World {
  const world = new World(40, 40, { regenerate: false });
  world.setMilestone(METROPOLIS);
  world.setMoney(RICH);
  return world;
}

/** A building on 2x2 tiles at the last level and density, for 200 people. Its street corner is the lower left tile. */
function add(world: World, type: Building['type'], x: number, y: number, rest: Partial<Building> = {}): void {
  const rect = rest.structureRect ?? { x, y, w: 2, h: 2 };
  const footprint = footprintCells(rect);
  for (const cell of footprint) world.getMap().setTile(cell.x, cell.y, createTile(cell.x, cell.y, `zone_${type}` as TileType));
  expect(world.getMap().getBuildings().addBuilding({ type, footprint, anchor: { x, y }, level: 5, density: 2, age: 0, abandoned: false, frontage: 'S', structureRect: rect, ...rest })).not.toBeNull();
}

function park(world: World, x: number, y: number): void {
  expect(executeClick(Tool.PARK, { x, y }, world).changedTiles).toHaveLength(1);
}

/** With a park at 4, 3. */
function earned(): World {
  const world = metropolis();
  earnLandmarks(world, 0, 0);
  return world;
}

const progress = (world: World) => landmarkProgress(world.getMap(), world.getStructureMap());
const standing = (world: World) => world.getStructureMap().getAllStructures().map(({ type }) => type).filter((type) => type !== 'park');

describe('landmarkProgress', () => {
  it('is nothing in a city without buildings, whatever parks it has', () => {
    const world = metropolis();
    park(world, 4, 3);
    expect(progress(world)).toEqual(NO_LANDMARK_PROGRESS);
  });

  it('counts the residents whose street corner is at most 4 tiles from a park', () => {
    const world = metropolis();
    add(world, 'residential', 10, 10);
    // From the corner at 10, 11.
    for (const at of [{ x: 15, y: 11 }, { x: 10, y: 16 }, { x: 5, y: 6 }]) {
      park(world, at.x, at.y);
      expect(progress(world).parkResidents).toBe(0);
    }
    park(world, 14, 15);
    expect(progress(world)).toEqual({ parkResidents: 200, skyscraperJobs: 0 });
    // A second park near them does not count them twice.
    park(world, 14, 14);
    expect(progress(world).parkResidents).toBe(200);
  });

  it('counts the jobs of shops and offices at High density only', () => {
    const world = metropolis();
    add(world, 'commercial', 10, 10);
    add(world, 'commercial', 20, 10, { density: 1 });
    add(world, 'industrial', 25, 10);
    park(world, 12, 12);
    expect(progress(world)).toEqual({ parkResidents: 0, skyscraperJobs: 200 });
  });

  it('leaves out what is abandoned', () => {
    const world = metropolis();
    add(world, 'residential', 10, 10, { abandoned: true });
    add(world, 'commercial', 13, 10, { abandoned: true });
    park(world, 12, 12);
    expect(progress(world)).toEqual(NO_LANDMARK_PROGRESS);
  });

  it('never falls because the city grows: homes far from parks change nothing, and two skyscrapers that merge keep their jobs', () => {
    const world = earned();
    const before = progress(world);
    expect(before).toEqual({ parkResidents: PARK_RESIDENTS_NEEDED, skyscraperJobs: SKYSCRAPER_JOBS_NEEDED });
    for (let x = 0; x < 30; x += 2) add(world, 'residential', x, 30);
    expect(progress(world)).toEqual(before);

    const merged = metropolis();
    add(merged, 'commercial', 30, 0, { structureRect: { x: 30, y: 0, w: 4, h: 2 } });
    expect(progress(merged).skyscraperJobs).toBe(before.skyscraperJobs);
  });
});

describe('landmarkReady', () => {
  it('asks for 2,000 residents near parks, or for 400 jobs in skyscrapers', () => {
    const garden = (parkResidents: number) => landmarkReady('botanical_garden', { parkResidents, skyscraperJobs: 9999 });
    const tower = (skyscraperJobs: number) => landmarkReady('sky_tower', { parkResidents: 9999, skyscraperJobs });
    expect([1999, 2000].map(garden)).toEqual([false, true]);
    expect([399, 400].map(tower)).toEqual([false, true]);
  });
});

describe('placing a landmark', () => {
  const at = { x: 20, y: 20 };
  const other = { x: 25, y: 20 };

  it('waits for a Metropolis that has earned it', () => {
    const world = earned();
    for (const [tier, reason] of MILESTONES.map((_, i) => [i, i <= CITY ? 'locked' : null] as const)) {
      world.setMilestone(tier);
      for (const tool of [Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER]) expect(planAction(tool, at, at, world).reason, `${tool} ${tier}`).toBe(reason);
    }
    for (const tool of [Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER]) {
      const poor = metropolis();
      // On a slope, whose price must not be named for what cannot be built.
      poor.getTerrain().unsafeSetVertexHeight(21, 21, 2);
      expect(planAction(tool, at, at, poor)).toMatchObject({ reason: 'locked', changes: 0, cost: 0, ground: [] });
      expect(executeClick(tool, at, poor).changedTiles).toEqual([]);
      expect(poor.getMoney()).toBe(RICH);
    }
  });

  it('costs 400,000, twice as much while the other one stands, and 400,000 again without it; nobody gets two of a kind', () => {
    const world = earned();
    const spent = (tool: Tool, tile = at) => {
      world.setMoney(RICH);
      const { cost, reason } = planAction(tool, tile, tile, world);
      expect(executeClick(tool, tile, world).changedTiles).toHaveLength(reason === null ? 9 : 0);
      expect(RICH - world.getMoney()).toBe(cost);
      return reason ?? cost;
    };
    expect(spent(Tool.SKY_TOWER)).toBe(400_000);
    expect(spent(Tool.SKY_TOWER, other)).toBe('locked');
    expect(spent(Tool.BOTANICAL_GARDEN, other)).toBe(800_000);
    expect(spent(Tool.BOTANICAL_GARDEN, { x: 30, y: 20 })).toBe('locked');
    executeClick(Tool.BULLDOZE, { x: 22, y: 22 }, world);
    executeClick(Tool.BULLDOZE, other, world);
    expect(standing(world)).toEqual([]);
    expect(spent(Tool.BOTANICAL_GARDEN)).toBe(400_000);
  });

  it('is refused by one missing coin', () => {
    const world = earned();
    world.setMoney(399_999);
    expect(planAction(Tool.SKY_TOWER, at, at, world)).toMatchObject({ reason: 'money', cost: 400_000 });
    world.setMoney(400_000);
    expect(planAction(Tool.SKY_TOWER, at, at, world).reason).toBeNull();
  });

  it('is asked for on that day only: what stands stays, and once bulldozed it has to be earned again', () => {
    const world = earned();
    executeClick(Tool.BOTANICAL_GARDEN, at, world);
    executeClick(Tool.BULLDOZE, { x: 4, y: 3 }, world);
    expect(progress(world).parkResidents).toBe(0);
    for (let i = 0; i < 30; i++) world.tick();
    expect(standing(world)).toEqual(['botanical_garden']);
    executeClick(Tool.BULLDOZE, at, world);
    expect(planAction(Tool.BOTANICAL_GARDEN, at, at, world).reason).toBe('locked');
  });

  it('takes the height of the road beside it, and the price has the ground', () => {
    const world = earned();
    const terrain = world.getTerrain();
    executeDrag(Tool.ROAD, { x: 18, y: 23 }, { x: 24, y: 23 }, world);
    const level = terrain.getVertexHeight(20, 23);
    for (let vx = 20; vx <= 23; vx++) terrain.unsafeSetVertexHeight(vx, 20, level + 1);
    world.setMoney(RICH);
    const plan = planAction(Tool.SKY_TOWER, at, at, world);
    expect(plan.groundCost).toBeGreaterThan(0);
    expect(plan).toMatchObject({ reason: null, cost: 400_000 + plan.groundCost });
    executeClick(Tool.SKY_TOWER, at, world);
    expect(RICH - world.getMoney()).toBe(plan.cost);
    for (let vy = 20; vy <= 23; vy++) for (let vx = 20; vx <= 23; vx++) expect(terrain.getVertexHeight(vx, vy)).toBe(level);
  });

  it('stretches every park of the city from 4 to 6 tiles while the Garden stands, also while paused', () => {
    const world = earned();
    park(world, 20, 32);
    const gain = (distance: number) => {
      world.recomputeLandValueIfDirty();
      return world.getLandValue().getValue(20 + distance, 32);
    };
    const look = () => ({ values: [1, 4, 5, 6, 7].map(gain), parkRadius: inspectTile(world, at)!.parkRadius });
    const before = look();
    expect(before.values.map((value) => value > 0)).toEqual([true, true, false, false, false]);
    expect(before.parkRadius).toBe(4);
    executeClick(Tool.BOTANICAL_GARDEN, at, world);
    const during = look();
    expect(during.values.map((value) => value > 0)).toEqual([true, true, true, true, false]);
    expect(during.values[0]).toBeGreaterThan(before.values[0]);
    expect(during.parkRadius).toBe(6);
    // It is no park itself.
    expect(world.getLandValue().getValue(at.x, at.y)).toBe(0);
    executeClick(Tool.BULLDOZE, at, world);
    expect(look()).toEqual(before);
  });
});
