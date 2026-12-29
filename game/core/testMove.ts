/** For tests: the city as it is after land has opened round it. Not for play: the new land is flat, at the height of the old edge. */

import type { TileCoord } from '../types/coordinates';
import { onWiderMap } from './openLand';
import type { World } from './World';

/** On a map of `width` by `height` tiles, each tile of `world` lies `by` farther on. */
export function movedCity(world: World, by: TileCoord, width: number, height: number): World {
  const terrain = world.getTerrain();
  const inside = (old: number, most: number) => Math.min(most, Math.max(0, old));
  return onWiderMap(world, by, Array.from({ length: height + 1 }, (_, y) => Array.from({ length: width + 1 }, (__, x) =>
    terrain.getVertexHeight(inside(x - by.x, terrain.getWidth()), inside(y - by.y, terrain.getHeight())))));
}
