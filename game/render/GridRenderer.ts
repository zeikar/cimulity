/**
 * The faint tile grid shown while a tool that acts on the ground is held.
 */

import { Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import type { Terrain } from '../core/Terrain';
import { GRID_GROUNDS, gridLines, type GridGround, type GridLine } from './gridLines';

/** Light, so that it cannot be taken for the shade of a slope. */
const LINE = { color: 0xffffff, alpha: 0.45, halfWidth: 0.5 } as const;

/** All lines in one mesh: thousands of Graphics strokes would take too long to build after a terrain edit. */
function lineGeometry(lines: ReadonlyArray<GridLine>): MeshGeometry {
  const positions = new Float32Array(lines.length * 8);
  const indices = new Uint32Array(lines.length * 6);
  lines.forEach(([a, b], i) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / length) * LINE.halfWidth;
    const ny = ((b.x - a.x) / length) * LINE.halfWidth;
    positions.set([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny], i * 8);
    indices.set([0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner), i * 6);
  });
  const geometry = new MeshGeometry({ positions, uvs: new Float32Array(positions.length), indices });
  // Pixi would batch a small one, on a map with few slopes, with the buildings, and every drag would slow down.
  geometry.batchMode = 'no-batch';
  return geometry;
}

export class GridRenderer {
  private meshes: Mesh[] = [];
  private shown: GridGround | null = null;
  private lastRev = -1;

  constructor(private readonly container: Container) {}

  /** Show the lines round `ground` and all better ground, or none for null. */
  setGround(ground: GridGround | null): void {
    this.shown = ground;
    this.applyShown();
  }

  /** The whole map at once, so that neither moving the view nor choosing a tool builds anything. */
  render(terrain: Terrain, rev: number): void {
    if (rev === this.lastRev) return;
    this.lastRev = rev;
    this.clear();
    const lines = gridLines(terrain);
    this.meshes = GRID_GROUNDS.map((ground) => new Mesh({ geometry: lineGeometry(lines[ground]), texture: Texture.WHITE, tint: LINE.color }));
    this.applyShown();
    this.container.addChild(...this.meshes);
  }

  private applyShown(): void {
    const last = this.shown === null ? -1 : GRID_GROUNDS.indexOf(this.shown);
    // Not `visible`: Pixi would then collect everything on the stage again.
    this.meshes.forEach((mesh, i) => { mesh.alpha = i <= last ? LINE.alpha : 0; });
  }

  private clear(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.destroy(true);
      mesh.destroy();
    }
    this.meshes = [];
  }

  destroy(): void {
    this.clear();
  }
}
