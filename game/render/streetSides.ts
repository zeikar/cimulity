/** Which of the two walls that one sees of a building look at a street: only those have its doors, awnings and signs. Pure. */

import type { Frontage, Rect } from '../core/buildingFootprint';
import { TileType } from '../core/Tile';
import type { TileCoord } from '../types/coordinates';
import { depthAxisFromFrontage } from '../core/zoneGrowth';
import { turnOf, type CityView } from './cityView';

/** By the side of the picture. A turn shows another of the four, but nothing else of the building changes with it. */
export type Street = 'away' | 'SW' | 'SE' | 'SW+SE';

/** Lies a road beside this side of `rect`? In the picture, like `dx` and `dy`. */
function isAtRoad(world: CityView, { x, y, w, h }: Rect, dx: number, dy: number): boolean {
  const map = world.getMap();
  for (let i = 0; i < (dx === 0 ? w : h); i++) {
    const [tx, ty] = dx === 0 ? [x + i, dy > 0 ? y + h : y - 1] : [dx > 0 ? x + w : x - 1, y + i];
    if (map.getTile(tx, ty)?.type === TileType.ROAD) return true;
  }
  return false;
}

/**
 * Every wall beside a road is a front, so a corner building has two. `frontage`, in core, is one also when its road is gone.
 * Placed buildings have none: without any road theirs is the south side.
 */
export function streetOf(world: CityView, rect: Rect, frontage?: Frontage): Street {
  const isLonely = frontage === undefined && ![[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dx, dy]) => isAtRoad(world, rect, dx, dy));
  const kept = isLonely ? 'S' : frontage;
  const inwards = kept && depthAxisFromFrontage(kept);
  const way = inwards && turnOf(world).way({ x: -inwards.dx, y: -inwards.dy });
  const sw = way?.y === 1 || isAtRoad(world, rect, 0, 1);
  const se = way?.x === 1 || isAtRoad(world, rect, 1, 0);
  return sw && se ? 'SW+SE' : sw ? 'SW' : se ? 'SE' : 'away';
}

/** The four sides of the picture, the one at the lower left first, in the order in which a quarter turn of the map brings them round. */
export const SIDES = ['SW', 'NW', 'NE', 'SE'] as const;
export type PictureSide = (typeof SIDES)[number];
/** The side to which one step in the picture leads. */
export const sideOf = ({ x, y }: TileCoord): PictureSide => (y > 0 ? 'SW' : x < 0 ? 'NW' : y < 0 ? 'NE' : 'SE');

/**
 * Where in the picture the one front of a landmark is. It is a building with four different sides, so unlike a wall at a street its
 * front stays where it is when the map turns: at the first side in core with a road, from the south round by the east, else at the south.
 */
export function frontOf(world: CityView, rect: Rect): PictureSide {
  const ways = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }].map((way) => turnOf(world).way(way));
  const { x, y } = ways.find((way) => isAtRoad(world, rect, way.x, way.y)) ?? ways[0];
  return y === 1 ? 'SW' : y === -1 ? 'NE' : x === 1 ? 'SE' : 'NW';
}
