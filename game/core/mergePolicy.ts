import type { Building } from './Building';
import type { Frontage } from './buildingFootprint';
import { exactUnion, lotBboxOf } from './buildingFootprint';
import type { DemandVector } from './Demand';
import { GROWTH_DEMAND_THRESHOLD } from './Demand';
import { GROWTH_COOLDOWN_INTERVALS, JOINED_MAX_TILES, stagger, ZONE_MAX_LEVEL } from './growthConstants';
import { canExtendStructure, footprintCells, maxDensityForLot, structureRectFillsLotDepth } from './zoneGrowth';

/** At the last level, as dense as its lot allows, and out of room: joining is the only step left. */
export function isBuiltOut({ level, density, structureRect, footprint, frontage }: Building): boolean {
  if (level < ZONE_MAX_LEVEL) return false;
  const lot = lotBboxOf(footprint);
  return density === maxDensityForLot(lot, frontage) && !canExtendStructure(structureRect, lot, frontage);
}

// Lot consolidation is the LAST redevelopment rung, not a response to a demand spike: a pair
// merges only once BOTH parcels are built out. Growing in place is therefore always preferred over
// assembling land, and demand only has to be positive, because a parcel that has exhausted every
// cheaper way to grow has nothing left to answer demand with. The previous spike gate keyed the
// rung on DENSITY_DEMAND_THRESHOLD instead, which froze built-out parcels in any city whose demand
// sat at the external floor.
//
// No `abandoned` gate here by design: capacity is occupancy-independent (buildingCapacity
// never reads the flag), so the merge caller is what has to keep a derelict building out of
// the pool — and it already does. World.ts's abandonment sweep adds every building abandoned
// at sweep entry to `frozenThisTick`, and the merge loop skips frozen buildings before ever
// calling canMerge. A derelict pair therefore never reaches this function.
//
// Whether the land at the new street corner carries the result is not asked here either: World.tick
// asks it, because it needs the land value.
export function canMerge(
  a: Building,
  b: Building,
  demand: DemandVector,
): boolean {
  if (a.id === b.id) return false;
  if (a.type !== b.type) return false;
  if (!isBuiltOut(a) || !isBuiltOut(b)) return false;
  if (demand[a.type] <= GROWTH_DEMAND_THRESHOLD) return false;
  if (
    a.age < GROWTH_COOLDOWN_INTERVALS + stagger(a.id) ||
    b.age < GROWTH_COOLDOWN_INTERVALS + stagger(b.id)
  ) return false;

  // Both the lots and what is built on them must make a rectangle without a gap: a gap between the
  // two buildings would become floor space that nobody built.
  const aLot = lotBboxOf(a.footprint);
  const bLot = lotBboxOf(b.footprint);
  const built = exactUnion(a.structureRect, b.structureRect);
  if (exactUnion(aLot, bLot) === null || built === null) return false;
  if (built.w > JOINED_MAX_TILES || built.h > JOINED_MAX_TILES) return false;

  // Side by side in a row a yard may stay behind both. Back to back or round a corner it would lie
  // at the street or between them.
  return a.frontage === b.frontage || (
    structureRectFillsLotDepth(a.structureRect, aLot, a.frontage) &&
    structureRectFillsLotDepth(b.structureRect, bLot, b.frontage)
  );
}

/** `frontage`: the street side of the merged lot. Two that face different ways have none in common, so the caller picks it. */
export function mergedBuildingShape(a: Building, b: Building, frontage: Frontage = a.frontage): Omit<Building, 'id'> {
  const mergedLot = exactUnion(lotBboxOf(a.footprint), lotBboxOf(b.footprint))!;

  return {
    type: a.type,
    footprint: footprintCells(mergedLot),
    anchor: { x: mergedLot.x, y: mergedLot.y },
    // canMerge lets only two at ZONE_MAX_LEVEL through, so this picks no side.
    level: Math.max(a.level, b.level),
    // Two of different width come at different tiers (a lot 1 wide stops at tier 1, a wider one at
    // 2). The higher one keeps the people from getting fewer. World.tick refuses a pair whose lot is
    // too narrow for it. A pair of equal tier waits out DENSITY_COOLDOWN_INTERVALS before it gets
    // to the tier that its new lot allows.
    density: Math.max(a.density, b.density) as 0 | 1 | 2,
    age: 0,
    abandoned: false,
    frontage,
    structureRect: exactUnion(a.structureRect, b.structureRect)!,
  };
}
