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

  it('opens on the city once there is one, also at the edge of the map', () => {
    const world = generated(7);
    const road = (x: number, y: number) => world.getMap().setTile(x, y, { ...world.getMap().getTile(x, y)!, type: TileType.ROAD });
    for (let y = 2; y <= 14; y++) for (let x = 50; x <= 62; x++) road(x, y);
    const { x, y } = startTile(world);
    expect(x).toBeGreaterThanOrEqual(50);
    expect(y).toBeLessThanOrEqual(14);
  });
});
