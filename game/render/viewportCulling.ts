/**
 * Which tiles are drawn: those that can be seen in the window. Pixi packs the whole stage again whenever an object comes or goes, so
 * the part of the map that is drawn follows the window, a rectangle on the screen and so a diamond of tiles, and moves in steps.
 */

import { ISO_CONFIG, tileToScreen } from './IsoTransform';
import type { View } from './life/carTraffic';
import { ELEVATION_HEIGHT, MAX_ELEVATION } from '@/game/core';

const HALF_W = ISO_CONFIG.TILE_WIDTH / 2;   // 32 px
const HALF_H = ISO_CONFIG.TILE_HEIGHT / 2;  // 16 px

/** The steps, in columns and rows of the screen. Larger ones make a step longer than a frame, smaller ones pack the stage more often in a drag. */
const COLUMN_STEP = 4;
const ROW_STEP = 4;
/** Below this zoom most of the map is in the window, and all of it is drawn: that costs less than to pack the stage at every step. */
const WHOLE_MAP_ZOOM = 0.8;

/** World px that the window can move at most before the bounds change. */
export const stepPx = (zoom: number): { x: number; y: number } =>
  zoom < WHOLE_MAP_ZOOM ? { x: Infinity, y: Infinity } : { x: COLUMN_STEP * HALF_W, y: ROW_STEP * HALF_H };

/** World px that a drawing can reach beside and below its tiles: the shadow of a tower, or a tree at the edge of its tile. */
export const BESIDE_PX = 62;
export const BELOW_PX = 32;

// Tallest drawing plus slack: the twins on 3 by 4 tiles reach 332 px. zoneBuildings.test.ts checks it, also with forms that towerForms.ts never gives that land and whose spires would reach 346 px there. The Sky Tower is higher, and StructureRenderer always draws it.
export const MAX_BUILDING_LIFT_PX = 350;

/** Of the highest ground: it is seen that much higher up than its tile lies. */
export const MAX_TERRAIN_LIFT_PX = MAX_ELEVATION * ELEVATION_HEIGHT;

/** All ranges are half-open. */
export interface TileBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Columns of the screen, x - y, and rows, x + y. Without them the whole rectangle is meant. */
  minColumn?: number;
  maxColumn?: number;
  minRow?: number;
  maxRow?: number;
}

export interface VisibleTileBounds {
  terrain: TileBounds;
  /** Also those of whose ground nothing is seen, but a roof can be. */
  buildings: TileBounds;
}

export interface VisibleTileBoundsArgs {
  cameraX: number;
  cameraY: number;
  zoom: number;
  viewportW: number;
  viewportH: number;
  mapWidth: number;
  mapHeight: number;
}

const NOTHING: TileBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

export function visibleTileBounds({ cameraX, cameraY, zoom, viewportW, viewportH, mapWidth, mapHeight }: VisibleTileBoundsArgs): VisibleTileBounds {
  if (zoom < WHOLE_MAP_ZOOM) {
    const all = { minX: 0, maxX: mapWidth, minY: 0, maxY: mapHeight };
    return { terrain: all, buildings: all };
  }
  // The first ones in view, down to a whole step. The last ones are counted from them, so that both edges take their steps in the same frame.
  // A tile lies half in the column before its own, and in two rows.
  const firstColumn = Math.floor((-cameraX / zoom - BESIDE_PX) / HALF_W / COLUMN_STEP) * COLUMN_STEP;
  const firstRow = Math.floor(((-cameraY / zoom - BELOW_PX) / HALF_H - 1) / ROW_STEP) * ROW_STEP;
  const columns = Math.ceil((viewportW / zoom + 2 * BESIDE_PX) / HALF_W) + COLUMN_STEP + 1;

  // Limits beyond the map must not change when nothing comes into view.
  const minColumn = Math.max(1 - mapHeight, firstColumn);
  const maxColumn = Math.min(mapWidth, firstColumn + columns);
  const minRow = Math.max(0, firstRow);
  const boundsDownTo = (px: number): TileBounds => {
    const maxRow = Math.min(mapWidth + mapHeight - 1, firstRow + Math.ceil((viewportH / zoom + BELOW_PX + px) / HALF_H) + 1 + ROW_STEP);
    if (maxColumn <= minColumn || maxRow <= minRow) return NOTHING;
    const minX = Math.max(0, Math.ceil((minRow + minColumn) / 2));
    const maxX = Math.min(mapWidth, Math.floor((maxRow + maxColumn) / 2));
    const minY = Math.max(0, Math.ceil((minRow - maxColumn + 1) / 2));
    const maxY = Math.min(mapHeight, Math.floor((maxRow - minColumn + 1) / 2));
    return maxX <= minX || maxY <= minY ? NOTHING : { minX, maxX, minY, maxY, minColumn, maxColumn, minRow, maxRow };
  };
  return { terrain: boundsDownTo(MAX_TERRAIN_LIFT_PX), buildings: boundsDownTo(MAX_TERRAIN_LIFT_PX + MAX_BUILDING_LIFT_PX) };
}

/** Tells one part of the map from another. */
export const boundsKey = (bounds: TileBounds | undefined): string => (bounds ? Object.values(bounds).join() : '');

export function isTileVisible({ x, y }: { x: number; y: number }, { minX, maxX, minY, maxY, minColumn = -Infinity, maxColumn = Infinity, minRow = -Infinity, maxRow = Infinity }: TileBounds): boolean {
  return x >= minX && x < maxX && y >= minY && y < maxY && x - y >= minColumn && x - y < maxColumn && x + y >= minRow && x + y < maxRow;
}

export function* iterateVisibleTiles(bounds: TileBounds): Generator<{ x: number; y: number }> {
  const { minX, maxX, minColumn = -Infinity, maxColumn = Infinity, minRow = -Infinity, maxRow = Infinity } = bounds;
  for (let y = bounds.minY; y < bounds.maxY; y++) {
    const to = Math.min(maxX, y + maxColumn, maxRow - y);
    for (let x = Math.max(minX, y + minColumn, minRow - y); x < to; x++) yield { x, y };
  }
}

export function isBuildingVisible(footprint: ReadonlyArray<{ x: number; y: number }>, bounds: TileBounds): boolean {
  return footprint.some((cell) => isTileVisible(cell, bounds));
}

/** How far from the middle of the window `view` a tile is, 0.5 at each of its edges: the window of a phone is twice as high as wide, a circle of tiles twice as wide as high. */
export function farFromMiddle(tile: { x: number; y: number }, { left, top, right, bottom }: View): number {
  const { x, y } = tileToScreen(tile);
  return Math.max(Math.abs(x - (left + right) / 2) / (right - left), Math.abs(y - (top + bottom) / 2) / (bottom - top));
}

/** Can some of the ground of a tile be in the window `view`, whatever its height? */
export function isInWindow(tile: { x: number; y: number }, { left, top, right, bottom }: View): boolean {
  const { x, y } = tileToScreen(tile);
  return x > left - HALF_W - BESIDE_PX && x < right + HALF_W + BESIDE_PX && y > top - ISO_CONFIG.TILE_HEIGHT - BELOW_PX && y < bottom + MAX_TERRAIN_LIFT_PX;
}
