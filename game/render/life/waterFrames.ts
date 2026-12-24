/**
 * The water in motion: the same small picture a few times over, with the crests a dot higher or lower as a swell passes
 * under them. Pure; `faceTexture.ts` puts the pictures into the one texture that all water shares.
 */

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
