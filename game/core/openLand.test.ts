import { describe, expect, it } from 'vitest';
import { workingHarbours } from './harbour';
import { MAP_KINDS, type MapKind } from './mapKinds';
import { serializeWorld, worldOfSave } from './mapSerialization';
import { LAND_FROM, SIDES, TRACT_DEPTH, landBeside, newLandIn, offersLand, openLand, type Side } from './openLand';
import { createRng } from './prng';
import { MAX_PLAYER_SLOPE_DELTA, SEA_LEVEL } from './Terrain';
import { TileType, createTile } from './Tile';
import { World } from './World';

const SIZE = 64;

function fresh(seed: number, kind: MapKind): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.regenerateTerrain(seed, kind);
  return world;
}

/** Corners as a player can set them, by row. */
function level(world: World, x0: number, y0: number, x1: number, y1: number, height: number): void {
  const terrain = world.getTerrain();
  // Several times, because no step may be higher than the tools allow on the way.
  for (let pass = 0; pass < 8; pass++) for (let vy = y0; vy <= y1; vy++) for (let vx = x0; vx <= x1; vx++) {
    const now = terrain.getVertexHeight(vx, vy);
    terrain.setPlayerVertexHeight(vx, vy, now + Math.sign(height - now));
  }
}

/** Dug, filled and levelled along every edge. */
function shaped(seed: number, kind: MapKind): World {
  const world = fresh(seed, kind);
  const rng = createRng(seed);
  const at = (n: number) => Math.floor(rng() * n);
  for (let i = 0; i < 24; i++) {
    const [along, deep, height] = [at(56), at(6), at(9)];
    const [near, far] = i % 2 ? [0, deep] : [SIZE - deep, SIZE];
    if (i % 4 < 2) level(world, along, near, along + 8, far, height);
    else level(world, near, along, far, along + 8, height);
  }
  return world;
}

const cornersOf = (world: World) => world.getTerrain().toJSON().vertexHeights;

/** The highest step between two corners of the larger map of which one at least is new. */
function steepest(opened: World): number {
  const heights = cornersOf(opened);
  const { x: ox, y: oy } = opened.getOrigin();
  const isOld = (x: number, y: number) => x >= ox && y >= oy && x <= ox + SIZE && y <= oy + SIZE;
  let most = 0;
  heights.forEach((row, y) => row.forEach((height, x) => {
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const beside = heights[y + dy]?.[x + dx];
      if (beside !== undefined && !(isOld(x, y) && isOld(x + dx, y + dy))) most = Math.max(most, Math.abs(height - beside));
    }
  }));
  return most;
}

describe('openLand', () => {
  it.each(MAP_KINDS.flatMap((kind) => [['fresh', kind], ['shaped by the player', kind]] as const))('leaves the old land as it was and joins the new without a step: %s, %s', (how, kind) => {
    for (const seed of [7919, 0x9e3779b1]) {
      const world = how === 'fresh' ? fresh(seed, kind) : shaped(seed, kind);
      const before = JSON.stringify(cornersOf(world));
      // Also without the seed, as when the list of cities was lost.
      for (const land of [{ seed, kind }, {}]) for (const { side, closed } of landBeside(world, land)) {
        if (closed) continue;
        const opened = openLand(world, side, land);
        const { x, y } = opened.getOrigin();
        expect(opened.getMap().getWidth() * opened.getMap().getHeight()).toBe(SIZE * (SIZE + TRACT_DEPTH));
        expect(JSON.stringify(cornersOf(opened).slice(y, y + SIZE + 1).map((row) => row.slice(x, x + SIZE + 1))) === before).toBe(true);
        expect(steepest(opened)).toBeLessThanOrEqual(MAX_PLAYER_SLOPE_DELTA);
        const save = serializeWorld(opened);
        expect(serializeWorld(worldOfSave(save)!) === save).toBe(true);
      }
      expect(JSON.stringify(cornersOf(world)) === before).toBe(true);
    }
  });

  it.each<[Side, (away: number, along: number) => [number, number]]>([
    ['north', (away, along) => [along, TRACT_DEPTH - away]],
    ['west', (away, along) => [TRACT_DEPTH - away, along]],
    ['south', (away, along) => [along, SIZE + away]],
    ['east', (away, along) => [SIZE + away, along]],
  ])('goes on with what the player did at the edge, for a few tiles: %s', (side, corner) => {
    const land = { seed: 23, kind: 'hills' } as const;
    const [untouched, filled] = [fresh(23, 'hills'), fresh(23, 'hills')];
    for (const [x0, y0, x1, y1] of [[0, 0, SIZE, 5], [0, 0, 5, SIZE], [0, SIZE - 5, SIZE, SIZE], [SIZE - 5, 0, SIZE, SIZE]]) level(filled, x0, y0, x1, y1, 1);
    const [was, is] = [untouched, filled].map((world) => cornersOf(openLand(world, side, land)));
    const row = (heights: number[][], away: number) => Array.from({ length: SIZE + 1 }, (_, along) => corner(away, along)).map(([x, y]) => heights[y][x]);
    expect(new Set(row(is, 0))).toEqual(new Set([1]));
    expect(new Set(row(was, 0)).size).toBeGreaterThan(2);
    // Ground cut down to the lowest step goes on low, and never as a pit full of water.
    row(is, 1).forEach((height, i) => expect(height <= 2 && (height > SEA_LEVEL || row(was, 1)[i] === SEA_LEVEL)).toBe(true));
    for (const away of [20, 26, 32]) expect(row(is, away)).toEqual(row(was, away));
  });

  it('says what lies on each side', () => {
    const words = (seed: number, kind: MapKind) => landBeside(fresh(seed, kind), { seed, kind }).map(({ side, hasHills, water, closed }) => [side, hasHills ? 'hills' : 'flat', water, closed]);
    expect(words(23, 'river')).toEqual([['north', 'hills', 'river', null], ['east', 'flat', null, null], ['south', 'flat', 'river', null], ['west', 'hills', null, null]]);
    expect(words(7, 'plains')).toEqual([['north', 'flat', 'lakes', null], ['east', 'flat', null, null], ['south', 'flat', null, null], ['west', 'flat', null, null]]);
    expect(words(7, 'coast')).toEqual([['north', 'hills', 'coast', null], ['east', 'flat', null, null], ['south', 'flat', 'coast', null], ['west', 'flat', 'coast', 'sea']]);
    // Its south has water, but not the sea.
    expect(words(45, 'coast')[2]).toEqual(['south', 'flat', 'lakes', null]);
  });

  it.each(SIDES)('shows beforehand what it then opens: %s', (side) => {
    const land = { seed: 23, kind: 'river' } as const;
    const world = fresh(23, 'river');
    const opened = openLand(world, side, land);
    const { x, y, w, h } = newLandIn(side, opened.getMap().getWidth(), opened.getMap().getHeight());
    expect(w * h).toBe(SIZE * TRACT_DEPTH);
    const { heights } = landBeside(world, land).find((tract) => tract.side === side)!;
    expect(heights).toEqual(cornersOf(opened).slice(y, y + h + 1).map((row) => row.slice(x, x + w + 1)));
    // None of it is old land.
    const origin = opened.getOrigin();
    expect(x >= origin.x + SIZE || x + w <= origin.x || y >= origin.y + SIZE || y + h <= origin.y).toBe(true);
  });

  it('is offered from 24,000 people on and until fewer than 23,000 are left, to a map of the normal size only', () => {
    expect(LAND_FROM).toBe(24_000);
    const offers = (people: number[], tiles = SIZE * SIZE) => people.reduce<boolean[]>((all, count) => [...all, offersLand(count, tiles, all.at(-1) ?? false)], []);
    expect(offers([23_999, 24_000, 23_500, 23_000, 22_999, 23_500, 24_000])).toEqual([false, true, true, true, false, false, true]);
    for (const tiles of [96 * 64, 96 * 96]) expect(offers([60_000], tiles)).toEqual([false]);
  });

  it('refuses the open sea, a large city and one that has its new land', () => {
    const land = { seed: 7, kind: 'coast' } as const;
    const world = fresh(7, 'coast');
    expect(() => openLand(world, 'west', land)).toThrow('sea');
    for (const other of [new World(96, 96), openLand(world, 'south', land)]) {
      expect(landBeside(other, land)).toEqual([]);
      expect(() => openLand(other, 'south', land)).toThrow('normal size');
    }
  });

  describe('beside harbours', () => {
    const land = { seed: 5, kind: 'plains' } as const;
    /** A bay on each of `sides`, dug where the seed has land beyond, with a harbour and its street. */
    function withBays(sides: readonly Side[]): World {
      const world = new World(SIZE, SIZE, { regenerate: false });
      const build = (type: TileType, x: number, y: number) => world.getMap().setTile(x, y, createTile(x, y, type));
      const bays: Record<Side, { bay: [number, number, number, number]; anchor: [number, number]; way: [number, number] }> = {
        north: { bay: [26, 0, 38, 8], anchor: [31, 9], way: [0, -1] },
        south: { bay: [26, 56, 38, 64], anchor: [31, 52], way: [0, 1] },
        west: { bay: [0, 26, 8, 38], anchor: [9, 31], way: [-1, 0] },
        east: { bay: [56, 26, 64, 38], anchor: [52, 31], way: [1, 0] },
      };
      for (const side of sides) {
        const { bay: [x0, y0, x1, y1], anchor: [x, y], way } = bays[side];
        for (let vy = y0; vy <= y1; vy++) for (let vx = x0; vx <= x1; vx++) world.getTerrain().unsafeSetVertexHeight(vx, vy, SEA_LEVEL);
        const footprint = Array.from({ length: 9 }, (_, i) => ({ x: x + (i % 3), y: y + Math.floor(i / 3) }));
        for (const cell of footprint) build(TileType.HARBOUR, cell.x, cell.y);
        world.getStructureMap().addStructure({ type: 'harbour', footprint, anchor: { x, y }, way: { x: way[0], y: way[1] } });
        // On the side away from the water.
        const [rx, ry] = [x + 1 - 2 * way[0], y + 1 - 2 * way[1]];
        build(TileType.ROAD, rx, ry);
      }
      return world;
    }

    it.each(SIDES)('keeps the side closed that its ships come from: %s', (side) => {
      const world = withBays([side]);
      expect(workingHarbours(world)).toHaveLength(1);
      expect(landBeside(world, land).filter(({ closed }) => closed)).toMatchObject([{ side, closed: 'ships' }]);
      expect(landBeside(world, land, [side])).toMatchObject([{ side, closed: 'ships' }]);
      expect(() => openLand(world, side, land)).toThrow('ships');
      for (const other of SIDES.filter((one) => one !== side)) expect(workingHarbours(openLand(world, other, land))).toHaveLength(1);
    });

    it('opens a side again once the harbour is gone or works no more, also where all four were closed', () => {
      const world = withBays(SIDES);
      expect(landBeside(world, land).map(({ closed }) => closed)).toEqual(['ships', 'ships', 'ships', 'ships']);
      const south = world.getStructureMap().getAllStructures().find(({ way }) => way?.y === 1)!;
      world.getStructureMap().removeStructure(south.id);
      for (const { x, y } of south.footprint) world.getMap().setTile(x, y, createTile(x, y, TileType.GRASS));
      expect(landBeside(world, land).map(({ closed }) => closed)).toEqual(['ships', 'ships', null, 'ships']);
      expect(workingHarbours(openLand(world, 'south', land))).toHaveLength(3);
      world.getMap().setTile(32, 12, createTile(32, 12, TileType.GRASS));
      expect(landBeside(world, land)[0].closed).toBe(null);
    });
  });
});
