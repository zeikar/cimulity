// Shared pure constants for growth + merge policy; kept free of runtime imports so mergePolicy.ts
// (and other core modules that must not import World, e.g. laborMarket.ts) can import without
// circling through World.ts. Also carries the population-unit basis: POPULATION_PER_LEVEL (the
// display/economy figure) and POPULATION_PER_TILE_LEVEL (what buildingCapacity actually multiplies).

import type { BuildingType } from './Building';

export const GROWTH_COOLDOWN_INTERVALS = 8;

/** Maximum zone growth level a tile may reach. */
export const ZONE_MAX_LEVEL = 5;
/**
 * Land-value thresholds for level-up gating. Index 0 is reserved/unused —
 * level-0 building creation is unconditional. Indices 1–5 gate upgrade from
 * level (i-1) to level i.
 */
export const LEVEL_THRESHOLDS = [0, 0.1, 0.25, 0.45, 0.65, 0.85] as const;

/**
 * What a shop or office needs for level 5. Few of the streets that a late city still builds reach the 0.85 of homes, so
 * most of its shops would stop at level 4 for good, and it would hardly ever get another skyscraper. Homes keep 0.85:
 * more people in the same houses would find no work.
 */
const SHOP_LEVEL_5 = 0.75;

/** Land value a building needs for `level` (1 or more). Industry needs what the others need one level lower. */
export function landValueNeeded(type: BuildingType, level: number): number {
  if (type === 'commercial' && level === 5) return SHOP_LEVEL_5;
  return LEVEL_THRESHOLDS[type === 'industrial' ? level - 1 : level];
}

/**
 * Population contribution per zone level point — the display/economy basis
 * `POPULATION_PER_TILE_LEVEL` derives from. The chain now runs
 * `POPULATION_PER_TILE_LEVEL` → `buildingCapacity` (buildingCapacity.ts) →
 * every labor/traffic consumer (`laborMarket.ts`, `trafficAssignment.ts`,
 * `World.ts`, `Demand.ts`, `dataViewColors.ts`); the retired per-level labor
 * constants no longer exist. Changing it rescales every commute volume in the
 * sim, not just the number shown in the HUD.
 */
export const POPULATION_PER_LEVEL = 10;

/**
 * Population/workforce contribution per structure TILE per level — the unit
 * `buildingCapacity` (buildingCapacity.ts) multiplies by structure-rect area
 * and level. Half of `POPULATION_PER_LEVEL`, so a house that is one tile wide
 * and two deep, as on a long lot, holds `level * POPULATION_PER_LEVEL`. In a
 * block of 4x4 tiles a house stands on one tile and holds half of that.
 */
export const POPULATION_PER_TILE_LEVEL = POPULATION_PER_LEVEL / 2;

/** Longest side of what neighbours build when they join, giants aside. A saved building that is larger stays as it is. */
export const JOINED_MAX_TILES = 3;

/** The largest building, in tiles, either way round: only skyscrapers can join into one. */
export const GIANT = { short: 3, long: 4 } as const;
/** No giant comes up within so many tiles of another, or a district of shops would be one beside the other. */
export const GIANT_RADIUS = 8;

export function isGiantSize({ w, h }: { w: number; h: number }): boolean {
  return Math.min(w, h) >= GIANT.short && Math.max(w, h) >= GIANT.long;
}

export function stagger(id: number): number {
  return ((id ^ (id >>> 16)) * 2654435761 >>> 0) % 7;
}

/** A number from 0 to 2^32 for a tile, as good as random but always the same. The tile counts from `World.getOrigin()`. */
export function placeNumber(x: number, y: number): number {
  return Math.imul((x * 73856093) ^ (y * 19349663), 2654435761) >>> 0;
}

/** Growth passes in which the free land of a home zone fills: each tile has its turn in one of them. */
export const HOME_TURNS = 3;

export function isHomeTurn(x: number, y: number, pass: number): boolean {
  return ((placeNumber(x, y) >>> 20) + pass) % HOME_TURNS === 0;
}
