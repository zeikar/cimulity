/**
 * Draws the cut through the land along the two map edges that face the viewer.
 */

import { Graphics, type Container } from 'pixi.js';
import type { Terrain } from '../core/Terrain';
import { edgeFaces } from './mapEdge';

/** The south side has the light, as slopes that fall to the south do. */
const COLORS = {
  south: { earth: 0x9a7350, water: 0x06408a },
  east: { earth: 0x735338, water: 0x043266 },
} as const;

export class MapEdgeRenderer {
  private readonly gfx = new Graphics();
  private lastRev = -1;

  constructor(container: Container) {
    container.addChild(this.gfx);
  }

  /** Both edges at once: apart from the tiles, so that culling a tile cannot take away a face still in view. */
  render(terrain: Terrain, rev: number): void {
    if (rev === this.lastRev) return;
    this.lastRev = rev;
    this.gfx.clear();
    for (const { side, ground, points } of edgeFaces(terrain)) {
      this.gfx.poly(points).fill(COLORS[side][ground]);
    }
  }

  destroy(): void {
    this.gfx.destroy();
  }
}
