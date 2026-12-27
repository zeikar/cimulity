import { describe, it, expect } from 'vitest';
import { canMerge, isBuiltOut, mergedBuildingShape } from './mergePolicy';
import type { Building } from './Building';
import type { Frontage, Rect } from './buildingFootprint';
import { isStructureRectInLot, lotBboxOf } from './buildingFootprint';
import { buildingCapacity, DENSITY_CAPACITY_UNITS } from './buildingCapacity';
import { MIGRATION_PRESSURE, WORKPLACE_PRESSURE } from './Demand';
import { ZONE_MAX_LEVEL } from './growthConstants';
import { maxDensityForLot } from './landAllowance';
import { canExtendStructure, footprintCells } from './zoneGrowth';

let nextId = 0;

/**
 * Defaults describe a BUILT-OUT parcel — max level, at the lot's own density cap, and a structure
 * filling the lot (so it can never extend) — because that is canMerge's precondition. Each test then
 * mutates only the property its gate checks. The density default is the LITERAL cap of a lot below 3 by 2;
 * larger fixtures pass their own literal (2). Deriving it from maxDensityForLot would make every
 * acceptance here structurally incapable of failing the very gate that calls that function.
 */
function makeBuilding(lot: Rect, opts: Partial<Omit<Building, 'id' | 'footprint' | 'anchor'>> = {}): Building {
  return {
    id: nextId++,
    type: 'residential',
    footprint: footprintCells(lot),
    anchor: { x: lot.x, y: lot.y },
    level: ZONE_MAX_LEVEL,
    density: 1,
    age: 100,
    abandoned: false,
    frontage: 'S',
    structureRect: { ...lot },
    ...opts,
  };
}

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

const HIGH_DEMAND = { residential: 0.7, commercial: 0.7, industrial: 0.7 };
const ZERO_DEMAND = { residential: 0, commercial: 0, industrial: 0 };
// What a balanced city reads from external pressure alone — the lowest non-zero demand the
// model produces.
const FLOOR_DEMAND = {
  residential: MIGRATION_PRESSURE,
  commercial: WORKPLACE_PRESSURE,
  industrial: WORKPLACE_PRESSURE,
};

describe('isBuiltOut', () => {
  // A house 2 deep on a lot 1 wide and 4 deep is as large as it gets.
  const house = (opts: Parameters<typeof makeBuilding>[1] = {}) => makeBuilding(rect(0, 0, 1, 4), { structureRect: rect(0, 2, 1, 2), ...opts });

  it('is true at the last level, the density cap and the depth cap', () => {
    expect(isBuiltOut(house())).toBe(true);
  });

  it('is true above the density cap, as High on small land in an older city is', () => {
    expect(isBuiltOut(makeBuilding(rect(0, 0, 2, 1), { density: 2 }))).toBe(true);
  });

  it.each([
    ['below the last level', { level: ZONE_MAX_LEVEL - 1 }],
    ['below the density cap', { density: 0 as const }],
    ['with room to grow', { structureRect: rect(0, 3, 1, 1) }],
  ])('is false %s', (_, opts) => {
    expect(isBuiltOut(house(opts))).toBe(false);
  });
});

describe('canMerge', () => {
  /** Two neighbours in a row on a street to the south, both 1 wide and 3 deep and built over. */
  const row = (optsA: Parameters<typeof makeBuilding>[1] = {}, optsB = optsA) =>
    [makeBuilding(rect(0, 0, 1, 3), optsA), makeBuilding(rect(1, 0, 1, 3), optsB)] as const;

  it('accepts two neighbours in a row, in either order', () => {
    const [a, b] = row();
    expect(canMerge(a, b, HIGH_DEMAND)).toBe(true);
    expect(canMerge(b, a, HIGH_DEMAND)).toBe(true);
  });

  it('accepts a built-out pair on the external demand floor alone', () => {
    // The design point of the built-out gate: parcels that have exhausted level-up, density
    // and structure growth consolidate on migration/workplace pressure alone, without waiting
    // for a demand spike that a balanced city never shows.
    expect(canMerge(...row(), FLOOR_DEMAND)).toBe(true);
  });

  it('refuses a building with itself, two types, no demand, and a side that is not built out or waited too short', () => {
    const [a] = row();
    expect(canMerge(a, a, HIGH_DEMAND)).toBe(false);
    expect(canMerge(...row({}, { type: 'commercial' }), HIGH_DEMAND)).toBe(false);
    expect(canMerge(...row(), ZERO_DEMAND)).toBe(false);
    for (const short of [{ level: ZONE_MAX_LEVEL - 1 }, { density: 0 as const }, { age: 0 }]) {
      expect(canMerge(...row(short, {}), HIGH_DEMAND), JSON.stringify(short)).toBe(false);
      expect(canMerge(...row({}, short), HIGH_DEMAND), JSON.stringify(short)).toBe(false);
    }
  });

  it('refuses lots that do not make a rectangle without a gap', () => {
    const a = makeBuilding(rect(0, 0, 1, 3));
    for (const lot of [rect(2, 0, 1, 3), rect(1, 1, 1, 3), rect(1, 0, 1, 2), rect(1, 3, 1, 3)]) {
      expect(canMerge(a, makeBuilding(lot), HIGH_DEMAND), JSON.stringify(lot)).toBe(false);
    }
  });

  it('refuses buildings in a row that are not equally deep', () => {
    // Both are as deep as their own width lets them, on lots of equal depth.
    const narrow = makeBuilding(rect(0, 0, 1, 3), { structureRect: rect(0, 1, 1, 2) });
    const twin = makeBuilding(rect(1, 0, 1, 3), { structureRect: rect(1, 1, 1, 2) });
    const wide = makeBuilding(rect(1, 0, 2, 3), { structureRect: rect(1, 1, 2, 2), density: 2 });
    const wideFull = makeBuilding(rect(1, 0, 2, 3), { density: 2 });
    expect(canMerge(narrow, twin, HIGH_DEMAND)).toBe(true);
    expect(canMerge(narrow, wide, HIGH_DEMAND)).toBe(true);
    expect(isBuiltOut(wideFull)).toBe(true);
    expect(canMerge(narrow, wideFull, HIGH_DEMAND)).toBe(false);
  });

  it('refuses more than 3 built tiles in either direction', () => {
    expect(canMerge(makeBuilding(rect(0, 0, 1, 2)), makeBuilding(rect(1, 0, 2, 2)), HIGH_DEMAND)).toBe(true);
    expect(canMerge(makeBuilding(rect(0, 0, 2, 2)), makeBuilding(rect(2, 0, 2, 2)), HIGH_DEMAND)).toBe(false);
    expect(canMerge(makeBuilding(rect(0, 0, 2, 2), { frontage: 'W' }), makeBuilding(rect(0, 2, 2, 2), { frontage: 'W' }), HIGH_DEMAND)).toBe(false);
    expect(canMerge(makeBuilding(rect(0, 0, 1, 4)), makeBuilding(rect(1, 0, 1, 4)), HIGH_DEMAND)).toBe(false);
    // The lot may be deeper than that: only what is built counts.
    expect(canMerge(
      makeBuilding(rect(0, 0, 1, 4), { structureRect: rect(0, 2, 1, 2) }),
      makeBuilding(rect(1, 0, 1, 4), { structureRect: rect(1, 2, 1, 2) }),
      HIGH_DEMAND,
    )).toBe(true);
  });

  it('accepts two back to back and two round a corner, when both fill their lots', () => {
    const north = makeBuilding(rect(0, 0, 1, 1), { frontage: 'N' });
    expect(canMerge(north, makeBuilding(rect(0, 1, 1, 1), { frontage: 'S' }), HIGH_DEMAND)).toBe(true);
    expect(canMerge(north, makeBuilding(rect(0, 1, 1, 2), { frontage: 'S' }), HIGH_DEMAND)).toBe(true);
    expect(canMerge(north, makeBuilding(rect(1, 0, 1, 1), { frontage: 'E' }), HIGH_DEMAND)).toBe(true);
  });

  it('refuses two back to back or round a corner when a yard would lie at the street or between them', () => {
    const north = makeBuilding(rect(0, 0, 3, 1), { frontage: 'N' });
    // The yard of the other is between them: the two lots make a rectangle, the buildings do not.
    const farYard = makeBuilding(rect(0, 1, 1, 4), { frontage: 'S', structureRect: rect(0, 3, 1, 2) });
    expect(isBuiltOut(farYard)).toBe(true);
    expect(canMerge(makeBuilding(rect(0, 0, 1, 1), { frontage: 'N' }), farYard, HIGH_DEMAND)).toBe(false);
    // Here the buildings touch as well, but the yards of both would lie at the side street.
    const east = makeBuilding(rect(0, 0, 3, 1), { frontage: 'E', structureRect: rect(1, 0, 2, 1) });
    const south = makeBuilding(rect(0, 1, 3, 1), { frontage: 'S' });
    expect(canMerge(north, south, HIGH_DEMAND)).toBe(true);
    expect(isBuiltOut(east)).toBe(true);
    expect(canMerge(east, south, HIGH_DEMAND)).toBe(false);
  });

  it('refuses two with equal yards that face different streets', () => {
    // Buildings and lots both make rectangles here, so only the different street sides refuse.
    const a = makeBuilding(rect(0, 0, 1, 3), { frontage: 'S', structureRect: rect(0, 1, 1, 2) });
    const b = makeBuilding(rect(1, 0, 2, 3), { frontage: 'E', structureRect: rect(1, 1, 2, 2) });
    const asRow = makeBuilding(rect(1, 0, 2, 3), { frontage: 'S', structureRect: rect(1, 1, 2, 2), density: 2 });
    expect(canMerge(a, asRow, HIGH_DEMAND)).toBe(true);
    expect(canMerge(a, { ...b, density: 2 }, HIGH_DEMAND)).toBe(false);
  });
});

describe('mergedBuildingShape', () => {
  it('joins lots and buildings and starts its age anew', () => {
    const a = makeBuilding(rect(0, 0, 1, 4), { structureRect: rect(0, 2, 1, 2) });
    const b = makeBuilding(rect(1, 0, 1, 4), { structureRect: rect(1, 2, 1, 2) });
    expect(mergedBuildingShape(a, b)).toEqual({
      type: 'residential', footprint: footprintCells(rect(0, 0, 2, 4)), anchor: { x: 0, y: 0 }, level: ZONE_MAX_LEVEL, density: 1,
      age: 0, abandoned: false, frontage: 'S', structureRect: rect(0, 2, 2, 2),
    });
  });

  it('takes the street side it is given', () => {
    const north = makeBuilding(rect(0, 0, 1, 1), { frontage: 'N' });
    const south = makeBuilding(rect(0, 1, 1, 2), { frontage: 'S' });
    const merged = mergedBuildingShape(south, north, 'E');
    expect(merged.frontage).toBe('E');
    expect(merged.structureRect).toEqual(rect(0, 0, 1, 3));
    expect(merged.anchor).toEqual({ x: 0, y: 0 });
  });
});

describe('people after joining a row', () => {
  /** A building at its largest on its lot: `width` along the street, `depth` deep, on any of the four sides. */
  function parcel(frontage: Frontage, offset: number, width: 1 | 2 | 3, depth: number): Building {
    const alongX = frontage === 'N' || frontage === 'S';
    const lot = alongX ? rect(offset, 0, width, depth) : rect(0, offset, depth, width);
    const built = Math.min(depth, Math.max(width, Math.min(2, depth - 1)));
    const structureRect = {
      N: rect(lot.x, lot.y, lot.w, built),
      S: rect(lot.x, lot.y + lot.h - built, lot.w, built),
      W: rect(lot.x, lot.y, built, lot.h),
      E: rect(lot.x + lot.w - built, lot.y, built, lot.h),
    }[frontage];
    return makeBuilding(lot, { frontage, structureRect, density: maxDensityForLot(lot, frontage) });
  }

  it.each(['N', 'S', 'W', 'E'] as const)('never get fewer on the %s side', (frontage) => {
    for (const depth of [1, 2, 3, 4]) {
      for (const width of [1, 2] as const) {
        const label = `1 + ${width} on lots ${depth} deep`;
        const [a, b] = [parcel(frontage, 0, 1, depth), parcel(frontage, 1, width, depth)];
        for (const one of [a, b]) {
          expect(isStructureRectInLot(one.structureRect, lotBboxOf(one.footprint), frontage), label).toBe(true);
          expect(canExtendStructure(one.structureRect, lotBboxOf(one.footprint), frontage), label).toBe(false);
        }
        // Acceptance first: a refused pair must fail loudly rather than pass the arithmetic vacuously.
        // On lots 2 deep a house keeps a yard and a building 2 wide does not, so these two never join.
        if (depth === 2 && width === 2) {
          expect(canMerge(a, b, HIGH_DEMAND), label).toBe(false);
          continue;
        }
        expect(canMerge(a, b, HIGH_DEMAND), label).toBe(true);
        const merged: Building = { ...mergedBuildingShape(a, b), id: nextId++ };
        // The narrow one moves up to the tier of the wider one; two of equal tier only add up.
        const gain = a.structureRect.w * a.structureRect.h * ZONE_MAX_LEVEL * (DENSITY_CAPACITY_UNITS[b.density] - DENSITY_CAPACITY_UNITS[a.density]);
        expect(buildingCapacity(merged), label).toBe(buildingCapacity(a) + buildingCapacity(b) + gain);
        expect(isStructureRectInLot(merged.structureRect, lotBboxOf(merged.footprint), frontage), label).toBe(true);
        expect(merged.density, label).toBeLessThanOrEqual(maxDensityForLot(lotBboxOf(merged.footprint), frontage));
      }
    }
  });
});
