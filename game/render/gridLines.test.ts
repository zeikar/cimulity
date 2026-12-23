import { describe, expect, it } from 'vitest';
import { Terrain } from '../core/Terrain';
import { projectTileCornerScreen } from './IsoTransform';
import { GRID_GROUNDS, gridLines, type GridLine } from './gridLines';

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
const written = (lines: GridLine[]) => lines.map((line) => JSON.stringify(line));

describe('gridLines', () => {
  it('has every tile side of a level map once', () => {
    const { flat, slope, rest } = gridLines(land());
    expect(flat).toHaveLength(2 * SIZE * (SIZE + 1));
    expect(new Set(written(flat)).size).toBe(flat.length);
    expect([slope, rest]).toEqual([[], []]);
  });

  it('closes level tiles, then even slopes, and keeps uneven ground and water for the last', () => {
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
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) expect(closed(3, x, y)).toBe(true);
    expect(GRID_GROUNDS.flatMap((ground) => lines[ground])).toHaveLength(2 * SIZE * (SIZE + 1));
  });
});
