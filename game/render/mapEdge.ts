/**
 * The cut through the land along the two map edges that face the viewer. Pure: no Pixi.
 */

import { SEA_LEVEL } from '../core/Terrain';
import type { TerrainView } from './cityView';
import type { ScreenCoord } from '../types/coordinates';
import { projectTileCornerScreen } from './IsoTransform';

/** World px from sea level down to the lower edge of the cut, and to the bed of water cut open. */
export const EDGE_DEPTH = 40;
const WATER_DEPTH = 14;

export interface EdgeFace {
  side: 'south' | 'east';
  ground: 'earth' | 'water';
  /** Two corners on the land, left one first, then the two below them. */
  points: [ScreenCoord, ScreenCoord, ScreenCoord, ScreenCoord];
}

/** One face of earth for each tile along the two edges, and one of water over it where the tile's side is submerged. */
export function edgeFaces(terrain: TerrainView): EdgeFace[] {
  const width = terrain.getWidth();
  const height = terrain.getHeight();
  const faces: EdgeFace[] = [];
  const add = (side: EdgeFace['side'], ...vertices: [[number, number], [number, number]]) => {
    const heights = vertices.map(([vx, vy]) => terrain.getVertexHeight(vx, vy));
    const at = (i: 0 | 1, elevation: number, below: number): ScreenCoord => {
      const { x, y } = projectTileCornerScreen({ x: vertices[i][0], y: vertices[i][1] }, 'top', elevation);
      return { x, y: y + below };
    };
    // Measured from sea level, not from the land: so the lower edge runs straight along the map.
    const face = (ground: EdgeFace['ground'], depth: number) =>
      faces.push({ side, ground, points: [at(0, heights[0], 0), at(1, heights[1], 0), at(1, SEA_LEVEL, depth), at(0, SEA_LEVEL, depth)] });
    face('earth', EDGE_DEPTH);
    if (Math.max(...heights) <= SEA_LEVEL) face('water', WATER_DEPTH);
  };
  for (let x = 0; x < width; x++) add('south', [x, height], [x + 1, height]);
  for (let y = height; y > 0; y--) add('east', [width, y], [width, y - 1]);
  return faces;
}
