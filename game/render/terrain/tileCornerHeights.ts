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
