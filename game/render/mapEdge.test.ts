import { describe, expect, it } from 'vitest';
import { MAX_ELEVATION, Terrain } from '../core/Terrain';
import { projectTileCornerScreen } from './IsoTransform';
import { edgeFaces } from './mapEdge';

const WIDTH = 6;
const HEIGHT = 4;

/** Hills and water of every height along both edges. */
function land(): Terrain {
  const terrain = new Terrain(WIDTH, HEIGHT);
  for (let x = 0; x <= WIDTH; x++) terrain.unsafeSetVertexHeight(x, HEIGHT, [1, MAX_ELEVATION, 3, 0, 0, 0, 0][x]);
  for (let y = 0; y < HEIGHT; y++) terrain.unsafeSetVertexHeight(WIDTH, y, [2, 5, 0, 0][y]);
  return terrain;
}

describe('edgeFaces', () => {
  const faces = edgeFaces(land());
  const earth = faces.filter((face) => face.ground === 'earth');

  it('has a lower edge that runs straight along the map, however high the land is', () => {
    for (const side of ['south', 'east'] as const) {
      const floor = earth.filter((face) => face.side === side).flatMap(({ points }) => [points[3], points[2]]);
      const slope = side === 'south' ? 0.5 : -0.5;
      for (const { x, y } of floor) expect(y - floor[0].y).toBeCloseTo((x - floor[0].x) * slope, 9);
    }
  });

  it('follows the land without a gap from the left corner of the map to the right one', () => {
    expect(earth).toHaveLength(WIDTH + HEIGHT);
    for (let i = 1; i < earth.length; i++) {
      expect(earth[i].points[0]).toEqual(earth[i - 1].points[1]);
      expect(earth[i].points[3]).toEqual(earth[i - 1].points[2]);
    }
    expect(earth[0].points[0]).toEqual(projectTileCornerScreen({ x: 0, y: HEIGHT }, 'top', 1));
    expect(earth[WIDTH + HEIGHT - 1].points[1]).toEqual(projectTileCornerScreen({ x: WIDTH, y: 0 }, 'top', 2));
  });

  it('shows water, above its bed, only where the side of a tile is submerged', () => {
    const water = faces.filter((face) => face.ground === 'water');
    // Vertices 3 to 6 of the south edge and 4 to 2 of the east one.
    expect(water.map((face) => face.side)).toEqual(['south', 'south', 'south', 'east', 'east']);
    for (const { points } of water) {
      const below = earth.find((face) => face.points[0].x === points[0].x)!;
      expect(points.slice(0, 2)).toEqual(below.points.slice(0, 2));
      expect(points[3].y).toBeLessThan(below.points[3].y);
    }
  });
});
