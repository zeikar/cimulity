import { describe, expect, it } from 'vitest';
import { Terrain } from '../core/Terrain';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { projectTileCornerScreen } from './IsoTransform';
import { GRID_GROUNDS, gridLines, sidesInWalls, type GridLine } from './gridLines';

const SIZE = 5;

function land(heights: Record<string, number> = {}): Terrain {
  const terrain = new Terrain(SIZE, SIZE);
  for (const [at, height] of Object.entries(heights)) {
    const [vx, vy] = at.split(',').map(Number);
    terrain.unsafeSetVertexHeight(vx, vy, height);
  }
  return terrain;
}

/** The sides of tile (x, y) as gridLines writes them. */
function sidesOf(terrain: Terrain, x: number, y: number): string[] {
  const point = (vx: number, vy: number) => projectTileCornerScreen({ x: vx, y: vy }, 'top', terrain.getVertexHeight(vx, vy));
  return [
    [point(x, y), point(x + 1, y)], [point(x, y), point(x, y + 1)],
    [point(x + 1, y), point(x + 1, y + 1)], [point(x, y + 1), point(x + 1, y + 1)],
  ].map((line) => JSON.stringify(line));
}
const written = (lines: GridLine[]) => lines.map(([a, b]) => JSON.stringify([a, b]));

describe('gridLines', () => {
  it('has every tile side of a level map once', () => {
    const { flat, ...others } = gridLines(land());
    expect(flat).toHaveLength(2 * SIZE * (SIZE + 1));
    expect(new Set(written(flat)).size).toBe(flat.length);
    expect(others).toEqual({ slope: [], dry: [], water: [] });
  });

  it('closes level tiles, then even slopes, then all other land, and keeps water for the last', () => {
    // Row 0 rises evenly to the south at x < 2; one corner sticks out at (4, 1); a pond at (1..2, 4..5).
    const terrain = land({ '0,0': 2, '1,0': 2, '2,0': 2, '4,1': 2, '1,4': 0, '2,4': 0, '1,5': 0, '2,5': 0 });
    const lines = gridLines(terrain);
    const upTo = (n: number) => new Set(GRID_GROUNDS.slice(0, n).flatMap((ground) => written(lines[ground])));
    const closed = (n: number, x: number, y: number) => sidesOf(terrain, x, y).every((side) => upTo(n).has(side));
    expect(closed(1, 0, 1)).toBe(true); // level
    expect(closed(1, 0, 0)).toBe(false); // even slope
    expect(closed(2, 0, 0)).toBe(true);
    expect(closed(2, 1, 4)).toBe(false); // water
    // Between two uneven tiles.
    const side = sidesOf(terrain, 3, 0)[2];
    expect(upTo(2).has(side)).toBe(false);
    expect(closed(3, 3, 0)).toBe(true);
    // Between two tiles of water.
    expect(upTo(3).has(sidesOf(terrain, 1, 4)[0])).toBe(false);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) expect(closed(4, x, y)).toBe(true);
    expect(GRID_GROUNDS.flatMap((ground) => lines[ground])).toHaveLength(2 * SIZE * (SIZE + 1));
  });
});

describe('sidesInWalls', () => {
  /** Shops along a street that rises by a step before the first of them. */
  function street() {
    const world = new World(SIZE + 1, SIZE + 1, { regenerate: false });
    for (let vy = 0; vy <= SIZE + 1; vy++) for (let vx = 0; vx <= SIZE + 1; vx++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vx < 3 ? 1 : 2);
    for (let x = 0; x <= SIZE; x++) world.getMap().setTile(x, 2, createTile(x, 2, TileType.ROAD));
    for (const x of [2, 3, 4]) {
      world.getMap().setTile(x, 3, createTile(x, 3, TileType.ZONE_COMMERCIAL));
      world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [{ x, y: 3 }], anchor: { x, y: 3 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { x, y: 3, w: 1, h: 1 } });
    }
    return world;
  }

  it('are those of a lot that does not lie on the ground, but not at free land', () => {
    const world = street();
    const hidden = sidesInWalls(world);
    const lines = GRID_GROUNDS.flatMap((ground) => gridLines(world.getTerrain())[ground]);
    const at = (vx: number, vy: number) => world.getTerrain().getVertexHeight(vx, vy);
    const line = (a: [number, number], b: [number, number]) => JSON.stringify([a, b].map(([x, y]) => projectTileCornerScreen({ x, y }, 'top', at(x, y))));
    // The floor of the first lies at 1.5. To its left and before it is free land.
    expect(new Set(written(lines.filter(([, , side]) => hidden.has(side))))).toEqual(new Set([line([2, 3], [3, 3]), line([3, 3], [3, 4])]));
  });

  it('are none where all lots lie on the ground', () => {
    const world = street();
    for (let vy = 0; vy <= SIZE + 1; vy++) for (let vx = 0; vx <= SIZE + 1; vx++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 1);
    expect(sidesInWalls(world).size).toBe(0);
  });
});
