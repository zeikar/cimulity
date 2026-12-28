import { describe, expect, it, vi } from 'vitest';
import type { BuildingType } from './Building';
import { growthBlockers } from './growthBlockers';
import { landHeld, landHolds } from './landHeld';
import type { LandHeld } from './landHeld';
import { footprintCells } from './zoneGrowth';
import { World } from './World';
import { TileType, createTile } from './Tile';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag, planAction } from '../engine/CommandDispatcher';
import type { TileCoord } from '../types/coordinates';

const canBuild = (world: World) => (at: TileCoord) => planAction(Tool.PARK, at, at, world).reason === null;
const always = () => true;

/** Four blocks wide and three deep, with one group of services at the north side, so land is worth less to the south. */
function town(): World {
  const world = new World(48, 48, { regenerate: false });
  world.setMilestone(3);
  world.setMoney(1_000_000);
  for (const y of [10, 15, 20, 25]) executeDrag(Tool.ROAD, { x: 8, y }, { x: 28, y }, world);
  for (const x of [8, 13, 18, 23, 28]) executeDrag(Tool.ROAD, { x, y: 10 }, { x, y: 25 }, world);
  for (const [tool, x, y] of [[Tool.POWER_PLANT, 8, 8], [Tool.POWER_PLANT, 10, 8], [Tool.WATER_TOWER, 22, 9], [Tool.POLICE_STATION, 14, 8], [Tool.FIRE_STATION, 16, 8], [Tool.HOSPITAL, 18, 8], [Tool.SCHOOL, 20, 8]] as const) executeClick(tool, { x, y }, world);
  for (const [tool, x] of [[Tool.ZONE_RESIDENTIAL, 9], [Tool.ZONE_COMMERCIAL, 14], [Tool.ZONE_RESIDENTIAL, 19], [Tool.ZONE_INDUSTRIAL, 24]] as const) executeDrag(tool, { x, y: 11 }, { x: x + 3, y: 24 }, world);
  for (let i = 0; i < 800; i++) world.tick();
  world.getHappiness();
  vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 1, industrial: 1 });
  return world;
}

const waitingIds = (world: World) => [...world.getMap().getBuildings().iterBuildings()].filter((building) => growthBlockers(world, building).join() === 'land-value').map(({ id }) => id);

/** Buildings of level 4 between two streets with all but land value; `value` is that of every tile, and no park or water is near. */
function levelFours(value: number, ...homes: [x: number, y: number, type?: BuildingType][]): World {
  const world = new World(20, 20, { regenerate: false });
  for (const y of [2, 6]) for (let x = 0; x < 20; x++) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
  world.getStructureMap().addStructure({ type: 'power_plant', anchor: { x: 0, y: 0 }, footprint: footprintCells({ x: 0, y: 0, w: 2, h: 2 }) });
  for (const [x, y, type = 'residential'] of homes) {
    world.getMap().setTile(x, y, createTile(x, y, `zone_${type}` as TileType));
    world.getMap().getBuildings().addBuilding({ type, footprint: [{ x, y }], anchor: { x, y }, level: 4, density: 0, age: 0, abandoned: false, frontage: y === 3 ? 'N' : 'S', structureRect: { x, y, w: 1, h: 1 } });
  }
  for (const map of [world.getPowerMap(), world.getWaterMap()]) map.getRaw().fill(1);
  for (const map of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) map.getRaw().fill(64);
  vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 1, industrial: 1 });
  world.getLandValue().getRaw().fill(value);
  return world;
}

const row = (length: number): [number, number][] => Array.from({ length }, (_, i) => [3 + i, 5]);

describe('landHolds', () => {
  const helps = (count: number) => ({ at: { x: 0, y: 0 }, helps: count });

  it('begins at 30 buildings and a third of all, and ends at a quarter', () => {
    const at = (before: boolean, ...cases: [number, number][]) => cases.map(([waiting, total]) => landHolds({ waiting, total, park: helps(10) }, before));
    expect(at(false, [30, 90], [29, 40], [30, 91], [100, 300], [99, 300])).toEqual([true, false, false, true, false]);
    expect(at(true, [29, 90], [76, 300], [75, 300], [0, 0])).toEqual([true, true, false, false]);
  });

  it('begins with a park that helps ten, and goes on while there is one for five', () => {
    const at = (before: boolean, park: LandHeld['park']) => landHolds({ waiting: 100, total: 200, park }, before);
    expect([helps(10), helps(9), null].map((park) => at(false, park))).toEqual([true, false, false]);
    expect([helps(5), null].map((park) => at(true, park))).toEqual([true, false]);
  });
});

describe('landHeld', () => {
  it('promises exactly as many buildings as the park then helps, one park after the other', () => {
    const world = town();
    const promised: number[] = [], kept: number[] = [];
    for (let park; (park = landHeld(world, canBuild(world)).park) !== null; ) {
      const before = waitingIds(world);
      expect(landHeld(world, canBuild(world)).waiting).toBe(before.length);
      expect(executeClick(Tool.PARK, park.at, world).changedTiles).toEqual([park.at]);
      world.getHappiness();
      const after = new Set(waitingIds(world));
      promised.push(park.helps);
      kept.push(before.filter((id) => !after.has(id)).length);
    }
    expect(promised.length).toBeGreaterThanOrEqual(3);
    expect(kept).toEqual(promised);
  });

  it('counts each building against its own next mark', () => {
    // 85% for homes, 75% for shops, 65% for industry.
    const world = levelFours(0.72, ...row(5), [8, 5, 'commercial'], [9, 5, 'industrial']);
    expect(landHeld(world, always)).toMatchObject({ waiting: 6, total: 7, park: { helps: 6 } });
    world.getLandValue().getRaw().fill(0.8);
    expect(landHeld(world, always)).toMatchObject({ waiting: 5, total: 7, park: { helps: 5 } });
  });

  it('leaves out a building that something else keeps from growing too', () => {
    const world = levelFours(0.72, ...row(6));
    world.getWaterMap().getRaw()[5 * 20 + 3] = 0;
    expect(landHeld(world, always).waiting).toBe(5);
    // Short of power nothing grows, whatever its land is worth.
    world.getStructureMap().removeStructure(world.getStructureMap().getStructureAt(0, 0)!.id);
    expect(landHeld(world, always)).toEqual({ waiting: 0, total: 6, park: null });
  });

  it('names only a place where a park can be built, and none where it helps fewer than five', () => {
    const world = levelFours(0.72, ...row(6));
    const free = { x: 6, y: 9 };
    expect(landHeld(world, ({ x, y }) => x === free.x && y === free.y).park).toBeNull(); // 4 tiles away it gives 5 points, and 13 are missing.
    const beside = { x: 6, y: 4 };
    expect(landHeld(world, ({ x, y }) => x === beside.x && y === beside.y).park).toEqual({ at: beside, helps: 5 });
    expect(landHeld(world, () => false)).toEqual({ waiting: 6, total: 6, park: null });
    expect(landHeld(levelFours(0.72, ...row(4)), always)).toEqual({ waiting: 4, total: 4, park: null });
  });

  it('expects nothing of a second park where one stands already', () => {
    const world = levelFours(0.72, ...row(6));
    vi.spyOn(world.getLandValue(), 'getAmenityGain').mockReturnValue(0.2);
    expect(landHeld(world, always)).toEqual({ waiting: 6, total: 6, park: null });
  });

  it('knows that a park on the last zoned tile of its kind beside a door takes the mix of zones away', () => {
    // The park beside them gives 20 points and 19 are missing, but the mix is worth 3.
    const world = levelFours(0.66, [4, 3], [5, 3], [6, 3], [4, 5], [5, 5], [6, 5]);
    const at = { x: 5, y: 4 }, there = ({ x, y }: TileCoord) => x === at.x && y === at.y;
    expect(landHeld(world, there).park).toEqual({ at, helps: 6 });
    world.getMap().setTile(5, 4, createTile(5, 4, TileType.ZONE_COMMERCIAL));
    expect(landHeld(world, there).park).toBeNull();
    world.getMap().setTile(4, 4, createTile(4, 4, TileType.ZONE_COMMERCIAL));
    world.getMap().setTile(6, 4, createTile(6, 4, TileType.ZONE_COMMERCIAL));
    expect(landHeld(world, there).park).toEqual({ at, helps: 6 });
  });
});
