/**
 * The faint tile grid shown while a tool that acts on the ground is held.
 */

import type { Container, Mesh } from 'pixi.js';
import type { Terrain } from '../core/Terrain';
import { GRID_GROUNDS, gridLines, type GridGround, type GridLine } from './gridLines';
import { destroyQuadMesh, quadMesh, type Quad } from './quadMesh';

/** Light, so that it cannot be taken for the shade of a slope. */
const LINE = { color: 0xffffff, alpha: 0.45, halfWidth: 0.5 } as const;

function lineQuad([a, b]: GridLine): Quad {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = (-(b.y - a.y) / length) * LINE.halfWidth;
  const ny = ((b.x - a.x) / length) * LINE.halfWidth;
  return [{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }];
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
    this.meshes = GRID_GROUNDS.map((ground) => quadMesh(lines[ground].map(lineQuad), LINE.color));
    this.applyShown();
    this.container.addChild(...this.meshes);
  }

  private applyShown(): void {
    const last = this.shown === null ? -1 : GRID_GROUNDS.indexOf(this.shown);
    // Not `visible`: Pixi would then collect everything on the stage again.
    this.meshes.forEach((mesh, i) => { mesh.alpha = i <= last ? LINE.alpha : 0; });
  }

  private clear(): void {
    this.meshes.forEach(destroyQuadMesh);
    this.meshes = [];
  }

  destroy(): void {
    this.clear();
  }
}
