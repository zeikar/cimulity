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

  it('leaves open what reaches any edge, also round a corner', () => {
    for (const edge of [[0, 5], [SIZE, 5], [5, 0], [5, SIZE]] as const) {
      const toEdge = Array.from({ length: SIZE + 1 }, (_, i) => (edge[0] === 5 ? [5, i] : [i, 5]) as [number, number]).slice(...(Math.min(...edge) === 0 ? [0, 7] : [6, SIZE + 1]));
      const isFrozen = frozenAt(land(...toEdge, [9, 9], [7, 7], [6, 6]));
      expect(toEdge.some(([x, y]) => isFrozen(x, y))).toBe(false);
      expect(isFrozen(6, 6)).toBe(false);
      expect(isFrozen(7, 7)).toBe(false);
      expect(isFrozen(9, 9)).toBe(true);
    }
  });

  it('follows the land: a dam makes a lake of a bay', () => {
    const bay = land([0, 5], [1, 5], [2, 5], [3, 5]);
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
        for (let i = 0; i <= 64; i++) for (const [x, y] of [[i, 0], [0, i], [i, 64], [64, i]]) expect(isFrozen(x, y)).toBe(false);
        for (let y = 0; y <= 64; y++) for (let x = 0; x <= 64; x++) if (isFrozen(x, y)) some++;
      }
      return some;
    });
    expect(lakes[MAP_KINDS.indexOf('lakes')]).toBeGreaterThan(300);
  });
});
