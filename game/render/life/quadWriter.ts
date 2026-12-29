/**
 * Coloured quads for a mesh that is written again every frame.
 *
 * Pixi's meshes have no colour per vertex, so the colour comes from a small picture of all colours: along it lie the
 * colours, each from dark to full, and across it the opacity. The card blends between its pixels, so every shade and
 * opacity in between is there too.
 */

import type { ScreenCoord } from '../../types/coordinates';
import { shadeColor } from '../visuals/polygon/cubePalette';

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

const DARKEST = 0.5;

/** RGBA pixels, premultiplied: two columns (dark, full) per colour and two rows (clear, solid). */
export function colorPicture(colors: readonly number[]): { pixels: Uint8Array; width: number; height: number } {
  const width = colors.length * 2;
  const pixels = new Uint8Array(width * 2 * 4);
  colors.forEach((color, i) => {
    [shadeColor(color, DARKEST), color].forEach((c, column) => {
      pixels.set([c >> 16, (c >> 8) & 255, c & 255, 255], (width + i * 2 + column) * 4);
    });
  });
  return { pixels, width, height: 2 };
}

/** Quads that were worked out once. */
export interface Stamp { positions: Float32Array; uvs: Float32Array }

export class QuadWriter {
  positions = new Float32Array(64 * 8);
  uvs = new Float32Array(64 * 8);
  private used = 0;

  constructor(readonly colors: readonly number[]) {}

  /** Quads written since `begin`. */
  get length(): number {
    return this.used / 8;
  }

  /** Start again with an empty mesh. */
  begin(): void {
    this.used = 0;
  }

  /** `color` must be one of the colours of the writer; `shade` is its brightness, 0.5..1. */
  quad(points: readonly ScreenCoord[], color: number, shade = 1, opacity: number | readonly number[] = 1): void {
    if (this.used === this.positions.length) this.grow();
    const u = (this.colors.indexOf(color) * 2 + 0.5 + clamp01((shade - DARKEST) / (1 - DARKEST))) / (this.colors.length * 2);
    for (let i = 0; i < 4; i++) {
      this.positions[this.used] = points[i].x;
      this.uvs[this.used++] = u;
      this.positions[this.used] = points[i].y;
      this.uvs[this.used++] = (0.5 + (typeof opacity === 'number' ? opacity : opacity[i])) / 2;
    }
  }

  /** All quads of a `stamp` with the same colours, moved to `x`, `y`. */
  append(stamp: Stamp, x: number, y: number, opacity: number): void {
    const { used } = this;
    const { length } = stamp.positions;
    while (used + length > this.positions.length) this.grow();
    // In locals, because this runs for some ten thousand points in a frame.
    const { positions, uvs } = this;
    const [from, look] = [stamp.positions, stamp.uvs];
    uvs.set(look, used);
    for (let i = 0; i < length; i += 2) {
      positions[used + i] = x + from[i];
      positions[used + i + 1] = y + from[i + 1];
    }
    if (opacity < 1) for (let i = 1; i < length; i += 2) uvs[used + i] = 0.25 + (look[i] - 0.25) * opacity;
    this.used += length;
  }

  /** What was written since `begin`, to be written again at other places. */
  stamp(): Stamp {
    return { positions: this.positions.slice(0, this.used), uvs: this.uvs.slice(0, this.used) };
  }

  get isEmpty(): boolean {
    return this.used === 0;
  }

  /** Quads left over from the last frame shrink to nothing. */
  end(): void {
    this.positions.fill(0, this.used);
  }

  private grow(): void {
    const [positions, uvs] = [this.positions, this.uvs];
    this.positions = new Float32Array(positions.length * 2);
    this.uvs = new Float32Array(uvs.length * 2);
    this.positions.set(positions);
    this.uvs.set(uvs);
  }
}

/** The rim of the hull of two circles, on the screen. */
export function limbRim(from: ScreenCoord, r0: number, to: ScreenCoord, r1: number): ScreenCoord[] {
  const size = Math.max(r0, r1), corners = size > 2 ? 6 : size > 1 ? 4 : 3;
  const way = Math.atan2(to.y - from.y, to.x - from.x);
  const half = ({ x, y }: ScreenCoord, r: number, start: number) => Array.from({ length: corners }, (_, i) => {
    const angle = start + (Math.PI * i) / (corners - 1);
    return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
  });
  return [...half(from, r0, way + Math.PI / 2), ...half(to, r1, way - Math.PI / 2)];
}

/** The same, filled. */
export function drawLimb(out: QuadWriter, from: ScreenCoord, r0: number, to: ScreenCoord, r1: number, color: number, shade: number, opacity: number): void {
  const rim = limbRim(from, r0, to, r1);
  for (let i = 0, last = rim.length - 1; i < rim.length / 2 - 1; i++) out.quad([rim[i], rim[i + 1], rim[last - 1 - i], rim[last - i]], color, shade, opacity);
}
