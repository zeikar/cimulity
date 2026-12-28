/**
 * Where the clouds behind the map are in the window. They lie in a grid without an end, at most one in each cell, and the shader of
 * the backdrop finds in the number of a cell what is in it: so there are always new ones, and none has to be kept. Pure: no Pixi.
 */

import type { ScreenCoord } from '../types/coordinates';
import type { View } from './life/carTraffic';

/** Px of a cell at the lowest zoom, in a window of so many square px. In any other window the clouds are larger or smaller, and as many. */
const CELL = { width: 440, height: 232, window: 1440 * 900, zoom: 0.25 } as const;
/** How far below the map they are: when it is dragged they stay behind it, and close up they grow less than it does. */
const BELOW = 1;
/** Window widths that they drift in a second at the lowest zoom. */
const DRIFT = 1 / 240;

/** Px of the window that one px of the level of the clouds has. */
const cloudZoom = (zoom: number): number => zoom / (1 + BELOW * zoom);

export interface CloudField {
  /** The place in the grid, in cells, that is in the middle of the window. */
  middle: ScreenCoord;
  /** Px of a cell in the window. */
  width: number;
  height: number;
}

type Screen = { width: number; height: number };
/** Of the size that a cell has in the usual window. */
const shareOf = ({ width, height }: Screen): number => Math.sqrt((width * height) / CELL.window);

/** Cells that the wind moves them to the right in so many seconds. The sum of them is kept, not that of the seconds: another size of the window or another zoom must not make them jump. */
export const cloudDrift = (seconds: number, screen: Screen): number => (seconds * DRIFT * screen.width) / (CELL.width * shareOf(screen));

export function cloudField({ left, top, right, bottom, zoom }: View, screen: Screen): CloudField {
  const share = shareOf(screen);
  const grown = cloudZoom(zoom) / cloudZoom(CELL.zoom);
  const [width, height] = [CELL.width * share * grown, CELL.height * share * grown];
  return {
    middle: { x: (left + right) / 2 * (cloudZoom(zoom) / width), y: (top + bottom) / 2 * (cloudZoom(zoom) / height) },
    width, height,
  };
}
