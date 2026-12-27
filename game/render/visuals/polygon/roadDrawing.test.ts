import { describe, expect, it } from 'vitest';
import { roadAutoTile } from '../../roadAutoTile';
import type { TilePoint } from '../../roadSurface';
import { Turn, type Direction } from '../../turn';
import { PAVEMENT, ROAD, SQUARE } from '../style/groundColors';
import { TileType } from '@/game/core/Tile';
import { bridgeSides, bridges, isAmongPlants, isPaved, isSquare, pavementShapes, roadShapes, streetGreen, type Front } from './roadDrawing';

type Offset = [number, number];
type Probe = (dx: number, dy: number) => boolean;
const N: Offset = [0, -1], E: Offset = [1, 0], S: Offset = [0, 1], W: Offset = [-1, 0];
const PLACES: [string, Offset[]][] = [
  ['alone', []], ['an end', [E]], ['straight', [N, S]], ['straight, the other way', [E, W]],
  ['a bend N E', [N, E]], ['a bend E S', [E, S]], ['a bend S W', [S, W]], ['a bend W N', [W, N]],
  ['a tee without N', [E, S, W]], ['a tee without W', [N, E, S]], ['a cross', [N, E, S, W]], ['a staircase', [N, E, [-1, -1], [1, 1]]],
];

const shapes = (offsets: Offset[], paved = true, x = 0, y = 0) => {
  const isRoad = (dx: number, dy: number) => offsets.some(([ox, oy]) => ox === dx && oy === dy);
  return roadShapes((dx, dy) => ({ x: x + dx, y: y + dy }), roadAutoTile(isRoad), paved, isRoad);
};
/** Where a shape meets one side of the tile, along it. */
const onSide = (points: TilePoint[], [dx, dy]: Offset) =>
  points.filter(([u, v]) => Math.abs((dx ? u : v) - (dx + dy > 0 ? 1 : 0)) < 1e-9).map(([u, v]) => +(dx ? v : u).toFixed(6)).sort();

describe('pavementShapes', () => {
  /** A road along y from 0 to `last`, with a lot beside its first tile, seen from tile (0, y). */
  const at = (y: number, last: number, lots: Offset[] = [[1, 0]]) => {
    const isRoad = (dx: number, dy: number) => dx === 0 && y + dy >= 0 && y + dy <= last;
    const isLot = (dx: number, dy: number) => lots.some(([lx, ly]) => lx === dx && ly === y + dy);
    return pavementShapes(roadAutoTile(isRoad), isRoad, isLot);
  };

  it('covers a tile in town and none out of it', () => {
    expect(at(0, 9)[0].color).toBe(PAVEMENT.base);
    expect(at(5, 9)).toEqual([]);
    expect(pavementShapes(roadAutoTile(() => false), () => false, undefined)).toEqual([]);
  });

  it('is round where the pavement ends, and keeps it on the last tile of a road', () => {
    // The lot touches tiles 0 and 1; the road goes on without a pavement after tile 1, or ends with tile 2.
    expect(at(1, 9)[0].points.length).toBeGreaterThan(4);
    expect(at(2, 9)).toEqual([]);
    expect(at(2, 2)[0].points.length).toBeGreaterThan(4);
    expect(at(1, 2)[0].points).toHaveLength(4);
  });
});

describe('a bridge', () => {
  /** Water in the north, up to the row of corners between this tile and the next. */
  const height = (_: number, dy: number) => (dy <= 0 ? 0 : 1);

  it('is a road with a corner in the water', () => {
    const isBridge = bridges((dx) => dx === 0, height);
    expect([isBridge(0, -1), isBridge(0, 0), isBridge(0, 1), isBridge(1, -1)]).toEqual([true, true, false, false]);
  });

  it('has a wall wherever no road goes on over the water, down to the water or to the bank', () => {
    const isRoad = (dx: number, dy: number) => dx === 1 && dy === 0;
    // The road goes on in the east, and there is land in the south.
    const sides = (isRoad: Probe, height: (dx: number, dy: number) => number) => bridgeSides(roadAutoTile(isRoad), isRoad, height).map(({ towards, wet }) => [towards, wet]);
    expect(sides(isRoad, height)).toEqual([[N, [true, true]], [W, [false, true]]]);
    expect(sides(isRoad, () => 0).map(([towards]) => towards)).toEqual([N, S, W]);
    expect(sides(() => true, height)).toEqual([]);
    expect(sides(isRoad, () => 1)).toEqual([]);
  });

  it('covers half of each tile below a street that runs diagonally, with one wall across', () => {
    const stairs = (dx: number, dy: number) => dx === dy || dx === dy + 1;
    const isBridge = bridges(stairs, () => 0);
    for (const [at, points, towards] of [[[0, 0], [[1, 0], [1, 1], [0, 0]], [-1, 1]], [[1, 0], [[1, 1], [0, 1], [0, 0]], [1, -1]]] as const) {
      const here: Probe = (dx, dy) => stairs(at[0] + dx, at[1] + dy);
      const road = roadAutoTile(here);
      expect(road.kind).toBe('diagonal');
      expect(pavementShapes(road, here, () => false, (dx, dy) => isBridge(at[0] + dx, at[1] + dy)).map((shape) => shape.points)).toEqual([points]);
      const [wall, ...others] = bridgeSides(road, here, () => 0);
      expect(others).toEqual([]);
      expect(wall.towards).toEqual(towards);
      expect(wall.ends.map(([u, v]) => u - v)).toEqual([0, 0]);
    }
  });

  it('has a pavement from wall to wall, also out of town and at a junction', () => {
    const cross = (dx: number, dy: number) => dx === 0 || dy === 0;
    expect(isPaved(cross, () => false)).toBe(false);
    expect(isPaved(cross, () => false, 0, 0, bridges(cross, height))).toBe(true);
    const end = (dx: number, dy: number) => dx >= 0 && dy === 0;
    const [ground] = pavementShapes(roadAutoTile(end), end, () => false, bridges(end, () => 0));
    expect(ground.points).toEqual([[1, 0], [1, 1], [0, 1], [0, 0]]);
  });
});

describe('isAmongPlants', () => {
  const beside = (zones: [number, TileType][]) => isAmongPlants((dx, dy) => (dy === 1 ? zones.find(([x]) => x === dx)?.[1] : undefined));

  it('is a street with factories near it, and neither homes nor shops', () => {
    expect(beside([])).toBe(false);
    expect(beside([[1, TileType.ZONE_INDUSTRIAL]])).toBe(true);
    expect(beside([[0, TileType.FIRE_STATION], [3, TileType.ZONE_INDUSTRIAL]])).toBe(true);
    expect(beside([[4, TileType.ZONE_INDUSTRIAL]])).toBe(false);
    for (const type of [TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL]) expect(beside([[1, TileType.ZONE_INDUSTRIAL], [-3, type]])).toBe(false);
  });
});

describe('isSquare', () => {
  const shops = (corners: Offset[]) => (dx: number, dy: number): Front | null => (corners.some(([x, y]) => x === dx && y === dy) ? 'shop' : 'home');
  const cross = roadAutoTile((dx, dy) => dx === 0 || dy === 0);

  it('is a crossing with shops at two corners or more', () => {
    expect(isSquare(cross, shops([[1, 1], [-1, 1]]))).toBe(true);
    expect(isSquare(roadAutoTile((dx, dy) => dx === 0 || (dy === 0 && dx > 0)), shops([[1, 1], [1, -1]]))).toBe(false);
    expect(isSquare(cross, shops([[1, 1]]))).toBe(false);
    expect(isSquare(roadAutoTile((dx) => dx === 0), shops([[1, 1], [-1, 1]]))).toBe(false);
  });
});

describe('streetGreen', () => {
  const isRoad = (dx: number) => dx === 0;
  const along = (x: number, front: Front | null) =>
    streetGreen((dx, dy) => ({ x: x + dx, y: 5 + dy }), roadAutoTile(isRoad), isRoad, (dx) => (dx === 1 ? front : null));

  it('has a lawn with a hedge in front of homes, and nothing beside open land', () => {
    const homes = Array.from({ length: 20 }, (_, x) => along(x, 'home'));
    expect(homes.every(({ lawn }) => lawn.length === 1)).toBe(true);
    const pieces = homes.flatMap(({ things }) => things);
    expect(pieces.every(({ prop, u }) => prop === 'hedge-y' && u > 0.9)).toBe(true);
    // One piece in five is left out.
    expect(pieces.length).toBeGreaterThan(25);
    expect(pieces.length).toBeLessThan(40);
    expect(along(3, null)).toEqual({ lawn: [], things: [] });
  });

  it('leaves the way to a door open', () => {
    const doors = Array.from({ length: 20 }, (_, x) => along(x, 'door'));
    for (const { lawn, things } of doors) {
      expect(lawn).toHaveLength(2);
      for (const [, v] of lawn.flat()) expect(Math.abs(v - 0.5)).toBeGreaterThan(0.18);
      for (const { prop, v } of things) expect([prop, v < 0.01 || v > 0.68]).toEqual(['hedge-short-y', true]);
    }
    expect(doors.flatMap(({ things }) => things).length).toBeGreaterThan(20);
  });

  it('has a lawn without a hedge in front of a tower, whose door is where two tiles meet', () => {
    expect(along(3, 'open').lawn).toHaveLength(1);
    expect(along(3, 'open').things).toEqual([]);
  });

  it('has a flower box in front of every second shop', () => {
    expect(along(3, 'shop').things.map(({ prop }) => prop)).toEqual(['trough-y']);
    expect(along(4, 'shop').things).toEqual([]);
  });

  it('is the same from every side', () => {
    // One street along y in core, with homes to its east and shops to its west.
    const greens = ([0, 1, 2, 3] as Direction[]).map((direction) => {
      const turn = new Turn(direction, 9, 9);
      return Array.from({ length: 8 }, (_, y) => {
        const here = turn.tile({ x: 4, y });
        const coreAt = (dx: number, dy: number) => turn.coreTile({ x: here.x + dx, y: here.y + dy });
        const isStreet = (dx: number, dy: number) => coreAt(dx, dy).x === 4;
        const { things } = streetGreen(coreAt, roadAutoTile(isStreet), isStreet, (dx, dy) => (coreAt(dx, dy).x === 5 ? 'home' : 'shop'));
        return things.map(({ prop, u, v }) => {
          const half = prop.startsWith('hedge') ? 0.25 : 0;
          const [du, dv] = prop.endsWith('x') ? [half, 0] : [0, half];
          const middle = turn.corePoint({ x: here.x + u + du, y: here.y + v + dv });
          return `${prop.split('-')[0]} ${middle.x.toFixed(3)} ${middle.y.toFixed(3)}`;
        });
      }).flat().sort();
    });
    expect(greens[0].length).toBeGreaterThan(12);
    for (const other of greens.slice(1)) expect(other).toEqual(greens[0]);
  });
});

describe('roadShapes', () => {
  it.each(PLACES)('%s: reaches its neighbours at the same width, and no other side', (_, offsets) => {
    const [kerb, asphalt] = shapes(offsets);
    expect([kerb.color, asphalt.color]).toEqual([ROAD.kerb, ROAD.asphalt]);
    for (const side of [N, E, S, W]) {
      const goesOn = offsets.some(([dx, dy]) => dx === side[0] && dy === side[1]);
      expect(onSide(kerb.points, side)).toEqual(goesOn ? [0.185, 0.815] : []);
      expect(onSide(asphalt.points, side)).toEqual(goesOn ? [0.22, 0.78] : []);
    }
  });

  it.each(PLACES)('%s: stays on its tile, with the marks on the asphalt', (_, offsets) => {
    const [, asphalt, ...marks] = shapes(offsets);
    for (const { points } of shapes(offsets)) for (const [u, v] of points) {
      expect(Math.min(u, v)).toBeGreaterThan(-1e-9);
      expect(Math.max(u, v)).toBeLessThan(1 + 1e-9);
    }
    const inside = ([u, v]: TilePoint) => asphalt.points.reduce((is, [au, av], i, all) => {
      const [bu, bv] = all[(i + 1) % all.length];
      return av > v !== bv > v && u < au + ((v - av) / (bv - av)) * (bu - au) ? !is : is;
    }, false);
    for (const { points } of marks) expect(points.every(inside)).toBe(true);
  });

  it('keeps asphalt in sight round the paving of a square', () => {
    const cross: Probe = (dx, dy) => dx === 0 || dy === 0;
    const paving = roadShapes((dx, dy) => ({ x: dx, y: dy }), roadAutoTile(cross), true, cross, true).filter(({ color }) => color === SQUARE.stone || color === SQUARE.tile);
    // Of the asphalt, which reaches 0.28 to both sides, the nearest corner is at 0.4 from the middle.
    for (const [u, v] of paving.flatMap(({ points }) => points)) expect(Math.hypot(u - 0.5, v - 0.5)).toBeLessThan(0.34);
    expect(paving).toHaveLength(12);
  });

  it('has crossings before some junctions, on paved roads only', () => {
    const beforeJunction: Offset[] = [N, S, [-1, -1], [1, -1]];
    const marks = (paved: boolean) => Array.from({ length: 40 }, (_, x) => shapes(beforeJunction, paved, x, 3).length - 2);
    // Two dashes, or five stripes and one dash.
    expect(new Set(marks(true))).toEqual(new Set([2, 6]));
    expect(new Set(marks(false))).toEqual(new Set([2]));
    expect(shapes([N, S, [1, -1]], true).length - 2).toBe(2);
  });

  it('has them at the same places from every side', () => {
    // Streets every four tiles, one way and the other.
    const size = 24;
    const isCoreRoad = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && (x % 4 === 1 || y % 4 === 1);
    const crossings = ([0, 1, 2, 3] as Direction[]).map((direction) => {
      const turn = new Turn(direction, size, size);
      const places: string[] = [];
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const coreAt = (dx: number, dy: number) => turn.coreTile({ x: x + dx, y: y + dy });
        const isRoad = (dx: number, dy: number) => { const core = coreAt(dx, dy); return isCoreRoad(core.x, core.y); };
        if (!isRoad(0, 0)) continue;
        for (const { points, color } of roadShapes(coreAt, roadAutoTile(isRoad), true, isRoad)) {
          if (color !== ROAD.mark) continue;
          const middle = turn.corePoint({
            x: x + points.reduce((sum, [u]) => sum + u, 0) / points.length,
            y: y + points.reduce((sum, [, v]) => sum + v, 0) / points.length,
          });
          places.push(`${middle.x.toFixed(3)} ${middle.y.toFixed(3)}`);
        }
      }
      return places.sort();
    });
    expect(crossings[0].length).toBeGreaterThan(100);
    for (const other of crossings.slice(1)) expect(other).toEqual(crossings[0]);
  });
});
