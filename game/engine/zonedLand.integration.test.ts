/** What a plan says of zoned land on hills is what then grows there. */

import { describe, expect, it, vi } from 'vitest';
import { HOME_TURNS } from '../core/growthConstants';
import { createRng } from '../core/prng';
import { TileType, isZoneType } from '../core/Tile';
import { World, ZONE_GROWTH_INTERVAL } from '../core/World';
import { classifyEmptyZoneSpawnBlock } from '../core/zoneGrowth';
import type { TileCoord } from '../types/coordinates';
import { Tool } from '../tools';
import { executeDrag, planAction } from './CommandDispatcher';

vi.mock('../core/powerPlants', async (load) => ({ ...(await load<typeof import('../core/powerPlants')>()), isShort: () => false }));

const SIZE = 32;

/** Hills with streets that cross, end and pass each other anyhow. */
function hills(seed: number) {
  const world = new World(SIZE, SIZE, { regenerate: false }), next = createRng(seed);
  world.reset({ seed, kind: 'hills' });
  world.setMilestone(3);
  const pick = (n: number) => Math.floor(next() * n);
  const near = (from: number, by: number) => Math.max(0, Math.min(SIZE - 1, from + pick(2 * by + 1) - by));
  const does = (tool: Tool, start: TileCoord, end: TileCoord) => {
    world.setMoney(1_000_000);
    return executeDrag(tool, start, end, world);
  };
  for (let i = 0; i < 7; i++) {
    const [x, y] = [pick(SIZE - 9), pick(SIZE - 9)], far = 4 + pick(5);
    does(Tool.ROAD, { x, y }, i % 2 ? { x: x + far, y } : { x, y: y + far });
  }
  const tiles = () => [...world.getMap().iterateTiles()], roads = tiles().filter(({ type }) => type === TileType.ROAD);
  /** A box that begins near a street. */
  const box = (by: number): [TileCoord, TileCoord] => {
    const road = roads[pick(roads.length)], start = { x: near(road.x, 4), y: near(road.y, 4) };
    return [start, { x: near(start.x, by), y: near(start.y, by) }];
  };
  return { world, pick, tiles, box, does };
}

/** Until homes stand wherever one can. */
function grow(world: World): void {
  vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
  vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 0, industrial: 0 });
  for (let i = 0; i < 2 * HOME_TURNS * ZONE_GROWTH_INTERVAL; i++) world.tick();
}

describe('zoned land on hills', () => {
  it('carries a building on every slope that was paid for', () => {
    let paid = 0, left = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { world, tiles, box, does } = hills(seed);
      for (let i = 0; i < 5; i++) {
        const [start, end] = box(6), { groundCost, sloped } = planAction(Tool.ZONE_RESIDENTIAL, start, end, world);
        does(Tool.ZONE_RESIDENTIAL, start, end);
        if (groundCost > 0) paid++;
        left += sloped;
      }
      grow(world);
      const empty = tiles().filter(({ x, y, type }) => isZoneType(type) && !world.canBuildAt(x, y, 1, 1) && !world.getMap().getBuildings().getBuildingAt(x, y));
      expect(empty.map(({ x, y }) => [x, y]), `map ${seed}`).toEqual([]);
    }
    expect(paid).toBeGreaterThan(100);
    expect(left).toBeGreaterThan(100);
  });

  it('is spoiled by a road, a park or a building just where the plan says so', () => {
    let spoiling = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const { world, pick, tiles, box, does } = hills(seed);
      // In every second city homes with gardens stand already.
      if (seed % 2 === 0) {
        for (let i = 0; i < 5; i++) does(Tool.ZONE_RESIDENTIAL, ...box(6));
        grow(world);
      }
      const open = () => new Set(tiles().filter((tile) => isZoneType(tile.type) && classifyEmptyZoneSpawnBlock(tile, world, () => true) === null));
      for (let i = 0; i < 30; i++) {
        const tool = [Tool.ZONE_RESIDENTIAL, Tool.PARK, Tool.PARK, Tool.ROAD, Tool.SCHOOL][i % 5];
        const [start, far] = box(5), end = tool === Tool.SCHOOL || (tool === Tool.PARK && pick(2) === 0) ? start : far;
        const { spoils } = planAction(tool, start, end, world), was = open();
        does(tool, start, end);
        if (tool === Tool.ZONE_RESIDENTIAL) continue;
        const now = open(), keyOf = ({ x, y }: TileCoord) => y * SIZE + x, kept = new Set([...now].map(keyOf));
        const lost = [...was].filter((tile) => !kept.has(keyOf(tile)) && isZoneType(world.getMap().getTile(tile.x, tile.y)!.type));
        expect(spoils, `map ${seed}, step ${i}: ${tool}`).toBe(lost.length);
        if (spoils > 0) spoiling++;
      }
    }
    expect(spoiling).toBeGreaterThan(15);
  });
});
