import { describe, expect, it } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { gradeBuilding, gradeLand, gradeRoad, whySlopesStay } from './grading';
import type { Grading } from './grading';
import { snapRoadDragPath } from './RoadTool';

/** Rows of corner heights, one digit each. */
function worldOf(rows: string[]): World {
  const world = new World(rows[0].length - 1, rows.length - 1, { regenerate: false });
  rows.forEach((row, vy) => [...row].forEach((h, vx) => world.getTerrain().unsafeSetVertexHeight(vx, vy, Number(h))));
  return world;
}
const pave = (world: World, x: number, y: number, type: TileType = TileType.ROAD) => world.getMap().setTile(x, y, createTile(x, y, type));
const box = (x0: number, y0: number, x1: number, y1: number): TileCoord[] =>
  Array.from({ length: (x1 - x0 + 1) * (y1 - y0 + 1) }, (_, i) => ({ x: x0 + (i % (x1 - x0 + 1)), y: y0 + Math.floor(i / (x1 - x0 + 1)) }));
const names = (tiles: Iterable<TileCoord>) => [...tiles].map(({ x, y }) => `${x},${y}`).sort();
/** The heights after the change, as rows. */
function after(world: World, ground: Grading): string[] {
  const terrain = world.getTerrain();
  expect(terrain.setPlayerVertexHeights(ground.writes)).toBe(true);
  return Array.from({ length: terrain.getHeight() + 1 }, (_, vy) => Array.from({ length: terrain.getWidth() + 1 }, (_, vx) => terrain.getVertexHeight(vx, vy)).join(''));
}
/** The heights under a new road, or the tile where nothing fits. */
const drag = (world: World, a: TileCoord, b: TileCoord) => {
  const ground = gradeRoad(world, snapRoadDragPath(a, b));
  return ground.misfits.size > 0 ? [...ground.misfits][0] : after(world, ground);
};

describe('gradeRoad', () => {
  it('moves nothing on level ground or up an even hill', () => {
    const rows = ['1112345555', '1112345555'];
    expect(drag(worldOf(rows), { x: 0, y: 0 }, { x: 8, y: 0 })).toEqual(rows);
  });

  it('moves one corner where one corner is wrong', () => {
    expect(drag(worldOf(['1112111', '1111111']), { x: 0, y: 0 }, { x: 5, y: 0 })).toEqual(['1111111', '1111111']);
  });

  it('keeps a hill road a hill road and climbs a step a tile', () => {
    expect(drag(worldOf(['11112233333', '11122333333']), { x: 0, y: 0 }, { x: 9, y: 0 })).toEqual(['11112233333', '11112233333']);
  });

  it('fills a hole that a corner makes, but goes through a dip as wide as the road', () => {
    expect(drag(worldOf(['2222122222', '2222222222']), { x: 0, y: 0 }, { x: 8, y: 0 })).toEqual(['2222222222', '2222222222']);
    const dip = ['2222112222', '2222112222'];
    expect(drag(worldOf(dip), { x: 0, y: 0 }, { x: 8, y: 0 })).toEqual(dip);
  });

  it('ends level where it needs work, so that the next street can join', () => {
    expect(drag(worldOf(['1121112', '1111112']), { x: 0, y: 0 }, { x: 5, y: 0 })).toEqual(['1111111', '1111111']);
  });

  // Level ends once cut the edge off a plain, 280 for a street that needed no work.
  it('moves nothing where every tile is even, on 20 generated maps', () => {
    const world = new World(64, 64, { regenerate: false });
    const count = { all: 0, slopedEnd: 0 };
    for (let seed = 1; seed <= 20; seed++) {
      world.reset({ regenerate: true, seed });
      for (let i = 0; i < 400; i++) {
        const [x, y, length] = [(i * 37 + seed) % 64, (i * 23 + 5 * seed) % 64, 1 + (i % 19)];
        const [dx, dy] = [[1, 0], [0, 1], [1, 1], [-1, 1]][i % 4];
        const path = snapRoadDragPath({ x, y }, { x: x + dx * length, y: y + dy * length });
        if (!path.every((tile) => world.canBuildRoadAt(tile.x, tile.y))) continue;
        expect(gradeRoad(world, path), `map ${seed}, ${x},${y} by ${dx},${dy}, ${length} long`).toEqual({ writes: [], misfits: new Set() });
        count.all++;
        if ([path[0], path[path.length - 1]].some((tile) => !world.canBuildAt(tile.x, tile.y, 1, 1))) count.slopedEnd++;
      }
    }
    expect(count.all).toBeGreaterThan(1000);
    expect(count.slopedEnd).toBeGreaterThan(100);
  });

  it('makes every tile of a diagonal even', () => {
    const world = worldOf(['1112', '1122', '1222', '2223']);
    drag(world, { x: 0, y: 0 }, { x: 2, y: 2 });
    for (const { x, y } of snapRoadDragPath({ x: 0, y: 0 }, { x: 2, y: 2 })) expect(world.canBuildRoadAt(x, y)).toBe(true);
  });

  it('gives up where two roads hang to different sides', () => {
    const world = worldOf(['11222', '22222']);
    pave(world, 0, 0);
    pave(world, 3, 0);
    expect(drag(world, { x: 0, y: 0 }, { x: 3, y: 0 })).toEqual({ x: 2, y: 0 });
  });

  it('never moves the corners of zones and never leaves the shore', () => {
    const world = worldOf(['2222', '1221', '1222', '0111']);
    pave(world, 1, 0, TileType.ZONE_RESIDENTIAL);
    const ground = gradeRoad(world, [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }]);
    expect(after(world, ground)).toEqual(['2222', '2222', '2222', '0111']);
  });

  it('keeps a road that hangs to its side between two that hang alike', () => {
    const world = worldOf(['222222', '111211']);
    pave(world, 0, 0);
    pave(world, 4, 0);
    expect(drag(world, { x: 0, y: 0 }, { x: 4, y: 0 })).toEqual(['222222', '111111']);
  });

  it.each([1, 2, 3, 4, 5])('joins two streets %i steps apart over uneven ground', (steps) => {
    const row = (climbsFrom: number) => Array.from({ length: 11 }, (_, i) => 1 + Math.min(steps, Math.max(0, i - climbsFrom))).join('');
    const rows = [row(1), row(3)];
    const world = worldOf(rows);
    pave(world, 0, 0);
    pave(world, 9, 0);
    const joined = drag(world, { x: 0, y: 0 }, { x: 9, y: 0 });
    for (const row of joined as string[]) expect(row).toMatch(new RegExp(`^11.*${1 + steps}${1 + steps}$`));
    for (let x = 0; x < 10; x++) expect(world.canBuildRoadAt(x, 0), `${x}`).toBe(true);
  });

  it('crosses a street that climbs the hill, and leaves it as it is', () => {
    const world = worldOf(['1111111', '1111111', '1111111', '2222232', '2222222', '2222222']);
    for (let y = 0; y < 5; y++) pave(world, 3, y);
    const path = snapRoadDragPath({ x: 0, y: 2 }, { x: 5, y: 2 });
    const rows = after(world, gradeRoad(world, path));
    expect(rows.map((row) => row.slice(3, 5))).toEqual(['11', '11', '11', '22', '22', '22']);
    for (const { x, y } of path) expect(world.canBuildRoadAt(x, y), `${x}`).toBe(true);
  });

  it('takes a slant of 2 or more out of a street that needs work, though leaving it would move less ground', () => {
    for (const side of ['3333333333', '4444444444']) {
      const [far, near] = drag(worldOf(['1111211111', side]), { x: 0, y: 0 }, { x: 8, y: 0 }) as string[];
      for (let vx = 0; vx <= 9; vx++) expect(Math.abs(Number(far[vx]) - Number(near[vx])), `${side}, ${vx}`).toBeLessThanOrEqual(1);
    }
  });

  it('keeps to the step of 3 beside the path', () => {
    // Lowering the 4 would move the least ground, but it touches a 7.
    expect(drag(worldOf(['1111', '1111', '1147', '1147']), { x: 0, y: 1 }, { x: 1, y: 1 })).toEqual(['1111', '2341', '2347', '1147']);
  });

  it('refuses a diagonal where two corners that share no tile of it would lie more than 3 steps apart', () => {
    const world = worldOf(['114444', '114444', '444555', '444555', '555555', '555555']);
    pave(world, 0, 1);
    // Every tile would be even with 1 at corner (2, 1), but (3, 2) beside it is a 5.
    expect(drag(world, { x: 1, y: 1 }, { x: 3, y: 3 })).toEqual({ x: 1, y: 1 });
  });

  it('makes one clicked tile even, but not level', () => {
    const at = { x: 0, y: 0 };
    expect(drag(worldOf(['12', '12']), at, at)).toEqual(['12', '12']);
    expect(gradeRoad(worldOf(['11', '12']), [at]).writes).toHaveLength(1);
  });

  it('takes the ground under a track for open land', () => {
    const tracked = (rows: string[]) => {
      const world = worldOf(rows);
      for (let y = 0; y < rows.length - 1; y++) world.getRails().set(3, y, true);
      return world;
    };
    const rows = ['111111', '111211', '111111'];
    expect(gradeRoad(tracked(rows), box(0, 1, 4, 1))).toEqual({ writes: [{ vx: 3, vy: 1, height: 1 }], misfits: new Set() });
    expect(gradeBuilding(tracked(rows), [{ x: 2, y: 1 }])).toEqual({ writes: [{ vx: 3, vy: 1, height: 1 }], misfits: new Set() });
  });

  it('closes the four streets round a block on 25 generated maps, also along the edge, and gives the same twice', () => {
    const world = new World(40, 40, { regenerate: false });
    let blocks = 0, moved = 0;
    for (let seed = 1; seed <= 25; seed++) {
      for (let i = 0; i < 16; i++) {
        world.reset({ regenerate: true, seed });
        const [x, y, w, h] = [10 * (i % 4), 10 * Math.floor(i / 4), 5 + (i % 5), 5 + (i % 3)];
        const [a, b, c, d] = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
        const streets = [[a, b], [a, d], [b, c], [d, c]].map(([from, to]) => snapRoadDragPath(from, to));
        if (streets.flat().some((tile) => world.isWater(tile.x, tile.y))) continue;
        for (const street of streets) {
          let path = street, ground = gradeRoad(world, path);
          expect(gradeRoad(world, path)).toEqual(ground);
          if (ground.misfits.size > 0) {
            // The last street, between two that lie as the ground is and end at different slants. It fits a tile or two further on.
            expect(street).toBe(streets[3]);
            moved++;
            for (const by of [-1, 1, -2, 2]) {
              const beside = street.map((tile) => ({ x: tile.x, y: tile.y + by }));
              if (ground.misfits.size === 0 || beside.some((tile) => tile.y >= 40 || world.isWater(tile.x, tile.y))) continue;
              [path, ground] = [beside, gradeRoad(world, beside)];
            }
          }
          expect(ground.misfits.size, `map ${seed}, block at ${x}, ${y}`).toBe(0);
          expect(world.getTerrain().setPlayerVertexHeights(ground.writes)).toBe(true);
          for (const tile of path) {
            pave(world, tile.x, tile.y);
            expect(world.canBuildRoadAt(tile.x, tile.y)).toBe(true);
          }
        }
        blocks++;
      }
    }
    expect(blocks).toBeGreaterThanOrEqual(100);
    expect(moved / blocks).toBeLessThan(0.2);
  });
});

describe('gradeLand', () => {
  it('takes the height of the street and leaves a bank where the street climbs', () => {
    const world = worldOf(['1111222', '1111222', '1121222', '1111322']);
    for (let x = 0; x < 6; x++) pave(world, x, 0);
    const ground = gradeLand(world, box(0, 1, 5, 2));
    expect(names(ground.misfits)).toEqual(['3,1', '3,2']);
    expect(after(world, ground)).toEqual(['1111222', '1111222', '1111222', '1111222']);
  });

  it('shapes four rows from the street, and beyond them and with no street zones only what is level', () => {
    const rows = ['111', '111', '121', '121', '121', '121', '121', '111', '111'];
    const world = worldOf(rows);
    expect(names(gradeLand(world, box(0, 0, 1, 7)).misfits)).toEqual(names(box(0, 1, 1, 6)));
    expect(gradeLand(world, box(0, 0, 1, 7)).writes).toEqual([]);
    for (let x = 0; x < 2; x++) pave(world, x, 0);
    const ground = gradeLand(world, box(0, 1, 1, 7));
    expect(names(ground.misfits)).toEqual(names(box(0, 5, 1, 6)));
    expect(after(world, ground)).toEqual(['111', '111', '111', '111', '111', '111', '121', '111', '111']);
  });

  it('follows the street behind land zoned before', () => {
    const world = worldOf(['111', '111', '111', '121', '111']);
    for (let x = 0; x < 2; x++) {
      pave(world, x, 0);
      pave(world, x, 1, TileType.ZONE_RESIDENTIAL);
    }
    expect(gradeLand(world, box(0, 2, 1, 2))).toEqual({ writes: [{ vx: 1, vy: 3, height: 1 }], misfits: new Set() });
  });

  it('digs nothing where a gap or a bank lies between the land and its street', () => {
    const gap = worldOf(['111', '111', '111', '121', '111']);
    for (let x = 0; x < 2; x++) pave(gap, x, 0);
    expect(gradeLand(gap, box(0, 2, 1, 2)).writes).toEqual([]);
    const bank = worldOf(['12', '12', '11', '12']);
    pave(bank, 0, 0);
    const ground = gradeLand(bank, box(0, 1, 0, 2));
    expect(ground.writes).toEqual([]);
    expect(ground.misfits.size).toBe(2);
  });

  it('digs nothing behind land that an old save has zoned on a slope', () => {
    const world = worldOf(['11', '11', '22', '23', '33']);
    pave(world, 0, 0);
    pave(world, 0, 1, TileType.ZONE_RESIDENTIAL);
    const slope = { x: 0, y: 2 };
    expect(gradeLand(world, [slope])).toEqual({ writes: [], misfits: new Set([slope]) });
  });

  // One bump at the end of a level plain once raised the whole plain, tile by tile, for 5,040.
  it('never lifts a level plain from a bump at its end', () => {
    const world = worldOf(['11', '11', '22', '22', '22', '22'].map((h) => h + '1'.repeat(19)));
    for (let x = 0; x < 20; x++) pave(world, x, 0);
    for (const from of [2, 3]) {
      const { writes, misfits } = gradeLand(world, box(0, from, 19, 4));
      expect(writes).toEqual([]);
      expect([...misfits].every(({ x }) => x === 1)).toBe(true);
    }
  });

  it('leaves a level tile its ground where a slope in the same row wants the corner between them', () => {
    const world = worldOf(['1122', '1122', '2222', '2222']);
    pave(world, 0, 0);
    pave(world, 2, 2);
    const [slope, level] = [{ x: 0, y: 1 }, { x: 1, y: 2 }];
    expect(gradeLand(world, [slope, level])).toEqual({ writes: [], misfits: new Set([slope]) });
  });

  // Three streets that end one step below a plain once lifted a strip each: 12 of 32 tiles for 6,510, where 22 were level.
  it('spoils no plain for the strip ahead of a street that ends below it, but lowers it for a street along it', () => {
    const rows = ['1111111', '1111111', ...Array<string>(7).fill('2222222')];
    const ends = worldOf(rows);
    for (const x of [1, 4]) pave(ends, x, 0);
    expect(gradeLand(ends, box(0, 1, 5, 7))).toEqual({ writes: [], misfits: new Set(box(0, 1, 5, 1)) });
    const along = worldOf(rows);
    for (let x = 0; x < 6; x++) pave(along, x, 0);
    const ground = gradeLand(along, box(0, 1, 5, 7));
    expect(names(ground.misfits)).toEqual(names(box(0, 5, 5, 5)));
    expect(after(along, ground)).toEqual([...Array<string>(6).fill('1111111'), ...rows.slice(6)]);
  });

  it('gives up only the piece of ground that does not pay', () => {
    const world = worldOf(['1'.repeat(17), '1'.repeat(17), ...Array<string>(7).fill('2'.repeat(17))]);
    pave(world, 13, 0);
    for (let x = 0; x < 6; x++) pave(world, x, 0);
    const { writes, misfits } = gradeLand(world, box(0, 1, 15, 4));
    expect(Math.max(...writes.map(({ vx }) => vx))).toBe(6);
    expect(names(misfits)).toEqual(names([...box(6, 1, 15, 1), ...box(6, 2, 6, 4)]));
  });

  it('spoils no level tile for less than two that a building can take', () => {
    const world = worldOf(['111', '111', '122', '122', '122']);
    pave(world, 0, 0);
    const [first, second, level] = [{ x: 0, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }];
    expect(gradeLand(world, [first, level])).toEqual({ writes: [], misfits: new Set([first]) });
    expect(gradeLand(world, [first, second, level])).toEqual({ writes: [2, 3].map((vy) => ({ vx: 1, vy, height: 1 })), misfits: new Set([level]) });
  });

  it('counts no land behind a zone that is not of the same lot', () => {
    const world = worldOf(['111', '111', '111', '121', '111']);
    for (let x = 0; x < 2; x++) {
      pave(world, x, 0);
      pave(world, x, 1, TileType.ZONE_INDUSTRIAL);
    }
    expect(gradeLand(world, box(0, 2, 1, 2), () => false).writes).toEqual([]);
  });

  it('takes a level tile behind such a zone for useless also before the drag', () => {
    const world = worldOf(['11111', '11111', '12222', '12222', '12222']);
    pave(world, 0, 0);
    pave(world, 3, 2);
    pave(world, 2, 2, TileType.ZONE_INDUSTRIAL);
    const level = { x: 1, y: 2 };
    expect(gradeLand(world, [...box(0, 1, 0, 2), level], () => false)).toEqual({ writes: [2, 3].map((vy) => ({ vx: 1, vy, height: 1 })), misfits: new Set([level]) });
  });
});

describe('whySlopesStay', () => {
  const why = (world: World, tiles: TileCoord[]) => {
    const { writes, misfits } = gradeLand(world, tiles);
    return whySlopesStay(world, tiles, new Map([...misfits].map((tile) => [tile, 'slope'])), writes);
  };

  it('is the missing road of a drag that touches none, and not of one that begins at a road or behind land zoned before', () => {
    expect(why(worldOf(['1111', '1211', '1211', '1211']), box(0, 1, 2, 2))).toBe('no-road');
    const world = worldOf(['1111', '1111', '1111', '1111', '1211', '1211', '1211', '1211', '1211']);
    for (let x = 0; x < 3; x++) pave(world, x, 0);
    // One row off the street.
    expect(why(world, box(0, 5, 2, 7))).toBe('no-road');
    expect(why(world, box(0, 1, 2, 7))).toBe('deep');
    for (let x = 0; x < 3; x++) pave(world, x, 1, TileType.ZONE_RESIDENTIAL);
    expect(why(world, box(0, 2, 2, 7))).toBe('deep');
  });

  it('is what stands beside it, also with no road, and also the zones that the drag itself lays', () => {
    const world = worldOf(['1111', '1111', '2222', '2222']);
    pave(world, 0, 0, TileType.ZONE_RESIDENTIAL);
    pave(world, 0, 2, TileType.PARK);
    expect(why(world, [{ x: 0, y: 1 }])).toBe('held');
    const climbs = worldOf(['1111222', '1111222', '1121222', '1111322']);
    for (let x = 0; x < 6; x++) pave(climbs, x, 0);
    expect(why(climbs, box(0, 1, 5, 2))).toBe('held');
    // Below its first row this bank is level until the drag lowers the land to the left of it.
    const lowered = worldOf([...Array<string>(2).fill('11111222'), ...Array<string>(4).fill('22222222')]);
    for (let x = 0; x < 7; x++) pave(lowered, x, 0);
    const tiles = box(0, 1, 6, 4);
    expect(names(gradeLand(lowered, tiles).misfits)).toEqual(names(box(4, 1, 4, 4)));
    expect(why(lowered, tiles)).toBe('held');
  });

  it('counts the way to a road on every side', () => {
    const world = worldOf(Array<string>(4).fill('12121212'));
    for (let y = 0; y < 3; y++) pave(world, 0, y);
    const at = (x: number) => {
      const [road, slope] = [{ x: 0, y: 1 }, { x, y: 1 }];
      return whySlopesStay(world, [road, slope], new Map([[road, 'road'], [slope, 'slope']]), []);
    };
    expect([1, 2, 3, 4, 5].map(at)).toEqual([null, null, null, null, 'deep']);
  });

  it('is what holds for the most of them, and nothing where that is another thing', () => {
    // At the street a bank between two heights, and five rows from it more and more slopes of the hill.
    const drag = (depth: number) => {
      const world = worldOf(['1122', ...Array<string>(4).fill('1122'), ...Array<string>(5).fill('1212')]);
      for (let x = 0; x < 3; x++) pave(world, x, 0);
      return why(world, box(0, 1, 2, depth));
    };
    expect(drag(5)).toBe('held');
    expect(drag(9)).toBe('deep');
    const foreign = worldOf(['1111', '1111', '1211']);
    for (let x = 0; x < 3; x++) pave(foreign, x, 0);
    // Not dug although nothing holds it, as behind land of another use.
    const slopes = box(0, 1, 1, 1);
    expect(whySlopesStay(foreign, slopes, new Map(slopes.map((tile) => [tile, 'slope'])), [])).toBeNull();
    expect(whySlopesStay(foreign, slopes, new Map(slopes.map((tile) => [tile, 'water'])), [])).toBeNull();
  });
});

describe('gradeBuilding', () => {
  it('takes the height of the road beside it', () => {
    const world = worldOf(['2222', '2222', '1111', '1111']);
    for (let x = 0; x < 3; x++) pave(world, x, 0);
    expect(after(world, gradeBuilding(world, box(0, 1, 1, 2)))).toEqual(['2222', '2222', '2221', '2221']);
  });

  it('refuses a place between two heights that stand', () => {
    const world = worldOf(['222', '222', '111', '111']);
    pave(world, 0, 0);
    pave(world, 0, 2);
    expect(gradeBuilding(world, [{ x: 0, y: 1 }]).misfits.size).toBe(1);
  });

  it('keeps to the step of 3 beside it, though another height would move fewer corners', () => {
    const world = worldOf(['1111', '1111', '1147', '1147']);
    expect(after(world, gradeBuilding(world, [{ x: 1, y: 1 }]))).toEqual(['1111', '1441', '1447', '1147']);
  });

  it('makes one tile flat far from any road', () => {
    expect(gradeBuilding(worldOf(['111', '121', '111']), [{ x: 0, y: 0 }])).toEqual({ writes: [{ vx: 1, vy: 1, height: 1 }], misfits: new Set() });
  });
});
