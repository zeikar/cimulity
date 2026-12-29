import { describe, expect, it } from 'vitest';
import { MAX_ELEVATION, Terrain } from '../core/Terrain';
import { projectTileCornerScreen } from './IsoTransform';
import { EDGE_LAYERS, edgeFaces, edgeQuads, type EdgeLayer } from './mapEdge';

const ROCK_LAYERS: readonly EdgeLayer[] = ['rock', 'rockLine'];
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

describe('edgeQuads', () => {
  /** Long enough for stones and roots: a flat meadow, a lake in the middle of each edge, and rock at the left end. */
  const size = 64;
  const terrain = new Terrain(size, size);
  const HIGH = 2;
  for (let i = 0; i <= size; i++) {
    const height = i >= 30 && i <= 40 ? 0 : i === 29 || i === 41 ? 1 : HIGH;
    terrain.unsafeSetVertexHeight(i, size, i < 4 ? 6 : height);
    terrain.unsafeSetVertexHeight(size, i, height);
  }
  const faces = edgeFaces(terrain);
  const sides = edgeQuads(faces);
  const both = (layer: EdgeLayer) => [...sides.south[layer], ...sides.east[layer]];
  const upper = (layer: EdgeLayer) => both(layer).flatMap(([a, b]) => [a, b]);
  const lower = (layer: EdgeLayer) => both(layer).flatMap(([, , c, d]) => [c, d]);
  /** Px below the land. */
  const below = ({ x, y }: { x: number; y: number }) => {
    const face = faces.find(({ points: [a, b] }) => x >= a.x - 1e-9 && x <= b.x + 1e-9)!;
    const [a, b] = face.points;
    return y - (a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
  };
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

  it('has all layers on both sides, the same again for the same land', () => {
    for (const layer of EDGE_LAYERS) for (const side of ['south', 'east'] as const) {
      // Rock is only at the left end.
      if (side === 'east' && ROCK_LAYERS.includes(layer)) expect(sides[side][layer]).toEqual([]);
      else expect(sides[side][layer].length, `${side} ${layer}`).toBeGreaterThan(0);
    }
    expect(edgeQuads(edgeFaces(terrain))).toEqual(sides);
  });

  it('waves a few px round the straight lower edge, and runs on without a gap over the corner', () => {
    const straight = faces.filter(({ ground }) => ground === 'earth');
    const off = lower('earth').map(({ x, y }) => {
      const [, , c, d] = straight.find(({ points }) => x >= points[3].x - 1e-9 && x <= points[2].x + 1e-9)!.points;
      return y - (d.y + ((c.y - d.y) * (x - d.x)) / (c.x - d.x));
    });
    expect(spread(off)).toBeGreaterThan(2);
    for (const px of off) expect(Math.abs(px)).toBeLessThan(3);
    for (const layer of ['earth', 'lower', 'lowest', 'line'] as const) {
      const quads = both(layer);
      for (let i = 1; i < quads.length; i++) {
        expect(quads[i][0].y).toBeCloseTo(quads[i - 1][1].y, 9);
        expect(quads[i][3].y).toBeCloseTo(quads[i - 1][2].y, 9);
      }
    }
  });

  it('has two deeper layers of uneven thickness, one always above the other', () => {
    const [first, second] = [upper('lower'), upper('lowest')];
    first.forEach(({ y }, i) => expect(second[i].y).toBeGreaterThan(y + 3));
    expect(spread(first.map(({ y }, i) => second[i].y - y))).toBeGreaterThan(4);
  });

  it('lets grass hang a few px over the edge, but not over a beach, water or rock', () => {
    const deep = lower('grass').map(below);
    expect(Math.max(...deep)).toBeLessThan(10);
    expect(spread(deep)).toBeGreaterThan(4);
    const [left, right] = [projectTileCornerScreen({ x: 30, y: size }, 'top', 0).x, projectTileCornerScreen({ x: 40, y: size }, 'top', 0).x];
    const rocky = projectTileCornerScreen({ x: 3, y: size }, 'top', 0).x;
    for (const { x } of upper('grass')) expect((x > left && x < right) || x < rocky).toBe(false);
  });

  it('has rock on top of the earth where the land is so high, as thick as a ledge, with a line below it', () => {
    const [rock, line] = [lower('rock'), lower('rockLine')];
    const thick = rock.map(below);
    expect(Math.max(...thick)).toBeGreaterThan(8);
    expect(Math.max(...thick)).toBeLessThan(12);
    rock.forEach(({ x, y }, i) => {
      const under = line[i].y - y;
      expect(line[i].x).toBe(x);
      if (thick[i] > 0.1) expect(under).toBeGreaterThan(1);
    });
    // The land falls from 6 steps to 2 between the corners 3 and 4 of the south edge.
    const end = projectTileCornerScreen({ x: 3.4, y: size }, 'top', 0).x;
    for (const quad of both('rock')) for (const { x } of quad) expect(x).toBeLessThan(end + 5);
  });

  it('has sand under all water, whose bed rises to the beach at both ends', () => {
    const [bed, sand] = [lower('water'), upper('sand')];
    for (const { x, y } of bed) expect(sand.some((point) => Math.abs(point.x - x) < 1e-9 && Math.abs(point.y - y) < 1e-9)).toBe(true);
    const deep = sides.south.water.flatMap(([, , c, d]) => [d, c]).map(below);
    expect([deep[0], deep[deep.length - 1]].map((px) => Math.abs(px) < 1e-6)).toEqual([true, true]);
    expect(Math.max(...deep)).toBeGreaterThan(12);
  });

  it('keeps stones in the earth, off the grass and the water and above the lower edge', () => {
    const floor = lower('earth');
    for (const quad of both('stoneLine')) for (const point of quad) {
      expect(below(point)).toBeGreaterThan(5);
      const near = floor.reduce((a, b) => (Math.abs(b.x - point.x) < Math.abs(a.x - point.x) ? b : a));
      expect(point.y).toBeLessThan(near.y + 5);
    }
  });

  it('lets water at the edge of the map run on', () => {
    const wet = new Terrain(4, 4);
    for (let i = 0; i <= 4; i++) for (const [x, y] of [[i, 4], [4, i]]) wet.unsafeSetVertexHeight(x, y, 0);
    const { south, east } = edgeQuads(edgeFaces(wet));
    for (const [a, b, c, d] of [...south.water, ...east.water]) expect(Math.min(c.y - b.y, d.y - a.y)).toBeGreaterThan(12);
    expect([south.grass, east.grass]).toEqual([[], []]);
  });
});
