/**
 * Where the camera opens: on the busiest part of a city, or on flat land by the water near the middle of an empty map.
 * Pure: reads the World, no Pixi.
 */

import { TileType } from '../core/Tile';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';

/** The scored window reaches this many tiles to each side of its centre, so it is 17x17. */
const REACH = 8;
/** Flat tiles given up from the middle of an empty map to its edge: land close to the edge has less land around it. */
const EDGE_COST = 64;
/** Water makes a better first view, above all where the player chose a coast or a river. Up to this many tiles of it count, and each as this many flat ones; more would only take land away. */
const SHORE = 16;
const WATER_WORTH = 6;
/** Water this close to the centre counts against the place: the first town goes there. */
const TOWN_REACH = 4;
/** The window is a diamond on the screen, and a phone shows only its tiles up to this difference between x and y. */
const PHONE_REACH = 5;

const isBuilt = (type: TileType): boolean => type !== TileType.GRASS && type !== TileType.DIRT;

/** As before the first street or zone. */
export function isEmptyLand(world: World): boolean {
  const map = world.getMap();
  for (let i = 0; i < map.getWidth() * map.getHeight(); i++) if (isBuilt(map.getTileByIndex(i).type)) return false;
  return true;
}

export function startTile(world: World): TileCoord {
  const map = world.getMap();
  const terrain = world.getTerrain();
  const width = map.getWidth();
  const height = map.getHeight();
  const isWater = (x: number, y: number) => world.isWater(x, y);

  const built: number[] = [];
  const flat: number[] = [];
  const water: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      built.push(isBuilt(map.getTile(x, y)!.type) ? 1 : 0);
      flat.push(terrain.isFlatTile(x, y, isWater) ? 1 : 0);
      water.push(isWater(x, y) ? 1 : 0);
    }
  }
  const hasCity = built.includes(1);
  const counted = hasCity ? built : flat;
  const middle = { x: width >> 1, y: height >> 1 };
  // In a city the distance only breaks ties, so it must stay below one tile over the whole map.
  const distanceCost = hasCity ? 1 / (width + height) : EDGE_COST / Math.max(middle.x, middle.y);

  let best = middle;
  let bestScore = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let shore = 0;
      let inTown = 0;
      let score = -distanceCost * Math.max(Math.abs(x - middle.x), Math.abs(y - middle.y));
      for (let wy = Math.max(0, y - REACH); wy <= Math.min(height - 1, y + REACH); wy++) {
        for (let wx = Math.max(0, x - REACH); wx <= Math.min(width - 1, x + REACH); wx++) {
          score += counted[wy * width + wx];
          if (!water[wy * width + wx]) continue;
          if (Math.max(Math.abs(wx - x), Math.abs(wy - y)) <= TOWN_REACH) inTown++;
          else if (Math.abs(wx - x - (wy - y)) <= PHONE_REACH) shore++;
        }
      }
      if (!hasCity) score += WATER_WORTH * (Math.min(shore, SHORE) - inTown);
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  if (!hasCity) return best;

  // Every window that holds all of a small city scores the same, and the best of them can have it
  // near one side, which is off screen on a phone. So open on the middle of what was built.
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = Math.max(0, best.y - REACH); y <= Math.min(height - 1, best.y + REACH); y++) {
    for (let x = Math.max(0, best.x - REACH); x <= Math.min(width - 1, best.x + REACH); x++) {
      if (!built[y * width + x]) continue;
      count++;
      sumX += x;
      sumY += y;
    }
  }
  return { x: Math.round(sumX / count), y: Math.round(sumY / count) };
}
