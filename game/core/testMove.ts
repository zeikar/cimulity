/** For tests: the city as it is after land has opened round it. Not for play: the new land is flat, at the height of the old edge. */

import type { TileCoord } from '../types/coordinates';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';
import { World } from './World';

/** On a map of `width` by `height` tiles, each tile of `world` lies `by` farther on. `origin`: another one than belongs to that. */
export function movedCity(world: World, by: TileCoord, width: number, height: number, origin: TileCoord = by): World {
  const save = JSON.parse(serializeWorld(world));
  const [w, h] = [save.w, save.h];
  const cell = (old: number): number => (Math.floor(old / w) + by.y) * width + (old % w) + by.x;
  const at = ([x, y]: [number, number]) => [x + by.x, y + by.y];
  const [t, l] = [new Array(width * height).fill('grass'), new Array(width * height).fill(0)];
  for (let old = 0; old < w * h; old++) [t[cell(old)], l[cell(old)]] = [save.t[old], save.l[old]];
  for (const one of [...save.b, ...save.s]) {
    one.foot = one.foot.map(at);
    one.anc = at(one.anc);
    if (one.sr) one.sr = [...at(one.sr), ...one.sr.slice(2)];
  }
  for (const layer of ['rl', 'bs', 'se']) save[layer] = save[layer]?.map(cell);
  const inside = (old: number, most: number) => Math.min(most, Math.max(0, old));
  const vertexHeights = Array.from({ length: height + 1 }, (_, y) => Array.from({ length: width + 1 }, (_, x) => save.terrain.vertexHeights[inside(y - by.y, h)][inside(x - by.x, w)]));
  const terrain = { ...save.terrain, width, height, vertexHeights, baseTiles: Array.from({ length: height }, () => new Array(width).fill('grass')) };
  const moved = new World(width, height, { regenerate: false });
  if (!deserializeWorldInto(moved, JSON.stringify({ ...save, w: width, h: height, t, l, o: [origin.x, origin.y], terrain }))) throw new Error('the moved city does not load');
  return moved;
}
