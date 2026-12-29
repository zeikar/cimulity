/**
 * Tests for tileFillColor: elevation-derived water branch.
 */

import { describe, it, expect } from 'vitest';
import { tileFillColor, TILE_COLORS, WATER_COLOR, cornersRenderAsWater } from './palette';
import { TileType } from '@/game/core/Tile';
import { SEA_LEVEL, MIN_LAND_ELEVATION } from '@/game/core/Terrain';

describe('tileFillColor', () => {
  it('(a) GRASS above sea level returns grass base color', () => {
    expect(tileFillColor(TileType.GRASS, 5)).toBe(TILE_COLORS.grass);
  });

  it('(b) GRASS at SEA_LEVEL returns WATER_COLOR', () => {
    expect(tileFillColor(TileType.GRASS, SEA_LEVEL)).toBe(WATER_COLOR);
  });

  it('(c) GRASS at MIN_LAND_ELEVATION returns grass base color', () => {
    expect(tileFillColor(TileType.GRASS, MIN_LAND_ELEVATION)).toBe(TILE_COLORS.grass);
  });

  it('(d) ROAD at elevation 0 returns road color (water branch fires only for GRASS)', () => {
    expect(tileFillColor(TileType.ROAD, 0)).toBe(TILE_COLORS.road);
  });

  it('(e) a zone keeps its own colour at every elevation', () => {
    for (const type of [TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL, TileType.ZONE_INDUSTRIAL]) {
      for (const elevation of [SEA_LEVEL, MIN_LAND_ELEVATION, 5]) expect(tileFillColor(type, elevation)).toBe(TILE_COLORS[type]);
    }
  });
});

describe('cornersRenderAsWater', () => {
  it('GRASS with all corners ≤ SEA_LEVEL renders as water', () => {
    expect(cornersRenderAsWater(TileType.GRASS, [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(true);
    expect(cornersRenderAsWater(TileType.GRASS, [SEA_LEVEL - 1, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(true);
  });

  it('GRASS with any corner above SEA_LEVEL does not render as water', () => {
    expect(cornersRenderAsWater(TileType.GRASS, [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL + 1])).toBe(false);
    expect(cornersRenderAsWater(TileType.GRASS, [MIN_LAND_ELEVATION, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(false);
  });

  it('Non-grass tile types never render as water — even with all corners ≤ SEA_LEVEL', () => {
    // Regression: per-triangle water rule must not bypass the palette gate
    // and paint roads / zones / dirt as water when their MIN-of-4 corner
    // heights drop to SEA_LEVEL via adjacent water tiles.
    expect(cornersRenderAsWater(TileType.ROAD,             [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(false);
    expect(cornersRenderAsWater(TileType.DIRT,             [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(false);
    expect(cornersRenderAsWater(TileType.ZONE_RESIDENTIAL, [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(false);
    expect(cornersRenderAsWater(TileType.ZONE_COMMERCIAL,  [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(false);
    expect(cornersRenderAsWater(TileType.ZONE_INDUSTRIAL,  [SEA_LEVEL, SEA_LEVEL, SEA_LEVEL, SEA_LEVEL])).toBe(false);
  });

  it('Empty corner list returns false (defensive — no corners means no triangle)', () => {
    expect(cornersRenderAsWater(TileType.GRASS, [])).toBe(false);
  });
});
