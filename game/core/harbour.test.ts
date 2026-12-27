import { describe, expect, it } from 'vitest';
import { HARBOUR_RADIUS, hasShips, harbourPlaces, harbourWay, isNear, quayOf, seaLanes, workingHarbours } from './harbour';
import { footprintCells } from './zoneGrowth';
import { TileType, createTile } from './Tile';
import { coast } from './testCoast';
import { World } from './World';

const SIZE = 20;
/** The land ends with this row. */
const SHORE = 10;
const AT = { x: 8, y: SHORE - 3 };

const wayAt = (world: World, anchor = AT) => harbourWay(world, anchor, seaLanes(world));
const atSea = (world: World, anchor = AT) => wayAt(world, anchor) !== null;
const heights = (world: World, x0: number, y0: number, x1: number, y1: number, h: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) world.getTerrain().unsafeSetVertexHeight(x, y, h);
};
const road = (world: World, x: number, y: number) => world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
const harbour = (world: World, anchor = AT) => world.getStructureMap().addStructure({ type: 'harbour', anchor, footprint: footprintCells({ ...anchor, w: 3, h: 3 }) })!;

describe('where ships reach a harbour', () => {
  it('is only right at a straight shore', () => {
    const world = coast(SIZE, SHORE);
    expect(atSea(world)).toBe(true);
    expect(wayAt(world)).toEqual({ x: 0, y: 1 });
    expect(atSea(world, { x: AT.x, y: AT.y - 1 })).toBe(false);
    // One corner of the shore stands out of the water.
    heights(world, AT.x + 1, SHORE + 1, AT.x + 1, SHORE + 1, 1);
    expect(atSea(world)).toBe(false);
  });

  it('is on all four sides of the land, and the quay lies along the shore there', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    heights(world, 0, 0, SIZE, SIZE, 0);
    heights(world, 7, 7, 13, 13, 1);
    // One tile of shore all round the land from 7 to 12.
    for (const [anchor, way, corner] of [
      [{ x: 8, y: 10 }, { x: 0, y: 1 }, { x: 8, y: 13 }],
      [{ x: 10, y: 8 }, { x: 1, y: 0 }, { x: 13, y: 8 }],
      [{ x: 8, y: 7 }, { x: 0, y: -1 }, { x: 8, y: 6 }],
      [{ x: 7, y: 8 }, { x: -1, y: 0 }, { x: 6, y: 8 }],
    ]) {
      expect(wayAt(world, anchor)).toEqual(way);
      expect(quayOf({ anchor, way })).toEqual([0, 1, 2].map((i) => ({ x: corner.x + (way.x === 0 ? i : 0), y: corner.y + (way.y === 0 ? i : 0) })));
    }
  });

  it('is not on a lake, until a way three tiles wide leads to the edge of the map', () => {
    const world = coast(SIZE, SHORE);
    // Land all along the edge.
    heights(world, 0, SIZE - 1, SIZE, SIZE, 1);
    heights(world, 0, SHORE + 1, 1, SIZE, 1);
    heights(world, SIZE - 1, SHORE + 1, SIZE, SIZE, 1);
    expect(atSea(world)).toBe(false);
    heights(world, 4, SIZE - 1, 6, SIZE, 0);
    // Two tiles.
    expect(atSea(world)).toBe(false);
    heights(world, 7, SIZE - 1, 7, SIZE, 0);
    expect(atSea(world)).toBe(true);
    const lanes = seaLanes(world);
    expect([4, 5, 6].map((x) => lanes[(SIZE - 1) * SIZE + x])).toEqual([-1, 0, -1]);
  });

  it('is on the side of the sea, though a pond lies on the other one', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    heights(world, 0, 0, SIZE, 7, 0);
    heights(world, 5, 13, 15, 18, 0);
    expect(wayAt(world, { x: 8, y: 9 })).toBeNull();
    expect(wayAt(world, { x: 8, y: 8 })).toEqual({ x: 0, y: -1 });
  });

  it('is found from the lanes at just those tiles where one asks for each tile', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const world = new World(48, 48, { regenerate: false });
      world.regenerateTerrain(seed, 'lakes');
      const lanes = seaLanes(world);
      const byTile = [...world.getMap().iterateTiles()].filter(({ x, y }) => footprintCells({ x, y, w: 3, h: 3 }).every((cell) => world.getMap().getTile(cell.x, cell.y) && !world.isWater(cell.x, cell.y)) && harbourWay(world, { x, y }, lanes)).map(({ x, y }) => `${x},${y}`);
      expect(harbourPlaces(world, lanes).map(({ x, y }) => `${x},${y}`).sort()).toEqual(byTile.sort());
    }
  });

  it('is not behind a bridge or a track', () => {
    const [bridge, track] = [coast(SIZE, SHORE), coast(SIZE, SHORE)];
    for (let x = 0; x < SIZE; x++) {
      road(bridge, x, SHORE + 3);
      track.getRails().set(x, SHORE + 3, true);
    }
    for (const world of [bridge, track]) expect(atSea(world)).toBe(false);
  });
});

describe('a harbour works', () => {
  it('with a road and with ships', () => {
    const world = coast(SIZE, SHORE);
    const mine = harbour(world);
    expect(hasShips(world, mine, seaLanes(world))).toBe(true);
    expect(workingHarbours(world)).toEqual([]);
    road(world, AT.x, AT.y - 1);
    expect(workingHarbours(world)).toEqual([mine]);
    heights(world, 0, SIZE - 2, SIZE, SIZE, 1);
    heights(world, 0, SHORE + 1, 0, SIZE, 1);
    heights(world, SIZE, SHORE + 1, SIZE, SIZE, 1);
    expect(workingHarbours(world)).toEqual([]);
  });

  it('for what is within 10 tiles of any of its tiles', () => {
    const world = coast(40, 30);
    const mine = harbour(world, { x: 18, y: 27 });
    expect(HARBOUR_RADIUS).toBe(10);
    for (const [x, y] of [[8, 27], [30, 28], [19, 17], [8, 17]]) expect(isNear([mine], x, y)).toBe(true);
    for (const [x, y] of [[7, 27], [31, 28], [19, 16]]) expect(isNear([mine], x, y)).toBe(false);
    expect(isNear([], 18, 27)).toBe(false);
  });
});
