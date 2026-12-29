/**
 * Who is on the beaches near homes on a day in summer: at which places, and when. Only the look: it costs and gives nothing, and follows from the
 * city, so nothing of it is saved. Pure.
 */

import { quays } from '../core/harbour';
import { SEA_LEVEL } from '../core/Terrain';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { BEACH_PAINTS, type BeachScene } from './beachShapes';
import { landingsOf, shorePick, straightShores } from './jetties';
import { clamp01 } from './life/quadWriter';

/** `x`, `y`: the tile of the beach; `way`: the step from there to the water; `rise`: steps from the water up to the land. */
export interface BeachPlace extends TileCoord {
  way: TileCoord;
  rise: number;
  kind: BeachScene;
  paint: number;
  /** 0..1: when it comes and goes among all of them. */
  turn: number;
}

/** Tiles from a home to the beach that it goes to. */
const REACH = 5;
const SALT = 73;
/** Parasols most often, because they are what makes a beach of a shore from afar. On a steep one nobody lies in the sun: from behind only a line of them would be seen. */
const KINDS: Record<1 | 2, readonly BeachScene[]> = {
  1: ['parasol', 'castle', 'parasol', 'swimmer', 'parasol', 'sunbather', 'parasol', 'swimmer'],
  2: ['parasol', 'castle', 'parasol', 'swimmer'],
};

const keyOf = ({ x, y }: TileCoord): string => `${x},${y}`;
const aheadOf = ({ x, y, way }: TileCoord & { way: TileCoord }): TileCoord => ({ x: x + way.x, y: y + way.y });

/** Where the ground has room, in tiles of core. Ask again only when it changes. A place where a jetty could ever come is left to it. */
export function beachPlaces(world: World): BeachPlace[] {
  const heightsAt = ({ x, y }: TileCoord) => Object.values(world.getTerrain().getTileCornerHeights(x, y));
  // In a corner two shores have the same water before them.
  const taken = new Set(landingsOf(world).flatMap((landing) => [landing, aheadOf(landing)].map(keyOf)));
  return straightShores(world).flatMap((shore): BeachPlace[] => {
    const { x, y, way } = shore, ahead = aheadOf(shore);
    const pick = shorePick(shore, SALT);
    if (pick === null || taken.has(keyOf(shore)) || taken.has(keyOf(ahead)) || !world.isWater(ahead.x, ahead.y) || Math.max(...heightsAt(ahead)) > SEA_LEVEL) return [];
    // Two corners are in the water, and the drawings lie on a slope between the other two.
    const [low, high] = heightsAt(shore).sort().slice(2);
    if (low !== high || (high !== 1 && high !== 2)) return [];
    taken.add(keyOf(ahead));
    const kinds = KINDS[high];
    return [{ x, y, way, rise: high, kind: kinds[pick % kinds.length], paint: (pick >>> 8) % BEACH_PAINTS, turn: ((pick >>> 12) % 100) / 99 }];
  });
}

/** Those of the places near a lived-in home that nothing is built on or right behind. */
export function beachesOf(world: World, places: readonly BeachPlace[]): BeachPlace[] {
  const map = world.getMap(), structures = world.getStructureMap();
  const isBuilt = (x: number, y: number) => map.getBuildings().getBuildingAt(x, y) !== null || structures.getStructureAt(x, y) !== null;
  const isCrossed = (x: number, y: number) => world.isBridge(x, y) || world.getRails().has(x, y);
  const underQuays = new Set(quays(world).map(keyOf));
  return places.filter((place) => {
    const { x, y, way } = place, ahead = aheadOf(place);
    if (isCrossed(x, y) || isCrossed(ahead.x, ahead.y) || isBuilt(x - way.x, y - way.y) || underQuays.has(keyOf(place))) return false;
    for (let dy = -REACH; dy <= REACH; dy++) for (let dx = -REACH; dx <= REACH; dx++) {
      const building = map.getBuildings().getBuildingAt(x + dx, y + dy);
      if (building?.type === 'residential' && !building.abandoned) return true;
    }
    return false;
  });
}

/** Hours in which the first come and leave, and how many hours later the last do. */
const DAY = { from: 6.6, to: 17.3, spread: 1.2 } as const;
/** The same by the share of the summer, and of the rain. */
const SUMMER = { from: 0.6, spread: 0.3 } as const, RAIN = { from: 0.05, spread: 0.25 } as const;
/** In which each of them appears: a few seconds, because half faded they would be ghosts. */
const FADE = { hours: 0.1, summer: 0.03, rain: 0.05 } as const;

/** 0..1. `summer`: how much of it is there; `rain`: how hard it falls. They come and go one after the other. */
export const beachOpacity = (turn: number, { hour, summer, rain }: { hour: number; summer: number; rain: number }): number => clamp01(Math.min(
  (hour - DAY.from - turn * DAY.spread) / FADE.hours,
  (DAY.to + turn * DAY.spread - hour) / FADE.hours,
  (summer - SUMMER.from - turn * SUMMER.spread) / FADE.summer,
  (RAIN.from + turn * RAIN.spread - rain) / FADE.rain,
));
