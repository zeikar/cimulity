/**
 * Colours that a season changes. Summer is the look of all other files here. Looks only: no rule asks for the season, and no save
 * knows it. Pure.
 */

import { FOAM, PAVEMENT, QUAY, ROAD, TUFT, WATER } from './groundColors';
import { LAWN, POOL } from './sharedColors';
import { PARKING, TERRACE, WILD_GROUND } from './yardColors';

/** Flat paint on the ground that has a pixel of its own, so that a season changes it without drawing a tile again. */
export const FLATS: readonly number[] = [
  LAWN, TUFT.color, ROAD.asphalt, ROAD.mark, ROAD.kerb, PAVEMENT.base, PAVEMENT.joint, FOAM, QUAY.cap,
  TERRACE.base, TERRACE.joint, WILD_GROUND.lawn, PARKING.base, PARKING.bay, POOL,
];

/** Pools, ponds and fountains that are drawn with a building. */
export const POOLS: readonly number[] = [POOL, WATER.base];
