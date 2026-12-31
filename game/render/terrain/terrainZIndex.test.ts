import { describe, it, expect } from 'vitest';
import { MAX_ELEVATION, Terrain, roadHeight } from '@/game/core/Terrain';
import { polygonContains, projectTileCornerScreen, screenToTileWithTerrain, tileToScreenWithHeight } from '../IsoTransform';
import { decoHash } from '../visuals/polygon/decorationPlacement';
import { computeTerrainZIndex } from './terrainZIndex';
import { tileCornerHeights } from './tileCornerHeights';

describe('computeTerrainZIndex', () => {
  it('higher (x+y) → higher zIndex', () => {
    expect(computeTerrainZIndex(5, 10)).toBeGreaterThan(computeTerrainZIndex(4, 10));
    expect(computeTerrainZIndex(5, 10)).toBeGreaterThan(computeTerrainZIndex(3, 11));
  });

  it('same (x+y), higher y → higher zIndex', () => {
    // (x+y) = 10 for both
    expect(computeTerrainZIndex(3, 7)).toBeGreaterThan(computeTerrainZIndex(7, 3));
  });

  it('verified same-height area-overlap pair from model commitment: zB > zA', () => {
    const zA = computeTerrainZIndex(5, 5);
    const zB = computeTerrainZIndex(8, 8);
    expect(zA).toBe(10_005);
    expect(zB).toBe(16_008);
    expect(zB).toBeGreaterThan(zA);
  });

  /** The tile in front of all others at a place on `tile`, `at` of the way from its far corner to the near one. The ground is as high as `heightAt` says. */
  const seenAt = (size: number, heightAt: (x: number, y: number) => ReturnType<typeof tileCornerHeights>, tile: { x: number; y: number }, at: number) => {
    const own = heightAt(tile.x, tile.y);
    const place = tileToScreenWithHeight({ x: tile.x + at, y: tile.y + at }, own.topH * (1 - at) ** 2 + (own.rightH + own.leftH) * at * (1 - at) + own.bottomH * at ** 2);
    let seen: { x: number; y: number } | null = null, z = -Infinity;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const { topH, rightH, bottomH, leftH } = heightAt(x, y);
      const corners = [projectTileCornerScreen({ x, y }, 'top', topH), projectTileCornerScreen({ x, y }, 'right', rightH), projectTileCornerScreen({ x, y }, 'bottom', bottomH), projectTileCornerScreen({ x, y }, 'left', leftH)];
      if (computeTerrainZIndex(x, y) > z && polygonContains(corners, place)) [seen, z] = [{ x, y }, computeTerrainZIndex(x, y)];
    }
    return { seen, place };
  };

  it('a bridge is not covered by the higher bank behind it', () => {
    // Land of three steps falls to a lake east of x = 3, over which a road runs along y = 4.
    const terrain = new Terrain(9, 9);
    for (let y = 0; y <= 9; y++) for (let x = 0; x <= 9; x++) terrain.unsafeSetVertexHeight(x, y, x <= 3 ? 3 : 0);
    const heightAt = (x: number, y: number) => {
      const { topH, rightH, bottomH, leftH } = tileCornerHeights(terrain, x, y);
      return y === 4 ? { topH: roadHeight(topH), rightH: roadHeight(rightH), bottomH: roadHeight(bottomH), leftH: roadHeight(leftH) } : { topH, rightH, bottomH, leftH };
    };
    for (let x = 0; x < 9; x++) for (const at of [0.2, 0.5, 0.8]) expect(seenAt(9, heightAt, { x, y: 4 }, at).seen).toEqual({ x, y: 4 });
  });

  it('the ground in front is the one that a pointer there finds, whatever the land is like', () => {
    const size = 9;
    for (let seed = 0; seed < 20; seed++) {
      const terrain = new Terrain(size, size);
      for (let y = 0; y <= size; y++) for (let x = 0; x <= size; x++) terrain.unsafeSetVertexHeight(x, y, decoHash(x, y, seed) % (MAX_ELEVATION + 1));
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const { seen, place } = seenAt(size, (tx, ty) => tileCornerHeights(terrain, tx, ty), { x, y }, 0.5);
        if (seen !== null) expect(screenToTileWithTerrain(place, terrain, size, size)).toEqual(seen);
      }
    }
  });
});
