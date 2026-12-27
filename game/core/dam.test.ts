import { describe, expect, it } from 'vitest';
import { executeClick, executeDrag, planAction } from '../engine/CommandDispatcher';
import { inspectTile } from '../engine/inspectTile';
import { Tool } from '../tools/Tool';
import { DAM_GAP, damThrough } from './dam';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';
import { CITY } from './milestones';
import { powerUse } from './powerPlants';
import { structureRect } from './StructureMap';
import { TileType } from './Tile';
import { HYDRO_DAM_COST, HYDRO_DAM_UPKEEP, World } from './World';

const SIZE = 48;

/** Flat land. */
function land(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.setMilestone(CITY);
  world.setMoney(10_000_000);
  return world;
}

/** Digs from tile to tile. One tile of water more lies round what is dug. */
const dig = (world: World, x0: number, y0: number, x1: number, y1: number) => executeDrag(Tool.TERRAIN_DOWN, { x: x0, y: y0 }, { x: x1, y: y1 }, world);

/** A river from north to south, water from x = 20 to 24. */
function river(): World {
  const world = land();
  dig(world, 21, 0, 23, SIZE - 1);
  return world;
}

const dams = (world: World) => world.getStructureMap().getAllStructures().filter(({ type }) => type === 'hydro_dam').map(structureRect);
const reasonAt = (world: World, x: number, y: number) => planAction(Tool.HYDRO_DAM, { x, y }, { x, y }, world).reason;

describe('damThrough', () => {
  it('lies from bank to bank, wherever in the river the click is', () => {
    const world = river();
    for (let x = 20; x <= 24; x++) expect(damThrough(world, { x, y: 9 })).toEqual([20, 21, 22, 23, 24].map((cx) => ({ x: cx, y: 9 })));
    expect(damThrough(world, { x: 19, y: 9 })).toBe('dry');
    expect(damThrough(world, { x: -1, y: 9 })).toBe('dry');
  });

  it('spans no more than 8 tiles, and no less than 2', () => {
    const wide = (to: number) => { const world = land(); dig(world, 11, 0, to, SIZE - 1); return damThrough(world, { x: 12, y: 20 }); };
    expect(wide(16)).toHaveLength(8);
    expect(wide(17)).toBe('banks');
  });

  it('needs a bank on both sides, and the edge of the map is none', () => {
    const world = land();
    dig(world, 0, 0, 3, SIZE - 1);
    expect(damThrough(world, { x: 2, y: 20 })).toBe('banks');
  });

  it('needs much water on both sides', () => {
    const world = land();
    dig(world, 21, 10, 23, 13);
    expect(damThrough(world, { x: 22, y: 12 }), 'a pond').toBe('still');
    dig(world, 21, 14, 23, SIZE - 1);
    expect(damThrough(world, { x: 22, y: 11 }), 'the end of a river').toBe('still');
    expect(damThrough(world, { x: 22, y: 25 })).toHaveLength(5);
  });

  it('takes the shorter way, but the longer one where the shorter one is not free', () => {
    const world = river();
    // A branch to the east, 3 wide. Where it leaves the river there is land to the north and south of it.
    dig(world, 23, 21, SIZE - 1, 21);
    expect(damThrough(world, { x: 30, y: 21 })).toEqual([20, 21, 22].map((y) => ({ x: 30, y })));
    expect(damThrough(world, { x: 22, y: 21 }), 'open to the east').toBe('banks');
  });

  it('goes round nothing that stands in the water', () => {
    const world = river();
    executeDrag(Tool.ROAD, { x: 18, y: 10 }, { x: 26, y: 10 }, world);
    expect(damThrough(world, { x: 22, y: 10 })).toBe('road');
    expect(damThrough(world, { x: 22, y: 11 }), 'right beside a bridge').toHaveLength(5);
    world.getRails().set(22, 14, true);
    expect(damThrough(world, { x: 20, y: 14 })).toBe('track');
    executeClick(Tool.HYDRO_DAM, { x: 22, y: 30 }, world);
    expect(damThrough(world, { x: 20, y: 30 })).toBe('building');
  });

  it('leaves room to the next dam', () => {
    const world = river();
    executeClick(Tool.HYDRO_DAM, { x: 22, y: 30 }, world);
    expect(damThrough(world, { x: 22, y: 30 - DAM_GAP })).toBe('near');
    expect(damThrough(world, { x: 22, y: 30 - DAM_GAP - 1 })).toHaveLength(5);
  });
});

describe('a hydro dam', () => {
  it('is paid, kept and makes power by the tile, and the plan says so', () => {
    const world = river();
    executeDrag(Tool.ROAD, { x: 16, y: 20 }, { x: 19, y: 20 }, world);
    const before = { money: world.getMoney(), upkeep: world.monthlyUpkeep() };
    const at = { x: 23, y: 20 };
    const plan = planAction(Tool.HYDRO_DAM, at, at, world);
    expect(plan).toMatchObject({ reason: null, cost: 5 * HYDRO_DAM_COST, output: 500, offRoad: false, ground: [], groundCost: 0 });
    expect(plan.preview.pathTiles).toHaveLength(5);
    expect(executeClick(Tool.HYDRO_DAM, at, world).changedTiles).toHaveLength(5);
    expect(world.getMoney()).toBe(before.money - 5 * HYDRO_DAM_COST);
    expect(world.monthlyUpkeep()).toBe(before.upkeep + 5 * HYDRO_DAM_UPKEEP);
    expect(powerUse(world).supply).toBe(500);
    expect(world.getPowerMap().isPowered(17, 20)).toBe(true);
    expect(inspectTile(world, { x: 21, y: 20 })!.structure).toMatchObject({ type: 'hydro_dam', connected: true, plant: { output: 500 }, upkeep: 5 * HYDRO_DAM_UPKEEP });
  });

  it('is refused whole without the money for all of it', () => {
    const world = river();
    world.setMoney(4 * HYDRO_DAM_COST);
    expect(reasonAt(world, 22, 20)).toBe('money');
    expect(executeClick(Tool.HYDRO_DAM, { x: 22, y: 20 }, world).changedTiles).toEqual([]);
  });

  it('says why it cannot stand somewhere, and is locked before City', () => {
    const world = river();
    expect(reasonAt(world, 5, 5)).toBe('dry');
    executeDrag(Tool.ROAD, { x: 18, y: 10 }, { x: 26, y: 10 }, world);
    expect(reasonAt(world, 22, 10)).toBe('road');
    world.setMilestone(CITY - 1);
    expect(reasonAt(world, 22, 20)).toBe('locked');
  });

  it('closes its water, holds its banks, and leaves water behind when it goes', () => {
    const world = river();
    executeClick(Tool.HYDRO_DAM, { x: 22, y: 20 }, world);
    expect(world.isWater(22, 20)).toBe(true);
    expect([world.isOpenWater(22, 20), world.isOpenWater(22, 21)]).toEqual([false, true]);
    executeClick(Tool.TERRAIN_UP, { x: 20, y: 20 }, world);
    executeDrag(Tool.TERRAIN_UP, { x: 20, y: 19 }, { x: 24, y: 21 }, world);
    expect(world.isWater(22, 20)).toBe(true);
    const { changedTiles } = executeClick(Tool.BULLDOZE, { x: 24, y: 20 }, world);
    expect(changedTiles).toHaveLength(5);
    expect(dams(world)).toEqual([]);
    for (const { x, y } of changedTiles) expect(world.getMap().getTile(x, y)!.type).toBe(TileType.GRASS);
  });

  it('is not lifted onto dry land, also where it is wet by one corner only', () => {
    const world = land();
    dig(world, 21, 0, 23, SIZE - 1);
    executeDrag(Tool.TERRAIN_UP, { x: 21, y: 20 }, { x: 23, y: 20 }, world);
    executeClick(Tool.TERRAIN_DOWN, { x: 22, y: 19 }, world);
    executeClick(Tool.TERRAIN_UP, { x: 23, y: 19 }, world);
    expect(executeClick(Tool.HYDRO_DAM, { x: 21, y: 20 }, world).changedTiles).toHaveLength(2);
    executeClick(Tool.TERRAIN_UP, { x: 21, y: 19 }, world);
    expect([21, 22].map((x) => world.isWater(x, 20))).toEqual([true, true]);
    expect(deserializeWorldInto(new World(SIZE, SIZE, { regenerate: false }), serializeWorld(world))).toBe(true);
  });

  it('comes back from a save as it was, also 8 tiles long and lying the other way', () => {
    const world = river();
    dig(world, 25, 12, SIZE - 1, 17);
    executeClick(Tool.HYDRO_DAM, { x: 22, y: 34 }, world);
    executeClick(Tool.HYDRO_DAM, { x: 38, y: 14 }, world);
    expect(dams(world)).toEqual([{ x: 20, y: 34, w: 5, h: 1 }, { x: 38, y: 11, w: 1, h: 8 }]);
    const loaded = new World(SIZE, SIZE, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(dams(loaded)).toEqual(dams(world));
    expect(serializeWorld(loaded)).toBe(serializeWorld(world));
  });

  it('is rejected in a save on land, with a wrong length, or thicker than one tile', () => {
    const world = river();
    executeClick(Tool.HYDRO_DAM, { x: 22, y: 20 }, world);
    const loads = (change: (save: { t: string[]; s: { foot: [number, number][]; anc: [number, number] }[] }) => void) => {
      const save = JSON.parse(serializeWorld(world));
      change(save);
      return deserializeWorldInto(new World(SIZE, SIZE, { regenerate: false }), JSON.stringify(save));
    };
    const moveTo = (cells: [number, number][]) => loads((save) => {
      for (const [x, y] of save.s[0].foot) save.t[y * SIZE + x] = TileType.GRASS;
      for (const [x, y] of cells) save.t[y * SIZE + x] = TileType.HYDRO_DAM;
      Object.assign(save.s[0], { foot: cells, anc: cells[0] });
    });
    expect(loads(() => {})).toBe(true);
    expect(moveTo([[20, 30], [21, 30], [22, 30]])).toBe(true);
    expect(moveTo([[5, 5], [6, 5], [7, 5]]), 'on land').toBe(false);
    expect(moveTo([[21, 30]]), 'one tile').toBe(false);
    expect(moveTo([[21, 30], [22, 30], [21, 31], [22, 31]]), 'two thick').toBe(false);
  });
});
