/**
 * The water in motion: the same small picture a few times over, with the crests a dot higher or lower as a swell passes
 * under them. Pure; `faceTexture.ts` puts the pictures into the one texture that all water shares.
 */

import type { TileCoord } from '../../types/coordinates';
import { decoHash, noise } from '../visuals/polygon/decorationPlacement';

export const WATER_FRAMES = 6;
export const WATER_FRAME_SECONDS = 0.36;

/** Swells across the picture. Whole, so that the picture still joins itself at its edges. */
const SWELLS = 4;
/** Dots in the height of the picture. */
const DOTS = 170;

/** RGBA pixels of frame `frame` of the picture `still`. */
export function waterFrame(still: Uint8ClampedArray, width: number, height: number, frame: number): Uint8ClampedArray<ArrayBuffer> {
  const moved = new Uint8ClampedArray(still.length);
  // Whole pixels at once.
  const [source, target] = [new Uint32Array(still.buffer, still.byteOffset, width * height), new Uint32Array(moved.buffer)];
  const dot = Math.max(1, Math.round(height / DOTS));
  for (let x = 0; x < width; x++) {
    const lift = Math.round(dot * Math.sin(2 * Math.PI * ((SWELLS * x) / width - frame / WATER_FRAMES)));
    for (let y = 0; y < height; y++) target[y * width + x] = source[((y + lift + height) % height) * width + x];
  }
  return moved;
}

/** The picture has so many pieces of one tile along each side. The first one is plain water. */
export const WATER_PIECES = 6;
const SALT = 14;

/**
 * The piece that lies on the tile at a place (see `Turn.place`). The whole picture side by side would be a lattice on the open sea. Most tiles are plain,
 * and the others lie closer here and there, as gusts leave them; but a small lake has some too.
 */
export function waterPiece({ x, y }: TileCoord): TileCoord {
  const n = decoHash(x, y, SALT);
  if ((n % 1000) / 1000 >= 0.1 + 0.3 * noise(x, y, 5, SALT) ** 2) return { x: 0, y: 0 };
  const piece = 1 + (Math.floor(n / 1000) % (WATER_PIECES ** 2 - 1));
  return { x: piece % WATER_PIECES, y: Math.floor(piece / WATER_PIECES) };
}
