/**
 * Many four-sided shapes in one colour as one mesh, for what covers the whole map and changes only with the terrain.
 */

import { Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { ScreenCoord } from '../types/coordinates';

export type Quad = readonly [ScreenCoord, ScreenCoord, ScreenCoord, ScreenCoord];

/** Of its two triangles. */
const CORNERS = [0, 1, 2, 0, 2, 3] as const;

/** `picture`: instead of one colour, a texture and where in it a point is. */
export function quadMesh(quads: ReadonlyArray<Quad>, color: number, picture?: { texture: Texture; uvs: Float32Array }): Mesh {
  // Plain loops: an edge has thousands of quads, and a list for each costs a large part of a frame.
  const positions = new Float32Array(quads.length * 8);
  const indices = new Uint32Array(quads.length * 6);
  for (let i = 0; i < quads.length; i++) {
    for (let corner = 0; corner < 4; corner++) {
      positions[i * 8 + corner * 2] = quads[i][corner].x;
      positions[i * 8 + corner * 2 + 1] = quads[i][corner].y;
    }
    for (let k = 0; k < 6; k++) indices[i * 6 + k] = i * 4 + CORNERS[k];
  }
  const geometry = new MeshGeometry({ positions, uvs: picture?.uvs ?? new Float32Array(positions.length), indices });
  // Pixi would batch a small one with the buildings. That, or one Graphics instead of the mesh, slows every drag down.
  geometry.batchMode = 'no-batch';
  return new Mesh({ geometry, texture: picture?.texture ?? Texture.WHITE, tint: color });
}

/** Mesh.destroy leaves the geometry. */
export function destroyQuadMesh(mesh: Mesh): void {
  mesh.geometry.destroy(true);
  mesh.destroy();
}
