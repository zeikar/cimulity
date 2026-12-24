import { describe, expect, it } from 'vitest';
import { WATER_FRAMES, waterFrame } from './waterFrames';

const SIZE = 48;
const frames = Array.from({ length: WATER_FRAMES }, (_, i) => i);

/** Water with one crest along row `row`; the red channel marks it. */
function picture(row: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) pixels[(y * SIZE + x) * 4] = y === row ? 200 : 0;
  return pixels;
}

/** Row of the crest in each column. */
function crest(pixels: Uint8ClampedArray): number[] {
  return Array.from({ length: SIZE }, (_, x) => {
    const rows = Array.from({ length: SIZE }, (_, y) => y).filter((y) => pixels[(y * SIZE + x) * 4] === 200);
    expect(rows).toHaveLength(1);
    return rows[0];
  });
}

describe('waterFrame', () => {
  it('moves a crest by a dot at most, and differs from the frame before it, also from the last to the first', () => {
    const rows = frames.map((frame) => crest(waterFrame(picture(20), SIZE, SIZE, frame)));
    for (const row of rows.flat()) expect(Math.abs(row - 20)).toBeLessThanOrEqual(1);
    rows.forEach((row, i) => expect(row).not.toEqual(rows[(i + 1) % WATER_FRAMES]));
  });

  it('joins itself: no step of more than a dot between two columns, nor at the edges of the picture', () => {
    for (const frame of frames) {
      const rows = crest(waterFrame(picture(20), SIZE, SIZE, frame));
      rows.forEach((row, x) => expect(Math.abs(row - rows[(x + 1) % SIZE])).toBeLessThanOrEqual(1));
      // A crest that leaves at the top comes in at the bottom.
      for (const row of crest(waterFrame(picture(0), SIZE, SIZE, frame))) expect([SIZE - 1, 0, 1]).toContain(row);
    }
  });

  it('leaves the picture it was given as it is', () => {
    const still = picture(20);
    waterFrame(still, SIZE, SIZE, 1);
    expect(still).toEqual(picture(20));
  });
});
