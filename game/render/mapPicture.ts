/**
 * A whole map as RGBA, one pixel per tile, for the home screen. Pure: no Pixi, no DOM.
 */

import { TILE_COLORS, WATER_COLOR } from './visuals/palette';
import { ROCK } from './visuals/style/groundColors';
import { ROCK_MIN_HEIGHT } from './visuals/polygon/shoreLine';
import { SEA_LEVEL, projectTileHeightsToVertexHeights } from '../core/Terrain';
import { generateTerrain } from '../core/terrainGenerator';
import { TileType } from '../core/Tile';
import type { MapKind } from '../core/mapKinds';
import type { World } from '../core/World';

/** Matches the 64x64 map worldStore builds. */
export const MAP_PICTURE_SIZE = 64;
const ROCK_COLOR = ROCK.base;

function draw(
  heightAt: (vx: number, vy: number) => number,
  typeAt: (x: number, y: number) => TileType,
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(MAP_PICTURE_SIZE * MAP_PICTURE_SIZE * 4);
  let i = 0;
  for (let y = 0; y < MAP_PICTURE_SIZE; y++) {
    for (let x = 0; x < MAP_PICTURE_SIZE; x++) {
      const type = typeAt(x, y);
      const corners = [heightAt(x, y), heightAt(x + 1, y), heightAt(x, y + 1), heightAt(x + 1, y + 1)];
      let color = TILE_COLORS[type];
      let light = 1;
      if (type === TileType.GRASS) {
        // Same rule as World.isWater: one submerged corner makes the tile water.
        if (Math.min(...corners) <= SEA_LEVEL) {
          color = WATER_COLOR;
        } else {
          const height = (corners[0] + corners[1] + corners[2] + corners[3]) / 4;
          if (height >= ROCK_MIN_HEIGHT) color = ROCK_COLOR;
          // Higher ground is lighter, and west-facing slopes lighter than east-facing ones.
          light = 0.8 + height * 0.07 + (corners[1] + corners[3] - corners[0] - corners[2]) * 0.06;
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
  return draw((vx, vy) => terrain.getVertexHeight(vx, vy), (x, y) => map.getTile(x, y)!.type);
}

/** The untouched map a seed makes, without building a World. */
export function seedPicture(seed: number, kind: MapKind): Uint8ClampedArray<ArrayBuffer> {
  const heights = projectTileHeightsToVertexHeights(generateTerrain(MAP_PICTURE_SIZE, MAP_PICTURE_SIZE, seed, kind).elevations);
  return draw((vx, vy) => heights[vy][vx], () => TileType.GRASS);
}
