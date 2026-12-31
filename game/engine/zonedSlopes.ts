/** For tests: zoned land on slopes without a street in reach. The tools do not make it, but old saves have it, and so has a city that took a street away. */

import { TileType, createTile } from '../core/Tile';
import type { World } from '../core/World';
import type { Tool } from '../tools';
import { rectDragPath } from '../tools/BulldozeTool';
import type { TileCoord } from '../types/coordinates';

export type ZoneTool = Tool.ZONE_RESIDENTIAL | Tool.ZONE_COMMERCIAL | Tool.ZONE_INDUSTRIAL;

/** Zones every even slope from `start` to `end` that has nothing on it, and returns those tiles. */
export function zoneSlopes(world: World, zone: ZoneTool, start: TileCoord, end = start): TileCoord[] {
  const map = world.getMap();
  const slopes = rectDragPath(start, end).filter(({ x, y }) => {
    const there = map.getTile(x, y)?.type;
    return (there === TileType.GRASS || there === TileType.DIRT) && !world.isWater(x, y) && world.canBuildRoadAt(x, y) && !world.canBuildAt(x, y, 1, 1);
  });
  for (const { x, y } of slopes) map.setTile(x, y, createTile(x, y, zone as string as TileType));
  world.markLandValueDirty();
  return slopes;
}
