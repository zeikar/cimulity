/**
 * Tile sides for the building grid, sorted by what can be done with the ground beside them. Pure: no Pixi.
 */

import { SEA_LEVEL } from '../core/Terrain';
import { TileType } from '../core/Tile';
import { coreOf, padOf, type CityView, type TerrainView } from './cityView';
import type { ScreenCoord } from '../types/coordinates';
import { projectTileCornerScreen } from './IsoTransform';

/** What fits without work on the ground: on level ground everything, on an even slope roads and zones, on other dry land only zones, on water only landscaping and bridges. */
export const GRID_GROUNDS = ['flat', 'slope', 'dry', 'water'] as const;
export type GridGround = (typeof GRID_GROUNDS)[number];
/** `side`: the number of the tile side, see `sideOf`. */
export type GridLine = readonly [a: ScreenCoord, b: ScreenCoord, side: number];

/** From a corner of the ground to the next one down the screen, to the left (`isDown`) or to the right. */
const sideOf = (width: number, vx: number, vy: number, isDown: boolean): number => ((vy * (width + 1) + vx) * 2) + Number(isDown);

/** Every tile side once, under the better ground of the two tiles it divides, so that each usable tile is closed. */
export function gridLines(terrain: TerrainView): Record<GridGround, GridLine[]> {
  const width = terrain.getWidth();
  const height = terrain.getHeight();
  const lines: Record<GridGround, GridLine[]> = { flat: [], slope: [], dry: [], water: [] };
  const isWater = (x: number, y: number) => {
    const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(x, y);
    return Math.min(topH, rightH, bottomH, leftH) <= SEA_LEVEL;
  };
  const ground = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) =>
    isWater(x, y) ? 3 : terrain.isFlatTile(x, y, isWater) ? 0 : terrain.isCoplanarTile(x, y, isWater) ? 1 : 2));
  const point = (vx: number, vy: number) => projectTileCornerScreen({ x: vx, y: vy }, 'top', terrain.getVertexHeight(vx, vy));
  const add = (a: number | undefined, b: number | undefined, line: GridLine) =>
    lines[GRID_GROUNDS[Math.min(a ?? 3, b ?? 3)]].push(line);
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) {
      if (y < height) add(ground[y][x - 1], ground[y][x], [point(x, y), point(x, y + 1), sideOf(width, x, y, true)]);
      if (x < width) add(ground[y - 1]?.[x], ground[y]?.[x], [point(x, y), point(x + 1, y), sideOf(width, x, y, false)]);
    }
  }
  return lines;
}

/** The sides at which the ground lies below or above the level floor of a lot, and that no free tile needs: there a line would cross walls. */
export function sidesInWalls(city: CityView): Set<number> {
  const [map, terrain, core] = [city.getMap(), city.getTerrain(), coreOf(city)];
  const width = map.getWidth();
  const isTaken = (x: number, y: number) => {
    const type = map.getTile(x, y)?.type;
    return type === undefined || type === TileType.ROAD || map.getBuildings().getBuildingAt(x, y) !== null;
  };
  const sides = new Set<number>();
  for (const { id, footprint } of map.getBuildings().iterBuildings()) {
    const pad = padOf(core, core.getMap().getBuildings().getBuilding(id)!);
    const add = (vx: number, vy: number, isDown: boolean, x: number, y: number) => {
      const isOnFloor = terrain.getVertexHeight(vx, vy) === pad && terrain.getVertexHeight(isDown ? vx : vx + 1, isDown ? vy + 1 : vy) === pad;
      if (!isOnFloor && isTaken(x, y)) sides.add(sideOf(width, vx, vy, isDown));
    };
    for (const { x, y } of footprint) {
      add(x, y, true, x - 1, y);
      add(x + 1, y, true, x + 1, y);
      add(x, y, false, x, y - 1);
      add(x, y + 1, false, x, y + 1);
    }
  }
  return sides;
}
