import { describe, expect, it } from 'vitest';
import { QuadWriter, colorPicture, drawLimb } from './quadWriter';

const COLORS = [0x000000, 0xff8040, 0xffffff];
const SQUARE = [{ x: 1, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 4 }, { x: 1, y: 4 }];

/** What the card shows for a corner: the picture, blended between its pixels. */
function colorAt(u: number, v: number): number[] {
  const { pixels, width, height } = colorPicture(COLORS);
  const [px, py] = [u * width - 0.5, v * height - 0.5];
  const [x, y] = [Math.floor(px), Math.floor(py)];
  return [0, 1, 2, 3].map((channel) => {
    const at = (cx: number, cy: number) => pixels[(Math.min(cy, height - 1) * width + Math.min(cx, width - 1)) * 4 + channel];
    const row = (cy: number) => at(x, cy) * (1 - px + x) + at(x + 1, cy) * (px - x);
    return Math.round(row(y) * (1 - py + y) + row(y + 1) * (py - y));
  });
}

describe('QuadWriter', () => {
  it('writes the corners in the colour, shade and opacity asked for', () => {
    const out = new QuadWriter(COLORS);
    out.begin();
    out.quad(SQUARE, 0xff8040);
    out.quad(SQUARE, 0xff8040, 0.75);
    out.quad(SQUARE, 0xffffff, 1, [0, 0.5, 1, 1]);
    expect(out.length).toBe(3);
    expect([...out.positions.slice(0, 8)]).toEqual([1, 2, 3, 2, 3, 4, 1, 4]);
    const corner = (i: number) => colorAt(out.uvs[i * 2], out.uvs[i * 2 + 1]);
    expect(corner(0)).toEqual([255, 128, 64, 255]);
    expect(corner(4)).toEqual([192, 96, 48, 255]);
    expect(corner(8)).toEqual([0, 0, 0, 0]);
    expect(corner(9)).toEqual([128, 128, 128, 128]);
  });

  it('grows, and leaves nothing of a longer frame behind', () => {
    const out = new QuadWriter(COLORS);
    for (let i = 0; i < 100; i++) out.quad(SQUARE, 0xffffff);
    expect(out.positions.length).toBeGreaterThanOrEqual(800);
    expect(out.uvs.length).toBe(out.positions.length);
    out.begin();
    out.quad(SQUARE, 0xffffff);
    out.end();
    expect(out.positions.some((value, i) => i >= 8 && value !== 0)).toBe(false);
  });

  it('draws a limb as the hull of two circles, in whole and without a gap', () => {
    const out = new QuadWriter(COLORS);
    drawLimb(out, { x: 0, y: 0 }, 3, { x: 10, y: 0 }, 1, 0xffffff, 1, 1);
    const points = Array.from({ length: out.length * 4 }, (_, i) => ({ x: out.positions[2 * i], y: out.positions[2 * i + 1] }));
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    expect(Math.min(...ys)).toBeCloseTo(-3);
    expect(Math.max(...ys)).toBeCloseTo(3);
    expect(Math.min(...xs)).toBeLessThan(-2.8);
    expect(Math.max(...xs)).toBeGreaterThan(10.8);
    // Each piece begins on the side where the one before it ended.
    for (let i = 1; i < out.length; i++) expect([points[4 * i], points[4 * i + 3]]).toEqual([points[4 * i - 3], points[4 * i - 2]]);
  });

  it('writes a stamp again elsewhere, also a faded one and more than there is room for', () => {
    const part = new QuadWriter(COLORS);
    part.quad(SQUARE, 0xff8040);
    part.quad(SQUARE, 0xffffff, 1, 0.5);
    const stamp = part.stamp();
    const out = new QuadWriter(COLORS);
    for (let i = 0; i < 50; i++) out.append(stamp, 10 * i, 5, 1);
    out.append(stamp, 0, 0, 0.5);
    expect(out.length).toBe(102);
    expect([...out.positions.slice(98 * 8, 98 * 8 + 4)]).toEqual([491, 7, 493, 7]);
    const colorOf = (quad: number) => colorAt(out.uvs[quad * 8], out.uvs[quad * 8 + 1]);
    expect(colorOf(98)).toEqual([255, 128, 64, 255]);
    expect(colorOf(99)[3]).toBe(128);
    expect(colorOf(100)[3]).toBe(128);
    expect(colorOf(101)[3]).toBe(64);
  });
});
