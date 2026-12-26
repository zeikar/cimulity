import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import { TileType } from '../core/Tile';
import { MAP_KINDS } from '../core/mapKinds';
import { MAP_SIZES } from '../core/mapSizes';
import { cityPicture, seedPicture } from './mapPicture';
import { TILE_COLORS, WATER_COLOR } from './visuals/palette';

const pixel = (rgba: Uint8ClampedArray, x: number, y: number) => {
  const i = (y * 64 + x) * 4;
  return (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
};

describe('mapPicture', () => {
  it.each(MAP_KINDS)('previews exactly the map the seed starts: %s', (kind) => {
    const world = new World(64, 64, { regenerate: false });
    world.regenerateTerrain(7, kind);
    expect(seedPicture(7, kind, 'normal')).toEqual(cityPicture(world));
    expect(seedPicture(8, kind, 'normal')).not.toEqual(seedPicture(7, kind, 'normal'));
  });

  it('previews a large map', () => {
    const world = new World(MAP_SIZES.large, MAP_SIZES.large, { regenerate: false });
    world.regenerateTerrain(7, 'river');
    expect(seedPicture(7, 'river', 'large')).toEqual(cityPicture(world));
  });

  it('paints water where the game has water, and built tiles in their palette colour', () => {
    const world = new World(64, 64, { regenerate: false });
    world.regenerateTerrain(7);
    const wild = cityPicture(world);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      expect(pixel(wild, x, y) === WATER_COLOR).toBe(world.isWater(x, y));
    }
    world.getMap().setTile(3, 5, { ...world.getMap().getTile(3, 5)!, type: TileType.ROAD });
    expect(pixel(cityPicture(world), 3, 5)).toBe(TILE_COLORS.road);
  });
});
