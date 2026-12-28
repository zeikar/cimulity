/**
 * Rain or snow over the window: one mesh of its own for each, whose points are written in every frame in which it falls. Flakes and
 * drops stay over the same land while the map is dragged, and a new one comes in where one leaves the window.
 */

import { BufferImageSource, Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import { decoHash } from '../visuals/polygon/decorationPlacement';
import type { View } from './carTraffic';

interface Kind {
  /** On a million px of the window, and most of all. */
  many: number;
  most: number;
  /** Px of the window: in a second down and sideways, and the sway. */
  down: number;
  side: number;
  sway: number;
  /** Half of the picture, px of the window: across, and along the way it falls. */
  half: readonly [number, number];
  alpha: number;
  /** Its size at the farthest zoom of all: from there on it grows to 1 at zoom 1. */
  far: number;
  picture: () => Texture;
}

function pictureOf(width: number, height: number, at: (x: number, y: number) => readonly [white: number, shade: number], shadeColor: number): Texture {
  const resource = new Uint8Array(width * height * 4);
  const shade = [16, 8, 0].map((shift) => ((shadeColor >> shift) & 255) / 255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [white, dark] = at(x + 0.5 - width / 2, y + 0.5 - height / 2);
    resource.set([...shade.map((c) => 255 * (white + dark * c)), 255 * (white + dark)], (y * width + x) * 4);
  }
  return new Texture({ source: new BufferImageSource({ resource, width, height, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }) });
}
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** A white dot 7 px in radius, and a shade up to 11 px from the middle, so that it shows before snow and pale pavement as well. */
export const SNOW: Kind = {
  many: 300, most: 900, down: 46, side: 10, sway: 7, half: [4.35, 4.35], alpha: 0.95, far: 1,
  picture: () => pictureOf(24, 24, (x, y) => {
    const away = Math.hypot(x, y);
    const white = clamp((7 - away) / 3.5);
    return [white, (1 - white) * 0.4 * clamp((11 - away) / 5)];
  }, 0x5c74a0),
};
/** A stroke that is brightest near its lower end, with the same shade on both sides. */
export const RAIN: Kind = {
  many: 950, most: 2200, down: 640, side: -170, sway: 0, half: [1.8, 22], alpha: 0.75, far: 0.45,
  picture: () => pictureOf(8, 64, (x, y) => {
    const along = clamp((y + 32) / 48) ** 1.5 * clamp((32 - y) / 8);
    const white = along * clamp(1.9 - Math.abs(x));
    return [white, (along - white) * 0.45 * clamp((4 - Math.abs(x)) / 1.5)];
  }, 0x4a6088),
};

const MARGIN = 20;
const share = (i: number, salt: number): number => (decoHash(i, salt, 53) % 10007) / 10007;
const wrap = (n: number, size: number): number => ((n % size) + size) % size;

export class Downfall {
  /** Each one: size and speed, for the near ones are larger and faster; its place; its swing. */
  private readonly drops: { near: number; x: number; y: number; swing: number }[];
  private readonly positions: Float32Array;
  private readonly geometry: MeshGeometry;
  private readonly mesh: Mesh;
  private clock = 0;
  /** Those that have a size. */
  private used = 0;

  constructor(parent: Container, private readonly kind: Kind) {
    const { most } = kind;
    this.drops = Array.from({ length: most }, (_, i) => ({ near: 0.55 + 0.75 * share(i, 1) ** 2, x: share(i, 2), y: share(i, 3), swing: 0.7 + share(i, 4) }));
    this.positions = new Float32Array(most * 8);
    const uvs = Float32Array.from({ length: most * 8 }, (_, i) => [0, 0, 1, 0, 1, 1, 0, 1][i % 8]);
    const indices = Uint32Array.from({ length: most * 6 }, (_, i) => Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]);
    this.geometry = new MeshGeometry({ positions: this.positions, uvs, indices });
    this.geometry.batchMode = 'no-batch';
    this.mesh = new Mesh({ geometry: this.geometry, texture: kind.picture() });
    this.mesh.alpha = 0;
    parent.addChild(this.mesh);
  }

  /** `strength` 0..1; `light`: a tint for the hour. */
  render(strength: number, { left, top, right, bottom, zoom }: View, seconds: number, light: number): void {
    const { many, most, down, side, sway, half: [across, along], alpha, far } = this.kind;
    const grown = (far + (1 - far) * Math.min(1, zoom)) / zoom;
    const [width, height] = [(right - left) * zoom + 2 * MARGIN, (bottom - top) * zoom + 2 * MARGIN];
    const count = Math.min(most, Math.round((many * strength * width * height) / 1e6));
    // Not `visible`: Pixi would collect everything on the stage again.
    this.mesh.alpha = count === 0 ? 0 : alpha;
    if (count === 0 && this.used === 0) return;
    this.mesh.tint = light;
    this.clock += seconds;
    // What falls fast lies along its way.
    const speed = Math.hypot(down, side);
    const [wx, wy] = sway === 0 ? [side / speed, down / speed] : [0, 1];
    for (let i = 0; i < Math.max(count, this.used); i++) {
      const { near, x, y, swing } = this.drops[i];
      const cx = left + (wrap(x * width + this.clock * side * near + Math.sin(this.clock * swing + i) * sway - left * zoom, width) - MARGIN) / zoom;
      const cy = top + (wrap(y * height + this.clock * down * near - top * zoom, height) - MARGIN) / zoom;
      const size = i < count ? near * grown : 0;
      const [ax, ay, lx, ly] = [across * size * wy, -across * size * wx, along * size * wx, along * size * wy];
      this.positions.set([cx - ax - lx, cy - ay - ly, cx + ax - lx, cy + ay - ly, cx + ax + lx, cy + ay + ly, cx - ax + lx, cy - ay + ly], i * 8);
    }
    // Only so many bytes: on a phone most of them are never used.
    this.geometry.getBuffer('aPosition').update(Math.max(count, this.used) * 32);
    this.used = count;
  }

  destroy(): void {
    this.mesh.texture.destroy(true);
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}
