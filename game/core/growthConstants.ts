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

/** Land value a building needs for `level` (1 or more). Industry needs what the others need one level lower. */
export function landValueNeeded(type: BuildingType, level: number): number {
  return LEVEL_THRESHOLDS[type === 'industrial' ? level - 1 : level];
}

// Minimum depth-cap for a structure: even a 1-wide lot may grow its structure
// up to this many cells deep. Wider lots (after merge) raise the cap to match
// their width axis, so structures stay roughly square — see canExtendStructure.
export const MIN_STRUCTURE_DEPTH_CAP = 2;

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
 * and level. Half of `POPULATION_PER_LEVEL` because the modal unmerged
 * building's `structureRect` is exactly 2 tiles (`greedyDepthLot` only walks
 * the depth axis, so every unmerged lot is 1 wide; the depth cap floors at
 * `MIN_STRUCTURE_DEPTH_CAP = 2`): `2 tiles * level * 5 == level * 10`, so the
 * modal SETTLED building's capacity is numerically unchanged from the old
 * `level * POPULATION_PER_LEVEL` formula.
 */
export const POPULATION_PER_TILE_LEVEL = POPULATION_PER_LEVEL / 2;

export function stagger(id: number): number {
  return ((id ^ (id >>> 16)) * 2654435761 >>> 0) % 7;
}
