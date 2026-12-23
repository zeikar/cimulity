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

export class QuadWriter {
  positions = new Float32Array(64 * 8);
  uvs = new Float32Array(64 * 8);
  private used = 0;

  constructor(private readonly colors: readonly number[]) {}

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
