import { describe, expect, it } from 'vitest';
import { MAP_KINDS } from '../core/mapKinds';
import { SEA_LEVEL } from '../core/Terrain';
import { World } from '../core/World';
import { frozenCorners } from './frozenLakes';

const SIZE = 12;
/** `~` water, else land. */
function land(...wet: (readonly [x: number, y: number])[]): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (const [x, y] of wet) world.getTerrain().unsafeSetVertexHeight(x, y, SEA_LEVEL);
  return world;
}
/** The four corners of a tile that is drawn as water. */
const tile = (x: number, y: number) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] as const;
const frozenAt = (world: World) => {
  const frozen = frozenCorners(world.getTerrain());
  return (x: number, y: number) => frozen[y * (world.getMap().getWidth() + 1) + x] === 1;
};

describe('frozenCorners', () => {
  it('has the lakes that lie wholly on the map, and no land', () => {
    const isFrozen = frozenAt(land([3, 3], [4, 3], [4, 4], [8, 8]));
    expect([[3, 3], [4, 3], [4, 4], [8, 8]].every(([x, y]) => isFrozen(x, y))).toBe(true);
    expect([[2, 3], [3, 4], [5, 5], [0, 0]].some(([x, y]) => isFrozen(x, y))).toBe(false);
  });

  it('leaves open what reaches any edge, also round a corner of a tile', () => {
    for (const edge of [[0, 5], [SIZE, 5], [5, 0], [5, SIZE]] as const) {
      const along = Array.from({ length: SIZE + 1 }, (_, i) => i).slice(...(Math.min(...edge) === 0 ? [0, 7] : [6, SIZE + 1]));
      const toEdge = along.flatMap((i) => [5, 6].map((j): readonly [number, number] => (edge[0] === 5 ? [j, i] : [i, j])));
      // The tile at 6,6 has only a corner in common with those before it, or a side.
      const isFrozen = frozenAt(land(...toEdge, ...tile(6, 6), ...tile(7, 7), ...tile(10, 10)));
      expect([...toEdge, ...tile(6, 6), ...tile(7, 7)].some(([x, y]) => isFrozen(x, y))).toBe(false);
      expect(tile(10, 10).every(([x, y]) => isFrozen(x, y))).toBe(true);
    }
  });

  it('freezes a lake that only a beach joins to open water: a row of wet corners has no water on it', () => {
    const [open, lake] = [tile(0, 5), tile(5, 5)];
    for (const beach of [[[2, 5], [3, 5], [4, 5]], [[2, 6], [2, 7], [3, 7], [4, 7], [5, 7]]] as const) {
      const isFrozen = frozenAt(land(...open, ...beach, ...lake));
      expect(open.some(([x, y]) => isFrozen(x, y))).toBe(false);
      expect(lake.every(([x, y]) => isFrozen(x, y))).toBe(true);
    }
    // One that reaches the edge by itself has no ice there either.
    expect(frozenAt(land([0, 5], [1, 5]))(0, 5)).toBe(false);
  });

  it('follows the land: a dam makes a lake of a bay', () => {
    const bay = land(...tile(0, 5), ...tile(1, 5), ...tile(2, 5), ...tile(3, 5));
    expect(frozenAt(bay)(3, 5)).toBe(false);
    bay.getTerrain().unsafeSetVertexHeight(1, 5, SEA_LEVEL + 1);
    expect(frozenAt(bay)(3, 5)).toBe(true);
  });

  it('has no sea and no river on any kind of land, but the lakes of the land of lakes', () => {
    const lakes = MAP_KINDS.map((kind) => {
      let some = 0;
      for (let seed = 1; seed <= 5; seed++) {
        const world = new World(64, 64, { regenerate: false });
        world.regenerateTerrain(seed, kind);
        const isFrozen = frozenAt(world);
        // Water tiles that no other tile of water joins to the edge, counted by their sides and corners.
        const isWater = (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && Math.max(...Object.values(world.getTerrain().getTileCornerHeights(x, y))) <= SEA_LEVEL;
        const seen = new Set<string>();
        const visit = (x: number, y: number) => {
          for (const todo = [[x, y]]; todo.length > 0;) {
            const [cx, cy] = todo.pop()!;
            if (!isWater(cx, cy) || seen.has(`${cx},${cy}`)) continue;
            seen.add(`${cx},${cy}`);
            for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) todo.push([cx + dx, cy + dy]);
          }
        };
        for (let i = 0; i < 64; i++) for (const [x, y] of [[i, 0], [0, i], [i, 63], [63, i]]) visit(x, y);
        for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (isWater(x, y)) expect(tile(x, y).every(([vx, vy]) => isFrozen(vx, vy)), `${kind} ${seed}: ${x},${y}`).toBe(!seen.has(`${x},${y}`));
        for (let i = 0; i <= 64; i++) for (const [x, y] of [[i, 0], [0, i], [i, 64], [64, i]]) expect(isFrozen(x, y)).toBe(false);
        for (let y = 0; y <= 64; y++) for (let x = 0; x <= 64; x++) if (isFrozen(x, y)) some++;
      }
      return some;
    });
    expect(lakes[MAP_KINDS.indexOf('lakes')]).toBeGreaterThan(300);
  });
});
