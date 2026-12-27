/**
 * How much floor the land of a building may carry, as in a real building code: the more land, the higher the floor area
 * ratio (all floors together, in percent of the land) and the more floors. The only place that knows these steps: growth,
 * the panel of a tile, the heights in the drawings and the tests all read them here. Pure.
 */

import type { Building } from './Building';
import type { Frontage, Rect } from './buildingFootprint';
import { lotWidthAlongFrontage } from './zoneGrowth';

export interface LandAllowance {
  readonly density: Building['density'];
  readonly floorAreaRatio: number;
  readonly floors: number;
}

/** The least land for High, in tiles, either way round. */
export const HIGH_NEEDS = { long: 3, short: 2 } as const;

export function landAllowance(lot: Rect, frontage: Frontage): LandAllowance {
  const [short, long] = [Math.min(lot.w, lot.h), Math.max(lot.w, lot.h)];
  if (short >= 3) return { density: 2, floorAreaRatio: 1000, floors: 24 };
  if (short >= HIGH_NEEDS.short && long >= HIGH_NEEDS.long) return { density: 2, floorAreaRatio: 800, floors: 20 };
  return { density: 1, floorAreaRatio: 500, floors: lotWidthAlongFrontage(lot, frontage) >= 2 ? 10 : 8 };
}

export function maxDensityForLot(lot: Rect, frontage: Frontage): Building['density'] {
  return landAllowance(lot, frontage).density;
}

/** High on a lot one tile wide, which cannot grow: a save that holds it is damaged, so no merge may make it either. */
export function isImpossible(density: number, lot: Rect, frontage: Frontage): boolean {
  return density === 2 && lotWidthAlongFrontage(lot, frontage) < 2;
}
