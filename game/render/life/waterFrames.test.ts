import { describe, expect, it } from 'vitest';
import { MAP_SIZES } from '../../core/mapSizes';
import { WATER_FRAMES, WATER_PIECES, waterFrame, waterPiece } from './waterFrames';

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

describe('waterPiece', () => {
  const SIDE = MAP_SIZES.large;
  const pieces = Array.from({ length: SIDE * SIDE }, (_, i) => waterPiece({ x: i % SIDE, y: Math.floor(i / SIDE) }));
  const isPlain = ({ x, y }: { x: number; y: number }) => x === 0 && y === 0;

  it('leaves most of the sea plain, and gives every small lake a glint', () => {
    const plain = pieces.filter(isPlain).length / pieces.length;
    expect(plain).toBeGreaterThan(0.7);
    expect(plain).toBeLessThan(0.9);
    for (let y = 0; y < SIDE; y += 8) for (let x = 0; x < SIDE; x += 8) {
      const lake = Array.from({ length: 64 }, (_, i) => waterPiece({ x: x + (i % 8), y: y + Math.floor(i / 8) }));
      expect(lake.filter((piece) => !isPlain(piece)).length).toBeGreaterThan(0);
    }
  });

  it('repeats itself nowhere: no way across the sea leads from glints to the same glints more often than by chance', () => {
    const marked = pieces.flatMap((piece, i) => (isPlain(piece) ? [] : [{ piece, x: i % SIDE, y: Math.floor(i / SIDE) }]));
    for (let dy = 0; dy <= 12; dy++) for (let dx = 0; dx <= 12; dx++) {
      if (dx + dy === 0) continue;
      const inside = marked.filter(({ x, y }) => x + dx < SIDE && y + dy < SIDE);
      const same = inside.filter(({ piece, x, y }) => {
        const there = pieces[(y + dy) * SIDE + x + dx];
        return there.x === piece.x && there.y === piece.y;
      });
      expect(same.length / inside.length).toBeLessThan(0.05);
    }
  });

  it('stays in the picture, and uses all of it', () => {
    expect(new Set(pieces.map(({ x, y }) => `${x},${y}`)).size).toBe(WATER_PIECES ** 2);
    for (const { x, y } of pieces) expect(Math.min(x, y) >= 0 && Math.max(x, y) < WATER_PIECES).toBe(true);
  });
});
