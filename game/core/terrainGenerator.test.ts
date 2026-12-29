import { describe, it, expect } from 'vitest';
import { generateLand, generateTerrain, DEFAULT_NEWCITY_SEED } from './terrainGenerator';
import { MAP_KINDS, type MapKind } from './mapKinds';
import {
  Terrain,
  MAX_ELEVATION,
  SEA_LEVEL,
  MIN_LAND_ELEVATION,
  projectTileHeightsToVertexHeights,
} from './Terrain';

describe('generateTerrain', () => {
  it('(a) determinism — same seed produces identical output', () => {
    const r1 = generateTerrain(16, 16, 7);
    const r2 = generateTerrain(16, 16, 7);
    expect(r1).toEqual(r2);
  });

  it('(b) Terrain.fromData compatibility — projected vertices are valid integers in [0, MAX_ELEVATION]', () => {
    const { elevations, waterMask } = generateTerrain(8, 8, 1);
    for (const row of elevations) {
      for (const v of row) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(MAX_ELEVATION);
      }
    }
    void waterMask;
    const baseTiles = Array.from({ length: 8 }, () =>
      Array.from({ length: 8 }, () => 'grass' as const),
    );
    expect(() =>
      Terrain.fromData({
        width: 8,
        height: 8,
        mode: 'vertex-smooth',
        vertexHeights: projectTileHeightsToVertexHeights(elevations),
        baseTiles,
      }),
    ).not.toThrow();
  });

  it('(c) shape parity — waterMask and elevations dimensions match W and H', () => {
    const W = 10;
    const H = 7;
    const { elevations, waterMask } = generateTerrain(W, H, 42);
    expect(elevations.length).toBe(H);
    expect(waterMask.length).toBe(H);
    for (let y = 0; y < H; y++) {
      expect(elevations[y].length).toBe(W);
      expect(waterMask[y].length).toBe(W);
    }
  });

  it('(d) pinned regression — generateTerrain(4, 4, 1) exact snapshot', () => {
    const { elevations, waterMask } = generateTerrain(4, 4, 1);
    // waterMask[0][2] === true → elevation clamped to SEA_LEVEL (0).
    expect(elevations).toEqual([
      [3, 2, 0, 1],
      [3, 2, 1, 1],
      [3, 3, 2, 1],
      [3, 3, 2, 1],
    ]);
    expect(waterMask).toEqual([
      [false, false, true, false],
      [false, false, false, false],
      [false, false, false, false],
      [false, false, false, false],
    ]);
  });

  it('(e) statistical sanity at 64×64 default seed', () => {
    const { elevations, waterMask } = generateTerrain(64, 64, DEFAULT_NEWCITY_SEED);
    const flat = elevations.flat();
    const le2Count = flat.filter((v) => v <= 2).length;
    expect(le2Count / flat.length).toBeGreaterThanOrEqual(0.60);

    const waterCount = waterMask.flat().filter(Boolean).length;
    expect(waterCount).toBe(Math.floor(64 * 64 * 0.12));
  });

  it('(f) input validation — throws RangeError for invalid dimensions', () => {
    expect(() => generateTerrain(0, 8, 0)).toThrow(RangeError);
    expect(() => generateTerrain(8, 0, 0)).toThrow(RangeError);
    expect(() => generateTerrain(1.5, 8, 0)).toThrow(RangeError);
  });

  it('(j) clamp invariant — water cells have elevation === SEA_LEVEL', () => {
    const { elevations, waterMask } = generateTerrain(32, 32, DEFAULT_NEWCITY_SEED);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (waterMask[y][x]) {
          expect(elevations[y][x]).toBe(SEA_LEVEL);
        }
      }
    }
  });

  it('(k) clamp invariant — non-water cells have elevation >= MIN_LAND_ELEVATION', () => {
    const { elevations, waterMask } = generateTerrain(32, 32, DEFAULT_NEWCITY_SEED);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (!waterMask[y][x]) {
          expect(elevations[y][x]).toBeGreaterThanOrEqual(MIN_LAND_ELEVATION);
        }
      }
    }
  });

  it('(l) clamp invariant — elev <= SEA_LEVEL implies waterMask (no spurious water)', () => {
    // Contrapositive: if waterMask[y][x] is false, elevation must be > SEA_LEVEL.
    const { elevations, waterMask } = generateTerrain(32, 32, DEFAULT_NEWCITY_SEED);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (elevations[y][x] <= SEA_LEVEL) {
          expect(waterMask[y][x]).toBe(true);
        }
      }
    }
  });
});

describe('the maps of older cities', () => {
  // Never write new numbers here: a saved city opens its land with the seed it began on, and coasts and rivers would end at its old edge.
  const checksum = (rows: number[][]) => rows.flat().reduce((sum, height) => Math.imul(sum ^ height, 0x01000193) >>> 0, 0x811c9dc5);
  it.each<[MapKind, number, number[]]>([
    ['lakes', 64, [0x8e51f703, 0x258e0a58, 0x4b9967f0, 0xfe8c7d2c]],
    ['lakes', 96, [0xaab855db, 0xa63cb3ad, 0x88c3c570, 0x65b7daea]],
    ['river', 64, [0x725929b7, 0x953f5b12, 0xea0a22a8, 0xd5e59776]],
    ['river', 96, [0xabeaad1f, 0xab1c88c4, 0x687ae9bd, 0x3bc4b4c6]],
    ['coast', 64, [0x1fd4b905, 0x6e4cff24, 0xceacf8d6, 0x4dedb961]],
    ['coast', 96, [0x5ee8a68b, 0x10047e8b, 0x8c827da3, 0x81b4fd89]],
    ['plains', 64, [0x1128ee0c, 0xbafc2749, 0xb5538cf5, 0x3ff7ace0]],
    ['plains', 96, [0x34add125, 0xff449ec4, 0x3dfe7c8c, 0x4b640f95]],
    ['hills', 64, [0x8aaa4ffb, 0x5e401dae, 0x9417559c, 0x42a0f4a0]],
    ['hills', 96, [0x6c7e88d3, 0x55ba3e1c, 0x3c6acbef, 0x601d0b4b]],
  ])('are made as ever: %s, %i tiles a side', (kind, side, sums) => {
    expect(sums.map((_, i) => checksum(generateTerrain(side, side, Math.imul(i + 1, 0x9e3779b1) >>> 0, kind).elevations))).toEqual(sums);
  });

  it.each(MAP_KINDS)('go on beyond their edges, the same however much of it is asked for: %s', (kind) => {
    const { elevations, beyond } = generateLand(64, 64, 5, kind);
    const west = beyond(-32, 0, 32, 64);
    expect(beyond(-20, 30, 7, 5)).toEqual(west.slice(30, 35).map((row) => row.slice(12, 19)));
    // Beside the edge the heights are nearly those on it.
    expect(elevations.reduce((sum, row, y) => sum + Math.abs(row[0] - west[y][31]), 0) / 64).toBeLessThan(0.5);
  });
});

describe('generateTerrain buildability acceptance (64×64 default seed)', () => {
  const W = 64;
  const H = 64;
  const { elevations, waterMask } = generateTerrain(W, H, DEFAULT_NEWCITY_SEED);
  const baseTiles = Array.from({ length: H }, () =>
    Array.from({ length: W }, () => 'grass' as const),
  );
  const terrain = Terrain.fromData({
    width: W,
    height: H,
    mode: 'vertex-smooth',
    vertexHeights: projectTileHeightsToVertexHeights(elevations),
    baseTiles,
  });
  const isWater = (x: number, y: number) => waterMask[y][x];

  it('(g) buildable-1×1 count >= 40% of tiles', () => {
    let count = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (terrain.isFlatArea(x, y, 1, 1, isWater)) count++;
      }
    }
    expect(count).toBeGreaterThanOrEqual(Math.floor(0.40 * W * H));
  });

  it('(h) buildable-2×2 count >= 10% of tiles', () => {
    let count = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (terrain.isFlatArea(x, y, 2, 2, isWater)) count++;
      }
    }
    expect(count).toBeGreaterThanOrEqual(Math.floor(0.10 * W * H));
  });

  it('(i) connectivity — largest buildable-flat-non-water region >= 100 tiles', () => {
    const isMember = (x: number, y: number) => terrain.isFlatArea(x, y, 1, 1, isWater);
    const visited = new Set<number>();
    let maxRegion = 0;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isMember(x, y)) continue;
        const key = y * W + x;
        if (visited.has(key)) continue;
        // BFS inline to track visited across regions
        const localVisited = new Set<number>();
        const q: [number, number][] = [[x, y]];
        localVisited.add(key);
        let sz = 0;
        while (q.length) {
          const [cx, cy] = q.shift()!;
          sz++;
          for (const [dx, dy] of [
            [0, -1],
            [1, 0],
            [0, 1],
            [-1, 0],
          ] as const) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
            const k2 = ny * W + nx;
            if (localVisited.has(k2)) continue;
            if (!isMember(nx, ny)) continue;
            localVisited.add(k2);
            q.push([nx, ny]);
          }
        }
        localVisited.forEach((k) => visited.add(k));
        if (sz > maxRegion) maxRegion = sz;
      }
    }

    expect(maxRegion).toBeGreaterThanOrEqual(100);
  });
});
