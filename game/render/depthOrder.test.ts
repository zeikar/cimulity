import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import type { Rect } from '../core/buildingFootprint';
import { TileType, createTile } from '../core/Tile';
import { DepthOrder, depthRanks } from './depthOrder';

const SIZE = 12;
const at = (ranks: Int32Array, r: Rect) => ranks[r.y * SIZE + r.x];
const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** The rect that must be drawn first, or null when the two never cover each other on screen. */
function behind(a: Rect, b: Rect): 'a' | 'b' | null {
  if (overlaps(a.y, a.y + a.h, b.y, b.y + b.h)) return a.x < b.x ? 'a' : 'b';
  if (overlaps(a.x, a.x + a.w, b.x, b.x + b.w)) return a.y < b.y ? 'a' : 'b';
  return null;
}

describe('depthRanks', () => {
  it('orders every touching pair of rectangles up to 4x4', () => {
    const wrong: string[] = [];
    let pairs = 0;
    for (let i = 0; i < 4 ** 4; i++) {
      const [w, h, W, H] = [i & 3, (i >> 2) & 3, (i >> 4) & 3, i >> 6].map((n) => n + 1);
      const a: Rect = { x: 4, y: 4, w, h };
      const neighbours: Rect[] = [];
      for (let d = 1 - H; d < h; d++) neighbours.push({ x: 4 + w, y: 4 + d, w: W, h: H });
      for (let d = 1 - W; d < w; d++) neighbours.push({ x: 4 + d, y: 4 + h, w: W, h: H });
      for (const b of neighbours) {
        pairs++;
        const ranks = depthRanks(SIZE, SIZE, [a, b]);
        if (at(ranks, a) >= at(ranks, b)) wrong.push(`${w}x${h} before ${W}x${H} at ${b.x},${b.y}`);
      }
    }
    expect(pairs).toBe(2048);
    expect(wrong).toEqual([]);
  });

  it('orders pairs with a road between them', () => {
    const [long, small] = [{ x: 0, y: 2, w: 4, h: 1 }, { x: 3, y: 4, w: 1, h: 1 }];
    const ranks = depthRanks(SIZE, SIZE, [small, long]);
    expect(behind(long, small)).toBe('a');
    expect(at(ranks, long)).toBeLessThan(at(ranks, small));
  });

  it('gives all cells of a rectangle one rank, shared with nothing else', () => {
    const rect = { x: 2, y: 3, w: 3, h: 2 };
    const ranks = depthRanks(SIZE, SIZE, [rect]);
    expect(ranks.filter((r) => r === at(ranks, rect))).toHaveLength(6);
    expect(new Set(ranks).size).toBe(SIZE * SIZE - 5);
  });
});

describe('DepthOrder', () => {
  it('reads the built part of buildings and the footprint of structures', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    world.getMap().getBuildings().addBuilding({
      type: 'residential', anchor: { x: 0, y: 0 }, footprint: [{ x: 0, y: 0 }, { x: 0, y: 1 }],
      level: 1, density: 0, age: 0, frontage: 'S', structureRect: { x: 0, y: 1, w: 1, h: 1 }, abandoned: false,
    });
    const anchor = { x: 3, y: 0 };
    const footprint = [{ x: 3, y: 0 }, { x: 4, y: 0 }, { x: 3, y: 1 }, { x: 4, y: 1 }];
    world.getStructureMap().addStructure({ type: 'hospital', anchor, footprint });
    const depth = new DepthOrder();
    depth.update(world);
    expect(depth.zIndexAt(0, 0)).toBeLessThan(depth.zIndexAt(0, 1));
    expect(depth.zIndexAt(4, 1)).toBe(depth.zIndexAt(3, 0));
    expect(depth.zIndexAt(0, 1)).toBeLessThan(depth.zIndexAt(3, 0));
    const { revision } = depth;
    depth.update(world);
    expect(depth.revision).not.toBe(revision);
  });

  it('has one place for all roads of a layer: before what stands in front of them, after what stands behind', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    const map = world.getMap();
    const isRoad = (x: number, y: number) => x % 4 === 2 || y % 3 === 1 || (x === y && x > 6);
    // A track counts as a road, whatever it stands on.
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      if (!isRoad(x, y)) continue;
      if (x % 5 !== 0) map.setTile(x, y, createTile(x, y, TileType.ROAD));
      if (x % 5 < 2) world.getRails().set(x, y, true);
    }
    const depth = new DepthOrder();
    depth.update(world);
    let checked = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (!isRoad(x, y)) continue;
        const road = depth.roadZIndex(depth.layerAt(x, y));
        for (let d = 1; d < SIZE; d++) {
          for (const [bx, by] of [[x - d, y], [x, y - d]]) if (bx >= 0 && by >= 0 && !isRoad(bx, by)) { checked++; expect(depth.zIndexAt(bx, by)).toBeLessThan(road); }
          for (const [fx, fy] of [[x + d, y], [x, y + d]]) if (fx < SIZE && fy < SIZE && !isRoad(fx, fy)) { checked++; expect(depth.zIndexAt(fx, fy)).toBeGreaterThan(road); }
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });
});
