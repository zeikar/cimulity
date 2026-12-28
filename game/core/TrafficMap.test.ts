import { describe, it, expect } from 'vitest';
import { TrafficMap } from './TrafficMap';
import { TRAFFIC_CAPACITY } from './trafficAssignment';
import { GameMap } from './Map';
import { StructureMap } from './StructureMap';
import { TileType, createTile } from './Tile';
import type { CommuteFlow } from './laborMarket';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMap(
  w: number,
  h: number,
  roads: Array<{ x: number; y: number }>,
): GameMap {
  const map = new GameMap(w, h);
  for (const { x, y } of roads) {
    map.setTile(x, y, createTile(x, y, TileType.ROAD));
  }
  return map;
}

const idxOf = (w: number, x: number, y: number) => y * w + x;

/** A straight road row at `y` spanning `[x0, x1]` inclusive. */
function roadRow(y: number, x0: number, x1: number): Array<{ x: number; y: number }> {
  const cells: Array<{ x: number; y: number }> = [];
  for (let x = x0; x <= x1; x++) cells.push({ x, y });
  return cells;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('TrafficMap', () => {
  describe('construct → all-zero', () => {
    it('fresh instance has all congestion values at 0', () => {
      const tm = new TrafficMap(8, 8);
      const raw = tm.getRaw();
      expect(raw.length).toBe(64);
      expect(raw.every((v) => v === 0)).toBe(true);
    });

    it('getCongestion returns 0 for every cell before recompute', () => {
      const tm = new TrafficMap(5, 5);
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          expect(tm.getCongestion(x, y)).toBe(0);
        }
      }
    });
  });

  describe('recompute — explicit flows', () => {
    // Road row y=1 from x=1..5. Flow origin (1,1) → dest (5,1), count=1.
    // Expected normalized on any path tile = Math.round(255 * 1 / TRAFFIC_CAPACITY) / 255.
    it('road tile on the path has non-zero normalized congestion after recompute', () => {
      const w = 10;
      const map = makeMap(w, 8, roadRow(1, 1, 5));
      const sm = new StructureMap(w, 8);
      const flows: CommuteFlow[] = [
        { originNode: idxOf(w, 1, 1), destNode: idxOf(w, 5, 1), count: 1 },
      ];

      const tm = new TrafficMap(w, 8);
      tm.recompute(map, sm, flows);

      const expectedRaw = Math.round((255 * 1) / TRAFFIC_CAPACITY);
      const expectedNorm = expectedRaw / 255;
      expect(tm.getCongestion(3, 1)).toBe(expectedRaw);
      expect(tm.getCongestionNormalized(3, 1)).toBeCloseTo(expectedNorm, 10);
    });

    it('non-road tile stays at 0 after recompute', () => {
      const w = 10;
      const map = makeMap(w, 8, roadRow(1, 1, 5));
      const sm = new StructureMap(w, 8);
      const flows: CommuteFlow[] = [
        { originNode: idxOf(w, 1, 1), destNode: idxOf(w, 5, 1), count: 1 },
      ];

      const tm = new TrafficMap(w, 8);
      tm.recompute(map, sm, flows);

      // (0,0) is not a road tile and not on the path.
      expect(tm.getCongestion(0, 0)).toBe(0);
      expect(tm.getCongestionNormalized(0, 0)).toBe(0);
    });
  });

  describe('recompute — central stations', () => {
    /** Congestion along a full-width road at y 5, loaded end to end, with a station's top left corner at each x. */
    function relieved(...stations: number[]): (x: number) => number {
      const w = 40;
      const map = makeMap(w, 8, roadRow(5, 0, w - 1));
      const sm = new StructureMap(w, 8);
      for (const x of stations) {
        expect(sm.addStructure({ type: 'central_station', anchor: { x, y: 3 }, footprint: [{ x, y: 3 }, { x: x + 1, y: 3 }, { x, y: 4 }, { x: x + 1, y: 4 }] })).not.toBeNull();
      }
      const tm = new TrafficMap(w, 8);
      tm.recompute(map, sm, [{ originNode: idxOf(w, 0, 5), destNode: idxOf(w, w - 1, 5), count: 201 }]);
      return (x) => tm.getCongestion(x, 5);
    }

    it('halve the congestion up to 8 tiles away, rounded, and leave it alone at 9', () => {
      const full = relieved()(20);
      expect(full % 2).toBe(1); // so that the rounding shows
      const at = relieved(20);
      for (const x of [12, 20, 29]) expect(at(x), `x ${x}`).toBe(Math.round(full / 2));
      for (const x of [11, 30]) expect(at(x), `x ${x}`).toBe(full);
    });

    it('do so before anyone rides, so that a bus near a station stands in half the traffic', () => {
      const w = 40;
      const map = makeMap(w, 8, roadRow(5, 0, w - 1));
      const sm = new StructureMap(w, 8);
      sm.addStructure({ type: 'central_station', anchor: { x: 20, y: 3 }, footprint: [{ x: 20, y: 3 }, { x: 21, y: 3 }, { x: 20, y: 4 }, { x: 21, y: 4 }] });
      const flow = { originNode: idxOf(w, 0, 5), destNode: idxOf(w, w - 1, 5), count: TRAFFIC_CAPACITY };
      const tm = new TrafficMap(w, 8);
      let seen: number[] = [];
      tm.recompute(map, sm, [flow], (unrelieved) => {
        seen = [unrelieved[idxOf(w, 20, 5)], unrelieved[idxOf(w, 5, 5)]];
        return [{ ...flow, count: TRAFFIC_CAPACITY / 2 }];
      });
      expect(seen).toEqual([128, 255]);
      expect([tm.getCongestion(20, 5), tm.getCongestion(5, 5)]).toEqual([64, 128]);
      const unrelieved = (x: number) => tm.getUnrelieved()[idxOf(w, x, 5)];
      expect([unrelieved(20), unrelieved(5)]).toEqual(seen);
      tm.recompute(map, sm, []);
      expect([unrelieved(20), unrelieved(5)]).toEqual([0, 0]);
      tm.recompute(map, sm, [flow]);
      tm.clear();
      expect(tm.getUnrelieved().every((c) => c === 0)).toBe(true);
    });

    it('do not add up between two stations', () => {
      const between = relieved(12, 20);
      expect(between(17)).toBe(Math.round(relieved()(17) / 2));
    });

    it('do not reach around the map from one edge to the other', () => {
      const full = relieved();
      expect(full(36)).toBeGreaterThan(1);
      expect(relieved(0)(36)).toBe(full(36));
      expect(relieved(38)(3)).toBe(full(3));
    });
  });

  describe('clear()', () => {
    it('zeroes all values; getCongestion returns 0 everywhere after clear', () => {
      const w = 10;
      const map = makeMap(w, 8, roadRow(1, 1, 5));
      const sm = new StructureMap(w, 8);
      const flows: CommuteFlow[] = [
        { originNode: idxOf(w, 1, 1), destNode: idxOf(w, 5, 1), count: 1 },
      ];

      const tm = new TrafficMap(w, 8);
      tm.recompute(map, sm, flows);

      // Verify something is non-zero before clearing.
      expect(tm.getCongestion(3, 1)).toBeGreaterThan(0);

      tm.clear();

      expect(tm.getCongestion(3, 1)).toBe(0);
      const raw = tm.getRaw();
      for (let i = 0; i < raw.length; i++) {
        expect(raw[i]).toBe(0);
      }
    });
  });

  describe('getCongestionIndex()', () => {
    it('returns 0 for an empty (all-zero) map', () => {
      const tm = new TrafficMap(6, 6);
      expect(tm.getCongestionIndex()).toBe(0);
    });

    it('returns c/255 for a single non-zero tile at value c', () => {
      const tm = new TrafficMap(6, 6);
      const c = 100;
      tm.getRaw()[idxOf(6, 2, 3)] = c;
      expect(tm.getCongestionIndex()).toBeCloseTo(c / 255, 10);
    });

    it('returns v/255 when every tile holds the same value v', () => {
      const tm = new TrafficMap(4, 4);
      const v = 60;
      tm.getRaw().fill(v);
      expect(tm.getCongestionIndex()).toBeCloseTo(v / 255, 10);
    });

    it('weights a saturated hot tile above the plain mean of the nonzero tiles', () => {
      const tm = new TrafficMap(4, 4);
      const raw = tm.getRaw();
      // Five tiles at moderate load, one tile at full capacity (255).
      for (let i = 0; i < 5; i++) raw[i] = 10;
      raw[5] = 255;

      const nonZero = Array.from(raw).filter((v) => v > 0);
      const plainMean = nonZero.reduce((a, b) => a + b, 0) / nonZero.length / 255;

      expect(tm.getCongestionIndex()).toBeGreaterThan(plainMean);
    });

    it('counts a rider as a person who meets no traffic, and forgets the riders with the next recompute and with clear', () => {
      const w = 10;
      const map = makeMap(w, 8, [...roadRow(1, 0, 9), ...roadRow(5, 0, 9)]);
      const sm = new StructureMap(w, 8);
      const busy: CommuteFlow = { originNode: idxOf(w, 0, 1), destNode: idxOf(w, 9, 1), count: TRAFFIC_CAPACITY };
      const quiet: CommuteFlow = { originNode: idxOf(w, 0, 5), destNode: idxOf(w, 9, 5), count: TRAFFIC_CAPACITY / 5 };
      const tm = new TrafficMap(w, 8);
      tm.recompute(map, sm, [busy, quiet]);
      const all = tm.getCongestionIndex();
      expect(all).toBeCloseTo((255 ** 2 + 51 ** 2) / (255 * (255 + 51)), 10);

      // The mean over the drivers alone would rise to 1.
      tm.recompute(map, sm, [busy, quiet], () => [busy]);
      expect(tm.getCongestion(4, 5)).toBe(0);
      expect(tm.getCongestionIndex()).toBeCloseTo(255 / (255 + 51), 10);
      expect(tm.getCongestionIndex()).toBeLessThan(all);

      tm.recompute(map, sm, [busy]);
      expect(tm.getCongestionIndex()).toBe(1);
      tm.recompute(map, sm, [busy, quiet], () => [quiet]);
      tm.clear();
      tm.getRaw()[0] = 255;
      expect(tm.getCongestionIndex()).toBe(1);
    });
  });

  describe('getCongestion out-of-bounds', () => {
    it('returns 0 for negative coordinates', () => {
      const tm = new TrafficMap(5, 5);
      expect(tm.getCongestion(-1, 0)).toBe(0);
      expect(tm.getCongestion(0, -1)).toBe(0);
    });

    it('returns 0 for coordinates >= dimensions', () => {
      const tm = new TrafficMap(5, 5);
      expect(tm.getCongestion(5, 0)).toBe(0);
      expect(tm.getCongestion(0, 5)).toBe(0);
    });

    it('getCongestionNormalized returns 0 for OOB coords', () => {
      const tm = new TrafficMap(5, 5);
      expect(tm.getCongestionNormalized(-1, 0)).toBe(0);
      expect(tm.getCongestionNormalized(0, 5)).toBe(0);
    });
  });
});
