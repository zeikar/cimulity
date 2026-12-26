/**
 * Tile sides for the building grid, sorted by what can be done with the ground beside them. Pure: no Pixi.
 */

import type { TerrainView } from './cityView';
import type { ScreenCoord } from '../types/coordinates';
import { projectTileCornerScreen } from './IsoTransform';

/** What fits without work on the ground: on level ground everything, on an even slope only roads, on the rest (uneven ground, water) only landscaping and bridges. */
export const GRID_GROUNDS = ['flat', 'slope', 'rest'] as const;
export type GridGround = (typeof GRID_GROUNDS)[number];
export type GridLine = readonly [ScreenCoord, ScreenCoord];

/** Every tile side once, under the better ground of the two tiles it divides, so that each usable tile is closed. */
export function gridLines(terrain: TerrainView): Record<GridGround, GridLine[]> {
  const width = terrain.getWidth();
  const height = terrain.getHeight();
  const lines: Record<GridGround, GridLine[]> = { flat: [], slope: [], rest: [] };
  // Both predicates refuse ground at sea level themselves.
  const notWater = () => false;
  const ground = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) =>
    terrain.isFlatTile(x, y, notWater) ? 0 : terrain.isCoplanarTile(x, y, notWater) ? 1 : 2));
  const point = (vx: number, vy: number) => projectTileCornerScreen({ x: vx, y: vy }, 'top', terrain.getVertexHeight(vx, vy));
  const add = (a: number | undefined, b: number | undefined, line: GridLine) =>
    lines[GRID_GROUNDS[Math.min(a ?? 2, b ?? 2)]].push(line);
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) {
      if (y < height) add(ground[y][x - 1], ground[y][x], [point(x, y), point(x, y + 1)]);
      if (x < width) add(ground[y - 1]?.[x], ground[y]?.[x], [point(x, y), point(x + 1, y)]);
    }
  }
  return lines;
}
