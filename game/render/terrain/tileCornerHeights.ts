import { ELEVATION_HEIGHT, MAX_ELEVATION } from "@/game/core/Terrain";
import type { TerrainView } from "../cityView";

export type CornerHeights = {
  topH: number;
  rightH: number;
  bottomH: number;
  leftH: number;
};

/** Height of the corners of the ground; beyond the map the land goes on as at its edge. */
export function endlessHeights(terrain: TerrainView): (vx: number, vy: number) => number {
  const [width, height] = [terrain.getWidth(), terrain.getHeight()];
  return (vx, vy) => terrain.getVertexHeight(Math.min(width, Math.max(0, vx)), Math.min(height, Math.max(0, vy)));
}

/**
 * Computes the four diamond-corner heights for a tile at (x, y).
 *
 * Vertex-smooth mode stores shared corner heights directly:
 *   topH    = vertex (x, y)
 *   rightH  = vertex (x + 1, y)
 *   bottomH = vertex (x + 1, y + 1)
 *   leftH   = vertex (x, y + 1)
 */
export function tileCornerHeights(terrain: TerrainView, x: number, y: number): CornerHeights {
  return terrain.getTileCornerHeights(x, y);
}

/** Of the ground at a point of a tile. `height`: of its corners, counted in tiles from its top one. */
export function heightOn(height: (dx: number, dy: number) => number, u: number, v: number): number {
  const [x, y] = [Math.floor(u), Math.floor(v)];
  const [tx, ty] = [u - x, v - y];
  return (height(x, y) * (1 - tx) + height(x + 1, y) * tx) * (1 - ty) + (height(x, y + 1) * (1 - tx) + height(x + 1, y + 1) * tx) * ty;
}

/** Px down the picture for a tile towards the viewer, and the tiles up to which the highest land can cover the lowest. */
const DOWN = 32;
const COVERS = Math.ceil((MAX_ELEVATION * ELEVATION_HEIGHT) / DOWN);

/** Does land that is nearer to the viewer cover this point of a tile of the picture? The ground does so itself where it falls away by 3 steps or more. */
export function isGroundHidden(height: (dx: number, dy: number) => number, u: number, v: number): boolean {
  const own = heightOn(height, u, v);
  const isCovered = (ahead: number) => (heightOn(height, u + ahead, v + ahead) - own) * ELEVATION_HEIGHT > ahead * DOWN;
  if (isCovered(0.01)) return true;
  // The ground is nearly always highest at the edges of the tiles: a saddle can be a little higher between them.
  for (let edge = 1; edge <= COVERS; edge++) if (isCovered(edge + Math.floor(u) - u) || isCovered(edge + Math.floor(v) - v)) return true;
  return false;
}
