/**
 * Draws the cut through the land along the two map edges that face the viewer.
 */

import type { Container, Mesh } from 'pixi.js';
import type { TerrainView } from './cityView';
import { edgeFaces } from './mapEdge';
import { destroyQuadMesh, quadMesh } from './quadMesh';

/** Water after the earth it covers. The south side has the light, as slopes that fall to the south do. */
const LAYERS = [
  { side: 'south', ground: 'earth', color: 0x9a7350 },
  { side: 'east', ground: 'earth', color: 0x735338 },
  { side: 'south', ground: 'water', color: 0x06408a },
  { side: 'east', ground: 'water', color: 0x043266 },
] as const;

export class MapEdgeRenderer {
  private meshes: Mesh[] = [];
  private lastRev = -1;

  constructor(private readonly container: Container) {}

  /** Both edges at once: apart from the tiles, so that culling a tile cannot take away a face still in view. */
  render(terrain: TerrainView, rev: number): void {
    if (rev === this.lastRev) return;
    this.lastRev = rev;
    this.destroy();
    const faces = edgeFaces(terrain);
    this.meshes = LAYERS.map(({ side, ground, color }) =>
      quadMesh(faces.filter((face) => face.side === side && face.ground === ground).map((face) => face.points), color));
    this.container.addChild(...this.meshes);
  }

  destroy(): void {
    this.meshes.forEach(destroyQuadMesh);
    this.meshes = [];
  }
}
