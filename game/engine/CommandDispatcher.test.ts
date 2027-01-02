import { describe, it, expect, vi, afterEach } from 'vitest';
import { executeClick, executeDrag, planAction, applyCommands } from './CommandDispatcher';
import type { ActionPlan } from './CommandDispatcher';
import { earnLandmarks } from './happinessTestTown';
import { plannedReach } from './reach';
import { Tool } from '../tools/Tool';
import { World } from '../core/World';
import { coast } from '../core/testCoast';
import { BRIDGE_COST, BUS_STOP_COST, ROAD_COST, POWER_PLANT_COST, WATER_TOWER_COST, BULLDOZE_COST, RAIL_COST, SUBWAY_COST, TUNNEL_COST, POLICE_STATION_COST, FIRE_STATION_COST, HOSPITAL_COST, SCHOOL_COST, PARK_COST, CENTRAL_STATION_COST, CENTRAL_STATION_COST_GROWTH, POWER_PLANT_UPKEEP, ROAD_UPKEEP, STARTING_FUNDS, HAPPINESS_W_JOBS, HAPPINESS_W_BUDGET, BUDGET_W_STOCK, BUDGET_W_FLOW, BUDGET_DEFICIT_SPAN, SETTLEMENT_RESERVE, TERRAIN_COST, ZONE_COST, ZONE_GROWTH_INTERVAL, terrainPrice } from '../core/World';
import { TAX } from '../core/taxes';
import { TileType, createTile, isZoneType } from '../core/Tile';
import type { BuildingType } from '../core/Building';
import { MAX_ELEVATION, SEA_LEVEL, tileVertices, tilesTouching } from '../core/Terrain';
import { serializeWorld, deserializeWorldInto } from '../core/mapSerialization';
import { BUS_FROM, MILESTONES, RAIL_FROM, SUBWAY_FROM, requiredMilestone } from '../core/milestones';
import { isHarbour, isLandmark, isStructureType, structureFootprintSize } from '../core/StructureMap';
import { createRng } from '../core/prng';
import { classifyEmptyZoneSpawnBlock } from '../core/zoneGrowth';
import type { TileCoord } from '../types/coordinates';

/** Everything unlocked, so these tests exercise placement rules rather than the milestone locks. */
function unlocked(world: World): World {
  world.setMilestone(MILESTONES.length - 1);
  return world;
}

function makeWorld(size = 6): World {
  return unlocked(new World(size, size, { regenerate: false }));
}

describe('CommandDispatcher tile tools', () => {
  it('places roads on flat dry terrain and charges money', () => {
    const world = makeWorld();
    const before = world.getMoney();
    const result = executeClick(Tool.ROAD, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toEqual([{ x: 2, y: 2 }]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.ROAD);
    expect(world.getMoney()).toBeLessThan(before);
  });

  it('rejects zones on any-corner water', () => {
    const world = makeWorld();
    world.getTerrain().unsafeSetVertexHeight(1, 1, SEA_LEVEL);
    expect(executeClick(Tool.ZONE_RESIDENTIAL, { x: 1, y: 1 }, world).changedTiles).toEqual([]);
  });

  it('bridges a river with a road, which carries power, and bulldozes the bridge back to water', () => {
    const world = makeWorld(12);
    // Water in columns 4 to 7, one of its banks a corner higher.
    for (let y = 0; y <= 12; y++) for (const x of [5, 6, 7]) world.getTerrain().unsafeSetVertexHeight(x, y, SEA_LEVEL);
    executeClick(Tool.POWER_PLANT, { x: 0, y: 4 }, world);
    world.setMoney(1000);
    const [start, end] = [{ x: 2, y: 5 }, { x: 10, y: 5 }];
    const plan = planAction(Tool.ROAD, start, end, world);
    expect(plan).toMatchObject({ reason: null, tiles: 9, changes: 9, bridges: 4, cost: 5 * ROAD_COST + 4 * BRIDGE_COST, ground: [], toLand: [] });
    executeDrag(Tool.ROAD, start, end, world);
    expect(world.getMoney()).toBe(1000 - plan.cost);
    expect(world.getPowerMap().isPowered(10, 5)).toBe(true);
    expect([4, 5, 6, 7, 8].map((x) => world.isBridge(x, 5))).toEqual([true, true, true, true, false]);

    // The water under a bridge stays, whatever is done beside it.
    executeDrag(Tool.TERRAIN_UP, { x: 5, y: 3 }, { x: 6, y: 7 }, world);
    expect(world.isBridge(5, 5) && world.canBuildRoadAt(5, 5)).toBe(true);
    // Also at its end, where a single corner is in the water.
    const pond = makeWorld(12);
    pond.getTerrain().unsafeSetVertexHeight(5, 5, SEA_LEVEL);
    executeDrag(Tool.ROAD, { x: 2, y: 5 }, { x: 8, y: 5 }, pond);
    expect([4, 5].map((x) => pond.isBridge(x, 5))).toEqual([true, true]);
    executeClick(Tool.TERRAIN_UP, { x: 4, y: 4 }, pond);
    expect([4, 5].map((x) => pond.isBridge(x, 5))).toEqual([true, true]);

    // Bulldozing takes what is left, also when that is nothing.
    world.setMoney(0);
    expect(planAction(Tool.BULLDOZE, { x: 5, y: 5 }, { x: 6, y: 5 }, world)).toMatchObject({ reason: null, cost: 2 * BULLDOZE_COST, bridges: 0 });
    executeDrag(Tool.BULLDOZE, { x: 5, y: 5 }, { x: 6, y: 5 }, world);
    expect([5, 6].map((x) => world.getMap().getTile(x, 5)!.type)).toEqual([TileType.GRASS, TileType.GRASS]);
    expect(world.isWater(5, 5)).toBe(true);
    expect(world.getPowerMap().isPowered(10, 5)).toBe(false);
    expect(deserializeWorldInto(new World(12, 12, { regenerate: false }), serializeWorld(world))).toBe(true);
  });

  it('planAction preview, returns ToolPreview struct for terrain tools without mutating', () => {
    const world = makeWorld();
    const preview = planAction(Tool.TERRAIN_UP, { x: 0, y: 0 }, { x: 1, y: 1 }, world).preview;
    // The neighbours change too, except beyond the map edge.
    expect(preview.pathTiles).toHaveLength(9);
    expect(preview.pathTiles).toContainEqual({ x: 2, y: 2 });
    expect(preview.rejected).toEqual([]);
    expect(preview.allOrNothingBlocked).toBe(false);
    expect(world.getTerrain().getVertexHeight(0, 0)).toBe(1);
  });

  it('planAction(ROAD) on a 3-tile path with one tile of park flags allOrNothingBlocked and reports rejection without mutation', () => {
    const world = makeWorld(8);
    executeClick(Tool.PARK, { x: 1, y: 0 }, world);
    const preview = planAction(Tool.ROAD, { x: 0, y: 0 }, { x: 2, y: 0 }, world).preview;
    expect(preview.pathTiles).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]);
    expect(preview.rejected).toContainEqual({ x: 1, y: 0 });
    expect(preview.allOrNothingBlocked).toBe(true);
    // No mutation.
    expect(world.getMap().getTile(0, 0)?.type).toBe(TileType.GRASS);
  });

  it('planAction(ZONE_RESIDENTIAL) on a 2x2 rect with one water tile reports rejection without all-or-nothing block', () => {
    const world = makeWorld(8);
    // Sink one corner of tile (1,1) to SEA_LEVEL → tile (1,1) is water, (0,0)/(1,0)/(0,1) remain dry.
    world.getTerrain().unsafeSetVertexHeight(2, 2, SEA_LEVEL);
    const heightBefore = world.getTerrain().getVertexHeight(2, 2);
    const preview = planAction(Tool.ZONE_RESIDENTIAL, { x: 0, y: 0 }, { x: 1, y: 1 }, world).preview;
    expect(preview.pathTiles.length).toBe(4);
    expect(preview.rejected).toContainEqual({ x: 1, y: 1 });
    expect(preview.allOrNothingBlocked).toBe(false);
    expect(world.getTerrain().getVertexHeight(2, 2)).toBe(heightBefore);
  });

  it('returns empty changedTiles when player cannot afford the command cost', () => {
    // Drain the treasury so ROAD placement (ROAD_COST=10) fails.
    const world = makeWorld();
    world.trySpend(world.getMoney()); // drain to 0
    const result = executeClick(Tool.ROAD, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).not.toBe(TileType.ROAD);
  });

  it('executeDrag returns empty result when all drag tiles are out of bounds', () => {
    const world = makeWorld(4);
    // Drag to an entirely OOB tile coordinate; filter removes it, tiles=[].
    const result = executeDrag(Tool.ROAD, { x: 10, y: 10 }, { x: 11, y: 10 }, world);
    expect(result.changedTiles).toEqual([]);
  });
});

describe('CommandDispatcher terrain vertex edits', () => {
  it('TERRAIN_UP raises the clicked tile vertices and redraws touched tiles', () => {
    const world = makeWorld();
    const result = executeClick(Tool.TERRAIN_UP, { x: 2, y: 2 }, world);
    expect(world.getTerrain().getTileCornerHeights(2, 2)).toEqual({
      topH: 2,
      rightH: 2,
      bottomH: 2,
      leftH: 2,
    });
    expect(result.changedTiles).toEqual(
      expect.arrayContaining([
        { x: 2, y: 2 },
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ])
    );
  });

  it('TERRAIN_DOWN converts touched DIRT tiles to GRASS when any corner reaches sea level', () => {
    const world = makeWorld();
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.DIRT));
    const result = executeClick(Tool.TERRAIN_DOWN, { x: 2, y: 2 }, world);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
    expect(world.isWater(2, 2)).toBe(true);
    expect(result.changedTiles).toContainEqual({ x: 2, y: 2 });
  });

  it('partial apply skips invalid vertices and still applies later valid vertices in row-major order', () => {
    const world = makeWorld();
    for (let vy = 1; vy <= 4; vy++) {
      for (let vx = 1; vx <= 4; vx++) {
        world.getTerrain().unsafeSetVertexHeight(vx, vy, 5);
      }
    }
    world.getTerrain().unsafeSetVertexHeight(2, 2, MAX_ELEVATION);
    const result = executeClick(Tool.TERRAIN_UP, { x: 2, y: 2 }, world);
    expect(world.getTerrain().getVertexHeight(2, 2)).toBe(MAX_ELEVATION);
    expect(world.getTerrain().getVertexHeight(3, 2)).toBe(6);
    expect(world.getTerrain().getVertexHeight(2, 3)).toBe(6);
    expect(world.getTerrain().getVertexHeight(3, 3)).toBe(6);
    expect(result.changedTiles.length).toBeGreaterThan(0);
  });

  it('drag edits the deduped vertex rectangle once per vertex', () => {
    const world = makeWorld();
    const result = executeDrag(Tool.TERRAIN_UP, { x: 0, y: 0 }, { x: 1, y: 0 }, world);
    for (const [vx, vy] of [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]] as const) {
      expect(world.getTerrain().getVertexHeight(vx, vy)).toBe(2);
    }
    expect(result.changedTiles).toContainEqual({ x: 0, y: 0 });
    expect(result.changedTiles).toContainEqual({ x: 1, y: 0 });
  });
});

describe('the price of shaping land', () => {
  const at = { x: 3, y: 3 };

  it('is all or nothing: refused at one coin less', () => {
    for (const milestone of MILESTONES.keys()) {
      if (milestone === 0) continue;
      const world = new World(8, 8, { regenerate: false });
      world.setMilestone(milestone);
      const cost = 9 * TERRAIN_COST[milestone];
      world.setMoney(cost - 1);
      const before = serializeWorld(world);
      const poor = planAction(Tool.TERRAIN_UP, at, at, world);
      expect(poor).toMatchObject({ reason: 'money', cost, changes: 9 });
      expect(poor.preview.rejected).toHaveLength(9);
      expect(executeClick(Tool.TERRAIN_UP, at, world).changedTiles).toEqual([]);
      expect(serializeWorld(world)).toBe(before);
      world.setMoney(cost);
      expect(planAction(Tool.TERRAIN_UP, at, at, world).reason).toBeNull();
      expect(executeClick(Tool.TERRAIN_UP, at, world).changedTiles).toHaveLength(9);
      // No reserve from Village on.
      expect(world.getMoney()).toBe(0);
    }
  });

  it('leaves a Settlement its reserve, and only terrain work has to', () => {
    const world = new World(8, 8, { regenerate: false });
    const cost = 9 * TERRAIN_COST[0];
    world.setMoney(SETTLEMENT_RESERVE + cost - 1);
    const plan = planAction(Tool.TERRAIN_UP, at, at, world);
    expect(plan).toMatchObject({ reason: 'reserve', cost });
    expect(plan.preview.rejected).toEqual(plan.preview.pathTiles);
    expect(executeClick(Tool.TERRAIN_UP, at, world).changedTiles).toEqual([]);
    world.setMoney(SETTLEMENT_RESERVE + cost);
    expect(executeClick(Tool.TERRAIN_UP, at, world).changedTiles).toHaveLength(9);
    expect(world.getMoney()).toBe(SETTLEMENT_RESERVE);
    expect(executeClick(Tool.ROAD, { x: 7, y: 7 }, world).changedTiles).toHaveLength(1);
    // More than the whole treasury is no matter of the reserve.
    world.setMoney(cost - 1);
    expect(planAction(Tool.TERRAIN_UP, at, at, world).reason).toBe('money');
  });

  it('leaves the reserve open to the ground under a road or a building, and to the walls of a zone', () => {
    const world = new World(8, 8, { regenerate: false });
    const uneven = () => {
      world.getTerrain().unsafeSetVertexHeight(4, 4, 2);
      world.getMap().setTile(3, 2, createTile(3, 2, TileType.ROAD));
    };
    for (const [tool, price, shaped] of [[Tool.ROAD, 10, 4], [Tool.ZONE_RESIDENTIAL, ZONE_COST, 1], [Tool.POWER_PLANT, POWER_PLANT_COST, 4]] as const) {
      world.reset({ regenerate: false });
      uneven();
      const groundCost = shaped * TERRAIN_COST[0], cost = price + groundCost;
      world.setMoney(price + 4 * TERRAIN_COST[0]);
      expect(planAction(Tool.TERRAIN_LEVEL, at, at, world).reason, tool).toBe('reserve');
      expect(executeClick(Tool.TERRAIN_LEVEL, at, world).changedTiles, tool).toEqual([]);
      world.setMoney(cost);
      expect(planAction(tool, at, at, world), tool).toMatchObject({ reason: null, cost, groundCost });
      expect(executeClick(tool, at, world).changedTiles.length, tool).toBeGreaterThan(0);
      expect(world.getMoney(), tool).toBe(0);

      // One coin less, and neither the ground nor what is on it comes.
      world.reset({ regenerate: false });
      uneven();
      world.setMoney(cost - 1);
      const before = serializeWorld(world);
      expect(planAction(tool, at, at, world), tool).toMatchObject({ reason: 'money', cost, groundCost });
      expect(executeClick(tool, at, world).changedTiles, tool).toEqual([]);
      expect(serializeWorld(world), tool).toBe(before);
    }
  });

  it('shows the dragged box where nothing would change', () => {
    const { preview, changes, cost, reason } = planAction(Tool.TERRAIN_LEVEL, at, { x: 4, y: 4 }, makeWorld(8));
    expect({ changes, cost, reason }).toEqual({ changes: 0, cost: 0, reason: 'ground' });
    expect(preview.pathTiles).toHaveLength(4);
  });

  it('has one entry for each tier, never lower than the one before', () => {
    expect(TERRAIN_COST).toHaveLength(MILESTONES.length);
    expect([...TERRAIN_COST].sort((a, b) => a - b)).toEqual(TERRAIN_COST);
  });
});

describe('CommandDispatcher POWER_PLANT placement', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places 4 POWER_PLANT tiles, registers structure, and deducts POWER_PLANT_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    // 4 tiles changed.
    expect(result.changedTiles).toHaveLength(4);
    expect(result.changedTiles).toContainEqual({ x: 2, y: 2 });
    expect(result.changedTiles).toContainEqual({ x: 3, y: 2 });
    expect(result.changedTiles).toContainEqual({ x: 2, y: 3 });
    expect(result.changedTiles).toContainEqual({ x: 3, y: 3 });
    // All 4 cells are POWER_PLANT.
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        expect(world.getMap().getTile(2 + dx, 2 + dy)?.type).toBe(TileType.POWER_PLANT);
      }
    }
    // StructureMap registered.
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getStructureMap().getStructureAt(3, 3)).not.toBeNull();
    // Cost deducted.
    expect(world.getMoney()).toBe(before - POWER_PLANT_COST);
  });

  it('post-apply power recompute: a road connected to the plant is isPowered immediately (no tick)', () => {
    const world = makeWorld8();
    // Place the plant at (2,2).
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    // Place a road adjacent to the plant at (1,2) — orthogonally adjacent to plant cell (2,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    // The road should be powered immediately without any tick.
    expect(world.getPowerMap().isPowered(1, 2)).toBe(true);
  });

  it('insufficient funds → no tile writes, no structure, no cost deducted', () => {
    const world = makeWorld8();
    world.trySpend(world.getMoney()); // drain to 0
    const before = world.getMoney();
    const result = executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    expect(world.getMoney()).toBe(before);
  });

  it('drag from (5,5) to (10,10) behaves identically to click at (5,5)', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    // executeDrag collapses to [start] via pathForTool(POWER_PLANT).
    const result = executeDrag(Tool.POWER_PLANT, { x: 5, y: 5 }, { x: 10, y: 10 }, world);
    // (5,5) anchor — (6,6) is the SE corner; both must be in-bounds on 8×8.
    expect(result.changedTiles).toHaveLength(4);
    expect(world.getStructureMap().getStructureAt(5, 5)).not.toBeNull();
    expect(world.getMoney()).toBe(before - POWER_PLANT_COST);
  });

  it('placing a road adjacent to an existing plant makes that road isPowered immediately (no tick)', () => {
    const world = makeWorld8();
    // Plant at (2,2)–(3,3).
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    // Road adjacent to plant: (4,2) is orthogonally adjacent to plant cell (3,2).
    executeClick(Tool.ROAD, { x: 4, y: 2 }, world);
    expect(world.getPowerMap().isPowered(4, 2)).toBe(true);
  });
});

describe('CommandDispatcher POWER_PLANT removal (bulldoze)', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  function placePlant(world: World, ax: number, ay: number): void {
    executeClick(Tool.POWER_PLANT, { x: ax, y: ay }, world);
  }

  it('bulldozing NW cell writes 4 DIRT, removes structure, deducts BULLDOZE_COST once', () => {
    const world = makeWorld8();
    placePlant(world, 2, 2);
    const before = world.getMoney();
    const result = executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    // 4 tiles should change to DIRT.
    expect(result.changedTiles).toHaveLength(4);
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        expect(world.getMap().getTile(2 + dx, 2 + dy)?.type).toBe(TileType.DIRT);
      }
    }
    // Structure removed.
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    expect(world.getStructureMap().getStructureAt(3, 3)).toBeNull();
    // Cost deducted once.
    expect(world.getMoney()).toBe(before - BULLDOZE_COST);
  });

  it('bulldozing SE cell behaves identically (whole-footprint atomicity)', () => {
    const world = makeWorld8();
    placePlant(world, 2, 2);
    const before = world.getMoney();
    const result = executeClick(Tool.BULLDOZE, { x: 3, y: 3 }, world);
    expect(result.changedTiles).toHaveLength(4);
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    expect(world.getMoney()).toBe(before - BULLDOZE_COST);
  });

  it('bulldoze removal triggers post-apply recompute — powered road loses power immediately', () => {
    const world = makeWorld8();
    // Plant at (2,2). Road adjacent at (1,2).
    placePlant(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getPowerMap().isPowered(1, 2)).toBe(true);
    // Remove the plant.
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(world.getPowerMap().isPowered(1, 2)).toBe(false);
  });

  it('drag-rect covering 3 plant cells + 1 grass → 4 DIRT, structure removed, BULLDOZE_COST once', () => {
    const world = makeWorld8();
    placePlant(world, 2, 2);
    const before = world.getMoney();
    const result = executeDrag(Tool.BULLDOZE, { x: 2, y: 2 }, { x: 3, y: 3 }, world);
    // All 4 plant cells replaced with DIRT.
    expect(result.changedTiles).toHaveLength(4);
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        expect(world.getMap().getTile(2 + dx, 2 + dy)?.type).toBe(TileType.DIRT);
      }
    }
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    // Cost charged once for one plant.
    expect(world.getMoney()).toBe(before - BULLDOZE_COST);
  });

  it('drag-rect covering two adjacent plants → 8 DIRT, both structures removed, BULLDOZE_COST × 2', () => {
    const world = makeWorld8();
    placePlant(world, 0, 0);
    placePlant(world, 0, 2);
    const before = world.getMoney();
    const result = executeDrag(Tool.BULLDOZE, { x: 0, y: 0 }, { x: 1, y: 3 }, world);
    // 8 plant cells → 8 DIRT.
    expect(result.changedTiles).toHaveLength(8);
    expect(world.getStructureMap().getStructureAt(0, 0)).toBeNull();
    expect(world.getStructureMap().getStructureAt(0, 2)).toBeNull();
    expect(world.getMoney()).toBe(before - BULLDOZE_COST * 2);
  });

  it('bulldozing a road tile dirties power — orphan side loses power immediately (regression guard)', () => {
    const world = makeWorld8();
    // Plant at (0,0). Road chain: (2,0),(3,0),(4,0). Road at (2,0) bridges from plant.
    placePlant(world, 0, 0);
    executeClick(Tool.ROAD, { x: 2, y: 0 }, world);
    executeClick(Tool.ROAD, { x: 3, y: 0 }, world);
    executeClick(Tool.ROAD, { x: 4, y: 0 }, world);
    // (2,0) is adjacent to plant cell (1,0), so the whole chain is powered.
    expect(world.getPowerMap().isPowered(4, 0)).toBe(true);
    // Bulldoze the bridge road at (2,0) — (3,0) and (4,0) lose power.
    executeClick(Tool.BULLDOZE, { x: 2, y: 0 }, world);
    expect(world.getPowerMap().isPowered(4, 0)).toBe(false);
  });
});

describe('CommandDispatcher WATER_TOWER placement', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places 1 WATER_TOWER tile, registers structure, and deducts WATER_TOWER_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(1);
    expect(result.changedTiles).toContainEqual({ x: 2, y: 2 });
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.WATER_TOWER);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(before - WATER_TOWER_COST);
  });

  it('post-apply water recompute: a road connected to the tower is isWatered immediately (no tick)', () => {
    const world = makeWorld8();
    executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    // Road adjacent to tower at (1,2) — orthogonally adjacent to tower cell (2,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getWaterMap().isWatered(1, 2)).toBe(true);
  });

  it('insufficient funds → no tile writes, no structure, no cost deducted', () => {
    const world = makeWorld8();
    world.trySpend(world.getMoney()); // drain to 0
    const before = world.getMoney();
    const result = executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    expect(world.getMoney()).toBe(before);
  });

  it('drag from (5,5) to (10,10) behaves identically to click at (5,5)', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeDrag(Tool.WATER_TOWER, { x: 5, y: 5 }, { x: 10, y: 10 }, world);
    expect(result.changedTiles).toHaveLength(1);
    expect(world.getStructureMap().getStructureAt(5, 5)).not.toBeNull();
    expect(world.getMoney()).toBe(before - WATER_TOWER_COST);
  });

  it('placing a road adjacent to an existing tower makes that road isWatered immediately (no tick)', () => {
    const world = makeWorld8();
    executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    // Road adjacent: (3,2) is orthogonally adjacent to tower cell (2,2).
    executeClick(Tool.ROAD, { x: 3, y: 2 }, world);
    expect(world.getWaterMap().isWatered(3, 2)).toBe(true);
  });

  it('INDEPENDENCE GUARD: placing a water tower does NOT change getPowerMap() — road adjacent only to tower is NOT isPowered', () => {
    const world = makeWorld8();
    executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    // Road is watered (connected to tower via road network)
    expect(world.getWaterMap().isWatered(1, 2)).toBe(true);
    // But NOT powered — no power plant exists
    expect(world.getPowerMap().isPowered(1, 2)).toBe(false);
  });

  it('INDEPENDENCE GUARD: placing a power plant does NOT change getWaterMap() — road adjacent only to plant is NOT isWatered', () => {
    const world = makeWorld8();
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getPowerMap().isPowered(1, 2)).toBe(true);
    // NOT watered — no water tower exists
    expect(world.getWaterMap().isWatered(1, 2)).toBe(false);
  });
});

describe('CommandDispatcher WATER_TOWER removal (bulldoze)', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  function placeTower(world: World, ax: number, ay: number): void {
    executeClick(Tool.WATER_TOWER, { x: ax, y: ay }, world);
  }

  it('bulldozing the single cell writes 1 DIRT, removes structure, deducts BULLDOZE_COST once', () => {
    const world = makeWorld8();
    placeTower(world, 2, 2);
    const before = world.getMoney();
    const result = executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(1);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.DIRT);
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    expect(world.getMoney()).toBe(before - BULLDOZE_COST);
  });

  it('bulldoze removal triggers post-apply recompute — watered road loses water immediately', () => {
    const world = makeWorld8();
    placeTower(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getWaterMap().isWatered(1, 2)).toBe(true);
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(world.getWaterMap().isWatered(1, 2)).toBe(false);
  });

  it('SOURCE-SELECTION GUARD: bulldozing a tower does not deprive power from a road that was only connected to a plant', () => {
    const world = makeWorld8();
    // Plant at (4,0): cells (4,0),(5,0),(4,1),(5,1). Road at (3,0): adjacent to plant cell (4,0).
    executeClick(Tool.POWER_PLANT, { x: 4, y: 0 }, world);
    // Tower at (0,0): cells (0,0),(1,0),(0,1),(1,1). Road at (3,0) is NOT adjacent to tower.
    placeTower(world, 0, 0);
    executeClick(Tool.ROAD, { x: 3, y: 0 }, world);
    expect(world.getPowerMap().isPowered(3, 0)).toBe(true);
    // Bulldoze the tower — both maps are recomputed (shared exclusion-set coupling), but
    // source-selection is independent: the tower was never a power source, so the road
    // remains powered by the plant after both maps drain.
    executeClick(Tool.BULLDOZE, { x: 0, y: 0 }, world);
    expect(world.getPowerMap().isPowered(3, 0)).toBe(true);
  });
});

describe('CommandDispatcher POLICE_STATION placement + service dirty-marking', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places a 2×2 POLICE_STATION, registers structure, and deducts POLICE_STATION_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(4);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.POLICE_STATION);
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.POLICE_STATION);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(before - POLICE_STATION_COST);
  });

  it('placing a police station marks service dirty: an adjacent road has non-zero coverage immediately (no tick)', () => {
    const world = makeWorld8();
    executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    // Road at (1,2) is orthogonally adjacent to station footprint cell (2,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);
  });

  it('placing AND removing a road marks service dirty: a previously-covered cell loses coverage', () => {
    const world = makeWorld8();
    executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    // Station footprint is (2,2)..(3,3). Road (1,2) is adjacent to station cell (2,2) → seeded.
    // Road (0,2) is NOT adjacent to any station cell — it is covered ONLY by reaching the
    // station through (1,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 0, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(0, 2)).toBeGreaterThan(0);
    // Bulldoze the connecting road (1,2): (0,2) is now disconnected from the station.
    executeClick(Tool.BULLDOZE, { x: 1, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(0, 2)).toBe(0);
  });

  it('bulldozing a police station removes coverage from a previously-covered road immediately', () => {
    const world = makeWorld8();
    executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(1, 2)).toBe(0);
  });
});

describe('planAction preview of POLICE_STATION', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('POLICE_STATION over a valid flat area → pathTiles has the 2×2 footprint, rejected empty', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.POLICE_STATION, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.pathTiles).toContainEqual({ x: 2, y: 2 });
    expect(preview.pathTiles).toContainEqual({ x: 3, y: 3 });
    expect(preview.rejected).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
  });

  it('POLICE_STATION on non-flat ground → whole 2×2 footprint is rejected', () => {
    const world = makeWorld8();
    world.getTerrain().unsafeSetVertexHeight(3, 3, 0); // SEA_LEVEL — makes the footprint non-flat
    const preview = planAction(Tool.POLICE_STATION, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.rejected).toHaveLength(4);
  });
});

describe('CommandDispatcher FIRE_STATION placement + service dirty-marking', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places a 2×2 FIRE_STATION, registers structure, and deducts FIRE_STATION_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.FIRE_STATION, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(4);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.FIRE_STATION);
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.FIRE_STATION);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(before - FIRE_STATION_COST);
  });

  it('placing a fire station marks fire dirty: an adjacent road has non-zero fire coverage immediately (no tick)', () => {
    const world = makeWorld8();
    executeClick(Tool.FIRE_STATION, { x: 2, y: 2 }, world);
    // Road at (1,2) is orthogonally adjacent to station footprint cell (2,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getFireCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);
  });
});

describe('planAction preview of FIRE_STATION', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('FIRE_STATION over a valid flat area → pathTiles has the 2×2 footprint, rejected empty', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.FIRE_STATION, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.pathTiles).toContainEqual({ x: 2, y: 2 });
    expect(preview.pathTiles).toContainEqual({ x: 3, y: 3 });
    expect(preview.rejected).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
  });

  it('FIRE_STATION on non-flat ground → whole 2×2 footprint is rejected', () => {
    const world = makeWorld8();
    world.getTerrain().unsafeSetVertexHeight(3, 3, 0); // SEA_LEVEL — makes the footprint non-flat
    const preview = planAction(Tool.FIRE_STATION, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.rejected).toHaveLength(4);
  });
});

describe('cross-source coverage isolation', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('placing a fire station via FIRE_STATION tool does NOT add police coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.FIRE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a police station via POLICE_STATION tool does NOT add fire coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getFireCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a hospital via HOSPITAL tool does NOT add police coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.HOSPITAL, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a hospital via HOSPITAL tool does NOT add fire coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.HOSPITAL, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getFireCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a police station via POLICE_STATION tool does NOT add hospital coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getHospitalCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a fire station via FIRE_STATION tool does NOT add hospital coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.FIRE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getHospitalCoverageMap().getCoverage(1, 2)).toBe(0);
  });
});

describe('CommandDispatcher HOSPITAL placement + dirty-marking', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places a 2×2 HOSPITAL, registers structure, and deducts HOSPITAL_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.HOSPITAL, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(4);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.HOSPITAL);
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.HOSPITAL);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(before - HOSPITAL_COST);
  });

  it('placing a hospital marks hospital dirty: an adjacent road has non-zero hospital coverage immediately (no tick)', () => {
    const world = makeWorld8();
    executeClick(Tool.HOSPITAL, { x: 2, y: 2 }, world);
    // Road at (1,2) is orthogonally adjacent to hospital footprint cell (2,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getHospitalCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);
  });
});

describe('planAction preview of HOSPITAL', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('HOSPITAL over a valid flat area → pathTiles has the 2×2 footprint, rejected empty', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.HOSPITAL, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.pathTiles).toContainEqual({ x: 2, y: 2 });
    expect(preview.pathTiles).toContainEqual({ x: 3, y: 3 });
    expect(preview.rejected).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
  });

  it('HOSPITAL on non-flat ground → whole 2×2 footprint is rejected', () => {
    const world = makeWorld8();
    world.getTerrain().unsafeSetVertexHeight(3, 3, 0); // SEA_LEVEL — makes the footprint non-flat
    const preview = planAction(Tool.HOSPITAL, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.rejected).toHaveLength(4);
  });
});

describe('planAction preview of WATER_TOWER', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('WATER_TOWER over a valid flat cell → pathTiles has 1 footprint cell, rejected empty', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.WATER_TOWER, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toEqual([
      { x: 2, y: 2 },
    ]);
    expect(preview.rejected).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
  });

  it('WATER_TOWER on non-flat ground → pathTiles has 1 cell AND rejected equals that 1 cell', () => {
    const world = makeWorld8();
    world.getTerrain().unsafeSetVertexHeight(3, 3, 0); // SEA_LEVEL — makes cell (2,2) non-flat
    const preview = planAction(Tool.WATER_TOWER, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    const expectedFootprint = [
      { x: 2, y: 2 },
    ];
    expect(preview.pathTiles).toEqual(expectedFootprint);
    expect(preview.rejected).toEqual(expectedFootprint);
  });
});

describe('CommandDispatcher applyCommands invariant throws', () => {
  it('place-structure throws when addStructure returns null (footprint already occupied)', () => {
    // Place a plant via the normal tool path so the cells are occupied in StructureMap.
    const world = unlocked(new World(8, 8, { regenerate: false }));
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    // Confirm the structure is registered.
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();

    // Craft a place-structure command that overlaps the existing plant.
    // applyCommands will call addStructure on already-occupied cells → returns null → invariant throw.
    const cmd = { kind: 'place-structure' as const, x: 2, y: 2, structureType: 'power_plant' as const };
    expect(() => applyCommands([cmd], world)).toThrow(/invariant/i);
  });

  it('remove-structure throws when structureId does not exist in StructureMap', () => {
    // World with no structures at all — id 999 will not be found.
    const world = unlocked(new World(8, 8, { regenerate: false }));

    const cmd = { kind: 'remove-structure' as const, structureId: 999 };
    expect(() => applyCommands([cmd], world)).toThrow(/invariant/i);
  });

  it('a vertex-edit that breaks the step throws before anything is paid or built', () => {
    const world = makeWorld();
    const before = serializeWorld(world);
    const ground = { kind: 'vertex-edit' as const, direction: 'level' as const, writes: [{ vx: 1, vy: 1, height: 2 }, { vx: 4, vy: 4, height: 5 }] };
    const road = { kind: 'tile' as const, x: 0, y: 0, tile: createTile(0, 0, TileType.ROAD) };
    expect(() => applyCommands([road, ground], world)).toThrow(/invariant/i);
    expect(serializeWorld(world)).toBe(before);
  });
});

describe('planAction preview of a click', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('POWER_PLANT over a valid flat 2×2 → pathTiles has 4 footprint cells, rejected empty', () => {
    const world = makeWorld8();
    // Default world is flat grass — the structure-placement classifier accepts anchor (2,2).
    const preview = planAction(Tool.POWER_PLANT, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toEqual([
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ]);
    expect(preview.rejected).toEqual([]);
    // No mutation: tile remains GRASS.
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
  });

  it('POWER_PLANT on non-flat ground (classifier rejects) → pathTiles has 4 cells AND rejected equals all 4', () => {
    const world = makeWorld8();
    // Sink one corner of the footprint below SEA_LEVEL so the slab is not flat+dry.
    world.getTerrain().unsafeSetVertexHeight(3, 3, SEA_LEVEL);
    const preview = planAction(Tool.POWER_PLANT, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    const expectedFootprint = [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ];
    expect(preview.pathTiles).toEqual(expectedFootprint);
    expect(preview.rejected).toEqual(expectedFootprint);
  });

  it('ROAD over a buildable tile → pathTiles length 1, rejected empty', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.ROAD, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    expect(preview.pathTiles).toEqual([{ x: 3, y: 3 }]);
    expect(preview.rejected).toEqual([]);
  });

  it('ROAD over zoned land (which it takes) → pathTiles [tile], rejected EMPTY', () => {
    const world = makeWorld8();
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 3 }, world);
    const preview = planAction(Tool.ROAD, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    expect(preview.pathTiles).toEqual([{ x: 3, y: 3 }]);
    expect(preview.rejected).toEqual([]);
  });

  it('ROAD over an existing ROAD tile (classifier returns skip, not reject) → pathTiles [tile], rejected EMPTY', () => {
    const world = makeWorld8();
    // Pre-place a road so classifyRoadTile returns 'skip' (not 'reject').
    executeClick(Tool.ROAD, { x: 3, y: 3 }, world);
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.ROAD);
    const preview = planAction(Tool.ROAD, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    expect(preview.pathTiles).toEqual([{ x: 3, y: 3 }]);
    expect(preview.rejected).toEqual([]);
  });

  it('SELECT → empty preview', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.SELECT, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    expect(preview.pathTiles).toEqual([]);
    expect(preview.rejected).toEqual([]);
    expect(preview.allOrNothingBlocked).toBe(false);
    expect(preview.affectedBuildingIds.size).toBe(0);
  });

  it('out-of-bounds tile → empty preview', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.ROAD, { x: 99, y: 99 }, { x: 99, y: 99 }, world).preview;
    expect(preview.pathTiles).toEqual([]);
    expect(preview.rejected).toEqual([]);
    expect(preview.allOrNothingBlocked).toBe(false);
    expect(preview.affectedBuildingIds.size).toBe(0);
  });

  it('BULLDOZE hovering a power-plant cell → pathTiles equals the full 4-cell structure footprint', () => {
    const world = makeWorld8();
    // Place a plant at anchor (2,2): footprint cells (2,2),(3,2),(2,3),(3,3).
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    const expectedFootprint = [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ];
    // Hover over the SE cell — should expand to the full footprint via buildToolPreview.
    const preview = planAction(Tool.BULLDOZE, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    expect(preview.pathTiles).toEqual(expect.arrayContaining(expectedFootprint));
    expect(preview.pathTiles).toHaveLength(4);
    // No mutation: structure still present.
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
  });

  it('BULLDOZE over empty ground → pathTiles is [tile] (1 cell)', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.BULLDOZE, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    expect(preview.pathTiles).toEqual([{ x: 3, y: 3 }]);
  });
});

describe('planAction preview of a drag: BULLDOZE structure-footprint expansion', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('planAction preview, BULLDOZE over a single plant cell → pathTiles equals the full 4-cell footprint', () => {
    const world = makeWorld8();
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    // Drag from one plant cell to itself (mirrors onDragPreview(tile,tile) on pointerdown).
    const preview = planAction(Tool.BULLDOZE, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview;
    const expected = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }];
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.pathTiles).toEqual(expect.arrayContaining(expected));
    // No mutation.
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
  });

  it('planAction preview, BULLDOZE over empty ground → pathTiles is [tile]', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.BULLDOZE, { x: 1, y: 1 }, { x: 1, y: 1 }, world).preview;
    expect(preview.pathTiles).toEqual([{ x: 1, y: 1 }]);
  });
});

describe('CommandDispatcher fire coverage dirty-fanout (non-placement regression)', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  /**
   * Seed a fire station directly via addStructure (no Tool.FIRE_STATION yet — Task 5).
   * This mirrors what a hydrated save would produce. After seeding we MUST call
   * markFireDirty + recomputeFire to establish a KNOWN-FRESH baseline, otherwise
   * the FireCoverageMap is still all-zeros and assertions pass vacuously.
   */
  function seedFireStation(world: World, ax: number, ay: number): void {
    const map = world.getMap();
    // Write the four FIRE_STATION tiles so the map has the correct tile types.
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        map.setTile(ax + dx, ay + dy, { x: ax + dx, y: ay + dy, type: TileType.FIRE_STATION, level: 0 });
      }
    }
    world.getStructureMap().addStructure({
      type: 'fire_station',
      anchor: { x: ax, y: ay },
      footprint: [
        { x: ax,     y: ay     },
        { x: ax + 1, y: ay     },
        { x: ax,     y: ay + 1 },
        { x: ax + 1, y: ay + 1 },
      ],
    });
    // Establish a KNOWN-FRESH fire map baseline before any assertions.
    world.markFireDirty();
    world.recomputeFire();
  }

  it('bulldozing a fire station drops coverage on a previously-covered road IMMEDIATELY (no tick)', () => {
    const world = makeWorld8();
    // Fire station at (2,2)–(3,3). Road at (1,2) adjacent to station cell (2,2).
    seedFireStation(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);

    // KNOWN-FRESH baseline: road (1,2) is covered by the fire station.
    expect(world.getFireCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);

    // Bulldoze the station — coverage should drop IMMEDIATELY (no tick needed).
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(world.getFireCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('a road edit near the fire station updates fire coverage IMMEDIATELY (no tick)', () => {
    const world = makeWorld8();
    // Fire station at (2,2)–(3,3). Road at (1,2) bridges to (0,2).
    seedFireStation(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    // (0,2) is reachable from the station through (1,2).
    executeClick(Tool.ROAD, { x: 0, y: 2 }, world);

    // KNOWN-FRESH baseline: (0,2) has coverage through the road chain.
    expect(world.getFireCoverageMap().getCoverage(0, 2)).toBeGreaterThan(0);

    // Bulldoze the connecting road (1,2) — (0,2) loses coverage IMMEDIATELY.
    executeClick(Tool.BULLDOZE, { x: 1, y: 2 }, world);
    expect(world.getFireCoverageMap().getCoverage(0, 2)).toBe(0);
  });
});

describe('CommandDispatcher hospital coverage dirty-fanout (non-placement regression)', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  /**
   * Seed a hospital directly via addStructure (no Tool.HOSPITAL yet — Task 5).
   * This mirrors what a hydrated save would produce. After seeding we MUST call
   * markHospitalDirty + recomputeHospital to establish a KNOWN-FRESH baseline,
   * otherwise the HospitalCoverageMap is still all-zeros and assertions pass vacuously.
   */
  function seedHospitalStation(world: World, ax: number, ay: number): void {
    const map = world.getMap();
    // Write the four HOSPITAL tiles so the map has the correct tile types.
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        map.setTile(ax + dx, ay + dy, { x: ax + dx, y: ay + dy, type: TileType.HOSPITAL, level: 0 });
      }
    }
    world.getStructureMap().addStructure({
      type: 'hospital',
      anchor: { x: ax, y: ay },
      footprint: [
        { x: ax,     y: ay     },
        { x: ax + 1, y: ay     },
        { x: ax,     y: ay + 1 },
        { x: ax + 1, y: ay + 1 },
      ],
    });
    // Establish a KNOWN-FRESH hospital map baseline before any assertions.
    world.markHospitalDirty();
    world.recomputeHospital();
  }

  it('bulldozing a hospital drops coverage on a previously-covered road IMMEDIATELY (no tick)', () => {
    const world = makeWorld8();
    // Hospital at (2,2)–(3,3). Road at (1,2) adjacent to hospital cell (2,2).
    seedHospitalStation(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);

    // KNOWN-FRESH baseline: road (1,2) is covered by the hospital.
    expect(world.getHospitalCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);

    // Bulldoze the hospital — coverage should drop IMMEDIATELY (no tick needed).
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(world.getHospitalCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('a road edit near the hospital updates hospital coverage IMMEDIATELY (no tick)', () => {
    const world = makeWorld8();
    // Hospital at (2,2)–(3,3). Road at (1,2) bridges to (0,2).
    seedHospitalStation(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    // (0,2) is reachable from the hospital through (1,2).
    executeClick(Tool.ROAD, { x: 0, y: 2 }, world);

    // KNOWN-FRESH baseline: (0,2) has coverage through the road chain.
    expect(world.getHospitalCoverageMap().getCoverage(0, 2)).toBeGreaterThan(0);

    // Bulldoze the connecting road (1,2) — (0,2) loses coverage IMMEDIATELY.
    executeClick(Tool.BULLDOZE, { x: 1, y: 2 }, world);
    expect(world.getHospitalCoverageMap().getCoverage(0, 2)).toBe(0);
  });
});

describe('CommandDispatcher school coverage dirty-fanout (non-placement regression)', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  /**
   * Seed a school directly via addStructure (no Tool.SCHOOL yet — Task 5).
   * This mirrors what a hydrated save would produce. After seeding we MUST call
   * markSchoolDirty + recomputeSchool to establish a KNOWN-FRESH baseline,
   * otherwise the SchoolCoverageMap is still all-zeros and assertions pass vacuously.
   */
  function seedSchool(world: World, ax: number, ay: number): void {
    const map = world.getMap();
    // Write the four SCHOOL tiles so the map has the correct tile types.
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        map.setTile(ax + dx, ay + dy, { x: ax + dx, y: ay + dy, type: TileType.SCHOOL, level: 0 });
      }
    }
    world.getStructureMap().addStructure({
      type: 'school',
      anchor: { x: ax, y: ay },
      footprint: [
        { x: ax,     y: ay     },
        { x: ax + 1, y: ay     },
        { x: ax,     y: ay + 1 },
        { x: ax + 1, y: ay + 1 },
      ],
    });
    // Establish a KNOWN-FRESH school map baseline before any assertions.
    world.markSchoolDirty();
    world.recomputeSchool();
  }

  it('bulldozing a school drops coverage on a previously-covered road IMMEDIATELY (no tick)', () => {
    const world = makeWorld8();
    // School at (2,2)–(3,3). Road at (1,2) adjacent to school cell (2,2).
    seedSchool(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);

    // KNOWN-FRESH baseline: road (1,2) is covered by the school.
    expect(world.getSchoolCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);

    // Bulldoze the school — coverage should drop IMMEDIATELY (no tick needed).
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(world.getSchoolCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('a road edit near the school updates school coverage IMMEDIATELY (no tick)', () => {
    const world = makeWorld8();
    // School at (2,2)–(3,3). Road at (1,2) bridges to (0,2).
    seedSchool(world, 2, 2);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    // (0,2) is reachable from the school through (1,2).
    executeClick(Tool.ROAD, { x: 0, y: 2 }, world);

    // KNOWN-FRESH baseline: (0,2) has coverage through the road chain.
    expect(world.getSchoolCoverageMap().getCoverage(0, 2)).toBeGreaterThan(0);

    // Bulldoze the connecting road (1,2) — (0,2) loses coverage IMMEDIATELY.
    executeClick(Tool.BULLDOZE, { x: 1, y: 2 }, world);
    expect(world.getSchoolCoverageMap().getCoverage(0, 2)).toBe(0);
  });
});

describe('CommandDispatcher PARK land-value dirty-fanout (non-placement regression)', () => {
  function makeWorld10(): World {
    return unlocked(new World(10, 10, { regenerate: false }));
  }

  /**
   * Seed a park directly via addStructure (Tool.PARK does not exist until Task 4).
   * Park is 1×1. After seeding we MUST call markLandValueDirty + recomputeLandValue
   * to establish a KNOWN-FRESH baseline so assertions are not vacuously true.
   */
  function seedPark(world: World, ax: number, ay: number): void {
    const map = world.getMap();
    map.setTile(ax, ay, { x: ax, y: ay, type: TileType.PARK, level: 0 });
    world.getStructureMap().addStructure({
      type: 'park',
      anchor: { x: ax, y: ay },
      footprint: [{ x: ax, y: ay }],
    });
    // Establish a KNOWN-FRESH land-value baseline before any assertions.
    world.markLandValueDirty();
    world.recomputeLandValue();
  }

  it('test (a): bulldozing a park drops nearby land value (dispatcher marks dirty; test drains)', () => {
    const world = makeWorld10();
    // Road at (1,3) gives road-proximity score for nearby tiles.
    executeClick(Tool.ROAD, { x: 1, y: 3 }, world);
    // Zone tile at (3,3) is the measurement target.
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 3 }, world);
    // Park at (3,5): Chebyshev dist from (3,3) = 2, within PARK_RADIUS=4 → boosts land value.
    seedPark(world, 3, 5);

    // KNOWN-FRESH baseline: (3,3) should have a non-zero land value boosted by the park.
    const boostedValue = world.getLandValue().getValue(3, 3);
    expect(boostedValue).toBeGreaterThan(0);

    // Bulldoze the park — dispatcher marks land value dirty (lazy; does NOT recompute).
    executeClick(Tool.BULLDOZE, { x: 3, y: 5 }, world);

    // Drain explicitly: test is responsible for draining the lazy dirty flag.
    world.recomputeLandValueIfDirty();

    // Land value at (3,3) must drop now that the park boost is gone.
    const droppedValue = world.getLandValue().getValue(3, 3);
    expect(droppedValue).toBeLessThan(boostedValue);
  });

  it('test (b): placing a park raises nearby land value (dispatcher marks dirty; test drains)', () => {
    const world = makeWorld10();
    // Road at (1,3) for road-proximity score.
    executeClick(Tool.ROAD, { x: 1, y: 3 }, world);
    // Zone tile at (3,3) is the measurement target.
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 3 }, world);

    // Park-free baseline: recompute to get the value without any park.
    world.markLandValueDirty();
    world.recomputeLandValue();
    const baselineValue = world.getLandValue().getValue(3, 3);
    expect(baselineValue).toBeGreaterThan(0);

    // Place a park at (3,5) via applyCommands (Tool.PARK does not exist until Task 4).
    // The dispatcher's place-structure arm sets landValueInvalidated when structureType==='park'.
    applyCommands([{ kind: 'place-structure', x: 3, y: 5, structureType: 'park' }], world);

    // Drain explicitly: test is responsible for draining the lazy dirty flag.
    world.recomputeLandValueIfDirty();

    // Land value at (3,3) must rise now that the park boost applies.
    const boostedValue = world.getLandValue().getValue(3, 3);
    expect(boostedValue).toBeGreaterThan(baselineValue);
  });
});

describe('CommandDispatcher service-coverage land-value dirty-fanout', () => {
  it('placing a hospital near a zone raises land value via the B1 coverage→land-value cascade', () => {
    const world = unlocked(new World(10, 10, { regenerate: false }));
    // Road column at x=2, rows y=2..6.
    for (let y = 2; y <= 6; y++) executeClick(Tool.ROAD, { x: 2, y }, world);
    // Measurement zone tile at (3,4): off-road dist 1 east of road (2,4).
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 4 }, world);

    // KNOWN-FRESH baseline: no coverage yet → serviceScore=0 at (3,4).
    world.markLandValueDirty();
    world.recomputeLandValue();
    const baseline = world.getLandValue().getValue(3, 4);

    // Place a hospital at (0,3): 2×2 footprint (0,3)(1,3)(0,4)(1,4). Cells (1,3)/(1,4) are
    // adjacent to road (2,3)/(2,4) → coverage seeds the road and propagates to (3,4).
    // Footprint does NOT overlap the road column (x=2) or the zone tile (3,4).
    applyCommands([{ kind: 'place-structure', x: 0, y: 3, structureType: 'hospital' }], world);

    // Drain the lazy dirty flag. markHospitalDirty cascaded into landValueDirty (B1).
    world.recomputeLandValueIfDirty();

    // Hospital-only coverage → serviceScore = (0+0+1+0)/4 = 0.25 → +0.50*0.25 = +0.125.
    // Assert a STRICT increase (not an exact delta).
    expect(world.getLandValue().getValue(3, 4)).toBeGreaterThan(baseline);
  });
});

describe('CommandDispatcher TERRAIN_LEVEL', () => {
  it('Test 9: TERRAIN_LEVEL drag with dry DIRT tile — level write crosses SEA_LEVEL and reconciles DIRT→GRASS', () => {
    const world = unlocked(new World(6, 6, { regenerate: false }));

    // Install a DIRT tile at (3,3).
    world.getMap().setTile(3, 3, createTile(3, 3, TileType.DIRT));

    // Set DIRT tile corners to 2 (dry: all corners > SEA_LEVEL=0).
    world.getTerrain().unsafeSetVertexHeight(3, 3, 2);
    world.getTerrain().unsafeSetVertexHeight(4, 3, 2);
    world.getTerrain().unsafeSetVertexHeight(3, 4, 2);
    world.getTerrain().unsafeSetVertexHeight(4, 4, 2);

    // Set dragStart tile (0,0) corners to 0 — this is the level target.
    world.getTerrain().unsafeSetVertexHeight(0, 0, 0);
    world.getTerrain().unsafeSetVertexHeight(1, 0, 0);
    world.getTerrain().unsafeSetVertexHeight(0, 1, 0);
    world.getTerrain().unsafeSetVertexHeight(1, 1, 0);

    // Pad rows 2–5, cols 2–5 to 0 (except the four DIRT corners already set to 2).
    // This ensures canPlayerSetVertexHeight admits writing DIRT corners to 0: |2-0|=2 ≤3.
    for (let vy = 2; vy <= 5; vy++) {
      for (let vx = 2; vx <= 5; vx++) {
        if ((vx === 3 || vx === 4) && (vy === 3 || vy === 4)) continue; // DIRT corners stay at 2
        world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
      }
    }

    // Pre-condition: DIRT tile is dry before the call.
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.DIRT);
    expect(world.isWater(3, 3)).toBe(false);

    // Execute TERRAIN_LEVEL drag from (0,0) to (4,4). dragStart=(0,0), target=0.
    // All 25 tiles (0,0)–(4,4) are in the rect; DIRT is not structured, so its corners are collected.
    // After writing DIRT corners to 0, min corner of (3,3) = 0 ≤ SEA_LEVEL → reconcile to GRASS.
    const result = executeDrag(Tool.TERRAIN_LEVEL, { x: 0, y: 0 }, { x: 4, y: 4 }, world);

    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.GRASS);
    expect(world.isWater(3, 3)).toBe(true);
    expect(result.changedTiles).toContainEqual({ x: 3, y: 3 });
  });
});

describe('CommandDispatcher SCHOOL placement + dirty-marking', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places a 2×2 SCHOOL, registers structure, and deducts SCHOOL_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.SCHOOL, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(4);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.SCHOOL);
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.SCHOOL);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(before - SCHOOL_COST);
  });

  it('placing a school marks school dirty: an adjacent road has non-zero school coverage immediately (no tick)', () => {
    const world = makeWorld8();
    executeClick(Tool.SCHOOL, { x: 2, y: 2 }, world);
    // Road at (1,2) is orthogonally adjacent to school footprint cell (2,2).
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getSchoolCoverageMap().getCoverage(1, 2)).toBeGreaterThan(0);
  });
});

describe('planAction preview of SCHOOL', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('SCHOOL over a valid flat area → pathTiles has the 2×2 footprint, rejected empty', () => {
    const world = makeWorld8();
    const preview = planAction(Tool.SCHOOL, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.pathTiles).toContainEqual({ x: 2, y: 2 });
    expect(preview.pathTiles).toContainEqual({ x: 3, y: 3 });
    expect(preview.rejected).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
  });

  it('SCHOOL on non-flat ground → whole 2×2 footprint is rejected', () => {
    const world = makeWorld8();
    world.getTerrain().unsafeSetVertexHeight(3, 3, 0); // SEA_LEVEL — makes the footprint non-flat
    const preview = planAction(Tool.SCHOOL, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview;
    expect(preview.pathTiles).toHaveLength(4);
    expect(preview.rejected).toHaveLength(4);
  });
});

describe('cross-source coverage isolation (school)', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('placing a school via SCHOOL tool does NOT add police coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.SCHOOL, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getServiceCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a school via SCHOOL tool does NOT add fire coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.SCHOOL, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getFireCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a school via SCHOOL tool does NOT add hospital coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.SCHOOL, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getHospitalCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a police station via POLICE_STATION tool does NOT add school coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.POLICE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getSchoolCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a fire station via FIRE_STATION tool does NOT add school coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.FIRE_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getSchoolCoverageMap().getCoverage(1, 2)).toBe(0);
  });

  it('placing a hospital via HOSPITAL tool does NOT add school coverage on an adjacent road', () => {
    const world = makeWorld8();
    executeClick(Tool.HOSPITAL, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 1, y: 2 }, world);
    expect(world.getSchoolCoverageMap().getCoverage(1, 2)).toBe(0);
  });
});

describe('CommandDispatcher PARK placement + dirty-marking', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('places a 1×1 PARK, registers structure, and deducts PARK_COST', () => {
    const world = makeWorld8();
    const before = world.getMoney();
    const result = executeClick(Tool.PARK, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(1);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.PARK);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(before - PARK_COST);
  });

  it('placing a park near a zone raises land value after recomputeLandValueIfDirty (lazy model)', () => {
    const world = makeWorld8();
    // Place a zone tile adjacent to the park anchor.
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 1, y: 2 }, world);
    executeClick(Tool.PARK, { x: 2, y: 2 }, world);
    // Park placement marks land value dirty; drain via explicit recompute.
    world.recomputeLandValueIfDirty();
    // Land value near the park should be greater than the default of 0.
    expect(world.getLandValue().getValue(1, 2)).toBeGreaterThan(0);
  });

  it('rejects placement on non-grass (road)', () => {
    const world = makeWorld8();
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD));
    const result = executeClick(Tool.PARK, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(0);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.ROAD);
  });
});

describe('CommandDispatcher — park placement (TileType + cost regression guard)', () => {
  it('place-structure park writes TileType.PARK (not POWER_PLANT) and deducts exactly PARK_COST', () => {
    // Flat world: all vertices at height 2 (above sea level, fully flat).
    const world = unlocked(new World(8, 8, { regenerate: false }));
    for (let vy = 0; vy <= 8; vy++) {
      for (let vx = 0; vx <= 8; vx++) {
        world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
      }
    }
    const before = world.getMoney();
    const result = applyCommands(
      [{ kind: 'place-structure', x: 3, y: 3, structureType: 'park' }],
      world,
    );
    // The 1×1 footprint cell must be PARK, never POWER_PLANT.
    expect(world.getMap().getTile(3, 3)?.type).toBe(TileType.PARK);
    // Exactly one changed tile.
    expect(result.changedTiles).toContainEqual({ x: 3, y: 3 });
    // Cost is exactly PARK_COST.
    expect(world.getMoney()).toBe(before - PARK_COST);
  });
});

// ---- Traffic dirty-marking tests ----

describe('CommandDispatcher traffic dirty-marking — (a) ROAD edit changes observable congestion', () => {
  /**
   * Seed a minimal origin→destination traffic scenario. Buildings use frontage N
   * so the access road is on row y=0.
   *
   * Layout (8×8 world, regenerate:false, all grass default):
   *   Row 0: ROAD tiles at x=0..3 (connected chain)
   *   (0,1): ZONE_RESIDENTIAL tile, building with frontage N (access via road at (0,0))
   *   (3,2): ZONE_COMMERCIAL tile, building with frontage N (access via road at (3,0) through chain)
   *
   * Initial traffic: residential trips flow along the road chain → non-zero congestion on (1,0).
   * After bulldozing road at (1,0): (2,0) and (3,0) are severed from (0,0), so the path is
   * broken and congestion drops to 0 on (1,0).
   */
  it('bulldozing a road tile changes getCongestion on that tile (route severed)', () => {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    const map = world.getMap();

    // Place road chain at row 0, x=0..3.
    for (let x = 0; x <= 3; x++) {
      map.setTile(x, 0, createTile(x, 0, TileType.ROAD));
    }
    // Residential zone tile at (0,1).
    map.setTile(0, 1, createTile(0, 1, TileType.ZONE_RESIDENTIAL));
    // Commercial zone tile at (3,2).
    map.setTile(3, 2, createTile(3, 2, TileType.ZONE_COMMERCIAL));

    // Add a residential building at (0,1) with frontage N — access node on row 0 at x=0.
    map.getBuildings().addBuilding({
      type: 'residential',
      footprint: [{ x: 0, y: 1 }],
      anchor: { x: 0, y: 1 },
      level: 4,
      density: 1,
      age: 0,
      abandoned: false,
      frontage: 'N',
      structureRect: { x: 0, y: 1, w: 1, h: 1 },
    });
    // Add a commercial building at (3,2) with frontage N — access node on row 0..1 at x=3.
    // Actually commercial at (3,2) with frontage N accesses road at (3,1), not row 0.
    // Use (3,1) as ROAD so access node is there.
    map.setTile(3, 1, createTile(3, 1, TileType.ROAD));
    map.setTile(3, 2, createTile(3, 2, TileType.ZONE_COMMERCIAL));
    map.getBuildings().addBuilding({
      type: 'commercial',
      footprint: [{ x: 3, y: 2 }],
      anchor: { x: 3, y: 2 },
      level: 2,
      density: 1,
      age: 0,
      abandoned: false,
      frontage: 'N',
      structureRect: { x: 3, y: 2, w: 1, h: 1 },
    });

    // Drain traffic to get a baseline — getTrafficMap() drains on read.
    world.markTrafficDirty();
    const trafficBefore = world.getTrafficMap().getCongestion(1, 0);
    // There is a valid route, so congestion should be non-zero.
    expect(trafficBefore).toBeGreaterThan(0);

    // Bulldoze the road at (1,0) — severs the chain so the residential building
    // can no longer reach the commercial building.
    executeClick(Tool.BULLDOZE, { x: 1, y: 0 }, world);

    // getTrafficMap() drains the dirty flag set by the dispatcher.
    const trafficAfter = world.getTrafficMap().getCongestion(1, 0);
    expect(trafficAfter).toBe(0);
  });
});

describe('CommandDispatcher traffic dirty-marking — (b) structure place/remove calls markTrafficDirty', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('placing a water tower calls markTrafficDirty', () => {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    const spy = vi.spyOn(world, 'markTrafficDirty');
    executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    expect(spy).toHaveBeenCalled();
  });

  it('removing a structure via bulldoze calls markTrafficDirty', () => {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    executeClick(Tool.WATER_TOWER, { x: 2, y: 2 }, world);
    const spy = vi.spyOn(world, 'markTrafficDirty');
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(spy).toHaveBeenCalled();
  });
});

describe('CommandDispatcher traffic dirty-marking — (c) zone-bulldoze removing a building', () => {
  it('bulldozing a zone tile that holds a building changes congestion (OD set shrinks)', () => {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    const map = world.getMap();

    // Road chain at row 0, x=0..3.
    for (let x = 0; x <= 3; x++) {
      map.setTile(x, 0, createTile(x, 0, TileType.ROAD));
    }
    // Road connecting commercial access.
    map.setTile(3, 1, createTile(3, 1, TileType.ROAD));

    // Residential zone at (0,1) — building with level=4, frontage N.
    map.setTile(0, 1, createTile(0, 1, TileType.ZONE_RESIDENTIAL));
    map.getBuildings().addBuilding({
      type: 'residential',
      footprint: [{ x: 0, y: 1 }],
      anchor: { x: 0, y: 1 },
      level: 4,
      density: 1,
      age: 0,
      abandoned: false,
      frontage: 'N',
      structureRect: { x: 0, y: 1, w: 1, h: 1 },
    });

    // Commercial zone at (3,2) — building with level=2, frontage N.
    map.setTile(3, 2, createTile(3, 2, TileType.ZONE_COMMERCIAL));
    map.getBuildings().addBuilding({
      type: 'commercial',
      footprint: [{ x: 3, y: 2 }],
      anchor: { x: 3, y: 2 },
      level: 2,
      density: 1,
      age: 0,
      abandoned: false,
      frontage: 'N',
      structureRect: { x: 3, y: 2, w: 1, h: 1 },
    });

    // Drain to baseline.
    world.markTrafficDirty();
    const trafficBefore = world.getTrafficMap().getCongestion(1, 0);
    expect(trafficBefore).toBeGreaterThan(0);

    // Bulldoze the commercial zone tile at (3,2) — removes the building (the only destination),
    // so no trips can be assigned and congestion drops to 0.
    executeClick(Tool.BULLDOZE, { x: 3, y: 2 }, world);

    // getTrafficMap() drains the dirty flag (set via the removedBuildingIds fold).
    const trafficAfter = world.getTrafficMap().getCongestion(1, 0);
    expect(trafficAfter).toBe(0);
  });
});

describe('CommandDispatcher — removal-only batches are never blocked by cost', () => {
  function makeWorld8(): World {
    return unlocked(new World(8, 8, { regenerate: false }));
  }

  it('bulldozing a power plant at zero treasury still removes it: 4 changed tiles, structure gone, money stays 0', () => {
    const world = makeWorld8();
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    world.trySpend(world.getMoney()); // drain to 0
    const result = executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(4);
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        expect(world.getMap().getTile(2 + dx, 2 + dy)?.type).toBe(TileType.DIRT);
      }
    }
    expect(world.getStructureMap().getStructureAt(2, 2)).toBeNull();
    expect(world.getMoney()).toBe(0);
  });

  it('drag-bulldozing two zoned tiles at money=1 (< 2×BULLDOZE_COST) charges only min(total, money), landing money at exactly 0', () => {
    const world = makeWorld8();
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, world);
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 2 }, world);
    expect(world.setMoney(1)).toBe(true);
    const result = executeDrag(Tool.BULLDOZE, { x: 2, y: 2 }, { x: 3, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(2);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.DIRT);
    expect(world.getMap().getTile(3, 2)?.type).toBe(TileType.DIRT);
    expect(world.getMoney()).toBe(0);
  });

  it('drag-bulldozing two zoned tiles at an affordable balance still charges the full 2×BULLDOZE_COST (regression control)', () => {
    const world = makeWorld8();
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, world);
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 2 }, world);
    expect(world.setMoney(BULLDOZE_COST * 3)).toBe(true);
    const result = executeDrag(Tool.BULLDOZE, { x: 2, y: 2 }, { x: 3, y: 2 }, world);
    expect(result.changedTiles).toHaveLength(2);
    expect(world.getMoney()).toBe(BULLDOZE_COST * 3 - BULLDOZE_COST * 2);
  });

  it('a hand-built mixed batch (remove-structure + a non-removal tile write) at zero treasury stays all-or-nothing (regression control)', () => {
    const world = makeWorld8();
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    const structure = world.getStructureMap().getStructureAt(2, 2);
    expect(structure).not.toBeNull();
    const structureId = structure!.id;
    world.trySpend(world.getMoney()); // drain to 0

    const result = applyCommands(
      [
        { kind: 'remove-structure', structureId },
        { kind: 'tile', x: 5, y: 5, tile: createTile(5, 5, TileType.ROAD) },
      ],
      world,
    );

    expect(result.changedTiles).toEqual([]);
    expect(world.getStructureMap().getStructureAt(2, 2)).not.toBeNull();
    expect(world.getMoney()).toBe(0);
  });
});

describe('place-structure upkeep reaches happiness without a tick', () => {
  it('placing a power plant lowers getHappiness() on the very next read', () => {
    // What this pins is the END-TO-END contract — a placement's cost AND its new monthly upkeep
    // both show in the very next getHappiness() read, with no tick() in between — not any single
    // dirty path. Every structure type sets all seven invalidation flags in applyCommands, so the
    // charge, the coverage cascade and the traffic cascade all fire on this placement; the test
    // deliberately does not attribute the refresh to one of them.
    //
    // The expectations are closed-form because the fixture has NO residential building:
    // recomputeHappiness scores landScore 0 when residentialCount === 0, so the
    // coverage-to-land-value refresh this placement also triggers cannot move the result; the
    // workforce is empty, so unemploymentRate()'s empty-workforce guard puts the employment term
    // at 1; and with no commuters there are no flows, so congestion is 0. The budget term is the
    // only input left that can move.
    const world = makeWorld();
    // A plant and a road, so that the building has power before and after the placement under test.
    executeClick(Tool.ROAD, { x: 0, y: 1 }, world);
    executeClick(Tool.POWER_PLANT, { x: 0, y: 2 }, world);
    expect(world.getMap().getBuildings().addExistingBuilding({
      id: 1, type: 'commercial',
      footprint: [{ x: 0, y: 0 }], anchor: { x: 0, y: 0 },
      level: 1, density: 0, age: 0, abandoned: false, frontage: 'S',
      structureRect: { x: 0, y: 0, w: 1, h: 1 },
    })).toBe(true);
    expect(world.setMoney(STARTING_FUNDS)).toBe(true);

    // The one commercial's capacity (1×1 structureRect × level 1 × 5) is the whole tax base —
    // and the reason the empty-city happiness shortcut is not taken.
    expect(world.getPopulation()).toBe(5);
    const monthlyNet = 5 * TAX.normal.perPerson - POWER_PLANT_UPKEEP - ROAD_UPKEEP;

    // Full treasury, and a small deficit already.
    const h0 = world.getHappiness();
    expect(h0).toBeCloseTo(HAPPINESS_W_JOBS + HAPPINESS_W_BUDGET * (BUDGET_W_STOCK + BUDGET_W_FLOW * (1 + monthlyNet / BUDGET_DEFICIT_SPAN)), 8);

    expect(executeClick(Tool.POWER_PLANT, { x: 3, y: 2 }, world).changedTiles).toHaveLength(4);
    expect(world.getMoney()).toBe(STARTING_FUNDS - POWER_PLANT_COST);

    // No tick() and no other mark between the two reads. The budget term is retyped by hand
    // rather than read back from `budgetHealthScore` — calling the production function on both
    // sides would make this a tautology that a formula dropping the upkeep argument entirely
    // still satisfies. Neither half is clamped here: the stock half is 0.9 and the flow half
    // 0.748, both interior.
    //
    // A deliberate LOCAL copy of the blend, whose canonical hand-derived helper is
    // `blendBudgetHealth` in game/core/World.test.ts. No *.test.ts under game/ imports from
    // another *.test.ts, and standing up cross-file test-helper infrastructure for this one
    // call site is not worth it.
    const h1 = world.getHappiness();
    const expectedBudgetHealth =
      BUDGET_W_STOCK * ((STARTING_FUNDS - POWER_PLANT_COST) / STARTING_FUNDS)
      + BUDGET_W_FLOW * (1 + (monthlyNet - POWER_PLANT_UPKEEP) / BUDGET_DEFICIT_SPAN);
    expect(h1).toBeCloseTo(HAPPINESS_W_JOBS + HAPPINESS_W_BUDGET * expectedBudgetHealth, 8);
    expect(h1).toBeLessThan(h0);
  });
});

describe('1x1 structures on slopes', () => {
  it.each([Tool.PARK, Tool.WATER_TOWER])('%s is refused on a coplanar slope that roads hold and charges nothing, else it makes the ground flat', (tool) => {
    const world = makeWorld();
    // N-S ramp: coplanar (roads accept it) but not flat, which the save loader demands.
    world.getTerrain().unsafeSetVertexHeight(2, 3, 2);
    world.getTerrain().unsafeSetVertexHeight(3, 3, 2);
    expect(world.canBuildRoadAt(2, 2)).toBe(true);
    const free = makeWorld();
    expect(deserializeWorldInto(free, serializeWorld(world))).toBe(true);
    expect(executeClick(tool, { x: 2, y: 2 }, free).changedTiles.length).toBeGreaterThan(0);
    expect(free.canBuildAt(2, 2, 1, 1)).toBe(true);
    for (const y of [1, 3]) executeClick(Tool.ROAD, { x: 2, y }, world);
    const before = world.getMoney();

    expect(executeClick(tool, { x: 2, y: 2 }, world).changedTiles).toEqual([]);
    expect(executeDrag(tool, { x: 2, y: 2 }, { x: 2, y: 2 }, world).changedTiles).toEqual([]);
    expect(planAction(tool, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview.rejected).toEqual([{ x: 2, y: 2 }]);
    expect(planAction(tool, { x: 2, y: 2 }, { x: 2, y: 2 }, world).preview.rejected).toEqual([{ x: 2, y: 2 }]);
    expect(world.getMoney()).toBe(before);
  });

  it('a hilly world built only through the tools always loads back', () => {
    const world = unlocked(new World(24, 24));
    world.setMoney(100_000_000);
    const tools = [Tool.PARK, Tool.WATER_TOWER, Tool.ROAD, Tool.ZONE_RESIDENTIAL, Tool.POWER_PLANT];
    const tiles = [...world.getMap().iterateTiles()].map(({ x, y }) => ({ x, y }));
    tiles.forEach((tile, i) => executeClick(tools[i % tools.length], tile, world));
    // Terrain edits afterwards must not tilt the ground under a structure either.
    executeDrag(Tool.TERRAIN_UP, { x: 0, y: 0 }, { x: 11, y: 23 }, world);
    executeDrag(Tool.TERRAIN_DOWN, { x: 12, y: 0 }, { x: 23, y: 23 }, world);
    const placed = new Set(world.getStructureMap().getAllStructures().map((s) => s.type));
    expect(placed).toEqual(new Set(['park', 'water_tower', 'power_plant']));

    const saved = serializeWorld(world);
    const loaded = new World(24, 24, { regenerate: false });
    expect(deserializeWorldInto(loaded, saved)).toBe(true);
    expect(serializeWorld(loaded)).toBe(saved);
  });
});

describe('milestone locks', () => {
  const LOCKED = [
    { tool: Tool.WATER_TOWER, type: 'water_tower', cost: WATER_TOWER_COST },
    { tool: Tool.POLICE_STATION, type: 'police_station', cost: POLICE_STATION_COST },
    { tool: Tool.FIRE_STATION, type: 'fire_station', cost: FIRE_STATION_COST },
    { tool: Tool.HOSPITAL, type: 'hospital', cost: HOSPITAL_COST },
    { tool: Tool.SCHOOL, type: 'school', cost: SCHOOL_COST },
    { tool: Tool.PARK, type: 'park', cost: PARK_COST },
    { tool: Tool.CENTRAL_STATION, type: 'central_station', cost: CENTRAL_STATION_COST },
  ] as const;
  const at = { x: 2, y: 2 };

  it('the power plant is never locked', () => {
    const world = new World(8, 8, { regenerate: false });
    expect(world.getMilestone()).toBe(0);
    expect(executeClick(Tool.POWER_PLANT, at, world).changedTiles).toHaveLength(4);
  });

  it.each(LOCKED)('$type one tier below: nothing is placed or charged and both previews are red', ({ tool, type }) => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(requiredMilestone(type) - 1);
    const { w, h } = structureFootprintSize(type);

    expect(executeClick(tool, at, world).changedTiles).toEqual([]);
    expect(executeDrag(tool, at, { x: 4, y: 4 }, world).changedTiles).toEqual([]);
    expect(world.getStructureMap().getAllStructures()).toEqual([]);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.GRASS);
    expect(world.getMoney()).toBe(STARTING_FUNDS);
    expect(planAction(tool, at, at, world).preview.rejected).toHaveLength(w * h);
    const drag = planAction(tool, at, { x: 4, y: 4 }, world).preview;
    expect(drag.rejected).toEqual(drag.pathTiles);
    // Parks are dragged over an area, here of 3x3 tiles.
    expect(drag.rejected).toHaveLength(tool === Tool.PARK ? 9 : w * h);
  });

  it.each(LOCKED)('$type at its tier: click, drag and both previews work, even with nobody living there', ({ tool, type, cost }) => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(requiredMilestone(type));
    expect(world.getPopulation()).toBe(0);
    const { w, h } = structureFootprintSize(type);

    expect(planAction(tool, at, at, world).preview.rejected).toEqual([]);
    expect(planAction(tool, at, at, world).preview.rejected).toEqual([]);
    expect(executeClick(tool, at, world).changedTiles).toHaveLength(w * h);
    expect(world.getMoney()).toBe(STARTING_FUNDS - cost);
    world.setMoney(20_000);
    // Only parks fill the area of a drag.
    const parks = tool === Tool.PARK ? 9 : 1;
    expect(executeDrag(tool, { x: 5, y: 5 }, { x: 7, y: 7 }, world).changedTiles).toHaveLength(parks * w * h);
    expect(world.getMoney()).toBe(20_000 -(type === 'central_station' ? CENTRAL_STATION_COST_GROWTH : parks) * cost);
  });

  it.each(LOCKED)('$type can still be bulldozed while locked', ({ tool }) => {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    executeClick(tool, at, world);
    world.setMilestone(0);
    expect(executeClick(Tool.BULLDOZE, at, world).changedTiles.length).toBeGreaterThan(0);
    expect(world.getStructureMap().getAllStructures()).toEqual([]);
  });
});

describe('central_station structure', () => {
  const CELLS = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }];

  function withStation(): World {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    const result = executeClick(Tool.CENTRAL_STATION, { x: 2, y: 2 }, world);
    expect(result.changedTiles).toEqual(CELLS);
    return world;
  }

  it('charges 4,000 once and writes four CENTRAL_STATION tiles', () => {
    const world = withStation();
    expect(CENTRAL_STATION_COST).toBe(4000);
    expect(world.getMoney()).toBe(STARTING_FUNDS - 4000);
    for (const { x, y } of CELLS) expect(world.getMap().getTile(x, y)?.type).toBe(TileType.CENTRAL_STATION);
  });

  it('costs 12,000 as the second, is refused at 11,999, and 4,000 again once the first is gone', () => {
    const world = withStation();
    const at = { x: 5, y: 5 };
    world.setMoney(11_999);
    const before = serializeWorld(world);
    expect(planAction(Tool.CENTRAL_STATION, at, at, world)).toMatchObject({ cost: 12_000, reason: 'money' });
    expect(executeClick(Tool.CENTRAL_STATION, at, world).changedTiles).toEqual([]);
    expect(serializeWorld(world)).toBe(before);

    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(planAction(Tool.CENTRAL_STATION, at, at, world).cost).toBe(4000);
    expect(executeClick(Tool.CENTRAL_STATION, at, world).changedTiles).toHaveLength(4);

    world.setMoney(12_000);
    expect(executeClick(Tool.CENTRAL_STATION, { x: 0, y: 0 }, world).changedTiles).toHaveLength(4);
    expect(world.getMoney()).toBe(0);
  });

  it('is demolished whole for one bulldoze charge, and the preview shows all of it', () => {
    const world = withStation();
    const before = world.getMoney();
    expect(planAction(Tool.BULLDOZE, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview.pathTiles).toEqual(CELLS);
    executeDrag(Tool.BULLDOZE, { x: 2, y: 2 }, { x: 3, y: 3 }, world);
    expect(world.getMoney()).toBe(before - BULLDOZE_COST);
    expect(world.getStructureMap().getAllStructures()).toEqual([]);
    for (const { x, y } of CELLS) expect(world.getMap().getTile(x, y)?.type).toBe(TileType.DIRT);
  });

  it('previews its whole footprint, red where it cannot stand', () => {
    const world = withStation();
    world.setMoney(12_000);
    expect(planAction(Tool.CENTRAL_STATION, { x: 5, y: 5 }, { x: 5, y: 5 }, world).preview).toMatchObject({ rejected: [], pathTiles: { length: 4 } });
    expect(planAction(Tool.CENTRAL_STATION, { x: 3, y: 3 }, { x: 3, y: 3 }, world).preview.rejected).toHaveLength(4);
  });

  it('raises land value around it, and demolishing it takes that back at once', () => {
    const world = unlocked(new World(8, 8, { regenerate: false }));
    const at = () => {
      world.recomputeLandValueIfDirty();
      return world.getLandValue().getValue(5, 2);
    };
    world.markLandValueDirty();
    const before = at();
    executeClick(Tool.CENTRAL_STATION, { x: 2, y: 2 }, world);
    expect(at()).toBeGreaterThan(before);
    executeClick(Tool.BULLDOZE, { x: 2, y: 2 }, world);
    expect(at()).toBe(before);
  });

  it.each([Tool.ROAD, Tool.ZONE_RESIDENTIAL, Tool.TERRAIN_UP, Tool.TERRAIN_DOWN, Tool.POWER_PLANT])('refuses %s on it', (tool) => {
    const world = withStation();
    expect(executeClick(tool, { x: 3, y: 3 }, world).changedTiles).toEqual([]);
  });
});

describe('a building of several tiles finds the road', () => {
  const SEVERAL = [Tool.POWER_PLANT, Tool.SOLAR_FARM, Tool.NUCLEAR_PLANT, Tool.FUSION_PLANT, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL, Tool.CENTRAL_STATION] as const;
  const plan = (tool: Tool, at: TileCoord, world: World) => planAction(tool, at, at, world);
  const isRoad = (world: World, x: number, y: number) => world.getMap().getTile(x, y)?.type === TileType.ROAD;

  /** A square of four streets on level land of a new map, a fifth across it, homes on one side and a plant. */
  function town(seed: number): World {
    const world = new World(64, 64, { regenerate: false });
    world.reset({ regenerate: true, seed, kind: 'plains' });
    unlocked(world).setMoney(1e7);
    const height = (x: number, y: number) => world.getTerrain().getVertexHeight(x, y);
    for (let x = 4; x < 48; x += 4) for (let y = 4; y < 48; y += 4) {
      const [left, right, top, bottom] = [x, x + 12, y, y + 12];
      const streets = [[left, top, right, top], [left, bottom, right, bottom], [left, top, left, bottom], [right, top, right, bottom], [left, y + 6, right, y + 6]];
      const heights = new Set(Array.from({ length: 14 * 14 }, (_, i) => height(x + (i % 14), y + Math.floor(i / 14))));
      if (heights.size !== 1 || heights.has(SEA_LEVEL)) continue;
      for (const [x0, y0, x1, y1] of streets) executeDrag(Tool.ROAD, { x: x0, y: y0 }, { x: x1, y: y1 }, world);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: x + 1, y: y + 1 }, { x: x + 5, y: y + 2 }, world);
      executeClick(Tool.POWER_PLANT, { x: x + 8, y: y + 10 }, world);
      return world;
    }
    throw new Error('no such land for the town');
  }

  it.each([1, 2, 3])('from at least 9 in 10 of the tiles beside the streets of a town (seed %i)', (seed) => {
    const world = town(seed);
    const beside = [...world.getMap().iterateTiles()].filter(({ x, y, type }) =>
      (type === TileType.GRASS || type === TileType.DIRT) && !world.isWater(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isRoad(world, x + dx, y + dy)));
    expect(beside.length).toBeGreaterThan(60);
    for (const tool of SEVERAL) {
      let works = 0;
      for (const at of beside) {
        const { reason, offRoad, preview } = plan(tool, at, world);
        expect(preview.pathTiles).toContainEqual({ x: at.x, y: at.y });
        if (reason === null && !offRoad) works++;
      }
      expect(works / beside.length, tool).toBeGreaterThanOrEqual(0.9);
    }
  });

  it.each(SEVERAL)('%s from each side of a street, once, and the click builds what the preview shows', (tool) => {
    const { w } = structureFootprintSize(tool);
    // The tile beside the street, and the anchor of the building on it.
    for (const [at, x, y] of [[{ x: 10, y: 9 }, 10, 10 - w], [{ x: 10, y: 11 }, 10, 11], [{ x: 9, y: 4 }, 10 - w, 4], [{ x: 11, y: 4 }, 11, 4]] as const) {
      const world = makeWorld(21);
      world.setMoney(1e6);
      executeDrag(Tool.ROAD, at.y === 4 ? { x: 10, y: 0 } : { x: 0, y: 10 }, at.y === 4 ? { x: 10, y: 20 } : { x: 20, y: 10 }, world);
      const { preview, offRoad } = plan(tool, at, world);
      expect(preview.pathTiles[0]).toEqual({ x, y });
      expect(offRoad).toBe(false);
      expect(executeClick(tool, at, world).changedTiles).toEqual(preview.pathTiles);
      const before = serializeWorld(world);
      // The preview stays on what was built.
      expect(plan(tool, at, world)).toMatchObject({ reason: 'building', preview: { rejected: preview.pathTiles } });
      executeClick(tool, at, world);
      expect(serializeWorld(world)).toBe(before);
    }
  });

  it('or stands at the pointer: far from every road, and where nothing near touches one', () => {
    const world = makeWorld(21);
    world.setMoney(1e6);
    executeDrag(Tool.ROAD, { x: 0, y: 10 }, { x: 20, y: 10 }, world);
    for (const tool of SEVERAL) for (const at of [{ x: 3, y: 2 }, { x: 3, y: 14 }]) expect(plan(tool, at, world).preview.pathTiles[0], tool).toEqual(at);
    // At the edge of the map, with no road near, the reason stays that of the tile.
    expect(plan(Tool.POLICE_STATION, { x: 20, y: 3 }, world).reason).toBe('off-map');
    // Beside the street, but in a gap too narrow for it.
    executeDrag(Tool.PARK, { x: 5, y: 9 }, { x: 5, y: 8 }, world);
    executeDrag(Tool.PARK, { x: 7, y: 9 }, { x: 7, y: 8 }, world);
    expect(plan(Tool.POLICE_STATION, { x: 6, y: 9 }, world)).toMatchObject({ reason: 'building', preview: { pathTiles: { 0: { x: 6, y: 9 } } } });
  });

  it('a Central Station, which works without a road, moves only where it cannot stand at the pointer', () => {
    const world = makeWorld(21);
    executeDrag(Tool.ROAD, { x: 10, y: 0 }, { x: 10, y: 20 }, world);
    // One tile of grass would stay between it and the street.
    expect(plan(Tool.CENTRAL_STATION, { x: 7, y: 4 }, world).preview.pathTiles[0]).toEqual({ x: 7, y: 4 });
    expect(plan(Tool.CENTRAL_STATION, { x: 12, y: 4 }, world).preview.pathTiles[0]).toEqual({ x: 12, y: 4 });
    expect(plan(Tool.CENTRAL_STATION, { x: 9, y: 4 }, world).preview.pathTiles[0]).toEqual({ x: 8, y: 4 });
    // A school in the first of these does go to the street.
    expect(plan(Tool.SCHOOL, { x: 12, y: 4 }, world).preview.pathTiles[0]).toEqual({ x: 11, y: 4 });
  });

  it('leaves landmarks, airports and what covers one tile where the pointer is', () => {
    const world = makeWorld(21);
    earnLandmarks(world, 0, 0);
    executeDrag(Tool.ROAD, { x: 20, y: 0 }, { x: 20, y: 20 }, world);
    for (const tool of [Tool.AIRPORT, Tool.SKY_TOWER, Tool.WATER_TOWER, Tool.WIND_TURBINE, Tool.PARK]) expect(plan(tool, { x: 19, y: 14 }, world).preview.pathTiles, tool).toContainEqual({ x: 19, y: 14 });
    for (const tool of [Tool.AIRPORT, Tool.SKY_TOWER]) expect(plan(tool, { x: 19, y: 14 }, world).reason, tool).not.toBeNull();
  });
});

describe('planAction, what a placed building leaves', () => {
  const at = { x: 2, y: 2 };
  const leaves = (tool: Tool, money: number, world = makeWorld(12), end = at) => {
    world.setMoney(money);
    return planAction(tool, at, end, world).leaves;
  };

  it('is named when a month without income uses it up, and the price of what the city still needs is part of that', () => {
    // 200 for the first month, then 5 for a tile of homes.
    expect([1000, 1200, 1204, 1205].map((money) => leaves(Tool.POWER_PLANT, money))).toEqual([0, 200, 204, null]);
    // 160 for the month, then a plant.
    expect([1000, 1959, 1960].map((money) => leaves(Tool.WATER_TOWER, money))).toEqual([200, 1159, null]);
    const powered = makeWorld(12);
    executeClick(Tool.POWER_PLANT, { x: 8, y: 8 }, powered);
    expect([1164, 1165].map((money) => leaves(Tool.WATER_TOWER, money, powered))).toEqual([364, null]);
    // Four parks at once.
    expect([484, 485].map((money) => leaves(Tool.PARK, money + 200, powered, { x: 5, y: 2 }))).toEqual([284, null]);
  });

  it('is not named in a city that earns more than the building costs a month', () => {
    const world = makeWorld(12);
    executeClick(Tool.POWER_PLANT, { x: 8, y: 8 }, world);
    vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(360);
    expect(leaves(Tool.WATER_TOWER, 804, world)).toBe(4);
    expect(leaves(Tool.WATER_TOWER, 805, world)).toBeNull();
    // Train fares count like the tax.
    const fares = vi.spyOn(world, 'monthlyFares').mockReturnValue(1);
    expect(leaves(Tool.WATER_TOWER, 800, world)).toBeNull();
    fares.mockReturnValue(0);
    vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(361);
    expect(leaves(Tool.WATER_TOWER, 800, world)).toBeNull();
  });

  it('is named for a road, which can cost as much as a building over water', () => {
    const world = makeWorld(12);
    for (let y = 0; y <= 12; y++) for (const x of [5, 6, 7]) world.getTerrain().unsafeSetVertexHeight(x, y, SEA_LEVEL);
    // Three tiles of land and four over water: 430, then 46 for the month, then a plant.
    const end = { x: 8, y: 2 };
    expect(planAction(Tool.ROAD, at, end, world)).toMatchObject({ cost: 430, bridges: 4 });
    expect([1475, 1476].map((money) => leaves(Tool.ROAD, money, world, end))).toEqual([1045, null]);
    // One tile of land: 10, then 2.
    expect([1011, 1012].map((money) => leaves(Tool.ROAD, money))).toEqual([1001, null]);
  });

  it('is not named while a blackout goes on, which brings enough for repairs every month, but for what can end it', () => {
    const world = makeWorld(12);
    executeDrag(Tool.ROAD, { x: 5, y: 5 }, { x: 10, y: 5 }, world);
    const hut = { x: 7, y: 6 };
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [hut], anchor: hut, level: 1, density: 0, age: 0, abandoned: true, frontage: 'N', structureRect: { ...hut, w: 1, h: 1 } });
    // Far from the road, so the hut stays dark. The help is 1,000 at the end of the month.
    expect(planAction(Tool.POWER_PLANT, at, at, world).offRoad).toBe(true);
    expect([Tool.POWER_PLANT, Tool.WATER_TOWER].map((tool) => leaves(tool, 1000, world))).toEqual([null, null]);
    const beside = { x: 5, y: 3 };
    world.setMoney(1000);
    expect(planAction(Tool.POWER_PLANT, beside, beside, world)).toMatchObject({ offRoad: false, leaves: 0 });
    // A road can only join a plant that stands.
    expect(leaves(Tool.ROAD, 10, world)).toBeNull();
    world.setMoney(1000);
    executeClick(Tool.POWER_PLANT, at, world);
    world.setMoney(10);
    const free = { x: 0, y: 9 };
    expect(planAction(Tool.ROAD, free, free, world).leaves).toBe(0);
  });

  it('is never named for a landmark, for a zone, or for what is refused', () => {
    const world = makeWorld(20);
    earnLandmarks(world, 0, 0);
    vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(0);
    world.setMoney(400_000);
    const free = { x: 0, y: 17 };
    expect(planAction(Tool.SKY_TOWER, free, free, world)).toMatchObject({ reason: null, leaves: null });
    expect(leaves(Tool.ZONE_RESIDENTIAL, 10)).toBeNull();
    expect(leaves(Tool.POWER_PLANT, 999)).toBeNull();
  });
});

describe('planAction reasons', () => {
  const at = { x: 2, y: 2 };
  const landPrice = TERRAIN_COST[MILESTONES.length - 1];
  const plan = (tool: Tool, world: World, end = at) => planAction(tool, at, end, world);
  const ramp = (world: World) => {
    world.getTerrain().unsafeSetVertexHeight(2, 3, 2);
    world.getTerrain().unsafeSetVertexHeight(3, 3, 2);
  };
  const wedge = (world: World) => world.getTerrain().unsafeSetVertexHeight(3, 3, 2);
  /** `shape`, with a park at each of its four corners, so that none of them can move. */
  const held = (shape: (world: World) => void) => (world: World) => {
    shape(world);
    for (const [x, y] of [[1, 1], [3, 1], [1, 3], [3, 3]]) {
      world.getMap().setTile(x, y, createTile(x, y, TileType.PARK));
      world.getStructureMap().addStructure({ type: 'park', footprint: [{ x, y }], anchor: { x, y } });
    }
  };
  /** Ground three steps above its street, one more than a wall holds. */
  const cliff = (world: World) => {
    world.getMap().setTile(2, 1, createTile(2, 1, TileType.ROAD));
    world.getTerrain().unsafeSetVertexHeight(3, 3, 4);
  };
  const flood = (world: World) => world.getTerrain().unsafeSetVertexHeight(3, 3, SEA_LEVEL);
  const zone = (world: World) => void executeClick(Tool.ZONE_RESIDENTIAL, at, world);
  const road = (world: World) => void executeClick(Tool.ROAD, at, world);
  const park = (world: World) => void executeClick(Tool.PARK, at, world);
  const home = (world: World) => {
    zone(world);
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [at], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { ...at, w: 1, h: 1 } });
  };

  it.each([
    ['locked', Tool.POLICE_STATION, (w: World) => w.setMilestone(0)],
    ['building', Tool.POLICE_STATION, home],
    ['building', Tool.PARK, home],
    ['same', Tool.PARK, park],
    ['zone', Tool.WATER_TOWER, zone],
    ['road', Tool.PARK, road],
    ['water', Tool.PARK, flood],
    ['slope', Tool.PARK, held(ramp)],
    ['slope', Tool.WATER_TOWER, held(wedge)],
    ['building', Tool.ROAD, home],
    ['building', Tool.ROAD, park],
    ['slope', Tool.ROAD, held(wedge)],
    ['same', Tool.ROAD, road],
    ['building', Tool.ZONE_COMMERCIAL, park],
    ['road', Tool.ZONE_COMMERCIAL, road],
    ['water', Tool.ZONE_COMMERCIAL, flood],
    ['slope', Tool.ZONE_COMMERCIAL, wedge],
    ['slope', Tool.ZONE_COMMERCIAL, ramp],
    ['slope', Tool.ZONE_COMMERCIAL, cliff],
    ['same', Tool.ZONE_RESIDENTIAL, home],
    ['nothing', Tool.BULLDOZE, () => {}],
    ['occupied', Tool.TERRAIN_UP, road],
    ['occupied', Tool.TERRAIN_DOWN, zone],
    ['occupied', Tool.TERRAIN_LEVEL, park],
    ['ground', Tool.TERRAIN_LEVEL, () => {}],
    ['money', Tool.ROAD, (w: World) => w.setMoney(9)],
    ['money', Tool.PARK, (w: World) => w.setMoney(99)],
  ] as const)('%s for %s', (reason, tool, prepare) => {
    const world = makeWorld(8);
    prepare(world);
    expect(plan(tool, world)).toMatchObject({ tool, tiles: 1, reason });
    expect(executeClick(tool, at, world).changedTiles).toEqual([]);
  });

  it.each([
    [Tool.PARK, wedge, 4, PARK_COST],
    [Tool.PARK, ramp, 6, PARK_COST],
    [Tool.WATER_TOWER, wedge, 4, WATER_TOWER_COST],
    [Tool.ROAD, wedge, 4, 10],
    // A road climbs an even slope.
    [Tool.ROAD, ramp, 0, 10],
  ] as const)('%s shapes the free ground under it', (tool, prepare, reshaped, price) => {
    const world = makeWorld(8);
    prepare(world);
    const groundCost = reshaped * landPrice;
    const planned = plan(tool, world);
    expect(planned).toMatchObject({ reason: null, tiles: 1, changes: 1, sloped: 0, groundCost, cost: price + groundCost });
    // The preview and the reach are those of what is built, not of the ground round it.
    expect(planned.preview).toMatchObject({ pathTiles: [at], rejected: [] });
    const before = world.getMoney();
    executeClick(tool, at, world);
    expect(world.canBuildAt(2, 2, 1, 1)).toBe(reshaped > 0);
    expect(before - world.getMoney()).toBe(planned.cost);
  });

  it.each([['wedge', wedge], ['ramp', ramp]] as const)('a zone on a %s beside a street costs what shaping one tile costs on top, and moves no ground', (_, prepare) => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, { x: 2, y: 1 }, world);
    prepare(world);
    const terrain = world.getTerrain().toJSON();
    const planned = plan(Tool.ZONE_COMMERCIAL, world);
    expect(planned).toMatchObject({ reason: null, tiles: 1, changes: 1, sloped: 0, ground: [], groundCost: landPrice, cost: ZONE_COST + landPrice, preview: { pathTiles: [at], rejected: [] } });
    let before = world.getMoney();
    executeClick(Tool.ZONE_COMMERCIAL, at, world);
    expect(before - world.getMoney()).toBe(planned.cost);
    expect(world.getTerrain().toJSON()).toEqual(terrain);
    // The walls are paid once: another use costs the zone alone.
    before = world.getMoney();
    expect(plan(Tool.ZONE_INDUSTRIAL, world)).toMatchObject({ reason: null, groundCost: 0, cost: ZONE_COST });
    executeClick(Tool.ZONE_INDUSTRIAL, at, world);
    expect(before - world.getMoney()).toBe(ZONE_COST);
  });

  it.each(TERRAIN_COST.map((price, milestone) => [milestone, price]))('at milestone %i the walls of a sloped tile cost %i', (milestone, price) => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, { x: 2, y: 1 }, world);
    ramp(world);
    world.setMilestone(milestone);
    expect(plan(Tool.ZONE_RESIDENTIAL, world)).toMatchObject({ reason: null, groundCost: price, cost: ZONE_COST + price });
  });

  it.each([
    // Its garden takes the slope, whatever street came later.
    ['N', [3, 3, 3, 2], [[0, 0], [1, 0], [2, 0]], [[2, 1]], null],
    // The land is the garden of nobody: the house faces the other street.
    ['E', [4, 4, 3, 2], [[2, 1]], [[0, 0], [1, 0], [2, 0]], 'slope'],
  ] as const)('a zone drag over a house that faces %s and the slope behind it reckons with that house', (frontage, rows, first, later, reason) => {
    const world = makeWorld(8);
    for (let vy = 0; vy <= 8; vy++) for (let vx = 0; vx <= 8; vx++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vy === 1 && vx > 1 && frontage === 'E' ? 3 : rows[Math.min(vy, 3)]);
    for (const [x, y] of [...first, ...later]) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    const [house, behind] = [{ x: 1, y: 1 }, { x: 1, y: 2 }];
    world.getMap().setTile(1, 1, createTile(1, 1, TileType.ZONE_RESIDENTIAL));
    expect(world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [house], anchor: house, level: 1, density: 0, age: 0, abandoned: false, frontage, structureRect: { ...house, w: 1, h: 1 } })).not.toBeNull();
    expect(planAction(Tool.ZONE_RESIDENTIAL, house, behind, world).reason).toBe(reason);
    expect(planAction(Tool.ZONE_RESIDENTIAL, behind, behind, world).reason).toBe(reason);
    world.getMap().setTile(1, 2, createTile(1, 2, TileType.ZONE_RESIDENTIAL));
    expect(classifyEmptyZoneSpawnBlock(behind, world, () => true) === null).toBe(reason === null);
  });

  describe('spoils', () => {
    const isOpen = (world: World, x: number, y: number) => classifyEmptyZoneSpawnBlock({ x, y }, world, () => true) === null;

    it('counts zoned land that the ground of a park makes too steep for its street', () => {
      const world = makeWorld(8);
      // Homes on a slope under a street; the park stands on a height behind them and pulls their far corners down.
      executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 6, y: 1 }, world);
      const terrain = world.getTerrain();
      for (let vx = 0; vx <= 8; vx++) { for (const vy of [0, 1, 2]) terrain.unsafeSetVertexHeight(vx, vy, 5); terrain.unsafeSetVertexHeight(vx, 3, 4); for (let vy = 4; vy <= 8; vy++) terrain.unsafeSetVertexHeight(vx, vy, 2); }
      terrain.unsafeSetVertexHeight(3, 3, 3);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, { x: 4, y: 2 }, world);
      expect([2, 3, 4].map((x) => isOpen(world, x, 2))).toEqual([true, true, true]);
      const planned = planAction(Tool.PARK, { x: 3, y: 3 }, { x: 3, y: 3 }, world);
      executeClick(Tool.PARK, { x: 3, y: 3 }, world);
      expect([2, 3, 4].map((x) => isOpen(world, x, 2))).toEqual([false, false, false]);
      expect(planned).toMatchObject({ reason: null, spoils: 3 });
    });

    it('counts the garden that a park cuts off from its house', () => {
      const world = makeWorld(8);
      executeDrag(Tool.ROAD, { x: 0, y: 0 }, { x: 6, y: 0 }, world);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 1 }, { x: 2, y: 4 }, world);
      const house = { x: 2, y: 1 };
      world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [1, 2, 3, 4].map((y) => ({ x: 2, y })), anchor: house, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { ...house, w: 1, h: 1 } });
      const at = { x: 2, y: 2 };
      expect(planAction(Tool.PARK, at, at, world)).toMatchObject({ reason: null, takes: 'residential', spoils: 2 });
      expect(planAction(Tool.PARK, { x: 2, y: 4 }, { x: 2, y: 4 }, world).spoils).toBe(0);
      executeClick(Tool.PARK, at, world);
      expect([3, 4].map((y) => [world.getMap().getBuildings().getBuildingAt(2, y), isOpen(world, 2, y)])).toEqual([[null, false], [null, false]]);
    });

    it('counts zoned land behind a park or a road that takes its way to the street, but not what has a building or had no street', () => {
      const world = makeWorld(8);
      executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 6, y: 1 }, world);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, { x: 2, y: 7 }, world);
      const first = { x: 2, y: 2 };
      // Two of the six tiles lie too deep for any lot.
      expect(planAction(Tool.PARK, first, first, world)).toMatchObject({ reason: null, takes: 'empty', spoils: 3 });
      // All of it gets another street.
      expect(planAction(Tool.ROAD, first, { x: 2, y: 5 }, world)).toMatchObject({ reason: null, zonesTaken: 4, spoils: 0 });
      expect(planAction(Tool.ZONE_COMMERCIAL, first, first, world).spoils).toBe(0);
      expect(planAction(Tool.PARK, { x: 4, y: 2 }, { x: 4, y: 2 }, world).spoils).toBe(0);
    });
  });

  it('a zone drag from a road counts what it builds, and its walls apart', () => {
    const world = makeWorld(8);
    executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 6, y: 1 }, world);
    ramp(world);
    const planned = planAction(Tool.ZONE_COMMERCIAL, { x: 0, y: 1 }, { x: 6, y: 2 }, world);
    // The two raised corners belong to three tiles of the drag.
    expect(planned).toMatchObject({ reason: null, tiles: 14, changes: 7, groundCost: 3 * landPrice, cost: 7 * ZONE_COST + 3 * landPrice, sloped: 0, ground: [] });
    expect(planned.preview.pathTiles).toHaveLength(14);
    const flat = makeWorld(8);
    executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 6, y: 1 }, flat);
    expect(plannedReach(world, planned, [])).toEqual(plannedReach(flat, planAction(Tool.ZONE_COMMERCIAL, { x: 0, y: 1 }, { x: 6, y: 2 }, flat), []));
    // Digging alone shows and counts the tiles that change.
    const level = planAction(Tool.TERRAIN_LEVEL, { x: 0, y: 2 }, { x: 6, y: 2 }, world);
    expect(level).toMatchObject({ tiles: 7, changes: 6, cost: 6 * landPrice, groundCost: 0 });
    expect(level.preview.pathTiles).toHaveLength(6);
  });

  it('a zone drag with no road leaves slopes out, free of charge, and counts them apart from what else is in the way', () => {
    const world = makeWorld(8);
    ramp(world);
    // A track is in the way like a road, but no lot opens on one.
    world.getRails().set(5, 2, true);
    const before = world.getMoney();
    // The two raised corners make tile 2 even and the tiles on both sides of it uneven.
    const planned = planAction(Tool.ZONE_INDUSTRIAL, { x: 0, y: 2 }, { x: 6, y: 2 }, world);
    expect(planned).toMatchObject({ reason: null, tiles: 7, changes: 3, cost: 3 * ZONE_COST, sloped: 3 });
    expect(planned.preview.rejected.map(({ x }) => x)).toEqual([1, 2, 3, 5]);
    expect(executeDrag(Tool.ZONE_INDUSTRIAL, { x: 0, y: 2 }, { x: 6, y: 2 }, world).changedTiles.map(({ x }) => x)).toEqual([0, 4, 6]);
    expect(before - world.getMoney()).toBe(planned.cost);
  });

  it('a zone drag over a block that is zoned already does not send the player to bulldoze its road or park', () => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, at, world);
    executeClick(Tool.PARK, { x: 3, y: 2 }, world);
    executeDrag(Tool.ZONE_RESIDENTIAL, at, { x: 4, y: 4 }, world);
    expect(planAction(Tool.ZONE_RESIDENTIAL, at, { x: 4, y: 4 }, world).reason).toBe('same');
    expect(planAction(Tool.ZONE_RESIDENTIAL, { x: 4, y: 4 }, at, world).reason).toBe('same');
    expect(planAction(Tool.ZONE_RESIDENTIAL, { x: 3, y: 2 }, { x: 4, y: 4 }, world).reason).toBe('same');
    // Nothing on these paths has the zone, so what stands there is in the way.
    expect(planAction(Tool.ZONE_RESIDENTIAL, at, { x: 3, y: 2 }, world).reason).toBe('road');
    // A slope can still be zoned once a road is near, wet ground once it is raised, and a road needs its whole path.
    world.getTerrain().unsafeSetVertexHeight(6, 5, 2);
    expect(planAction(Tool.ZONE_RESIDENTIAL, { x: 4, y: 4 }, { x: 5, y: 4 }, world).reason).toBe('slope');
    // Also when a road and a park come before it on the path.
    executeDrag(Tool.ZONE_RESIDENTIAL, at, { x: 5, y: 4 }, world);
    expect(planAction(Tool.ZONE_RESIDENTIAL, at, { x: 5, y: 4 }, world).reason).toBe('slope');
    world.getTerrain().unsafeSetVertexHeight(6, 5, SEA_LEVEL);
    expect(planAction(Tool.ZONE_RESIDENTIAL, at, { x: 5, y: 4 }, world).reason).toBe('water');
    expect(planAction(Tool.ROAD, at, { x: 4, y: 2 }, world).reason).toBe('building');
  });

  it.each([[Tool.ZONE_RESIDENTIAL, 1, 6], [Tool.PARK, 6, 2]] as const)('a drag of %s from a road names the free ground that keeps it out, not the road', (tool, paid, tooHigh) => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, at, world);
    const next = { x: 2, y: 3 };
    const far = (height: number) => { for (const vx of [2, 3]) world.getTerrain().unsafeSetVertexHeight(vx, 4, height); };
    far(2);
    // A zone stands on a wall. A park takes the height of the road, unless one on the other side holds it at a second one.
    expect(planAction(tool, at, next, world)).toMatchObject({ reason: null, changes: 1, groundCost: paid * landPrice });
    world.getMap().setTile(2, 4, createTile(2, 4, TileType.ROAD));
    far(tooHigh);
    expect(planAction(tool, at, next, world).reason).toBe('slope');
    far(SEA_LEVEL);
    expect(planAction(tool, at, next, world).reason).toBe('water');
  });

  it('a park drag over parks does not send the player to bulldoze them or the road between, but names land that could still take one', () => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, at, world);
    executeDrag(Tool.PARK, at, { x: 4, y: 4 }, world);
    expect(planAction(Tool.PARK, at, { x: 4, y: 4 }, world).reason).toBe('same');
    expect(planAction(Tool.PARK, { x: 4, y: 4 }, at, world).reason).toBe('same');
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 5, y: 2 }, { x: 5, y: 4 }, world);
    expect(planAction(Tool.PARK, at, { x: 5, y: 4 }, world).reason).toBe('zone');
  });

  describe('a road through zoned land', () => {
    const [from, to] = [{ x: 0, y: 3 }, { x: 5, y: 3 }];
    /** Homes land on 3x3 tiles in the way of a road along y 3. */
    const block = () => {
      const world = makeWorld(8);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, { x: 4, y: 4 }, world);
      return world;
    };
    const typesOn = (world: World, y: number) => [0, 1, 2, 3, 4, 5].map((x) => world.getMap().getTile(x, y)!.type);

    it('takes the tiles without a building for the price of the road and of Bulldoze, and says how many', () => {
      const world = block(), money = world.getMoney();
      const cost = 3 * ROAD_COST + 3 * (ROAD_COST + BULLDOZE_COST);
      expect(cost).toBe(3 * 10 + 3 * 12);
      expect(planAction(Tool.ROAD, from, to, world)).toMatchObject({ reason: null, tiles: 6, changes: 6, cost, zonesTaken: 3, takes: null, removes: [], preview: { rejected: [] } });
      expect(executeDrag(Tool.ROAD, from, to, world)).toMatchObject({ changedTiles: { length: 6 }, removedBuildingIds: [], cutBuildingIds: [] });
      expect(money - world.getMoney()).toBe(cost);
      expect(typesOn(world, 3)).toEqual(Array(6).fill(TileType.ROAD));
      for (const y of [2, 4]) expect(typesOn(world, y).filter(isZoneType)).toHaveLength(3);
      expect(deserializeWorldInto(new World(8, 8), serializeWorld(world))).toBe(true);
      expect(planAction(Tool.ROAD, from, to, world)).toMatchObject({ reason: 'same', zonesTaken: 0 });
    });

    it('makes the same city as Bulldoze and Road', () => {
      const [once, twice] = [block(), block()];
      executeDrag(Tool.ROAD, from, to, once);
      executeDrag(Tool.BULLDOZE, { x: 2, y: 3 }, { x: 4, y: 3 }, twice);
      executeDrag(Tool.ROAD, from, to, twice);
      for (let day = 0; day < 60; day++) [once, twice].forEach((world) => world.tick());
      expect(serializeWorld(once)).toBe(serializeWorld(twice));
    });

    it.each([['a house', 3], ['its garden', 4]])('is refused as a whole by %s, and nothing is paid', (_, y) => {
      const world = block();
      world.getMap().getBuildings().addBuilding({
        type: 'residential', footprint: [{ x: 3, y: 3 }, { x: 3, y: 4 }], anchor: { x: 3, y: 3 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { x: 3, y: 3, w: 1, h: 1 },
      });
      const before = serializeWorld(world);
      expect(planAction(Tool.ROAD, { x: 0, y }, { x: 5, y }, world)).toMatchObject({ reason: 'building', cost: 0, zonesTaken: 0, yard: y === 4 ? 'residential' : null, preview: { allOrNothingBlocked: true, rejected: [{ x: 3, y }] } });
      expect(executeDrag(Tool.ROAD, { x: 0, y }, { x: 5, y }, world).changedTiles).toEqual([]);
      expect(serializeWorld(world)).toBe(before);
    });

    it('needs the money for all of it', () => {
      const world = block();
      world.setMoney(65);
      const before = serializeWorld(world);
      expect(planAction(Tool.ROAD, from, to, world)).toMatchObject({ reason: 'money', cost: 66, zonesTaken: 0 });
      expect(executeDrag(Tool.ROAD, from, to, world).changedTiles).toEqual([]);
      expect(serializeWorld(world)).toBe(before);
      world.setMoney(66);
      expect(executeDrag(Tool.ROAD, from, to, world).changedTiles).toHaveLength(6);
    });

    it('brings houses to both sides of a street through the middle of a block', () => {
      const world = new World(16, 16, { regenerate: false });
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 5 }, { x: 8, y: 9 }, world);
      executeDrag(Tool.ROAD, { x: 2, y: 7 }, { x: 12, y: 7 }, world);
      executeClick(Tool.POWER_PLANT, { x: 11, y: 8 }, world);
      for (let day = 0; day < 200; day++) world.tick();
      const homes = [...world.getMap().getBuildings().iterBuildings()];
      expect(homes.some(({ anchor }) => anchor.y < 7)).toBe(true);
      expect(homes.some(({ anchor }) => anchor.y > 7)).toBe(true);
    });
  });

  describe('a park on zoned land', () => {
    /** A street along y 1 and two homes on 2x4 tiles of zone below it, both one deep. */
    const block = () => {
      const world = makeWorld(8);
      executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 7, y: 1 }, world);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, { x: 3, y: 5 }, world);
      const [home, beside] = [2, 3].map((x) => world.getMap().getBuildings().addBuilding({
        type: 'residential', footprint: [2, 3, 4].map((y) => ({ x, y })), anchor: { x, y: 2 }, level: 3, density: 1, age: 0, abandoned: false, frontage: 'N', structureRect: { x, y: 2, w: 1, h: 1 },
      })!);
      return { world, home, beside };
    };
    const garden = { x: 2, y: 3 };

    it('takes the garden and the land behind it for the price of the park and of Bulldoze, and leaves the house as it was', () => {
      const { world, home } = block();
      const people = world.getPopulation(), money = world.getMoney();
      expect(planAction(Tool.PARK, garden, garden, world)).toMatchObject({ reason: null, takes: 'residential', cost: PARK_COST + BULLDOZE_COST, changes: 1, removes: [] });
      expect(executeClick(Tool.PARK, garden, world)).toEqual({ changedTiles: [garden], affectedTiles: [], removedBuildingIds: [], cutBuildingIds: [home.id] });
      expect(money - world.getMoney()).toBe(PARK_COST + BULLDOZE_COST);
      expect(world.getMap().getTile(2, 3)?.type).toBe(TileType.PARK);
      expect(world.getStructureMap().getStructureAt(2, 3)?.type).toBe('park');
      expect(world.getMap().getBuildings().getBuilding(home.id)).toMatchObject({ footprint: [{ x: 2, y: 2 }], level: 3, density: 1 });
      expect(world.getPopulation()).toBe(people);
      expect(deserializeWorldInto(new World(8, 8), serializeWorld(world))).toBe(true);
    });

    it('is the same city as after Bulldoze and Park', () => {
      const [once, twice] = [block().world, block().world];
      executeClick(Tool.PARK, garden, once);
      executeClick(Tool.BULLDOZE, garden, twice);
      executeClick(Tool.PARK, garden, twice);
      for (let day = 0; day < 60; day++) [once, twice].forEach((world) => world.tick());
      expect(serializeWorld(once)).toEqual(serializeWorld(twice));
    });

    it('also takes land with a zone alone, but no tile that a building stands on or a track runs over', () => {
      const { world } = block();
      const free = { x: 2, y: 5 };
      expect(planAction(Tool.PARK, free, free, world)).toMatchObject({ reason: null, takes: 'empty', cost: PARK_COST + BULLDOZE_COST });
      const house = { x: 2, y: 2 };
      expect(planAction(Tool.PARK, house, house, world)).toMatchObject({ reason: 'building', takes: null, yard: null });
      world.getRails().set(garden.x, garden.y, true);
      expect(planAction(Tool.PARK, garden, garden, world).reason).toBe('track');
      expect(executeClick(Tool.PARK, garden, world).changedTiles).toEqual([]);
    });

    it('never comes with a drag, which goes round zoned land as before', () => {
      const { world } = block();
      expect(planAction(Tool.PARK, garden, { x: 2, y: 4 }, world)).toMatchObject({ reason: 'building', yard: 'residential', takes: null });
      expect(planAction(Tool.PARK, { x: 2, y: 5 }, { x: 3, y: 5 }, world).reason).toBe('zone');
      const before = world.getMoney();
      const row = planAction(Tool.PARK, { x: 0, y: 3 }, { x: 5, y: 3 }, world);
      expect(row).toMatchObject({ reason: null, tiles: 6, changes: 4, cost: 4 * PARK_COST, takes: null });
      expect(executeDrag(Tool.PARK, { x: 0, y: 3 }, { x: 5, y: 3 }, world)).toMatchObject({ cutBuildingIds: [] });
      expect(before - world.getMoney()).toBe(4 * PARK_COST);
      expect([2, 3].map((x) => world.getMap().getTile(x, 3)?.type)).toEqual([TileType.ZONE_RESIDENTIAL, TileType.ZONE_RESIDENTIAL]);
    });

    it('needs the money for both, and no other building does it', () => {
      const { world } = block();
      world.setMoney(PARK_COST + BULLDOZE_COST - 1);
      expect(planAction(Tool.PARK, garden, garden, world)).toMatchObject({ reason: 'money', takes: null });
      expect(executeClick(Tool.PARK, garden, world).changedTiles).toEqual([]);
      world.setMoney(1_000_000);
      expect(planAction(Tool.WATER_TOWER, garden, garden, world).reason).toBe('building');
    });

    it('flattens a zoned slope and tilts the empty zones round it, but keeps off one that what stands beside it holds', () => {
      const world = makeWorld(8);
      wedge(world);
      for (const y of [2, 3]) for (const x of [2, 3]) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
      expect(plan(Tool.PARK, world)).toMatchObject({ reason: null, ground: [{ vx: 3, vy: 3, height: 1 }], groundCost: 4 * landPrice });
      const beside = makeWorld(8);
      held(wedge)(beside);
      beside.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
      expect(plan(Tool.PARK, beside).reason).toBe('slope');
    });

    it('is refused in a garden on a slope, whose building holds the ground', () => {
      const world = makeWorld(8);
      executeClick(Tool.ROAD, { x: 2, y: 1 }, world);
      executeDrag(Tool.ZONE_RESIDENTIAL, at, { x: 2, y: 3 }, world);
      for (const vx of [2, 3]) world.getTerrain().unsafeSetVertexHeight(vx, 4, 2);
      world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [at, { x: 2, y: 3 }], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { ...at, w: 1, h: 1 } });
      expect(planAction(Tool.PARK, { x: 2, y: 3 }, { x: 2, y: 3 }, world)).toMatchObject({ reason: 'slope', yard: 'residential' });
    });
  });

  it('off-map for a footprint that sticks out', () => {
    expect(planAction(Tool.POLICE_STATION, { x: 7, y: 7 }, { x: 7, y: 7 }, makeWorld(8)).reason).toBe('off-map');
  });

  it('ground for land at its highest and its lowest', () => {
    const world = makeWorld(8);
    for (const [vx, vy] of [[2, 2], [3, 2], [2, 3], [3, 3]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, MAX_ELEVATION);
    expect(plan(Tool.TERRAIN_UP, world).reason).toBe('ground');
    for (const [vx, vy] of [[2, 2], [3, 2], [2, 3], [3, 3]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, SEA_LEVEL);
    expect(plan(Tool.TERRAIN_DOWN, world).reason).toBe('ground');
  });

  it('without the money the whole footprint is red and no building is marked for removal', () => {
    const world = makeWorld(8);
    home(world);
    world.setMoney(4);
    const rezone = planAction(Tool.ZONE_COMMERCIAL, at, { x: 4, y: 2 }, world);
    expect(rezone).toMatchObject({ reason: 'money', cost: 15, money: 4, removes: [] });
    expect(rezone.preview.rejected).toEqual(rezone.preview.pathTiles);
    expect(rezone.preview.affectedBuildingIds.size).toBe(0);
    expect(planAction(Tool.POLICE_STATION, { x: 4, y: 4 }, { x: 4, y: 4 }, world).preview.rejected).toHaveLength(4);
  });

  it('a building under a zone of another type is marked, under the same type it is not', () => {
    const world = makeWorld(8);
    home(world);
    expect(plan(Tool.ZONE_COMMERCIAL, world).preview.affectedBuildingIds.size).toBe(1);
    expect(plan(Tool.ZONE_RESIDENTIAL, world).preview.affectedBuildingIds.size).toBe(0);
    for (const tool of [Tool.ZONE_COMMERCIAL, Tool.BULLDOZE]) expect(plan(tool, world).removes).toEqual(['residential']);
  });

  it('a park drag fills its area around what is in the way, for the price it said, or does nothing without the money', () => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, { x: 3, y: 2 }, world);
    executeClick(Tool.PARK, { x: 2, y: 3 }, world);
    const end = { x: 4, y: 3 };
    // Three by two tiles, less the road and the park.
    const cost = 4 * PARK_COST;
    world.setMoney(cost - 1);
    const poor = planAction(Tool.PARK, at, end, world);
    expect(poor).toMatchObject({ reason: 'money', cost });
    expect(poor.preview.rejected).toHaveLength(6);
    expect(executeDrag(Tool.PARK, at, end, world).changedTiles).toEqual([]);

    world.setMoney(cost);
    const plan = planAction(Tool.PARK, at, end, world);
    expect(plan).toMatchObject({ tiles: 6, changes: 4, cost, reason: null });
    expect(plan.preview.rejected).toEqual([{ x: 3, y: 2 }, { x: 2, y: 3 }]);
    expect(plan.preview.allOrNothingBlocked).toBe(false);
    expect(executeDrag(Tool.PARK, at, end, world).changedTiles).toHaveLength(4);
    expect(world.getMoney()).toBe(0);
    expect(world.getStructureMap().getAllStructures().filter((s) => s.type === 'park')).toHaveLength(5);
    expect(world.getMap().getTile(3, 2)?.type).toBe(TileType.ROAD);
    expect(deserializeWorldInto(new World(8, 8, { regenerate: false }), serializeWorld(world))).toBe(true);
  });

  it('a drag with any other placed building is one building at its start', () => {
    for (const tool of Object.values(Tool).filter((tool) => isStructureType(tool) && tool !== Tool.PARK)) {
      const world = makeWorld(16);
      world.setMoney(1_000_000);
      if (isStructureType(tool) && isHarbour(tool)) coast(16, 5, world);
      else earnLandmarks(world, 0, 8);
      // Afterwards, because that sets the tier too.
      unlocked(world);
      // A harbour takes the place whose middle is next to the pointer.
      const start = isStructureType(tool) && isHarbour(tool) ? { x: 3, y: 3 } : at;
      expect(planAction(tool, start, { x: 6, y: 6 }, world)).toMatchObject({ tiles: 1, changes: 1 });
      executeDrag(tool, start, { x: 6, y: 6 }, world);
      expect(world.getStructureMap().getAllStructures().filter(({ type }) => type !== 'park').map((s) => s.anchor), tool).toEqual([at]);
    }
  });

  it('a zone drag counts the tiles it skips; bulldoze counts placed buildings once', () => {
    const world = makeWorld(8);
    executeClick(Tool.ROAD, { x: 3, y: 2 }, world);
    expect(planAction(Tool.ZONE_RESIDENTIAL, at, { x: 4, y: 2 }, world)).toMatchObject({ tiles: 3, changes: 2, cost: 10, reason: null });
    executeClick(Tool.POLICE_STATION, { x: 5, y: 5 }, world);
    expect(planAction(Tool.BULLDOZE, { x: 5, y: 5 }, { x: 6, y: 6 }, world)).toMatchObject({ tiles: 4, changes: 1, cost: BULLDOZE_COST, removes: ['police_station'], reason: null });
  });
});

describe('Rail', () => {
  const RICH = 1_000_000;
  /** Stations at 0, 4 and 8, 4, six tiles apart. */
  function railWorld(): World {
    const world = makeWorld(12);
    world.setMilestone(RAIL_FROM);
    world.setMoney(RICH);
    for (const x of [0, 8]) executeClick(Tool.CENTRAL_STATION, { x, y: 4 }, world);
    world.setMoney(RICH);
    return world;
  }
  const from = { x: 1, y: 4 };
  const to = { x: 8, y: 4 };
  const at = { x: 4, y: 4 };

  it('one drag joins two stations, for the price the plan said', () => {
    const world = railWorld();
    const plan = planAction(Tool.RAIL, from, to, world);
    expect(plan).toMatchObject({ tiles: 6, changes: 6, cost: 6 * RAIL_COST, reason: null, rail: { more: 0, joins: true }, tracksRemoved: 0 });
    const { changedTiles } = executeDrag(Tool.RAIL, from, to, world);
    expect(changedTiles).toEqual(plan.preview.pathTiles);
    expect(world.getRails().cells()).toEqual([2, 3, 4, 5, 6, 7].map((x) => 4 * 12 + x));
    expect(world.getMoney()).toBe(RICH - plan.cost);
  });

  it('says when a track joins no two stations, also for a longer line', () => {
    const world = railWorld();
    expect(planAction(Tool.RAIL, from, at, world).rail).toEqual({ more: 0, joins: false });
    executeDrag(Tool.RAIL, from, at, world);
    expect(planAction(Tool.RAIL, at, to, world).rail).toEqual({ more: 0, joins: true });
  });

  it('before City a click and a drag build and charge nothing', () => {
    const world = railWorld();
    world.setMilestone(RAIL_FROM - 1);
    for (const end of [at, to]) {
      expect(planAction(Tool.RAIL, at, end, world)).toMatchObject({ reason: 'locked', rail: null, preview: { pathTiles: [at], rejected: [at] } });
      expect(executeDrag(Tool.RAIL, at, end, world).changedTiles).toEqual([]);
    }
    expect(executeClick(Tool.RAIL, at, world).changedTiles).toEqual([]);
    expect([world.getMoney(), world.getRails().count()]).toEqual([RICH, 0]);
  });

  it('a click is a drag of one tile', () => {
    const [clicked, dragged] = [railWorld(), railWorld()];
    // Beside the middle of a track, and on open land beside nothing, a click must be refused like a drag.
    for (const tile of [{ x: 5, y: 9 }, { x: 2, y: 4 }, { x: 3, y: 4 }, { x: 4, y: 4 }, { x: 3, y: 3 }, { x: 0, y: 4 }]) {
      expect(executeClick(Tool.RAIL, tile, clicked)).toEqual(executeDrag(Tool.RAIL, tile, tile, dragged));
      expect(serializeWorld(clicked)).toBe(serializeWorld(dragged));
    }
    expect(clicked.getRails().count()).toBe(3);
  });

  it('a click on open land beside nothing buys no track, and a drag from there does', () => {
    const world = railWorld();
    expect(planAction(Tool.RAIL, at, at, world)).toMatchObject({ reason: 'lone', changes: 0, cost: 0, rail: null });
    expect(executeClick(Tool.RAIL, at, world).changedTiles).toEqual([]);
    expect([world.getMoney(), world.getRails().count()]).toEqual([RICH, 0]);
    expect(executeDrag(Tool.RAIL, at, { x: 5, y: 4 }, world).changedTiles).toHaveLength(2);
  });

  it('is all or nothing: one coin short builds no tile', () => {
    const world = railWorld();
    world.setMoney(6 * RAIL_COST - 1);
    const plan = planAction(Tool.RAIL, from, to, world);
    expect(plan).toMatchObject({ reason: 'money', cost: 6 * RAIL_COST, rail: null });
    expect(plan.preview.rejected).toHaveLength(6);
    expect(executeDrag(Tool.RAIL, from, to, world).changedTiles).toEqual([]);
    world.setMoney(RAIL_COST - 1);
    const beside = { x: 2, y: 4 };
    expect(planAction(Tool.RAIL, beside, beside, world).reason).toBe('money');
    expect(executeClick(Tool.RAIL, beside, world).changedTiles).toEqual([]);
    expect(world.getRails().count()).toBe(0);
  });

  it('shows the tile that is to blame, in red unless only the end of the drag is missing', () => {
    const world = railWorld();
    executeClick(Tool.ZONE_RESIDENTIAL, { x: 4, y: 9 }, world);
    const refused = (tile: TileCoord, start = tile) => {
      const { reason, preview } = planAction(Tool.RAIL, start, tile, world);
      return [reason, preview.pathTiles, preview.rejected, preview.allOrNothingBlocked];
    };
    expect(refused({ x: 4, y: 9 }, at)).toEqual(['zone', [{ x: 4, y: 9 }], [{ x: 4, y: 9 }], true]);
    expect(refused(from)).toEqual(['one-station', [from], [], false]);
    expect(refused(at)).toEqual(['lone', [at], [], false]);
    world.getRails().set(at.x, at.y, true);
    expect(refused(at)).toEqual(['same', [at], [], false]);
    expect(refused({ x: 12, y: 4 })).toEqual(['off-map', [], [], false]);
  });

  it('bulldoze takes the track first, also without money, and the road below only the second time', () => {
    const world = railWorld();
    executeDrag(Tool.ROAD, { x: 4, y: 2 }, { x: 4, y: 6 }, world);
    executeDrag(Tool.RAIL, from, to, world);
    world.setMoney(0);
    expect(planAction(Tool.BULLDOZE, at, at, world)).toMatchObject({ reason: null, changes: 1, cost: BULLDOZE_COST, removes: [], tracksRemoved: 1 });
    expect(executeClick(Tool.BULLDOZE, at, world).changedTiles).toEqual([at]);
    expect(world.getRails().count()).toBe(5);
    expect(world.getMap().getTile(4, 4)?.type).toBe(TileType.ROAD);
    expect(executeClick(Tool.BULLDOZE, at, world).changedTiles).toEqual([at]);
    expect(world.getMap().getTile(4, 4)?.type).toBe(TileType.DIRT);
    // The rest of the line, and both stations with it.
    expect(planAction(Tool.BULLDOZE, { x: 0, y: 4 }, { x: 9, y: 4 }, world)).toMatchObject({ changes: 7, tracksRemoved: 5, removes: ['central_station', 'central_station'] });
  });

  it('a road goes under a track and a track over a road; a zone goes round it and a building is refused', () => {
    const world = railWorld();
    executeDrag(Tool.RAIL, from, to, world);
    expect(executeDrag(Tool.ROAD, { x: 4, y: 3 }, { x: 4, y: 5 }, world).changedTiles).toHaveLength(3);
    expect(world.getRails().has(4, 4)).toBe(true);
    const block = [{ x: 5, y: 3 }, { x: 6, y: 5 }] as const;
    expect(planAction(Tool.ZONE_RESIDENTIAL, ...block, world)).toMatchObject({ tiles: 6, changes: 4, reason: null });
    executeDrag(Tool.ZONE_RESIDENTIAL, ...block, world);
    expect(world.getMap().getTile(5, 4)?.type).toBe(TileType.GRASS);
    // What is left of the block is under the track, and that is not in the way of anything.
    expect(planAction(Tool.ZONE_RESIDENTIAL, ...block, world).reason).toBe('same');
    for (const tool of [Tool.PARK, Tool.ZONE_COMMERCIAL, Tool.POLICE_STATION]) {
      expect(planAction(tool, { x: 7, y: 4 }, { x: 7, y: 4 }, world).reason).toBe('track');
      expect(executeClick(tool, { x: 7, y: 4 }, world).changedTiles).toEqual([]);
    }
    // Under a track the road is not what must go first.
    expect(planAction(Tool.PARK, at, at, world).reason).toBe('track');
  });

  it('terrain tools treat a track as if it were not there', () => {
    const world = railWorld();
    executeDrag(Tool.RAIL, from, to, world);
    expect(executeClick(Tool.TERRAIN_UP, { x: 5, y: 4 }, world).changedTiles.length).toBeGreaterThan(0);
    expect(world.getRails().count()).toBe(6);
  });
});

describe('Bus Stop', () => {
  /** A street along row 4 with a bridge over 8 and 9. */
  function street(money = 100_000): World {
    const world = makeWorld(12);
    world.setMilestone(BUS_FROM);
    for (const vx of [9]) for (let vy = 4; vy <= 5; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    for (let x = 0; x < 12; x++) world.getMap().setTile(x, 4, createTile(x, 4, TileType.ROAD));
    world.setMoney(money);
    return world;
  }
  const at = { x: 3, y: 4 };
  const roadAt = (world: World, { x, y }: TileCoord) => world.getMap().getTile(x, y)!.type === TileType.ROAD;

  it('goes on a road for the price the plan said, and the road stays', () => {
    const world = street();
    const plan = planAction(Tool.BUS_STOP, at, at, world);
    expect(plan).toMatchObject({ reason: null, cost: BUS_STOP_COST, changes: 1, bus: { kind: 'first', more: 0 }, busStopsRemoved: 0, preview: { pathTiles: [at], rejected: [] } });
    expect(executeClick(Tool.BUS_STOP, at, world).changedTiles).toEqual([at]);
    expect([world.getMoney(), world.getBusStops().cells(), roadAt(world, at)]).toEqual([100_000 - BUS_STOP_COST, [4 * 12 + 3], true]);
    expect(planAction(Tool.BUS_STOP, { x: 10, y: 4 }, { x: 10, y: 4 }, world).bus).toEqual({ kind: 'joined', more: 0, joins: null });
  });

  it('is refused before Town, off the road, on a bridge, where one stands and without the money, for nothing', () => {
    const world = street();
    const refuses = (tile: TileCoord, reason: string, rejected: TileCoord[]) => {
      const before = serializeWorld(world);
      expect(planAction(Tool.BUS_STOP, tile, tile, world)).toMatchObject({ reason, bus: null, cost: reason === 'money' ? BUS_STOP_COST : 0, preview: { rejected } });
      expect(executeClick(Tool.BUS_STOP, tile, world).changedTiles).toEqual([]);
      expect(serializeWorld(world)).toBe(before);
    };
    world.setMilestone(BUS_FROM - 1);
    refuses(at, 'locked', [at]);
    world.setMilestone(BUS_FROM);
    executeClick(Tool.PARK, { x: 3, y: 5 }, world);
    for (const tile of [{ x: 3, y: 3 }, { x: 3, y: 5 }, { x: 8, y: 4 }]) refuses(tile, 'no-road', [tile]);
    expect(world.isBridge(8, 4)).toBe(true);
    refuses({ x: 12, y: 4 }, 'off-map', []);
    executeClick(Tool.BUS_STOP, at, world);
    refuses(at, 'same', []);
    world.setMoney(BUS_STOP_COST - 1);
    refuses({ x: 4, y: 4 }, 'money', [{ x: 4, y: 4 }]);
  });

  it('a drag places one, where it began', () => {
    const world = street();
    expect(planAction(Tool.BUS_STOP, at, { x: 6, y: 4 }, world)).toMatchObject({ tiles: 1, changes: 1, cost: BUS_STOP_COST });
    expect(executeDrag(Tool.BUS_STOP, at, { x: 6, y: 4 }, world).changedTiles).toEqual([at]);
  });

  it('Bulldoze takes the track, then the stop, then the road, one with each click and also without money', () => {
    const world = street();
    executeClick(Tool.BUS_STOP, at, world);
    world.getRails().set(at.x, at.y, true);
    world.setMoney(0);
    const left = () => [world.getRails().has(at.x, at.y), world.getBusStops().has(at.x, at.y), roadAt(world, at)];
    for (const [plan, after] of [
      [{ tracksRemoved: 1, busStopsRemoved: 0 }, [false, true, true]],
      [{ tracksRemoved: 0, busStopsRemoved: 1 }, [false, false, true]],
      [{ tracksRemoved: 0, busStopsRemoved: 0 }, [false, false, false]],
    ] as const) {
      expect(planAction(Tool.BULLDOZE, at, at, world)).toMatchObject({ reason: null, cost: BULLDOZE_COST, changes: 1, removes: [], ...plan });
      expect(executeClick(Tool.BULLDOZE, at, world).changedTiles).toEqual([at]);
      expect(left()).toEqual(after);
    }
  });

  it('Bulldoze dragged over several takes them all, with the road between them', () => {
    const world = street();
    for (const x of [1, 3, 5]) executeClick(Tool.BUS_STOP, { x, y: 4 }, world);
    const box = [{ x: 0, y: 3 }, { x: 5, y: 5 }] as const;
    expect(planAction(Tool.BULLDOZE, ...box, world)).toMatchObject({ changes: 6, cost: 6 * BULLDOZE_COST, busStopsRemoved: 3 });
    executeDrag(Tool.BULLDOZE, ...box, world);
    expect(world.getBusStops().count()).toBe(0);
    expect([0, 1, 2, 3, 4, 5].map((x) => roadAt(world, { x, y: 4 }))).toEqual([false, true, false, true, false, true]);
  });

  it('goes with its road, however that went', () => {
    const world = street();
    executeClick(Tool.BUS_STOP, at, world);
    applyCommands([{ kind: 'tile', ...at, tile: createTile(at.x, at.y, TileType.DIRT) }], world);
    expect(world.getBusStops().count()).toBe(0);

    executeClick(Tool.BUS_STOP, { x: 6, y: 4 }, world);
    expect(world.getBuses().networks.size).toBe(1);
    applyCommands([{ kind: 'vertex-edit', direction: 'down', writes: tileVertices(6, 4).map(([vx, vy]) => ({ vx, vy, height: 0 })) }], world);
    expect([world.isWater(6, 4), world.getBusStops().count(), world.getBuses().networks.size]).toEqual([true, 0, 0]);
  });
});

describe('Subway', () => {
  /** A street along row 4 with a bridge over 20 and 21, and a road down from its west end. */
  function street(money = 1_000_000): World {
    const world = makeWorld(24);
    world.setMilestone(SUBWAY_FROM);
    for (let vy = 4; vy <= 5; vy++) world.getTerrain().unsafeSetVertexHeight(21, vy, 0);
    for (let x = 0; x < 24; x++) world.getMap().setTile(x, 4, createTile(x, 4, TileType.ROAD));
    for (let y = 5; y < 24; y++) world.getMap().setTile(0, y, createTile(0, y, TileType.ROAD));
    world.setMoney(money);
    return world;
  }
  const at = { x: 3, y: 4 };
  const roadAt = (world: World, { x, y }: TileCoord) => world.getMap().getTile(x, y)!.type === TileType.ROAD;
  const planOf = (world: World, tile: TileCoord, tool: Tool = Tool.SUBWAY) => planAction(tool, tile, tile, world);

  it('goes on a road for the price the plan said: the first alone, a further one with the tunnel to the nearest', () => {
    const world = street();
    expect(planOf(world, at)).toMatchObject({ reason: null, cost: SUBWAY_COST, changes: 1, subway: { kind: 'first', more: 0, tunnel: null }, entrancesRemoved: 0, preview: { pathTiles: [at], rejected: [] } });
    expect(executeClick(Tool.SUBWAY, at, world).changedTiles).toEqual([at]);
    expect([world.getMoney(), world.getEntrances().cells(), roadAt(world, at)]).toEqual([1_000_000 - SUBWAY_COST, [4 * 24 + 3], true]);

    // One tile more of distance is one tile more of tunnel, or across its corner, whichever way the road goes.
    expect([4, 5, 8, 9, 15].map((x) => planOf(world, { x, y: 4 }).cost)).toEqual([1, 2, 5, 6, 12].map((tiles) => SUBWAY_COST + TUNNEL_COST * tiles));
    expect(planOf(world, { x: 0, y: 10 })).toMatchObject({ cost: SUBWAY_COST + 6 * TUNNEL_COST, subway: { kind: 'joined', more: 0, tunnel: { to: at, tiles: 6 } } });
    const second = { x: 15, y: 4 }, before = world.getMoney(), { cost } = planOf(world, second);
    executeClick(Tool.SUBWAY, second, world);
    expect(before - world.getMoney()).toBe(cost);
    expect(planOf(world, { x: 11, y: 4 })).toMatchObject({ cost: SUBWAY_COST + 4 * TUNNEL_COST, subway: { tunnel: { to: second, tiles: 4 } } });
    expect(planOf(world, { x: 5, y: 4 }).subway!.kind).toBe('joined');
  });

  it('is refused before Metropolis, off the road, on a bridge, where one or a bus stop stands and without the money for the tunnel, for nothing', () => {
    const world = street();
    const refuses = (tile: TileCoord, reason: string, rejected: TileCoord[], cost = 0, tool: Tool = Tool.SUBWAY) => {
      const before = serializeWorld(world);
      expect(planOf(world, tile, tool)).toMatchObject({ reason, subway: null, bus: null, cost, preview: { rejected } });
      expect(executeClick(tool, tile, world).changedTiles).toEqual([]);
      expect(serializeWorld(world)).toBe(before);
    };
    world.setMilestone(SUBWAY_FROM - 1);
    refuses(at, 'locked', [at]);
    world.setMilestone(SUBWAY_FROM);
    for (const tile of [{ x: 3, y: 3 }, { x: 20, y: 4 }]) refuses(tile, 'no-road', [tile]);
    expect(world.isBridge(20, 4)).toBe(true);
    refuses({ x: 24, y: 4 }, 'off-map', []);
    executeClick(Tool.SUBWAY, at, world);
    refuses(at, 'same', []);
    refuses(at, 'stop', [at], 0, Tool.BUS_STOP);
    const stop = { x: 5, y: 4 };
    executeClick(Tool.BUS_STOP, stop, world);
    refuses(stop, 'stop', [stop]);

    // Enough for the entrance, but not for its tunnel.
    const far = { x: 13, y: 4 }, cost = SUBWAY_COST + 10 * TUNNEL_COST;
    world.setMoney(cost - 1);
    refuses(far, 'money', [far], cost);
    world.setMoney(cost);
    executeClick(Tool.SUBWAY, far, world);
    expect(world.getMoney()).toBe(0);
  });

  it('a drag places one, where it began', () => {
    const world = street();
    expect(planAction(Tool.SUBWAY, at, { x: 9, y: 4 }, world)).toMatchObject({ tiles: 1, changes: 1, cost: SUBWAY_COST });
    expect(executeDrag(Tool.SUBWAY, at, { x: 9, y: 4 }, world).changedTiles).toEqual([at]);
  });

  it('Bulldoze takes the track, then the entrance, then the road, one with each click and also without money', () => {
    const world = street();
    executeClick(Tool.SUBWAY, at, world);
    world.getRails().set(at.x, at.y, true);
    world.setMoney(0);
    const left = () => [world.getRails().has(at.x, at.y), world.getEntrances().has(at.x, at.y), roadAt(world, at)];
    for (const [plan, after] of [
      [{ tracksRemoved: 1, entrancesRemoved: 0 }, [false, true, true]],
      [{ tracksRemoved: 0, entrancesRemoved: 1 }, [false, false, true]],
      [{ tracksRemoved: 0, entrancesRemoved: 0 }, [false, false, false]],
    ] as const) {
      expect(planOf(world, at, Tool.BULLDOZE)).toMatchObject({ reason: null, cost: BULLDOZE_COST, changes: 1, removes: [], busStopsRemoved: 0, ...plan });
      expect(executeClick(Tool.BULLDOZE, at, world).changedTiles).toEqual([at]);
      expect(left()).toEqual(after);
    }
    expect(world.getMoney()).toBe(0);
  });

  it('goes with its road, however that went', () => {
    const world = street();
    executeClick(Tool.SUBWAY, at, world);
    applyCommands([{ kind: 'tile', ...at, tile: createTile(at.x, at.y, TileType.DIRT) }], world);
    expect(world.getEntrances().count()).toBe(0);
    executeClick(Tool.SUBWAY, { x: 6, y: 4 }, world);
    applyCommands([{ kind: 'vertex-edit', direction: 'down', writes: tileVertices(6, 4).map(([vx, vy]) => ({ vx, vy, height: 0 })) }], world);
    expect([world.isWater(6, 4), world.getEntrances().count()]).toEqual([true, 0]);
  });
});

describe('planAction agrees with what then happens', () => {
  it('over 3,600 random clicks and drags with random money', () => {
    const size = 24;
    const world = unlocked(new World(size, size));
    const next = createRng(28);
    const pick = (n: number) => Math.floor(next() * n);
    // This city earns no landmark; landmarks.test.ts places them.
    // More rail, stations, subway and digging, whose cases are the rarest, however many tools there are.
    const tools = [...Object.values(Tool).filter((tool) => tool !== Tool.SELECT && !isLandmark(tool)), Tool.RAIL, Tool.RAIL, Tool.CENTRAL_STATION, Tool.CENTRAL_STATION, Tool.SUBWAY, Tool.TERRAIN_UP, Tool.TERRAIN_DOWN, Tool.TERRAIN_DOWN];
    const structures = () => world.getStructureMap().getAllStructures().length;
    const reasons = new Set<string | null>();
    const landPrices = new Set<number>();
    const waterTiles = () => [...world.getMap().iterateTiles()].filter(({ x, y }) => world.isWater(x, y)).map(({ x, y }) => `${x},${y}`);
    let removed = 0, drowned = 0, drained = 0, stopsPlaced = 0, stopsRemoved = 0, entrancesPlaced = 0, entrancesRemoved = 0;

    for (let i = 0; i < 3600; i++) {
      const tool = tools[pick(tools.length)];
      const roads = [...world.getMap().iterateTiles()].filter(({ type }) => type === TileType.ROAD);
      // By chance alone hardly any stop would find a road, or Bulldoze a stop.
      const { x, y } = (tool === Tool.BUS_STOP || tool === Tool.SUBWAY || (tool === Tool.BULLDOZE && i % 3 === 0)) && roads.length > 0 ? roads[pick(roads.length)] : { x: pick(size), y: pick(size) };
      const start = { x, y };
      const end = i % 2 === 0 ? start : { x: Math.min(size - 1, start.x + pick(5)), y: Math.min(size - 1, start.y + pick(5)) };
      const money = [0, 40, 900, 100_000][pick(4)];
      world.setMilestone(pick(MILESTONES.length));
      world.setMoney(money);

      const before = serializeWorld(world);
      const plan = planAction(tool, start, end, world);
      expect(serializeWorld(world)).toBe(before);

      const stood = structures();
      const sea = new Set(waterTiles());
      const tracks = world.getRails().count(), stops = world.getBusStops().count(), entrances = world.getEntrances().count();
      const price = terrainPrice(world.getMilestone(), world.getPopulation());
      const result = i % 2 === 0 ? executeClick(tool, start, world) : executeDrag(tool, start, end, world);
      const label = `${i}: ${tool} ${plan.reason}`;
      expect(plan.reason === null, label).toBe(result.changedTiles.length > 0);
      const spent = money - world.getMoney();
      if (plan.reason !== null) expect(spent, label).toBe(0);
      else expect(spent, label).toBe(tool === Tool.BULLDOZE ? Math.min(plan.cost, money) : plan.cost);
      if (tool.startsWith('terrain') && plan.reason === null) {
        expect(plan.preview.pathTiles, label).toEqual(result.changedTiles);
        expect(plan, label).toMatchObject({ cost: price * result.changedTiles.length, changes: result.changedTiles.length });
        landPrices.add(price);
      }
      const seaNow = new Set(waterTiles());
      const [toWater, toLand] = [plan.toWater, plan.toLand].map((some) => some.map(({ x, y }) => `${x},${y}`).sort());
      expect(toWater, label).toEqual([...seaNow].filter((tile) => !sea.has(tile)).sort());
      expect(toLand, label).toEqual([...sea].filter((tile) => !seaNow.has(tile)).sort());
      drowned += toWater.length;
      drained += toLand.length;
      const went = result.removedBuildingIds.length + (tool === Tool.BULLDOZE ? stood - structures() : 0);
      expect(plan.removes, label).toHaveLength(went);
      expect(world.getRails().count() - tracks, label).toBe(tool === Tool.RAIL && plan.reason === null ? plan.changes : 0 - plan.tracksRemoved);
      expect(world.getBusStops().count() - stops, label).toBe(tool === Tool.BUS_STOP && plan.reason === null ? 1 : 0 - plan.busStopsRemoved);
      expect(world.getEntrances().count() - entrances, label).toBe(tool === Tool.SUBWAY && plan.reason === null ? 1 : 0 - plan.entrancesRemoved);
      for (const cell of world.getEntrances().cells()) expect(world.getBusStops().has(cell % size, Math.floor(cell / size)), label).toBe(false);
      for (const cell of [...world.getBusStops().cells(), ...world.getEntrances().cells()]) expect(world.getMap().getTile(cell % size, Math.floor(cell / size))!.type, label).toBe(TileType.ROAD);
      stopsPlaced += Math.max(0, world.getBusStops().count() - stops);
      stopsRemoved += plan.busStopsRemoved;
      entrancesPlaced += Math.max(0, world.getEntrances().count() - entrances);
      entrancesRemoved += plan.entrancesRemoved;
      reasons.add(plan.reason);
      removed += went;
      if (i % 10 !== 0) continue;
      world.tick(); // Turns dirt back into grass.
      // Random roads and plants power next to nothing, so put the buildings there by hand.
      for (const { x, y, type } of world.getMap().iterateTiles()) {
        if (!isZoneType(type)) continue;
        const cell = { x, y };
        world.getMap().getBuildings().addBuilding({ type: type.replace('zone_', '') as BuildingType, footprint: [cell], anchor: cell, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y, w: 1, h: 1 } });
      }
    }
    expect(removed).toBeGreaterThan(20);
    expect(Math.min(drowned, drained)).toBeGreaterThan(100);
    expect(Math.min(stopsPlaced, stopsRemoved)).toBeGreaterThan(3);
    expect(Math.min(entrancesPlaced, entrancesRemoved)).toBeGreaterThan(3);
    expect([...landPrices].sort((a, b) => a - b)).toEqual([...new Set(TERRAIN_COST)]);
    expect([...reasons].sort()).toEqual(['building', 'ground', 'locked', 'money', 'nothing', null, 'occupied', 'off-map', 'reserve', 'road', 'same', 'slope', 'water', 'zone', 'track', 'one-station', 'lone', 'no-way', 'branch', 'shore', 'no-road', 'stop'].sort());
  });

  it('says which land a terrain tool drowns and which water it fills, and nothing when it is refused', () => {
    const world = makeWorld(8);
    world.setMoney(100_000);
    const at = { x: 3, y: 3 };
    const nine = [2, 3, 4].flatMap((y) => [2, 3, 4].map((x) => ({ x, y })));
    const shore = (tool: Tool) => {
      const { toWater, toLand } = planAction(tool, at, at, world);
      const rows = (tiles: readonly TileCoord[]) => [...tiles].sort((a, b) => a.y - b.y || a.x - b.x);
      return [rows(toWater), rows(toLand)];
    };
    // Flat land at 1: one step down floods every tile that has one of the four corners.
    expect(shore(Tool.TERRAIN_DOWN)).toEqual([nine, []]);
    expect(shore(Tool.TERRAIN_UP)).toEqual([[], []]);
    executeClick(Tool.TERRAIN_DOWN, at, world);
    expect(shore(Tool.TERRAIN_UP)).toEqual([[], nine]);
    world.setMoney(0);
    expect(shore(Tool.TERRAIN_UP)).toEqual([[], []]);
  });

  it('and for the one reason that the dice do not meet: a track from the middle of another', () => {
    const world = makeWorld(12);
    world.setMoney(100_000);
    for (let x = 2; x < 9; x++) world.getRails().set(x, 4, true);
    const [start, end] = [{ x: 5, y: 4 }, { x: 5, y: 8 }];
    const before = serializeWorld(world);
    expect(planAction(Tool.RAIL, start, end, world)).toMatchObject({ reason: 'branch', changes: 0, cost: 0, preview: { pathTiles: [start], rejected: [start] } });
    expect(executeDrag(Tool.RAIL, start, end, world).changedTiles).toEqual([]);
    expect(serializeWorld(world)).toBe(before);
  });
});

describe('the ground under what is built', () => {
  it('on 20 generated maps is what the plan said, for its price, and moves nothing that stands', () => {
    const size = 32;
    const tools = [Tool.ROAD, Tool.ROAD, Tool.ROAD, Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL, Tool.PARK, Tool.POWER_PLANT, Tool.HOSPITAL, Tool.CENTRAL_STATION, Tool.RAIL, Tool.RAIL] as const;
    const shaped = new Map<Tool, number>();
    let overTracks = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const world = new World(size, size, { regenerate: false });
      world.reset({ seed });
      unlocked(world);
      const next = createRng(seed);
      const pick = (n: number) => Math.floor(next() * n);
      const terrain = world.getTerrain();
      const heights = () => Array.from({ length: (size + 1) ** 2 }, (_, i) => terrain.getVertexHeight(i % (size + 1), Math.floor(i / (size + 1))));
      const tiles = [...world.getMap().iterateTiles()].map(({ x, y }) => ({ x, y }));
      const water = () => tiles.filter(({ x, y }) => world.isWater(x, y));
      const typeAt = ({ x, y }: TileCoord) => world.getMap().getTile(x, y)!.type;
      const isBuilt = (tile: TileCoord) => typeAt(tile) !== TileType.GRASS && typeAt(tile) !== TileType.DIRT;
      const cornersOf = ({ x, y }: TileCoord) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(([vx, vy]) => vy * (size + 1) + vx);
      const sea = water();

      for (let i = 0; i < 60; i++) {
        const tool = tools[pick(tools.length)];
        const start = { x: pick(size), y: pick(size) };
        const end = i % 4 === 0 ? start : { x: Math.min(size - 1, start.x + pick(9)), y: Math.min(size - 1, start.y + pick(9)) };
        world.setMoney(1_000_000);
        const label = `map ${seed}, ${i}: ${tool}`;
        const plan = planAction(tool, start, end, world);
        const expected = heights();
        // Empty zones may tilt.
        const held = new Set(tiles.filter((tile) => isBuilt(tile) && !isZoneType(typeAt(tile))).flatMap(cornersOf));
        const isZoning = isZoneType(tool as string as TileType);
        const slopes = isZoning ? tiles.filter((tile) => !isBuilt(tile) && !world.isWater(tile.x, tile.y) && !world.canBuildAt(tile.x, tile.y, 1, 1)) : [];
        const revision = world.getTerrainRevision();
        const tracks = world.getRails().cells();
        const stood = tiles.filter(isBuilt).map((tile) => ({ tile, type: typeAt(tile) }));
        executeDrag(tool, start, end, world);

        expect(1_000_000 - world.getMoney(), label).toBe(plan.reason === null ? plan.cost : 0);
        expect(world.getTerrainRevision() - revision, label).toBe(plan.ground.length > 0 ? 1 : 0);
        for (const { vx, vy, height } of plan.ground) {
          const corner = vy * (size + 1) + vx;
          expect(held.has(corner), label).toBe(false);
          expect(expected[corner], label).not.toBe(height);
          expected[corner] = height;
        }
        expect(heights(), label).toEqual(expected);
        const reshaped = tilesTouching(plan.ground, size, size);
        const walled = slopes.filter(isBuilt);
        if (isZoning) expect(plan.ground, label).toEqual([]);
        expect(plan.groundCost, label).toBe((isZoning ? walled : reshaped).length * terrainPrice(world.getMilestone(), world.getPopulation()));
        // What was paid for can be built on.
        for (const tile of walled) expect(classifyEmptyZoneSpawnBlock(tile, world, () => true), label).toBeNull();
        if (plan.reason === null && tool !== Tool.RAIL) {
          const refused = new Set(plan.preview.rejected);
          for (const tile of plan.preview.pathTiles) if (!refused.has(tile)) expect(String(typeAt(tile)), label).toBe(tool);
        }
        expect(water(), label).toEqual(sea);
        for (const { tile, type } of stood) if (!isZoneType(type)) expect(typeAt(tile), label).toBe(type);
        for (const tile of tiles.filter(isBuilt)) {
          const fits = typeAt(tile) === TileType.ROAD ? world.canBuildRoadAt(tile.x, tile.y) : isZoneType(typeAt(tile)) ? !world.isWater(tile.x, tile.y) : world.canBuildAt(tile.x, tile.y, 1, 1);
          expect(fits, label).toBe(true);
        }
        if (tool !== Tool.RAIL) {
          expect(world.getRails().cells(), label).toEqual(tracks);
          const under = new Set(reshaped.map(({ x, y }) => y * size + x));
          if (tracks.some((cell) => under.has(cell))) overTracks++;
        }
        if (plan.groundCost > 0) shaped.set(tool, (shaped.get(tool) ?? 0) + 1);
      }
      expect(deserializeWorldInto(new World(size, size, { regenerate: false }), serializeWorld(world)), `map ${seed}`).toBe(true);
    }
    // Every tool but Rail did shape ground or paid for walls, the first also under tracks.
    expect([...shaped.keys()].sort()).toEqual([...new Set(tools)].filter((tool) => tool !== Tool.RAIL).sort());
    expect(overTracks).toBeGreaterThan(10);
  });

  /** 12 boxes, each beside or over one of 12 streets, on each of 20 generated maps. Some of them stay, so later ones meet what was built before. `settle` comes after the streets. */
  function boxes(tool: Tool, check: (box: { plan: ActionPlan; free: TileCoord[]; before: World; after: World; label: string }) => void, settle: (world: World, pick: (n: number) => number) => void = () => {}): void {
    const size = 40;
    for (let seed = 1; seed <= 20; seed++) {
      const world = new World(size, size, { regenerate: false });
      world.reset({ seed });
      unlocked(world);
      const next = createRng(seed);
      const pick = (n: number) => Math.floor(next() * n);
      const map = world.getMap();
      const isFree = ({ x, y }: TileCoord) => [TileType.GRASS, TileType.DIRT].includes(map.getTile(x, y)!.type) && !world.isWater(x, y);
      for (let i = 0; i < 12; i++) {
        world.setMoney(1_000_000);
        const [x, y] = [pick(size - 12), pick(size - 12)];
        executeDrag(Tool.ROAD, { x, y }, i % 2 ? { x: x + 11, y } : { x, y: y + 11 }, world);
      }
      settle(world, pick);
      for (let i = 0; i < 12; i++) {
        world.setMoney(1_000_000);
        const roads = [...map.iterateTiles()].filter(({ type }) => type === TileType.ROAD);
        const road = roads[pick(roads.length)];
        const start = { x: Math.max(0, road.x - pick(8)), y: Math.max(0, road.y - pick(8)) };
        const end = { x: Math.min(size - 1, start.x + 3 + pick(8)), y: Math.min(size - 1, start.y + 3 + pick(8)) };
        const plan = planAction(tool, start, end, world);
        const free = [...map.iterateTiles()].filter((tile) => tile.x >= start.x && tile.x <= end.x && tile.y >= start.y && tile.y <= end.y && isFree(tile));
        const after = new World(size, size, { regenerate: false });
        deserializeWorldInto(after, serializeWorld(world));
        executeDrag(tool, start, end, after);
        check({ plan, free, before: world, after, label: `map ${seed}, ${start.x},${start.y} to ${end.x},${end.y}` });
        if (i % 3 === 0) executeDrag(tool, start, end, world);
      }
    }
  }

  it('on 20 generated maps leaves a drag of parks no fewer tiles than were level, and tilts one only for two more', () => {
    let shaped = 0, tilted = 0;
    boxes(Tool.PARK, ({ plan, free, before, after, label }) => {
      const level = free.filter(({ x, y }) => before.canBuildAt(x, y, 1, 1));
      const parks = free.filter(({ x, y }) => after.getMap().getTile(x, y)!.type === TileType.PARK);
      const lost = level.filter(({ x, y }) => !after.canBuildAt(x, y, 1, 1)).length;
      expect(parks.length - level.length, label).toBeGreaterThanOrEqual(Math.max(plan.groundCost > 0 ? 1 : 0, 2 * lost));
      if (plan.groundCost > 0) shaped++;
      tilted += lost;
    });
    expect(shaped).toBeGreaterThan(50);
    expect(tilted).toBeGreaterThan(20);
  });

  it.each(['on open land', 'over shops and their yards'])('on 20 generated maps a drag of zones takes all level land and just the slopes on which a lot can stand, %s', (where) => {
    let walled = 0, left = 0, cut = 0;
    const settle = (world: World, pick: (n: number) => number) => {
      if (where === 'on open land') return;
      for (let i = 0; i < 12; i++) {
        const [x, y] = [pick(32), pick(32)];
        executeDrag(Tool.ZONE_COMMERCIAL, { x, y }, { x: x + 7, y: y + 7 }, world);
      }
      vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
      vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0, commercial: 1, industrial: 0 });
      for (let i = 0; i < ZONE_GROWTH_INTERVAL; i++) world.tick();
    };
    boxes(Tool.ZONE_RESIDENTIAL, ({ plan, free, before, after, label }) => {
      expect(after.getTerrain().toJSON(), label).toEqual(before.getTerrain().toJSON());
      const isZoned = ({ x, y }: TileCoord) => after.getMap().getTile(x, y)!.type === TileType.ZONE_RESIDENTIAL;
      const isLevel = ({ x, y }: TileCoord) => before.canBuildAt(x, y, 1, 1);
      const block = (tile: TileCoord) => classifyEmptyZoneSpawnBlock(tile, after, () => true);
      const slopes = free.filter((tile) => !isLevel(tile)), taken = slopes.filter(isZoned), refused = slopes.filter((tile) => !isZoned(tile));
      expect(free.filter(isLevel).every(isZoned), label).toBe(true);
      expect(plan.preview.rejected.filter(({ x, y }) => refused.some((tile) => tile.x === x && tile.y === y)), label).toHaveLength(refused.length);
      expect(taken.map(block), label).toEqual(taken.map(() => null));
      // Even all of the others together would stay empty.
      for (const { x, y } of refused) after.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
      for (const tile of refused) expect(block(tile), `${label}: ${tile.x},${tile.y}`).not.toBeNull();
      walled += taken.length;
      left += refused.length;
      for (const { id, footprint } of before.getMap().getBuildings().iterBuildings()) if ((after.getMap().getBuildings().getBuilding(id)?.footprint.length ?? 0) < footprint.length) cut++;
    }, settle);
    expect(walled).toBeGreaterThan(500);
    expect(left).toBeGreaterThan(100);
    if (where !== 'on open land') expect(cut).toBeGreaterThan(200);
  });

  it('is dug for a park behind any zone, and walled for a zone only where a lot of its own can reach', () => {
    const drag = (tool: Tool, from: number) => {
      const world = makeWorld(8);
      executeDrag(Tool.ROAD, { x: 0, y: 0 }, { x: 6, y: 0 }, world);
      executeDrag(Tool.ZONE_INDUSTRIAL, { x: 0, y: 1 }, { x: 6, y: 1 }, world);
      world.getTerrain().unsafeSetVertexHeight(3, 3, 2);
      const { ground, sloped } = planAction(tool, { x: 0, y: from }, { x: 6, y: 2 }, world);
      return { moved: ground.length, sloped };
    };
    expect(drag(Tool.PARK, 2)).toEqual({ moved: 1, sloped: 0 });
    expect(drag(Tool.ZONE_INDUSTRIAL, 2)).toEqual({ moved: 0, sloped: 0 });
    expect(drag(Tool.ZONE_RESIDENTIAL, 2)).toEqual({ moved: 0, sloped: 2 });
    // This one gives the first row the same use.
    expect(drag(Tool.ZONE_RESIDENTIAL, 1)).toEqual({ moved: 0, sloped: 0 });
  });
});

describe('landmarks', () => {
  const at = { x: 2, y: 2 };

  it.each([Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER] as const)('a %s that stands is in the way, and the Bulldozer takes all of it', (type) => {
    const world = makeWorld(8);
    world.setMoney(1_000_000);
    applyCommands([{ kind: 'place-structure', x: 2, y: 2, structureType: type }], world);
    expect(world.getMap().getTile(4, 4)?.type).toBe(type);
    expect(planAction(Tool.PARK, { x: 4, y: 4 }, { x: 4, y: 4 }, world).changes).toBe(0);
    expect(planAction(Tool.BULLDOZE, at, at, world)).toMatchObject({ changes: 1, cost: BULLDOZE_COST, removes: [type] });
    expect(executeClick(Tool.BULLDOZE, { x: 3, y: 4 }, world).changedTiles).toHaveLength(9);
    expect(world.getStructureMap().getAllStructures()).toEqual([]);
  });
});

describe('placed buildings on cleared ground', () => {
  it.each(Object.values(Tool).filter((tool) => isStructureType(tool)))('%s stands where a building was just bulldozed, saves, loads and stays', (type) => {
    const world = makeWorld(16);
    if (!isStructureType(type)) throw new Error('unreachable');
    if (isHarbour(type)) coast(16, 5, world);
    world.setMoney(1_000_000);
    if (isLandmark(type)) earnLandmarks(world, 0, 8);
    const { w, h } = structureFootprintSize(type);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, { x: 3, y: 3 }, world);
    executeDrag(Tool.BULLDOZE, { x: 2, y: 2 }, { x: 3, y: 3 }, world);
    expect(world.getMap().getTile(2, 2)?.type).toBe(TileType.DIRT);

    // No tick in between, as while paused.
    expect(executeClick(type, { x: 2, y: 2 }, world).changedTiles).toHaveLength(w * h);

    const saved = serializeWorld(world);
    const loaded = new World(16, 16, { regenerate: false });
    expect(deserializeWorldInto(loaded, saved)).toBe(true);
    expect(serializeWorld(loaded)).toBe(saved);
    for (let i = 0; i < 40; i++) loaded.tick();
    expect(loaded.getStructureMap().getStructureAt(2, 2)?.type).toBe(type);
    expect(loaded.getMap().getTile(2, 2)?.type).toBe(type);
  });
});
