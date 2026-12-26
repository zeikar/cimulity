import { beforeAll, describe, expect, it } from 'vitest';
import { MAP_KINDS, isMapKind, type MapKind } from './mapKinds';
import { MAP_SIZES } from './mapSizes';
import { World } from './World';
import { MAX_PLAYER_SLOPE_DELTA } from './Terrain';
import { serializeWorld } from './mapSerialization';

let SIZE: number;
const SEEDS = Array.from({ length: 12 }, (_, i) => Math.imul(i + 1, 0x9e3779b1) >>> 0);

function generated(seed: number, kind: MapKind): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.regenerateTerrain(seed, kind);
  return world;
}

function count(test: (x: number, y: number) => boolean): number {
  let n = 0;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (test(x, y)) n++;
  return n;
}

/** The sizes of the pieces of land that no water parts, largest first. */
function landPieces(world: World): number[] {
  const seen = new Set<number>();
  const sizes: number[] = [];
  for (let start = 0; start < SIZE * SIZE; start++) {
    if (seen.has(start) || world.isWater(start % SIZE, Math.floor(start / SIZE))) continue;
    const open = [start];
    seen.add(start);
    let size = 0;
    for (let i = open.pop(); i !== undefined; i = open.pop()) {
      size++;
      const [x, y] = [i % SIZE, Math.floor(i / SIZE)];
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = ny * SIZE + nx;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || seen.has(next) || world.isWater(nx, ny)) continue;
        seen.add(next);
        open.push(next);
      }
    }
    sizes.push(size);
  }
  return sizes.sort((a, b) => b - a);
}

const waterOf = (world: World) => count((x, y) => world.isWater(x, y));
const highOf = (world: World) => count((x, y) => world.getTerrain().getRenderHeight(x, y) >= 5);

describe.each(Object.values(MAP_SIZES))('mapKinds on a map of %i tiles a side', (size) => {
  beforeAll(() => { SIZE = size; });

  it('knows its own names only', () => {
    expect(MAP_KINDS.every(isMapKind)).toBe(true);
    for (const other of ['island', '', undefined, 3]) expect(isMapKind(other)).toBe(false);
  });

  it('makes the same map of the same seed and kind, and another of another kind', () => {
    const maps = MAP_KINDS.map((kind) => serializeWorld(generated(7, kind)));
    expect(MAP_KINDS.map((kind) => serializeWorld(generated(7, kind)))).toEqual(maps);
    expect(new Set(maps).size).toBe(MAP_KINDS.length);
  });

  it.each(MAP_KINDS)('leaves a third of the map flat, in every seed: %s', (kind) => {
    for (const seed of SEEDS) {
      const world = generated(seed, kind);
      expect(count((x, y) => world.canBuildAt(x, y, 1, 1))).toBeGreaterThan((SIZE * SIZE) / 3);
    }
  });

  it.each(MAP_KINDS)('has no step that the terrain tools could not make: %s', (kind) => {
    for (const seed of SEEDS) {
      const terrain = generated(seed, kind).getTerrain();
      const steepest = Math.max(...Array.from({ length: SIZE * SIZE }, (_, i) => {
        const [x, y] = [i % SIZE, Math.floor(i / SIZE)];
        const corners = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(([vx, vy]) => terrain.getVertexHeight(vx, vy));
        return Math.max(...corners) - Math.min(...corners);
      }));
      expect(steepest).toBeLessThanOrEqual(MAX_PLAYER_SLOPE_DELTA);
    }
  });

  it('a river parts the map into two banks that each hold a city', () => {
    for (const seed of SEEDS) expect(landPieces(generated(seed, 'river'))[1]).toBeGreaterThan(SIZE * SIZE * 0.195);
  });

  it('a coast has the sea along one whole side and the land in one piece', () => {
    const sides = new Set<number>();
    for (const seed of SEEDS) {
      const world = generated(seed, 'coast');
      const last = SIZE - 1;
      const sea = [[0, 0, 0, 1], [last, 0, 0, 1], [0, 0, 1, 0], [0, last, 1, 0]].findIndex(([x, y, dx, dy]) =>
        Array.from({ length: SIZE }, (_, i) => world.isWater(x + dx * i, y + dy * i)).every(Boolean));
      expect(sea).not.toBe(-1);
      sides.add(sea);
      expect(landPieces(world)[0]).toBeGreaterThan(SIZE * SIZE * 0.65);
    }
    expect(sides.size).toBe(4);
  });

  it('plains are low with little water, hills are high', () => {
    for (const seed of SEEDS) {
      const lakes = generated(seed, 'lakes');
      const plains = generated(seed, 'plains');
      const hills = generated(seed, 'hills');
      expect(highOf(plains)).toBe(0);
      expect(waterOf(plains)).toBeLessThan(waterOf(lakes));
      expect(highOf(hills)).toBeGreaterThan(highOf(lakes));
    }
  });
});
