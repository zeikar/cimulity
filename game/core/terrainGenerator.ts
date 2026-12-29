/**
 * Terrain generator.
 *
 * After computing raw elevations and the water mask, a post-process clamp
 * enforces the invariant used by the rest of the engine:
 *   - Water cells (waterMask === true)  → elevation clamped to SEA_LEVEL.
 *   - Non-water cells with elev <= SEA_LEVEL → clamped to MIN_LAND_ELEVATION.
 *
 * Lowland (former 0/1 of the unshaped range) merges into a single elevation
 * MIN_LAND_ELEVATION. This is the accepted simplification — see plan.
 */
import { createRng } from "./prng";
import { fbm2d } from "./valueNoise";
import { shapeHeightmap } from "./heightShaping";
import { buildLakes } from "./waterMask";
import { shapeLand, type MapKind } from "./mapKinds";
import { MAX_ELEVATION, SEA_LEVEL, MIN_LAND_ELEVATION } from "./Terrain";

export const DEFAULT_NEWCITY_SEED = 0xc15a1e11;

export function generateTerrain(
  width: number,
  height: number,
  seed?: number,
  kind?: MapKind,
): { elevations: number[][]; waterMask: boolean[][] } {
  const { elevations, waterMask } = generateLand(width, height, seed, kind);
  return { elevations, waterMask };
}

/**
 * The map of a seed, and the land `beyond` its edges as far as anyone asks, where the same noise runs on: the heights of the `across` by
 * `down` tiles from the place `x`, `y` on, both counted from the first tile of the map. `isMainWater` of the river or the sea there. Cities that were saved long ago open their land with
 * this, so the generator must go on making the maps it made for them.
 */
export function generateLand(
  width: number,
  height: number,
  seed: number = DEFAULT_NEWCITY_SEED,
  kind: MapKind = 'lakes',
): { elevations: number[][]; waterMask: boolean[][]; isMainWater: (x: number, y: number) => boolean; beyond: (x: number, y: number, across: number, down: number) => number[][] } {
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
    throw new RangeError(
      `generateTerrain: width and height must be positive integers, got width=${width} height=${height}`,
    );
  }
  const rng = createRng(seed);
  const noise = fbm2d(width, height, rng);
  const land = shapeLand(kind, noise.grid, rng);
  // Lakes lie where the noise itself is low, or all of them would line a river.
  const lakes = buildLakes(noise.grid, { waterFraction: land.lakes });

  /** Of a piece of the noise that begins at `x0`, `y0`. */
  const heightsOf = (grid: number[][], x0: number, y0: number, isLake: (value: number, x: number, y: number) => boolean) => {
    const elevations = shapeHeightmap(grid.map((row, y) => row.map((value, x) => land.shape(value, x0 + x, y0 + y))), MAX_ELEVATION);
    const waterMask = grid.map((row, y) => row.map((value, x) => isLake(value, x0 + x, y0 + y) || land.isWet(x0 + x, y0 + y)));
    // Post-process: enforce elevation invariant.
    waterMask.forEach((row, y) => row.forEach((wet, x) => {
      if (wet) elevations[y][x] = SEA_LEVEL;
      else if (elevations[y][x] <= SEA_LEVEL) elevations[y][x] = MIN_LAND_ELEVATION;
    }));
    return { elevations, waterMask };
  };

  return {
    ...heightsOf(noise.grid, 0, 0, (_, x, y) => lakes.mask[y][x]),
    isMainWater: land.isWet,
    beyond: (x, y, across, down) => {
      // One tile more all round, because the median of a height asks its neighbours.
      const grid = Array.from({ length: down + 2 }, (_, j) => Array.from({ length: across + 2 }, (__, i) => noise.at(x - 1 + i, y - 1 + j)));
      const away = (tx: number, ty: number) => Math.max(-tx, -ty, tx - width + 1, ty - height + 1);
      const { elevations } = heightsOf(grid, x - 1, y - 1, (value, tx, ty) => lakes.isLakeBeyond(value, away(tx, ty)));
      return elevations.slice(1, -1).map((row) => row.slice(1, -1));
    },
  };
}
