import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import { TileType } from '../core/Tile';
import { startTile } from './startTile';

function generated(seed: number): World {
  const world = new World(64, 64, { regenerate: false });
  world.regenerateTerrain(seed);
  return world;
}

function flatTilesAround(world: World, { x, y }: { x: number; y: number }): number {
  const terrain = world.getTerrain();
  let count = 0;
  for (let wy = y - 8; wy <= y + 8; wy++) {
    for (let wx = x - 8; wx <= x + 8; wx++) if (terrain.isFlatTile(wx, wy, (tx, ty) => world.isWater(tx, ty))) count++;
  }
  return count;
}

function fill(world: World, type: TileType, left: number, top: number, size: number): void {
  const map = world.getMap();
  for (let y = top; y < top + size; y++) {
    for (let x = left; x < left + size; x++) map.setTile(x, y, { ...map.getTile(x, y)!, type });
  }
}

describe('startTile', () => {
  it('opens in the middle of a map that is flat everywhere', () => {
    expect(startTile(new World(64, 64, { regenerate: false }))).toEqual({ x: 32, y: 32 });
  });

  it('never opens on worse building land than the middle has', () => {
    for (const seed of [0xc15a1e11, 0, 28, 226, 275]) {
      const world = generated(seed);
      expect(flatTilesAround(world, startTile(world))).toBeGreaterThanOrEqual(flatTilesAround(world, { x: 32, y: 32 }));
    }
  });

  it.each([64, 96])('shows the river or the sea at once, also on a phone, with land for a first town in the middle, on a map of %i tiles a side', (size) => {
    for (const kind of ['river', 'coast'] as const) {
      for (let seed = 0; seed < 12; seed++) {
        const world = new World(size, size, { regenerate: false });
        world.regenerateTerrain(seed, kind);
        const at = startTile(world);
        const water = [...world.getMap().iterateTiles()].filter(({ x, y }) => world.isWater(x, y)).map(({ x, y }) => [x - at.x, y - at.y]);
        // 390 by 844 at zoom 1, less the bars at the top and bottom.
        expect(water.filter(([dx, dy]) => Math.abs(dx - dy) * 32 < 195 && Math.abs(dx + dy) * 16 < 280).length).toBeGreaterThanOrEqual(8);
        expect(water.filter(([dx, dy]) => Math.max(Math.abs(dx), Math.abs(dy)) <= 4).length).toBeLessThanOrEqual(1);
        expect(flatTilesAround(world, at)).toBeGreaterThan(180); // of 289
      }
    }
  });

  it('opens on the middle of a small city, also at the edge of the map', () => {
    for (const [left, top] of [[30, 30], [11, 25], [59, 0]]) {
      const world = generated(7);
      fill(world, TileType.ROAD, left, top, 5);
      expect(startTile(world)).toEqual({ x: left + 2, y: top + 2 });
    }
  });

  it('prefers the larger part of a city however far out, and the one nearer the middle between equals', () => {
    const world = generated(7);
    fill(world, TileType.ROAD, 30, 30, 5);
    fill(world, TileType.ROAD, 0, 0, 5);
    expect(startTile(world)).toEqual({ x: 32, y: 32 });
    fill(world, TileType.ROAD, 55, 55, 7);
    expect(startTile(world)).toEqual({ x: 58, y: 58 });
  });

  it('does not take cleared land for a city', () => {
    const world = new World(64, 64, { regenerate: false });
    fill(world, TileType.DIRT, 0, 0, 5);
    expect(startTile(world)).toEqual({ x: 32, y: 32 });
  });
});
