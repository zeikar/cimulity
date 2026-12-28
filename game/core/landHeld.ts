/**
 * How many buildings nothing but their land value keeps from growing, and where one more park would help the most of them.
 * Read-only, and exact: whoever builds the park there sees just as many of them get past their next mark.
 */

import { doorOf } from './Building';
import type { World } from './World';
import { ZONE_KIND_GAIN, parkEffect, parkRadius } from './LandValueMap';
import { growthBlockers, landValueForNextStep } from './growthBlockers';
import { isShort, powerUse } from './powerPlants';
import { isZoneType } from './Tile';
import type { TileCoord } from '../types/coordinates';

export interface LandHeld {
  readonly waiting: number;
  readonly total: number;
  /** Null at a quarter of all and below, where nobody is told, and where no park would help LEAST_HELPED of them. */
  readonly park: { readonly at: TileCoord; readonly helps: number } | null;
}

export const NONE_HELD: LandHeld = { waiting: 0, total: 0, park: null };

/** A park that helps fewer is no way out for a whole city. */
const LEAST_HELPED = 5;
/** To begin with. Where the good places are used up, one for five turns up every few days, and the advice would come and go with each park. */
const HELPED_TO_BEGIN = 10;

/**
 * Whether so many wait that it holds the city back, and a park is a way out. `before`: they did a moment ago; a building more or less must not turn the advice about.
 * In four cities with only the parks that the next tier asks for, 17 to 29% waited on day 800, 53 to 61% on day 1600 and 64 to 68% on day 2400.
 */
export function landHolds({ waiting, total, park }: LandHeld, before: boolean): boolean {
  if (park === null) return false;
  return before ? waiting > total / 4 : waiting >= 30 && waiting >= total / 3 && park.helps >= HELPED_TO_BEGIN;
}

/** `canBuild` tells whether the player can put a park on a tile today; it is asked only about the few best. */
export function landHeld(world: World, canBuild: (at: TileCoord) => boolean): LandHeld {
  const map = world.getMap(), land = world.getLandValue();
  const w = map.getWidth(), h = map.getHeight();
  const radius = parkRadius(world.getStructureMap().iterStructures());
  const short = isShort(powerUse(world));
  const buildings = map.getBuildings().getAllBuildings();
  const waiting = buildings.flatMap((building) => {
    const { x, y } = doorOf(building), needs = landValueForNextStep(building.type, building.level);
    // The cheap question first.
    if (land.getValue(x, y) >= needs || growthBlockers(world, building, short).some((blocker) => blocker !== 'land-value')) return [];
    // Only the strongest of parks, water and stations counts, so a new park takes the place of what is there.
    const without = land.getValue(x, y) - land.getAmenityGain(x, y);
    const isEnough = (distance: number, loss = 0) => Math.fround(without + parkEffect(distance, radius) - loss) >= needs;
    let reach = radius;
    while (reach > 0 && !isEnough(reach)) reach--;
    return [{ x, y, reach, isEnough }];
  });
  const total = buildings.length;
  if (waiting.length <= total / 4) return { waiting: waiting.length, total, park: null };

  const helped = new Uint16Array(w * h);
  for (const { x, y, reach } of waiting) {
    if (reach === 0) continue;
    for (let ty = Math.max(0, y - reach); ty <= Math.min(h - 1, y + reach); ty++) {
      for (let tx = Math.max(0, x - reach); tx <= Math.min(w - 1, x + reach); tx++) helped[ty * w + tx]++;
    }
  }
  /** On zoned land a park can take the last tile of its kind from beside a door. */
  const helps = (at: TileCoord): number => {
    const { type } = map.getTile(at.x, at.y)!;
    if (!isZoneType(type)) return helped[at.y * w + at.x];
    const isLast = (door: TileCoord) => {
      for (let y = door.y - 1; y <= door.y + 1; y++) {
        for (let x = door.x - 1; x <= door.x + 1; x++) if ((x !== at.x || y !== at.y) && map.getTile(x, y)?.type === type) return false;
      }
      return true;
    };
    return waiting.filter((door) => {
      const distance = Math.max(Math.abs(door.x - at.x), Math.abs(door.y - at.y));
      return distance <= door.reach && (distance > 1 || !isLast(door) || door.isEnough(distance, ZONE_KIND_GAIN));
    }).length;
  };
  const isZoned = (i: number) => Number(isZoneType(map.getTile(i % w, Math.floor(i / w))!.type));
  // Of two equal places the one that costs no garden.
  const places = [...helped.keys()].filter((i) => helped[i] >= LEAST_HELPED).sort((a, b) => helped[b] - helped[a] || isZoned(a) - isZoned(b) || a - b);
  let park: LandHeld['park'] = null;
  for (const i of places) {
    if (park !== null && helped[i] <= park.helps) break;
    const at = { x: i % w, y: Math.floor(i / w) }, count = helps(at);
    if (count >= LEAST_HELPED && count > (park?.helps ?? 0) && canBuild(at)) park = { at, helps: count };
  }
  return { waiting: waiting.length, total, park };
}
