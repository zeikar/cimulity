import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import { TileType } from '../core/Tile';
import { MAP_KINDS } from '../core/mapKinds';
import { MAP_SIZES } from '../core/mapSizes';
import { landBeside, newLandIn, openLand } from '../core/openLand';
import { cityPicture, landPicture, seedPicture } from './mapPicture';
import { TILE_COLORS, WATER_COLOR } from './visuals/palette';
import { mixColor } from './visuals/style/daylight';
import { HEATH } from './visuals/style/groundColors';

const pixel = (rgba: Uint8ClampedArray, x: number, y: number, width = 64) => {
  const i = (y * width + x) * 4;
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

  it.each([[96, 64], [64, 96]])('draws all of a map of %i by %i tiles', (w, h) => {
    const world = new World(w, h, { regenerate: false });
    world.regenerateTerrain(7);
    world.getMap().setTile(w - 1, h - 1, { ...world.getMap().getTile(w - 1, h - 1)!, type: TileType.ROAD });
    const picture = cityPicture(world);
    expect(picture).toHaveLength(w * h * 4);
    expect(pixel(picture, w - 1, h - 1, w)).toBe(TILE_COLORS.road);
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) expect(pixel(picture, x, y, w) === WATER_COLOR).toBe(world.isWater(x, y));
  });

  it('shows the land beside a city as the larger city then has it', () => {
    const world = new World(64, 64, { regenerate: false });
    world.regenerateTerrain(23, 'river');
    const land = { seed: 23, kind: 'river' } as const;
    const opened = cityPicture(openLand(world, 'east', land));
    const { x: left } = newLandIn('east', 96, 64);
    const beside = landPicture(landBeside(world, land).find(({ side }) => side === 'east')!.heights);
    expect(beside).toHaveLength(32 * 64 * 4);
    // Its first tiles touch the city: what is known of them alone gives another shade.
    for (let y = 1; y < 63; y++) for (let x = 1; x < 31; x++) expect(pixel(beside, x, y, 32)).toBe(pixel(opened, left + x, y, 96));
  });

  it('only hints at the heath of the heights, as the game does', () => {
    const [low, high] = [4, 5].map((height) => landPicture([[height, height], [height, height]]));
    // Each with the light that its height has.
    [[low, TILE_COLORS.grass, 1.08], [high, mixColor(TILE_COLORS.grass, HEATH.ochre, HEATH.cover), 1.15]].forEach(([picture, color, light]) =>
      expect([...(picture as Uint8ClampedArray)]).toEqual([...new Uint8ClampedArray([16, 8, 0].map((shift) => (((color as number) >> shift) & 255) * (light as number)).concat(255))]));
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
