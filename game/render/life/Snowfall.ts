/**
 * Falling snow over the window: one mesh of its own, whose points are written in every frame in which it snows. The flakes stay
 * over the same land while the map is dragged, and a new one comes in where one leaves the window.
 */

import { BufferImageSource, Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import { decoHash } from '../visuals/polygon/decorationPlacement';
import type { View } from './carTraffic';

/** Flakes on a million px of the window, and most of all. */
const MANY = 300;
const MOST = 900;
/** Px of the window: in a second down and sideways, the sway, and half the width of the picture of a flake. */
const [DOWN, SIDE, SWAY, HALF] = [46, 10, 7, 4.35];
const MARGIN = 20;

const share = (i: number, salt: number): number => (decoHash(i, salt, 53) % 10007) / 10007;
/** Each flake: size and speed, for the near ones are larger and faster; its place; its swing. */
const FLAKES = Array.from({ length: MOST }, (_, i) => ({ near: 0.55 + 0.75 * share(i, 1) ** 2, x: share(i, 2), y: share(i, 3), swing: 0.7 + share(i, 4) }));
const wrap = (n: number, size: number): number => ((n % size) + size) % size;

/** Round a flake, so that it shows before snow and pale pavement as well. */
const SHADE = [0x5c, 0x74, 0xa0].map((c) => c / 255);
const SHADE_ALPHA = 0.4;

/** A white dot 7 px in radius, and its shade up to 11 px from the middle. */
function flakePicture(): Texture {
  const size = 24;
  const resource = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const away = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
    const white = Math.min(1, Math.max(0, (7 - away) / 3.5));
    const shade = (1 - white) * SHADE_ALPHA * Math.min(1, Math.max(0, (11 - away) / 5));
    resource.set([...SHADE.map((c) => 255 * (white + shade * c)), 255 * (white + shade)], (y * size + x) * 4);
  }
  return new Texture({ source: new BufferImageSource({ resource, width: size, height: size, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }) });
}

export class Snowfall {
  private readonly positions = new Float32Array(MOST * 8);
  private readonly geometry: MeshGeometry;
  private readonly mesh: Mesh;
  private clock = 0;
  /** Flakes that have a size. */
  private used = 0;

  constructor(parent: Container) {
    const uvs = Float32Array.from({ length: MOST * 8 }, (_, i) => [0, 0, 1, 0, 1, 1, 0, 1][i % 8]);
    const indices = Uint32Array.from({ length: MOST * 6 }, (_, i) => Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]);
    this.geometry = new MeshGeometry({ positions: this.positions, uvs, indices });
    this.geometry.batchMode = 'no-batch';
    this.mesh = new Mesh({ geometry: this.geometry, texture: flakePicture() });
    this.mesh.alpha = 0;
    parent.addChild(this.mesh);
  }

  /** `strength` 0..1; `light`: a tint for the hour. */
  render(strength: number, { left, top, right, bottom, zoom }: View, seconds: number, light: number): void {
    const [width, height] = [(right - left) * zoom + 2 * MARGIN, (bottom - top) * zoom + 2 * MARGIN];
    const count = Math.min(MOST, Math.round((MANY * strength * width * height) / 1e6));
    // Not `visible`: Pixi would collect everything on the stage again.
    this.mesh.alpha = count === 0 ? 0 : 0.95;
    if (count === 0 && this.used === 0) return;
    this.mesh.tint = light;
    this.clock += seconds;
    for (let i = 0; i < Math.max(count, this.used); i++) {
      const { near, x, y, swing } = FLAKES[i];
      const cx = left + (wrap(x * width + this.clock * SIDE * near + Math.sin(this.clock * swing + i) * SWAY - left * zoom, width) - MARGIN) / zoom;
      const cy = top + (wrap(y * height + this.clock * DOWN * near - top * zoom, height) - MARGIN) / zoom;
      const r = i < count ? (HALF * near) / zoom : 0;
      this.positions.set([cx - r, cy - r, cx + r, cy - r, cx + r, cy + r, cx - r, cy + r], i * 8);
    }
    this.used = count;
    this.geometry.getBuffer('aPosition').update();
  }

  destroy(): void {
    this.mesh.texture.destroy(true);
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}
