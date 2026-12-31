import { describe, expect, it, vi } from 'vitest';
import { executeDrag, planAction } from '../engine';
import { Tool } from '../tools';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';
import { World, ZONE_GROWTH_INTERVAL } from './World';
import { WALL_MAX_STEPS, padHeight, padOfBuilding, standsOnPad } from './lotGround';
import { MILESTONES } from './milestones';
import { createRng } from './prng';
import { HOME_TURNS, ZONE_MAX_LEVEL } from './growthConstants';
import { isZoneType } from './Tile';
import { canStartLot, classifyEmptyZoneSpawnBlock, heightsOf, lotWidthAlongFrontage } from './zoneGrowth';

// The cities here have power without a plant that makes it.
vi.mock('./powerPlants', async (load) => ({ ...(await load<typeof import('./powerPlants')>()), isShort: () => false }));

/** Land that rises one step a tile to the south from y = 3 on, with a street along y = 2 and a plant beside it. */
function hillside(): World {
  const world = new World(12, 12, { regenerate: false });
  for (let vy = 4; vy <= 12; vy++) for (let vx = 0; vx <= 12; vx++) world.getTerrain().unsafeSetVertexHeight(vx, vy, Math.min(8, 1 + vy - 3));
  world.setMoney(100_000);
  executeDrag(Tool.ROAD, { x: 0, y: 2 }, { x: 11, y: 2 }, world);
  executeDrag(Tool.POWER_PLANT, { x: 0, y: 0 }, { x: 0, y: 0 }, world);
  return world;
}

describe('padHeight', () => {
  const heights = [[1, 2, 4], [1, 1, 6], [3, 1, 2]];
  const heightAt = (vx: number, vy: number) => heights[vy][vx];

  it.each([['N', 2.5], ['S', 2], ['W', 2], ['E', 4]] as const)('is halfway between the highest and the lowest corner of the side at the street: %s', (frontage, pad) => {
    expect(padHeight({ x: 0, y: 0, w: 2, h: 2 }, frontage, heightAt)).toBe(pad);
  });
});

describe('standsOnPad', () => {
  const stands = (corner: number, pad: number) => standsOnPad(0, 0, pad, (vx, vy) => (vx === 1 && vy === 1 ? corner : 3));

  it('takes a tile with all corners within a wall of its pad, twisted or not', () => {
    expect([1, 2, 3, 4, 5, 6].map((corner) => stands(corner, 3))).toEqual([true, true, true, true, true, false]);
    expect([1, 2, 5, 6].map((corner) => stands(corner, 3.5))).toEqual([false, true, true, false]);
  });

  it('takes no water, however near the pad is', () => {
    expect(stands(0, 1)).toBe(false);
  });
});

describe('lots on a slope', () => {
  it('are zoned as far as a wall of two steps holds them, for the price of shaping each, and move no ground', () => {
    const world = hillside(), before = JSON.stringify(world.getTerrain().toJSON());
    const plan = planAction(Tool.ZONE_RESIDENTIAL, { x: 4, y: 3 }, { x: 7, y: 6 }, world);
    expect(plan).toMatchObject({ reason: null, changes: 8, sloped: 8, ground: [], cost: 8 * (5 + 20), groundCost: 8 * 20 });
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 3 }, { x: 7, y: 6 }, world);
    expect(JSON.stringify(world.getTerrain().toJSON())).toBe(before);
  });

  it('get buildings at the height of their street, and load again', () => {
    const world = hillside();
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 3 }, { x: 7, y: 6 }, world);
    for (let i = 0; i < 40; i++) world.tick();
    const buildings = world.getMap().getBuildings().getAllBuildings();
    expect(buildings.length).toBeGreaterThan(0);
    const heightAt = (x: number, y: number) => world.getTerrain().getVertexHeight(x, y);
    for (const { footprint, anchor, frontage } of buildings) {
      expect(footprint).toHaveLength(2);
      expect(padHeight({ ...anchor, w: 1, h: 2 }, frontage, heightAt)).toBe(1);
    }
    expect(deserializeWorldInto(new World(12, 12, { regenerate: false }), serializeWorld(world))).toBe(true);
  });

  it('begin beside a street of about their height alone', () => {
    const world = hillside();
    expect(canStartLot({ x: 5, y: 3 }, world)).toBe(true);
    expect(canStartLot({ x: 5, y: 4 }, world)).toBe(false);
    for (const vx of [5, 6]) world.getTerrain().unsafeSetVertexHeight(vx, 4, 2 + WALL_MAX_STEPS);
    expect(canStartLot({ x: 5, y: 3 }, world)).toBe(false);
  });

  it('take no save in which a building does not stand on its pad', () => {
    const world = hillside();
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 3 }, { x: 4, y: 4 }, world);
    const at = { x: 4, y: 3 };
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [at, { x: 4, y: 4 }], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { ...at, w: 1, h: 1 } });
    const loads = () => deserializeWorldInto(new World(12, 12, { regenerate: false }), serializeWorld(world));
    expect(loads()).toBe(true);
    world.getTerrain().unsafeSetVertexHeight(4, 5, 4);
    expect(loads()).toBe(false);
  });
});

describe('a city that grows on 16 generated maps while its player digs and builds', () => {
  const size = 32;
  const zones = [Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL];
  const later = [Tool.TERRAIN_UP, Tool.TERRAIN_DOWN, Tool.TERRAIN_LEVEL, Tool.ROAD, Tool.PARK, Tool.WATER_TOWER, Tool.BULLDOZE, ...zones];

  it('keeps every pad while its building stands, puts none over water, moves no ground for a zone, and loads as it was saved', () => {
    let onSlopes = 0, halfway = 0, joined = 0, dug = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const world = new World(size, size, { regenerate: false });
      world.reset({ seed });
      world.setMilestone(MILESTONES.length - 1);
      vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
      vi.spyOn(world.getWaterMap(), 'isWatered').mockReturnValue(true);
      // All they need, so that they join.
      for (const cover of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) vi.spyOn(cover, 'getCoverage').mockReturnValue(255);
      vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(1);
      vi.spyOn(world.getLandValue(), 'getValueBeforeLosses').mockReturnValue(1);
      vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 1, industrial: 1 });
      const random = createRng(seed), pick = (n: number) => Math.floor(random() * n);
      const ground = () => JSON.stringify(world.getTerrain().toJSON());
      const buildings = world.getMap().getBuildings(), heightAt = heightsOf(world);
      const use = (tool: Tool, length: number, wide: boolean) => {
        world.setMoney(1_000_000);
        const start = { x: pick(size), y: pick(size) }, along = pick(2);
        const end = { x: Math.min(size - 1, start.x + (wide || along === 1 ? pick(length) : 0)), y: Math.min(size - 1, start.y + (wide || along === 0 ? pick(length) : 0)) };
        const plan = planAction(tool, start, end, world), before = ground();
        executeDrag(tool, start, end, world);
        expect(1_000_000 - world.getMoney()).toBe(plan.reason === null ? plan.cost : 0);
        if (zones.includes(tool)) expect(ground()).toBe(before);
        else if (ground() !== before) dug++;
      };
      const pads = new Map<number, number>();
      const look = (label: string) => {
        for (const building of buildings.iterBuildings()) {
          const pad = padOfBuilding(building, heightAt);
          if (!pads.has(building.id)) {
            // A lot begins one tile wide, so a wider one was joined, which makes another building.
            if (lotWidthAlongFrontage(building.structureRect, building.frontage) > 1) joined++;
            pads.set(building.id, pad);
          }
          expect(pad, label).toBe(pads.get(building.id));
          for (const { x, y } of building.footprint) {
            expect(standsOnPad(x, y, pad, heightAt), `${label}: ${x},${y}`).toBe(true);
            expect(world.isWater(x, y), label).toBe(false);
          }
        }
      };
      for (let i = 0; i < 14; i++) use(Tool.ROAD, 16, false);
      for (let i = 0; i < 18; i++) use(zones[i % 3], 9, true);
      for (let round = 0; round < 40; round++) {
        use(later[pick(later.length)], 4, true);
        look(`map ${seed}, round ${round}, built`);
        // Half of them do not have to wait to be fully grown.
        if (round % 10 === 9) for (const building of buildings.iterBuildings()) if (pick(2) === 0) Object.assign(building, { level: ZONE_MAX_LEVEL, density: 1, age: 100 });
        world.setMoney(1_000_000);
        for (let i = 0; i < ZONE_GROWTH_INTERVAL; i++) world.tick();
        look(`map ${seed}, round ${round}, grown`);
      }
      // All that waits beside a street and that nothing holds back gets its building.
      for (let i = 0; i < 3 * HOME_TURNS * ZONE_GROWTH_INTERVAL; i++) world.tick();
      for (const { x, y, type } of world.getMap().iterateTiles()) {
        if (!isZoneType(type) || buildings.getBuildingAt(x, y) !== null || !canStartLot({ x, y }, world)) continue;
        expect(classifyEmptyZoneSpawnBlock({ x, y }, world, () => true), `map ${seed}: ${x},${y}`).not.toBeNull();
      }
      for (const building of buildings.iterBuildings()) {
        if (building.footprint.some(({ x, y }) => !world.canBuildAt(x, y, 1, 1))) onSlopes++;
        if (padOfBuilding(building, heightAt) % 1 !== 0) halfway++;
      }
      const saved = serializeWorld(world), loaded = new World(size, size, { regenerate: false });
      expect(deserializeWorldInto(loaded, saved), `map ${seed}`).toBe(true);
      expect(serializeWorld(loaded), `map ${seed}`).toBe(saved);
    }
    expect(onSlopes).toBeGreaterThan(200);
    expect(halfway).toBeGreaterThan(20);
    expect(joined).toBeGreaterThan(20);
    expect(dug).toBeGreaterThan(100);
  });
});

it('a building stands halfway between the highest and the lowest corner of its side at the street, whatever lies behind it', () => {
  // Two tiles by two, whose corners have a height each: rows 1 2 5, 9 9 9 and 3 7 8.
  const heights = [[1, 2, 5], [9, 9, 9], [3, 7, 8]];
  const pads = (['N', 'S', 'W', 'E'] as const).map((frontage) => padOfBuilding({ structureRect: { x: 4, y: 6, w: 2, h: 2 }, frontage }, (x, y) => heights[y - 6][x - 4]));
  expect(pads).toEqual([3, 5.5, 5, 7]);
});
