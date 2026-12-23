/**
 * Many four-sided shapes in one colour as one mesh, for what covers the whole map and changes only with the terrain.
 */

import { Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { ScreenCoord } from '../types/coordinates';

export type Quad = readonly [ScreenCoord, ScreenCoord, ScreenCoord, ScreenCoord];

export function quadMesh(quads: ReadonlyArray<Quad>, color: number): Mesh {
  const positions = new Float32Array(quads.flatMap((quad) => quad.flatMap(({ x, y }) => [x, y])));
  const indices = new Uint32Array(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner)));
  const geometry = new MeshGeometry({ positions, uvs: new Float32Array(positions.length), indices });
  // Pixi would batch a small one with the buildings. That, or one Graphics instead of the mesh, slows every drag down.
  geometry.batchMode = 'no-batch';
  return new Mesh({ geometry, texture: Texture.WHITE, tint: color });
}

/** Mesh.destroy leaves the geometry. */
export function destroyQuadMesh(mesh: Mesh): void {
  mesh.geometry.destroy(true);
  mesh.destroy();
}
