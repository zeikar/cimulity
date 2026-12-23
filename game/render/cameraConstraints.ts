/** Pure camera positions for the isometric map. A position is the Pixi stage translation, in screen px. */

import { screenToTileRaw, tileToScreen } from './IsoTransform';
import type { ScreenCoord } from '../types/coordinates';

/**
 * The camera position `at`, moved as far as needed to keep the middle of the viewport on the map.
 * Clamping in tiles, not in a box on the screen, follows the outline of the diamond: pushed against
 * a side, the view slides along it instead of stopping or showing only the empty space beside a corner.
 */
export function keepOnMap(at: ScreenCoord, zoom: number, mapW: number, mapH: number, vpW: number, vpH: number): ScreenCoord {
  const middle = screenToTileRaw((vpW / 2 - at.x) / zoom, (vpH / 2 - at.y) / zoom);
  const x = Math.max(0, Math.min(mapW, middle.x));
  const y = Math.max(0, Math.min(mapH, middle.y));
  // Not computed again on the map, where rounding would shift the view a little on every step.
  if (x === middle.x && y === middle.y) return at;
  return centerOffset(tileToScreen({ x, y }), vpW, vpH, zoom);
}

/**
 * Compute the camera offset that puts a world-space point in the middle of the viewport.
 */
export function centerOffset(
  point: ScreenCoord,
  vpW: number,
  vpH: number,
  zoom: number,
): { x: number; y: number } {
  return {
    x: vpW / 2 - point.x * zoom,
    y: vpH / 2 - point.y * zoom,
  };
}
