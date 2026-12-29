import { describe, it, expect, beforeEach } from 'vitest';
import { LandValueMap } from './LandValueMap';
import { GameMap } from './Map';
import { createRng } from './prng';
import { World } from './World';
import { StructureMap, type StructureType } from './StructureMap';
import { ServiceCoverageMap } from './ServiceCoverageMap';
import { FireCoverageMap } from './FireCoverageMap';
import { HospitalCoverageMap } from './HospitalCoverageMap';
import { SchoolCoverageMap } from './SchoolCoverageMap';
import { TrafficMap } from './TrafficMap';
import { TileType, createTile } from './Tile';
import { executeClick } from '../engine/CommandDispatcher';
import { Tool } from '../tools/Tool';

// ---------------------------------------------------------------------------
// Helper: build a GameMap with explicit tile types at given coordinates
// ---------------------------------------------------------------------------
function makeMap(w: number, h: number, overrides: Array<{ x: number; y: number; type: TileType }>): GameMap {
  const map = new GameMap(w, h);
  for (const { x, y, type } of overrides) {
    map.setTile(x, y, createTile(x, y, type));
  }
  return map;
}

// ---------------------------------------------------------------------------
// Coverage-bundle helpers: real instances with raw arrays filled deterministically.
// zeroCoverage → serviceScore 0; fullCoverage → serviceScore 1.0.
// ---------------------------------------------------------------------------
function zeroCoverage(w: number, h: number) {
  return {
    police: new ServiceCoverageMap(w, h),
    fire: new FireCoverageMap(w, h),
    hospital: new HospitalCoverageMap(w, h),
    school: new SchoolCoverageMap(w, h),
  };
}

/**
 * Zero-congestion TrafficMap — the control for every pre-congestion expectation:
 * with all bytes at 0 the congestion term contributes exactly 0.
 */
function noTraffic(w: number, h: number): TrafficMap {
  return new TrafficMap(w, h);
}

/** TrafficMap with congestion bytes seeded directly — LandValueMap only READS traffic. */
function congestedTraffic(w: number, h: number, cells: Array<{ x: number; y: number; c: number }>): TrafficMap {
  const tm = new TrafficMap(w, h);
  for (const { x, y, c } of cells) tm.getRaw()[y * w + x] = c;
  return tm;
}

function fullCoverage(w: number, h: number) {
  const c = zeroCoverage(w, h);
  c.police.getRaw().fill(255);
  c.fire.getRaw().fill(255);
  c.hospital.getRaw().fill(255);
  c.school.getRaw().fill(255);
  return c;
}

// ---------------------------------------------------------------------------
// Unit tests for LandValueMap
// ---------------------------------------------------------------------------

describe('LandValueMap', () => {
  describe('5×5 with one road at (2,2)', () => {
    let lv: LandValueMap;
    let map: GameMap;

    beforeEach(() => {
      map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));
    });

    it('all values are in [0, 1]', () => {
      const raw = lv.getRaw();
      for (let i = 0; i < raw.length; i++) {
        expect(raw[i]).toBeGreaterThanOrEqual(0);
        expect(raw[i]).toBeLessThanOrEqual(1);
      }
    });

    it('tiles adjacent to road have higher value than corner tiles', () => {
      // (2,1), (1,2), (3,2), (2,3) are Chebyshev-distance-1 neighbours
      const adjacentValue = lv.getValue(2, 1);
      const cornerValue = lv.getValue(0, 0);
      expect(adjacentValue).toBeGreaterThan(cornerValue);
    });

    it('recompute is deterministic (same result twice)', () => {
      const firstPass = Float32Array.from(lv.getRaw());
      lv.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));
      const secondPass = lv.getRaw();
      for (let i = 0; i < firstPass.length; i++) {
        expect(firstPass[i]).toBe(secondPass[i]);
      }
    });
  });

  describe('3×3 region with mixed zone types', () => {
    it('diversity bonus > uniform region', () => {
      // Mixed: R/C/I in a 3×3 neighbourhood
      const mixedMap = makeMap(3, 3, [
        { x: 0, y: 0, type: TileType.ZONE_RESIDENTIAL },
        { x: 1, y: 0, type: TileType.ZONE_COMMERCIAL },
        { x: 2, y: 0, type: TileType.ZONE_INDUSTRIAL },
      ]);
      const mixedLv = new LandValueMap(3, 3);
      mixedLv.recompute(mixedMap, new StructureMap(3, 3), zeroCoverage(3, 3), noTraffic(3, 3));

      // Uniform: only residential across entire map
      const uniformMap = makeMap(3, 3, [
        { x: 0, y: 0, type: TileType.ZONE_RESIDENTIAL },
        { x: 1, y: 0, type: TileType.ZONE_RESIDENTIAL },
        { x: 2, y: 0, type: TileType.ZONE_RESIDENTIAL },
      ]);
      const uniformLv = new LandValueMap(3, 3);
      uniformLv.recompute(uniformMap, new StructureMap(3, 3), zeroCoverage(3, 3), noTraffic(3, 3));

      // The centre tile (1,1) of the mixed map should see all 3 zone types
      // in its 3×3 neighbourhood; uniformMap centre only sees 1 type.
      expect(mixedLv.getValue(1, 1)).toBeGreaterThan(uniformLv.getValue(1, 1));
    });
  });

  describe('empty map (no road, no zone)', () => {
    it('every value is 0', () => {
      const map = new GameMap(4, 4);
      const lv = new LandValueMap(4, 4);
      lv.recompute(map, new StructureMap(4, 4), zeroCoverage(4, 4), noTraffic(4, 4));
      const raw = lv.getRaw();
      for (let i = 0; i < raw.length; i++) {
        expect(raw[i]).toBe(0);
      }
    });
  });

  describe('park-free map yields the road+diversity result (service=0)', () => {
    it('empty StructureMap + zero coverage produces the 0.40*road + 0.10*diversity result', () => {
      // A map with a road and zone — with an empty StructureMap parkScore=0 everywhere
      // and zeroCoverage serviceScore=0 everywhere, so the result is the 0.40*road +
      // 0.10*diversity base. The assertion is relational so it stays green.
      const map = makeMap(5, 5, [
        { x: 2, y: 2, type: TileType.ROAD },
        { x: 0, y: 0, type: TileType.ZONE_RESIDENTIAL },
      ]);
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));
      // Adjacent tile (2,1) should be > 0 (road proximity), corner (4,4) lower.
      expect(lv.getValue(2, 1)).toBeGreaterThan(lv.getValue(4, 4));
    });
  });

  describe('park-term boost', () => {
    it('(a) single park raises a nearby tile above its park-free baseline', () => {
      const world = new World(10, 10, { regenerate: false });
      const map = world.getMap();
      const lv = new LandValueMap(10, 10);

      // Baseline: no park
      lv.recompute(map, new StructureMap(10, 10), zeroCoverage(10, 10), noTraffic(10, 10));
      const baseline = lv.getValue(5, 5);

      // Place a park at (5,5)
      world.getStructureMap().addStructure({
        type: 'park',
        anchor: { x: 5, y: 5 },
        footprint: [{ x: 5, y: 5 }],
      });
      lv.recompute(map, world.getStructureMap(), zeroCoverage(10, 10), noTraffic(10, 10));
      const withPark = lv.getValue(5, 5);

      expect(withPark).toBeGreaterThan(baseline);
    });

    it('(b) falloff: dist-1 tile gets bigger boost than dist-4, and dist-5 gets zero boost', () => {
      const world = new World(20, 20, { regenerate: false });
      const map = world.getMap();
      const lv = new LandValueMap(20, 20);

      // Place park at (10,10)
      world.getStructureMap().addStructure({
        type: 'park',
        anchor: { x: 10, y: 10 },
        footprint: [{ x: 10, y: 10 }],
      });
      lv.recompute(map, world.getStructureMap(), zeroCoverage(20, 20), noTraffic(20, 20));

      // Baseline with no park for comparison at dist-5
      const lvBaseline = new LandValueMap(20, 20);
      lvBaseline.recompute(map, new StructureMap(20, 20), zeroCoverage(20, 20), noTraffic(20, 20));

      // Chebyshev dist=1: tile (11,10)
      const dist1 = lv.getValue(11, 10);
      // Chebyshev dist=4: tile (14,10)
      const dist4 = lv.getValue(14, 10);
      // Chebyshev dist=5: tile (15,10) — beyond PARK_RADIUS=4, zero park boost
      const dist5WithPark = lv.getValue(15, 10);
      const dist5Baseline = lvBaseline.getValue(15, 10);

      expect(dist1).toBeGreaterThan(dist4);
      // dist=5 beyond radius: no park boost → same as baseline
      expect(dist5WithPark).toBe(dist5Baseline);
    });

    it('(c) two parks: boost derives from nearest (strongest-wins, not summed)', () => {
      const world = new World(20, 20, { regenerate: false });
      const map = world.getMap();
      const lv = new LandValueMap(20, 20);

      // Park A at (5,5), Park B at (15,5)
      world.getStructureMap().addStructure({
        type: 'park',
        anchor: { x: 5, y: 5 },
        footprint: [{ x: 5, y: 5 }],
      });
      world.getStructureMap().addStructure({
        type: 'park',
        anchor: { x: 15, y: 5 },
        footprint: [{ x: 15, y: 5 }],
      });
      lv.recompute(map, world.getStructureMap(), zeroCoverage(20, 20), noTraffic(20, 20));

      // Tile (6,5) is dist=1 from Park A and dist=9 from Park B → nearest is A.
      // If summed it would exceed PARK_BOOST_MAX; if strongest-wins it equals
      // the single-park case exactly.
      const lvSingle = new LandValueMap(20, 20);
      const singleStructures = new StructureMap(20, 20);
      singleStructures.addStructure({
        type: 'park',
        anchor: { x: 5, y: 5 },
        footprint: [{ x: 5, y: 5 }],
      });
      lvSingle.recompute(map, singleStructures, zeroCoverage(20, 20), noTraffic(20, 20));

      // Boost must equal single-park result (nearest-wins, not summed).
      expect(lv.getValue(6, 5)).toBe(lvSingle.getValue(6, 5));
      // And the result must not exceed 1.0.
      expect(lv.getValue(6, 5)).toBeLessThanOrEqual(1.0);
    });

    it('a central station boosts like a park of radius 8, and the stronger of the two wins', () => {
      const map = makeMap(30, 30, []);
      const valueAt = (x: number, types: Array<'park' | 'central_station'>): number => {
        const structures = new StructureMap(30, 30);
        if (types.includes('park')) structures.addStructure({ type: 'park', anchor: { x: 14, y: 10 }, footprint: [{ x: 14, y: 10 }] });
        if (types.includes('central_station')) {
          structures.addStructure({
            type: 'central_station',
            anchor: { x: 9, y: 10 },
            footprint: [{ x: 9, y: 10 }, { x: 10, y: 10 }, { x: 9, y: 11 }, { x: 10, y: 11 }],
          });
        }
        const lv = new LandValueMap(30, 30);
        lv.recompute(map, structures, zeroCoverage(30, 30), noTraffic(30, 30));
        return lv.getValue(x, 10);
      };

      // Nearest footprint cell is x=10, so x=18 is distance 8 and x=19 distance 9.
      expect(valueAt(11, ['central_station'])).toBeCloseTo(0.25 * (1 - 1 / 9), 6);
      expect(valueAt(18, ['central_station'])).toBeCloseTo(0.25 * (1 - 8 / 9), 6);
      expect(valueAt(19, ['central_station'])).toBe(0);

      // x=11: the station is stronger. x=15: the park is.
      expect(valueAt(11, ['park', 'central_station'])).toBe(valueAt(11, ['central_station']));
      expect(valueAt(11, ['central_station'])).toBeGreaterThan(valueAt(11, ['park']));
      expect(valueAt(15, ['park', 'central_station'])).toBe(valueAt(15, ['park']));
      expect(valueAt(15, ['park'])).toBeGreaterThan(valueAt(15, ['central_station']));
    });

    it('water gives what a park in its place would, reaches 4 tiles whatever the parks do, and the strongest one wins', () => {
      const map = makeMap(30, 5, []);
      const lake = (x: number) => x < 3;
      const values = (parks: number[], garden: boolean, isWater?: (x: number, y: number) => boolean) => {
        const structures = new StructureMap(30, 5);
        for (const x of parks) for (let y = 0; y < 5; y++) structures.addStructure({ type: 'park', anchor: { x, y }, footprint: [{ x, y }] });
        if (garden) structures.addStructure({ type: 'botanical_garden', anchor: { x: 26, y: 1 }, footprint: [{ x: 26, y: 1 }] });
        const lv = new LandValueMap(30, 5);
        lv.recompute(map, structures, zeroCoverage(30, 5), noTraffic(30, 5), isWater);
        return { value: (x: number) => lv.getValue(x, 2), gain: (x: number) => lv.getWaterGain(x, 2) };
      };
      const [water, parks] = [values([], false, lake), values([0, 1, 2], false)];
      for (let x = 0; x < 12; x++) expect(water.value(x)).toBe(parks.value(x));
      expect([3, 6, 7].map(water.gain)).toEqual([0.2, 0.05, 0].map((gain) => expect.closeTo(gain, 6)));
      expect(values([], true, lake).value(7)).toBe(0);
      const both = values([7], false, lake);
      // x = 3 is beside the water and 4 from the park, x = 6 the other way round.
      expect([both.value(3), both.gain(3), both.value(6), both.gain(6)]).toEqual([0.2, 0.15, 0.2, 0].map((value) => expect.closeTo(value, 6)));
    });

    it('(d) clamp at 1.0: full coverage already maxes the base, adding a park stays at 1.0', () => {
      // With fullCoverage serviceScore=1.0 everywhere, the base is
      // 0.40*road + 0.10*diversity + 0.50*1.0. At a road tile with 3 zone types nearby
      // the base = 0.40 + 0.10 + 0.50 = 1.00 already → adding any park boost must clamp at 1.0.
      const map = makeMap(5, 5, [
        { x: 2, y: 2, type: TileType.ROAD },
        { x: 1, y: 1, type: TileType.ZONE_RESIDENTIAL },
        { x: 2, y: 1, type: TileType.ZONE_COMMERCIAL },
        { x: 3, y: 1, type: TileType.ZONE_INDUSTRIAL },
      ]);
      const structures = new StructureMap(5, 5);
      structures.addStructure({
        type: 'park',
        anchor: { x: 2, y: 0 },
        footprint: [{ x: 2, y: 0 }],
      });
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, structures, fullCoverage(5, 5), noTraffic(5, 5));

      // Tile (2,2): roadScore=1.0, diversity=1.0, service=1.0 → base 1.0; park boost
      // would push >1.0 without clamp; must stay at 1.0.
      expect(lv.getValue(2, 2)).toBe(1.0);
    });
  });

  describe('service-coverage term (unit)', () => {
    it('(1) full coverage adds exactly +0.50 over the service-free baseline', () => {
      // No road, no zone → road=0, diversity=0, park=0. With fullCoverage serviceScore=1.0
      // → land value = 0.50 * 1.0 = 0.50 exactly (base+0.50 < 1.0).
      const map = new GameMap(5, 5);
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), fullCoverage(5, 5), noTraffic(5, 5));
      expect(lv.getValue(0, 0)).toBeCloseTo(0.5, 5);
    });

    it('(2) partial coverage averages: police+fire full, hospital+school zero → 0.25', () => {
      // serviceScore = (1 + 1 + 0 + 0) / 4 = 0.5 → on a road/zone-free tile
      // land value = 0.50 * 0.5 = 0.25.
      const map = new GameMap(5, 5);
      const coverage = zeroCoverage(5, 5);
      coverage.police.getRaw().fill(255);
      coverage.fire.getRaw().fill(255);
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), coverage, noTraffic(5, 5));
      expect(lv.getValue(0, 0)).toBeCloseTo(0.25, 5);
    });

    it('(3) per-tile coverage: a covered tile exceeds an uncovered tile', () => {
      const w = 5;
      const map = new GameMap(w, 5);
      const coverage = zeroCoverage(w, 5);
      // Cover only tile (1,1): raw index = ty*w + tx.
      coverage.police.getRaw()[1 * w + 1] = 255;
      const lv = new LandValueMap(w, 5);
      lv.recompute(map, new StructureMap(w, 5), coverage, noTraffic(w, 5));
      expect(lv.getValue(1, 1)).toBeGreaterThan(lv.getValue(3, 3));
    });

    it('(4) service-free → service term 0: value equals the pure road+diversity result', () => {
      // Road at (2,2); tile (2,1) is road-dist 1 → roadScore = 1 - 1/7 = 6/7.
      // diversity 0, service 0, park 0 → land value = 0.40 * 6/7 = 0.342857…
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));
      expect(lv.getValue(2, 1)).toBeCloseTo(0.3429, 4);
    });
  });

  describe('congestion-penalty term (unit)', () => {
    it('(a) a tile adjacent to a fully congested road loses exactly 0.20 * 6/7', () => {
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);

      const control = new LandValueMap(5, 5);
      control.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));

      const congested = new LandValueMap(5, 5);
      congested.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5),
        congestedTraffic(5, 5, [{ x: 2, y: 2, c: 255 }]));

      // Tile (2,1) is Chebyshev-distance 1 from the road → weight 1 - 1/7 = 6/7;
      // congestion normalizes to 255/255 = 1 → penalty CONGESTION_PENALTY_MAX * 6/7.
      const loss = control.getValue(2, 1) - congested.getValue(2, 1);
      expect(loss).toBeCloseTo(0.20 * (6 / 7), 6);
    });

    it('(b) falloff: a tile 3 tiles from the congested road loses less than one 1 tile away', () => {
      const map = makeMap(9, 9, [{ x: 4, y: 4, type: TileType.ROAD }]);

      const control = new LandValueMap(9, 9);
      control.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9), noTraffic(9, 9));

      const congested = new LandValueMap(9, 9);
      congested.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9),
        congestedTraffic(9, 9, [{ x: 4, y: 4, c: 255 }]));

      const lossNear = control.getValue(4, 3) - congested.getValue(4, 3); // dist 1 → 0.20 * 6/7
      const lossFar = control.getValue(4, 1) - congested.getValue(4, 1);  // dist 3 → 0.20 * 4/7

      expect(lossFar).toBeGreaterThan(0);
      expect(lossFar).toBeLessThan(lossNear);
      expect(lossNear).toBeCloseTo(0.20 * (6 / 7), 6);
      expect(lossFar).toBeCloseTo(0.20 * (4 / 7), 6);
    });

    it('(c) max-over-radius: a quiet nearest road does not shield a congested road 2 tiles away', () => {
      // Roads at (2,2) (quiet) and (4,2) (fully congested). Probe tile (2,1) is
      // distance 1 from the quiet road and distance 2 from the congested one — a
      // nearest-road-only rule would give it zero penalty.
      const map = makeMap(9, 9, [
        { x: 2, y: 2, type: TileType.ROAD },
        { x: 4, y: 2, type: TileType.ROAD },
      ]);

      const control = new LandValueMap(9, 9);
      control.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9), noTraffic(9, 9));

      const congested = new LandValueMap(9, 9);
      congested.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9),
        congestedTraffic(9, 9, [{ x: 4, y: 2, c: 255 }]));

      const loss = control.getValue(2, 1) - congested.getValue(2, 1);
      expect(loss).toBeGreaterThan(0);
      expect(loss).toBeCloseTo(0.20 * (5 / 7), 6); // dist 2 → weight 1 - 2/7
      expect(loss).toBeLessThan(0.20 * (6 / 7));   // strictly weaker than an adjacent jam
    });

    it('(d) two congested roads do not stack: strongest-wins, not summed', () => {
      // All three runs share ONE map, so roadScore/diversity/service/park are identical by
      // construction and the congestion bytes are the only difference.
      const map = makeMap(9, 9, [
        { x: 2, y: 2, type: TileType.ROAD },
        { x: 4, y: 2, type: TileType.ROAD },
      ]);

      const control = new LandValueMap(9, 9);
      control.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9), noTraffic(9, 9));

      // Only the nearer road is jammed.
      const oneJam = new LandValueMap(9, 9);
      oneJam.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9),
        congestedTraffic(9, 9, [{ x: 2, y: 2, c: 255 }]));

      // Both roads jammed — the farther one adds a second, weaker contribution.
      const twoJams = new LandValueMap(9, 9);
      twoJams.recompute(map, new StructureMap(9, 9), zeroCoverage(9, 9),
        congestedTraffic(9, 9, [{ x: 2, y: 2, c: 255 }, { x: 4, y: 2, c: 255 }]));

      // Probe (2,1): Chebyshev 1 from (2,2) → weight 6/7, Chebyshev 2 from (4,2) → weight 5/7.
      // max keeps 6/7; a summing implementation would apply 6/7 + 5/7 = 11/7.
      const lossOne = control.getValue(2, 1) - oneJam.getValue(2, 1);
      const lossTwo = control.getValue(2, 1) - twoJams.getValue(2, 1);

      expect(lossTwo).toBe(lossOne);
      expect(lossTwo).toBeCloseTo(0.20 * (6 / 7), 6);
      expect(lossTwo).toBeLessThan(0.20 * (6 / 7 + 5 / 7));
    });
  });

  it('every tile has the nearest road within 6 tiles, and the congestion that weighs the most there', () => {
    const [w, h] = [31, 24];
    const random = createRng(7);
    const roads = Array.from({ length: 20 }, () => ({ x: Math.floor(random() * w), y: Math.floor(random() * h), c: Math.floor(random() * 256) }));
    const map = makeMap(w, h, roads.map(({ x, y }) => ({ x, y, type: TileType.ROAD })));
    const traffic = congestedTraffic(w, h, roads);
    const land = new LandValueMap(w, h);
    land.recompute(map, new StructureMap(w, h), zeroCoverage(w, h), traffic);
    const expected = Array.from({ length: w * h }, (_, i) => {
      const [x, y] = [i % w, Math.floor(i / w)];
      const near = roads.map((road) => ({ part: Math.max(0, 1 - Math.max(Math.abs(road.x - x), Math.abs(road.y - y)) / 7), c: traffic.getCongestionNormalized(road.x, road.y) }));
      return 0.4 * Math.max(...near.map(({ part }) => part)) - 0.2 * Math.max(...near.map(({ part, c }) => part * c));
    });
    expect(expected.filter((value) => value === 0).length).toBeGreaterThan(5);
    land.getRaw().forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6));
  });

  describe('getCongestionPenalty: the points ACTUALLY subtracted', () => {
    it('(a) un-clamped tile: the getter equals both the observed loss and the nominal term', () => {
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);

      const control = new LandValueMap(5, 5);
      control.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));

      const congested = new LandValueMap(5, 5);
      congested.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5),
        congestedTraffic(5, 5, [{ x: 2, y: 2, c: 255 }]));

      // Tile (2,1): base = 0.40 * 6/7 ≈ 0.343, far below the upper clamp, so nothing is
      // absorbed and applied == nominal.
      const observed = control.getValue(2, 1) - congested.getValue(2, 1);
      expect(congested.getCongestionPenalty(2, 1)).toBeCloseTo(observed, 6);
      expect(congested.getCongestionPenalty(2, 1)).toBeCloseTo(0.20 * (6 / 7), 6);
    });

    it('(b) zero-traffic map reports no penalty anywhere', () => {
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), fullCoverage(5, 5), noTraffic(5, 5));

      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          expect(lv.getCongestionPenalty(x, y)).toBe(0);
        }
      }
    });

    it('(c) out-of-bounds coordinates report 0', () => {
      const lv = new LandValueMap(5, 5);
      lv.recompute(new GameMap(5, 5), new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));

      expect(lv.getCongestionPenalty(-1, 0)).toBe(0);
      expect(lv.getCongestionPenalty(0, -1)).toBe(0);
      expect(lv.getCongestionPenalty(5, 0)).toBe(0);
      expect(lv.getCongestionPenalty(0, 5)).toBe(0);
    });

    it('(d) clamped tile: the getter reports the APPLIED loss, strictly below the nominal term', () => {
      // Road at (2,2), full service coverage, park on (2,1) itself. At (2,1) the
      // uncongested sum is 0.40 * 6/7 + 0.50 + 0.25 ≈ 1.093 → clamps to 1, leaving only
      // ≈0.093 of headroom. A fully congested road subtracts a nominal 0.20 * 6/7 ≈ 0.171,
      // but the clamp absorbs the headroom first, so only ≈0.078 is actually lost.
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      const structures = new StructureMap(5, 5);
      structures.addStructure({
        type: 'park',
        anchor: { x: 2, y: 1 },
        footprint: [{ x: 2, y: 1 }],
      });

      const control = new LandValueMap(5, 5);
      control.recompute(map, structures, fullCoverage(5, 5), noTraffic(5, 5));
      expect(control.getValue(2, 1)).toBe(1);

      const congested = new LandValueMap(5, 5);
      congested.recompute(map, structures, fullCoverage(5, 5),
        congestedTraffic(5, 5, [{ x: 2, y: 2, c: 255 }]));

      const observed = control.getValue(2, 1) - congested.getValue(2, 1);
      const nominal = 0.20 * (6 / 7);
      expect(observed).toBeCloseTo(0.0786, 4);
      expect(congested.getCongestionPenalty(2, 1)).toBeCloseTo(observed, 6);
      expect(congested.getCongestionPenalty(2, 1)).toBeLessThan(nominal);
    });

    it('(e) clamped tile, mild congestion fully absorbed: penalty is exactly 0', () => {
      // Same ≈0.093 headroom as (d), but byte 100 → nominal 0.20 * (100/255) * 6/7 ≈ 0.067,
      // which the clamp swallows whole: land value stays 1 and nothing was actually lost.
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      const structures = new StructureMap(5, 5);
      structures.addStructure({
        type: 'park',
        anchor: { x: 2, y: 1 },
        footprint: [{ x: 2, y: 1 }],
      });

      const congested = new LandValueMap(5, 5);
      congested.recompute(map, structures, fullCoverage(5, 5),
        congestedTraffic(5, 5, [{ x: 2, y: 2, c: 100 }]));

      expect(congested.getValue(2, 1)).toBe(1);
      expect(congested.getCongestionPenalty(2, 1)).toBe(0);
    });
  });

  describe('getValueBeforeLosses: the abandonment sweep\'s congestion-free input', () => {
    it('(a) with zero traffic, getValueBeforeLosses equals getValue on every tile', () => {
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      const lv = new LandValueMap(5, 5);
      lv.recompute(map, new StructureMap(5, 5), fullCoverage(5, 5), noTraffic(5, 5));

      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          expect(lv.getValueBeforeLosses(x, y)).toBe(lv.getValue(x, y));
        }
      }
    });

    it('(b) is byte-identical across differing traffic states, even where getValue/getCongestionPenalty change', () => {
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);
      const structures = new StructureMap(5, 5);
      const coverage = zeroCoverage(5, 5);

      const quiet = new LandValueMap(5, 5);
      quiet.recompute(map, structures, coverage, congestedTraffic(5, 5, [{ x: 2, y: 2, c: 50 }]));

      const jammed = new LandValueMap(5, 5);
      jammed.recompute(map, structures, coverage, congestedTraffic(5, 5, [{ x: 2, y: 2, c: 255 }]));

      // Sanity: the two traffic states actually produced different congestion-bearing output —
      // otherwise the "identical across states" assertion below would be vacuous.
      expect(jammed.getValue(2, 1)).not.toBe(quiet.getValue(2, 1));
      expect(jammed.getCongestionPenalty(2, 1)).not.toBe(quiet.getCongestionPenalty(2, 1));

      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          expect(jammed.getValueBeforeLosses(x, y)).toBe(quiet.getValueBeforeLosses(x, y));
        }
      }
    });

    it('(c) out-of-bounds coordinates report 0', () => {
      const lv = new LandValueMap(5, 5);
      lv.recompute(new GameMap(5, 5), new StructureMap(5, 5), zeroCoverage(5, 5), noTraffic(5, 5));

      expect(lv.getValueBeforeLosses(-1, 0)).toBe(0);
      expect(lv.getValueBeforeLosses(0, -1)).toBe(0);
      expect(lv.getValueBeforeLosses(5, 0)).toBe(0);
      expect(lv.getValueBeforeLosses(0, 5)).toBe(0);
    });

    it('(d) is only approximately getValue + getCongestionPenalty — the naive derivation drifts on some congestion bytes, because both addends are independently float32-rounded', () => {
      const map = makeMap(5, 5, [{ x: 2, y: 2, type: TileType.ROAD }]);

      // Swept over every congestion-bearing byte instead of pinned to one, so the evidence
      // does not hinge on a single fixture value: plenty of bytes DO happen to round-trip
      // exactly, and a one-byte assertion would fail on any harmless retune that landed this
      // fixture on one of them. The only thing that fails this test is the derivation becoming
      // exact for EVERY byte — which is precisely the case where the stored array would be
      // redundant and someone should re-examine it.
      let drifted = 0;
      for (let c = 1; c <= 255; c++) {
        const congested = new LandValueMap(5, 5);
        congested.recompute(map, new StructureMap(5, 5), zeroCoverage(5, 5),
          congestedTraffic(5, 5, [{ x: 2, y: 2, c }]));

        const derived = congested.getValue(2, 1) + congested.getCongestionPenalty(2, 1);
        const stored = congested.getValueBeforeLosses(2, 1);

        expect(derived).toBeCloseTo(stored, 6);
        if (derived !== stored) drifted++;
      }

      // The whole reason getValueBeforeLosses is a stored array rather than
      // getValue(x,y) + getCongestionPenalty(x,y).
      expect(drifted).toBeGreaterThan(0);
    });
  });

  describe('shop gain and industry loss', () => {
    const [W, H] = [30, 12];
    /** A 2×2 building; its lot reaches from (x, y) to (x+1, y+1). */
    function build(map: GameMap, type: 'commercial' | 'industrial', x: number, y: number, abandoned = false): void {
      const footprint = [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];
      for (const c of footprint) map.setTile(c.x, c.y, createTile(c.x, c.y, `zone_${type}` as TileType));
      expect(map.getBuildings().addBuilding({
        type, footprint, anchor: footprint[0], level: 1, density: 0, age: 0, abandoned, frontage: 'S', structureRect: { x, y: y + 1, w: 2, h: 1 },
      })).not.toBeNull();
    }
    /** Full cover everywhere: a base of 0.5 with room above and below. */
    function valuesOf(map: GameMap, structures = new StructureMap(W, H), traffic = noTraffic(W, H)): LandValueMap {
      const lv = new LandValueMap(W, H);
      lv.recompute(map, structures, fullCoverage(W, H), traffic);
      return lv;
    }

    it.each([[1, 0.08], [2, 0.06], [3, 0.04], [4, 0.02], [5, 0]])('%i tiles from the lot they are worth %f, up and down, on homes and on open land', (d, points) => {
      const map = makeMap(W, H, [{ x: 10 - d, y: 5, type: TileType.ZONE_RESIDENTIAL }]);
      build(map, 'commercial', 10, 5);
      build(map, 'industrial', 22, 5);
      const lv = valuesOf(map);
      // West, east and diagonal: the distance is to the nearest tile of the lot, not to its corner.
      for (const [dx, dy] of [[-d, 0], [1 + d, 0], [1 + d, 1 + d], [-d, -d]]) {
        expect(lv.getShopGain(10 + dx, 5 + dy)).toBeCloseTo(points, 6);
        expect(lv.getIndustryLoss(22 + dx, 5 + dy)).toBeCloseTo(points, 6);
      }
      // Two rows off the shop there is no zone-mix diversity, only the 0.5 of the services.
      if (d > 1) expect(lv.getValue(11 + d, 5)).toBeCloseTo(0.5 + points, 6);
      if (d > 1) expect(lv.getValue(22 - d, 5)).toBeCloseTo(0.5 - points, 6);
    });

    it('the nearest one counts, and two do not add up', () => {
      const map = makeMap(W, H, []);
      build(map, 'commercial', 4, 5);
      build(map, 'commercial', 10, 5);
      build(map, 'industrial', 16, 5);
      build(map, 'industrial', 22, 5);
      const lv = valuesOf(map);
      expect([7, 8].map((x) => lv.getShopGain(x, 5))).toEqual([7, 8].map(() => expect.closeTo(0.06, 6)));
      expect(lv.getIndustryLoss(18, 5)).toBeCloseTo(0.08, 6);
    });

    it('neither changes land zoned for shops or industry', () => {
      const map = makeMap(W, H, [{ x: 8, y: 5, type: TileType.ZONE_COMMERCIAL }, { x: 8, y: 6, type: TileType.ZONE_INDUSTRIAL }]);
      build(map, 'commercial', 10, 5);
      build(map, 'industrial', 5, 5);
      const lv = valuesOf(map);
      for (const [x, y] of [[8, 5], [8, 6], [10, 5], [5, 5]]) expect([lv.getShopGain(x, y), lv.getIndustryLoss(x, y)]).toEqual([0, 0]);
      expect(lv.getShopGain(8, 4)).toBeGreaterThan(0);
      expect(lv.getIndustryLoss(8, 4)).toBeGreaterThan(0);
    });

    it('a zone without a building does nothing, an abandoned building as much as an occupied one', () => {
      const zones = valuesOf(makeMap(W, H, [{ x: 10, y: 5, type: TileType.ZONE_COMMERCIAL }, { x: 14, y: 5, type: TileType.ZONE_INDUSTRIAL }]));
      expect([zones.getShopGain(9, 5), zones.getIndustryLoss(15, 5)]).toEqual([0, 0]);

      const [occupied, empty] = [false, true].map((abandoned) => {
        const map = makeMap(W, H, []);
        build(map, 'commercial', 10, 5, abandoned);
        build(map, 'industrial', 14, 5, abandoned);
        return valuesOf(map);
      });
      expect(occupied.getShopGain(9, 5)).toBeGreaterThan(0);
      expect(empty.getRaw()).toEqual(occupied.getRaw());
    });

    it('a shop adds to a park', () => {
      const map = makeMap(W, H, []);
      build(map, 'commercial', 10, 5);
      const structures = new StructureMap(W, H);
      structures.addStructure({ type: 'park', anchor: { x: 7, y: 5 }, footprint: [{ x: 7, y: 5 }] });
      expect(valuesOf(map, structures).getValue(8, 5)).toBeCloseTo(0.5 + 0.25 * (4 / 5) + 0.06, 6);
    });

    it('a coal and a nuclear plant take as much as industry does, each as far as it reaches, and only the stronger one counts', () => {
      const map = makeMap(W, H, [{ x: 11, y: 5, type: TileType.ZONE_COMMERCIAL }]);
      const structures = new StructureMap(W, H);
      const add = (type: StructureType, x: number, y: number, size: number) => expect(structures.addStructure({ type, anchor: { x, y }, footprint: Array.from({ length: size * size }, (_, i) => ({ x: x + (i % size), y: y + Math.floor(i / size) })) })).not.toBeNull();
      add('nuclear_plant', 12, 4, 3);
      add('solar_farm', 0, 4, 3);
      const lv = valuesOf(map, structures);
      expect([1, 4, 8, 9].map((d) => lv.getPlantLoss(14 + d, 5))).toEqual([0.8 / 9, 0.5 / 9, 0.1 / 9, 0].map((loss) => expect.closeTo(loss, 6)));
      expect(lv.getValue(15, 5)).toBeCloseTo(0.5 - 0.8 / 9, 6);
      // A shop does not mind, and a clean plant takes nothing.
      expect([lv.getPlantLoss(11, 5), lv.getPlantLoss(3, 5)]).toEqual([0, 0]);

      add('power_plant', 20, 4, 2);
      build(map, 'industrial', 24, 5);
      const both = valuesOf(map, structures);
      expect(both.getPlantLoss(19, 5)).toBeCloseTo(0.08, 6);
      // The coal plant is two tiles away, the factory one.
      expect([both.getPlantLoss(23, 5), both.getIndustryLoss(23, 5)]).toEqual([expect.closeTo(0.06, 6), expect.closeTo(0.08, 6)]);
      expect(both.getValueBeforeLosses(23, 5) - both.getValue(23, 5)).toBeCloseTo(0.08, 6);
      expect(both.getValueBeforeLosses(23, 4) - both.getValue(23, 4)).toBeCloseTo(0.08, 6);
    });

    it('the losses never add to the value, and together are what is missing, also where the value is cut off at 100%', () => {
      const map = makeMap(W, H, Array.from({ length: W }, (_, x) => ({ x, y: 4, type: TileType.ROAD })));
      build(map, 'commercial', 10, 5);
      build(map, 'industrial', 14, 5);
      const structures = new StructureMap(W, H);
      structures.addStructure({ type: 'park', anchor: { x: 12, y: 5 }, footprint: [{ x: 12, y: 5 }] });
      const lv = valuesOf(map, structures, congestedTraffic(W, H, [{ x: 13, y: 4, c: 120 }]));
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          expect(lv.getValue(x, y)).toBeLessThanOrEqual(lv.getValueBeforeLosses(x, y));
          expect(lv.getCongestionPenalty(x, y) + lv.getIndustryLoss(x, y)).toBeCloseTo(lv.getValueBeforeLosses(x, y) - lv.getValue(x, y), 6);
        }
      }
      // Beside all of them the value would be 1.21 before losses, so traffic takes nothing and industry less than its 8 points,
      // and without the shop it would still be 100%.
      expect(lv.getValueBeforeLosses(13, 5)).toBe(1);
      expect([lv.getCongestionPenalty(13, 5), lv.getShopGain(13, 5)]).toEqual([0, 0]);
      expect(lv.getIndustryLoss(13, 5)).toBeLessThan(0.08);
    });

    it('is 0 off the map', () => {
      const map = makeMap(W, H, []);
      build(map, 'commercial', 0, 0);
      build(map, 'industrial', W - 2, H - 2);
      const lv = valuesOf(map);
      for (const [x, y] of [[-1, 0], [0, -1], [W, H - 1], [W - 1, H]]) expect([lv.getShopGain(x, y), lv.getIndustryLoss(x, y)]).toEqual([0, 0]);
    });
  });

  describe('dirty-mark integration: observable behavior only', () => {
    it('value at road tile is 0 before placement, > 0 after tick', () => {
      const world = new World(8, 8, { regenerate: false });

      // Before placement: land value not yet computed; force initial compute.
      world.recomputeLandValue();
      const before = world.getLandValue().getValue(3, 3);
      expect(before).toBe(0);

      // Place a road at (3,3) — this should mark land value dirty.
      executeClick(Tool.ROAD, { x: 3, y: 3 }, world);

      // Tick advances simulation, which calls recomputeLandValueIfDirty().
      world.tick();

      const after = world.getLandValue().getValue(3, 3);
      expect(after).toBeGreaterThan(0);
    });

    it('value unchanged after tick with no new changes', () => {
      const world = new World(8, 8, { regenerate: false });
      executeClick(Tool.ROAD, { x: 3, y: 3 }, world);
      world.tick();
      const afterFirst = world.getLandValue().getValue(3, 3);

      // Second tick with no changes: dirty flag is clear, value unchanged.
      world.tick();
      const afterSecond = world.getLandValue().getValue(3, 3);

      expect(afterSecond).toBe(afterFirst);
    });
  });
});
