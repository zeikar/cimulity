/**
 * The faint tile grid shown while a tool that acts on the ground is held.
 */

import type { Container, Mesh } from 'pixi.js';
import type { CityView } from './cityView';
import { GRID_GROUNDS, gridLines, sidesInWalls, type GridGround, type GridLine } from './gridLines';
import { destroyQuadMesh, quadMesh } from './quadMesh';

/** Light, so that it cannot be taken for the shade of a slope. */
const LINE = { color: 0xffffff, alpha: 0.45 } as const;

/** Move the sides of the lines' quads to `halfWidth` from their middle, and those of the `hidden` ones onto each other. */
function setHalfWidth({ geometry }: Mesh, lines: GridLine[], halfWidth: number, hidden: ReadonlySet<number>): void {
  const { positions } = geometry;
  lines.forEach(([a, b, side], i) => {
    const k = (hidden.has(side) ? 0 : halfWidth) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    const nx = (a.y - b.y) * k;
    const ny = (b.x - a.x) * k;
    positions.set([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny], i * 8);
  });
  geometry.positions = positions; // Tells Pixi to send them.
}

export class GridRenderer {
  /** By ground, as the meshes. */
  private lines: GridLine[][] = [];
  private meshes: Mesh[] = [];
  private shown: GridGround | null = null;
  private lastRev = -1;
  private lastRevision = -1;
  private hidden: ReadonlySet<number> = new Set();
  /** `pixelsPerUnit` as last drawn, at most 1. */
  private scale = 0;
  /** Dark on snow. */
  private look: { color: number; alpha: number } = LINE;

  constructor(private readonly container: Container) {}

  showSeason(look: { color: number; alpha: number }): void {
    this.look = look;
    this.applyShown();
  }

  /** Show the lines round `ground` and all better ground, or none for null. */
  setGround(ground: GridGround | null): void {
    this.shown = ground;
    this.applyShown();
  }

  /** The whole map at once, so that neither moving the view nor choosing a tool builds anything. `revision` counts the changes of the city. `pixelsPerUnit`: of the screen, per world pixel. */
  render(city: CityView, revision: number, pixelsPerUnit: number): void {
    const rev = city.getTerrainRevision();
    const scale = Math.min(1, pixelsPerUnit);
    // Laid when a tool first shows it: a turn with Select in hand must not wait for lines that nobody sees.
    if (this.shown === null || (rev === this.lastRev && revision === this.lastRevision && scale === this.scale)) return;
    let isSame = rev === this.lastRev && scale === this.scale;
    if (rev !== this.lastRev || revision !== this.lastRevision) {
      const hidden = sidesInWalls(city);
      isSame &&= hidden.size === this.hidden.size && [...hidden].every((side) => this.hidden.has(side));
      this.hidden = hidden;
      this.lastRevision = revision;
    }
    if (isSame) return;
    if (rev !== this.lastRev) {
      this.lastRev = rev;
      this.clear();
      const lines = gridLines(city.getTerrain());
      this.lines = GRID_GROUNDS.map((ground) => lines[ground]);
      this.meshes = this.lines.map((group) => quadMesh(group.map(([a, b]) => [a, b, b, a]), LINE.color));
      this.container.addChild(...this.meshes);
    }
    this.scale = scale;
    // Never under one pixel of the screen: thinner lines fall between the samples of the
    // antialiasing, often all lines of one direction at once, and the grid turns into stripes.
    this.meshes.forEach((mesh, i) => setHalfWidth(mesh, this.lines[i], 0.5 / scale, this.hidden));
    this.applyShown();
  }

  private applyShown(): void {
    const last = this.shown === null ? -1 : GRID_GROUNDS.indexOf(this.shown);
    // Fainter far out, where the lines lie closer together.
    const alpha = this.look.alpha * Math.sqrt(this.scale);
    // Not `visible`: Pixi would then collect everything on the stage again.
    this.meshes.forEach((mesh, i) => { mesh.alpha = i <= last ? alpha : 0; mesh.tint = this.look.color; });
  }

  private clear(): void {
    this.meshes.forEach(destroyQuadMesh);
    this.meshes = [];
  }

  destroy(): void {
    this.clear();
  }
}
