/**
 * A whole map as RGBA, one pixel per tile, for the home screen. Pure: no Pixi, no DOM.
 */

import { TILE_COLORS, WATER_COLOR } from './visuals/palette';
import { mixColor } from './visuals/style/daylight';
import { HEATH } from './visuals/style/groundColors';
import { HEATH_MIN_HEIGHT } from './visuals/polygon/shoreLine';
import { SEA_LEVEL, projectTileHeightsToVertexHeights } from '../core/Terrain';
import { generateTerrain } from '../core/terrainGenerator';
import { TileType } from '../core/Tile';
import type { MapKind } from '../core/mapKinds';
import { MAP_SIZES, type MapSize } from '../core/mapSizes';
import type { World } from '../core/World';

const HEATH_COLOR = mixColor(TILE_COLORS.grass, HEATH.ochre, HEATH.cover);

function draw(
  width: number,
  height: number,
  heightAt: (vx: number, vy: number) => number,
  typeAt: (x: number, y: number) => TileType,
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(width * height * 4);
  let i = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const type = typeAt(x, y);
      const corners = [heightAt(x, y), heightAt(x + 1, y), heightAt(x, y + 1), heightAt(x + 1, y + 1)];
      let color = TILE_COLORS[type];
      let light = 1;
      if (type === TileType.GRASS) {
        // Same rule as World.isWater: one submerged corner makes the tile water.
        if (Math.min(...corners) <= SEA_LEVEL) {
          color = WATER_COLOR;
        } else {
          const land = (corners[0] + corners[1] + corners[2] + corners[3]) / 4;
          if (land >= HEATH_MIN_HEIGHT) color = HEATH_COLOR;
          // Higher ground is lighter, and west-facing slopes lighter than east-facing ones.
          light = 0.8 + land * 0.07 + (corners[1] + corners[3] - corners[0] - corners[2]) * 0.06;
        }
      }
      rgba[i++] = ((color >> 16) & 255) * light;
      rgba[i++] = ((color >> 8) & 255) * light;
      rgba[i++] = (color & 255) * light;
      rgba[i++] = 255;
    }
  }
  return rgba;
}

export function cityPicture(world: World): Uint8ClampedArray<ArrayBuffer> {
  const map = world.getMap();
  const terrain = world.getTerrain();
  return draw(map.getWidth(), map.getHeight(), (vx, vy) => terrain.getVertexHeight(vx, vy), (x, y) => map.getTile(x, y)!.type);
}

/** Empty land with these corners, by row: what lies beside a city. */
export function landPicture(heights: readonly (readonly number[])[]): Uint8ClampedArray<ArrayBuffer> {
  return draw(heights[0].length - 1, heights.length - 1, (vx, vy) => heights[vy][vx], () => TileType.GRASS);
}

/** The untouched map a seed makes, without building a World. */
export function seedPicture(seed: number, kind: MapKind, size: MapSize): Uint8ClampedArray<ArrayBuffer> {
  const side = MAP_SIZES[size];
  return landPicture(projectTileHeightsToVertexHeights(generateTerrain(side, side, seed, kind).elevations));
}
