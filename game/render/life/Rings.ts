/** Rings of rain on lakes and the sea: one mesh over the water, below all that is built, written only while it rains. */

import { BufferImageSource, Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import { SEA_LEVEL } from '../../core/Terrain';
import { TileType } from '../../core/Tile';
import type { CityView } from '../cityView';
import { screenToTileRaw } from '../IsoTransform';
import { hash01 } from '../visuals/polygon/buildingKit';
import type { View } from './carTraffic';

/** On a million px of the world in view, and most of all. */
const [MANY, MOST] = [420, 500];
const SECONDS = 0.9;
/** Half the picture, world px, and its steps: the ring widens and fades. */
const HALF = { x: 9, y: 4.5 } as const;
const STEPS = 8;
const CELL = { w: 36, h: 18 } as const;

function ringPicture(): Texture {
  const width = CELL.w * STEPS;
  const resource = new Uint8Array(width * CELL.h * 4);
  for (let step = 0; step < STEPS; step++) for (let y = 0; y < CELL.h; y++) for (let x = 0; x < CELL.w; x++) {
    const age = (step + 0.5) / STEPS;
    const away = Math.hypot((x + 0.5) / CELL.w * 2 - 1, (y + 0.5) / CELL.h * 2 - 1);
    const on = Math.max(0, 1 - Math.abs(away - (0.15 + 0.7 * age ** 0.7)) / 0.14) * (1 - age) ** 0.8;
    resource.fill(255 * on, (y * width + step * CELL.w + x) * 4, (y * width + step * CELL.w + x + 1) * 4);
  }
  return new Texture({ source: new BufferImageSource({ resource, width, height: CELL.h, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }) });
}

/** Is all of the tile below a point of the picture water, and no deck over it? */
export function isWater(city: CityView, x: number, y: number): boolean {
  const at = screenToTileRaw(x, y);
  const [tx, ty] = [Math.floor(at.x), Math.floor(at.y)];
  const terrain = city.getTerrain();
  if (tx < 0 || ty < 0 || tx >= terrain.getWidth() || ty >= terrain.getHeight() || city.getMap().getTile(tx, ty)?.type === TileType.ROAD) return false;
  return [0, 1].every((dx) => [0, 1].every((dy) => terrain.getVertexHeight(tx + dx, ty + dy) <= SEA_LEVEL));
}

export class Rings {
  private readonly positions = new Float32Array(MOST * 8);
  private readonly uvs = new Float32Array(MOST * 8);
  private readonly geometry: MeshGeometry;
  private readonly mesh: Mesh;
  /** The round that each one is in, and where. */
  private readonly rounds = new Int32Array(MOST).fill(-1);
  private clock = 0;

  constructor(parent: Container) {
    const indices = Uint32Array.from({ length: MOST * 6 }, (_, i) => Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]);
    this.geometry = new MeshGeometry({ positions: this.positions, uvs: this.uvs, indices });
    this.geometry.batchMode = 'no-batch';
    this.mesh = parent.addChild(new Mesh({ geometry: this.geometry, texture: ringPicture() }));
    this.mesh.alpha = 0;
  }

  /** `strength` 0..1; `light`: a tint for the hour. */
  render(city: CityView, strength: number, { left, top, right, bottom }: View, seconds: number, light: number): void {
    this.mesh.alpha = 0.55 * Math.min(1, strength * 3);
    if (strength === 0) return;
    this.mesh.tint = light;
    this.clock += seconds;
    const count = Math.min(MOST, (MANY * strength * (right - left) * (bottom - top)) / 1e6);
    for (let i = 0; i < MOST; i++) {
      const at = this.clock / SECONDS + hash01(i, 1, 71);
      const round = Math.floor(at);
      if (round !== this.rounds[i]) {
        this.rounds[i] = round;
        const [x, y] = [left + (right - left) * hash01(i, round, 72), top + (bottom - top) * hash01(i, round, 73)];
        const [w, h] = i < count && isWater(city, x, y) ? [HALF.x, HALF.y] : [0, 0];
        this.positions.set([x - w, y - h, x + w, y - h, x + w, y + h, x - w, y + h], i * 8);
      }
      const step = Math.floor((at - round) * STEPS);
      const [u0, u1] = [step / STEPS, (step + 1) / STEPS];
      this.uvs.set([u0, 0, u1, 0, u1, 1, u0, 1], i * 8);
    }
    this.geometry.getBuffer('aPosition').update();
    this.geometry.getBuffer('aUV').update();
  }

  destroy(): void {
    this.mesh.texture.destroy(true);
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}
