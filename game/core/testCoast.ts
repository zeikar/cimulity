/** For tests: flat land with the sea along its lower edge, which is where a harbour can stand. */

import { World } from './World';

/** The land ends with row `shore`, whose tiles lie half in the water. Whatever stands must have been built before on flat ground. */
export function coast(size: number, shore: number, world = new World(size, size, { regenerate: false })): World {
  const terrain = world.getTerrain();
  for (let y = shore + 1; y <= size; y++) for (let x = 0; x <= size; x++) terrain.unsafeSetVertexHeight(x, y, 0);
  return world;
}
