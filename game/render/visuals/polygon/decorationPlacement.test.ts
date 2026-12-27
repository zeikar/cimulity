import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  decoHash,
  parkObjectsForCell,
  streetTreeForCell,
  landTreesForCell,
  PARK_SALT,
  STREET_SALT,
  EMPTY_SALT,
  beachObject,
  parkJoins,
  parkKey,
  parkLookAt,
  parkPlans,
  BLOCK_LOOKS,
  PARK_LOOKS,
  pavementObjects,
} from './decorationPlacement';
import { World } from '@/game/core/World';
import { roadAutoTile } from '../../roadAutoTile';
import { Turn } from '../../turn';

// ── landTreesForCell ─────────────────────────────────────────────────────────

describe('landTreesForCell', () => {
  const alwaysGrass = () => true;
  const neverGrass  = () => false;
  const noRoad = () => false;
  const inland = () => false;
  const wild = () => false;

  it('leaves every cell beside a road free, also where no street tree stands', () => {
    let hosting = 0;
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        if (landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild).length === 0) continue;
        hosting++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          expect(landTreesForCell(x, y, (rx, ry) => rx === x + dx && ry === y + dy, alwaysGrass, inland, wild)).toEqual([]);
        }
      }
    }
    expect(hosting).toBeGreaterThan(0);
  });

  it('returns [] when isPlainGrass is false (DIRT / owned cell)', () => {
    // Sweep to find a cell that would pass the hash gate, then confirm it
    // returns [] when isPlainGrass says no.
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        if (landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild).length > 0) {
          expect(landTreesForCell(x, y, noRoad, neverGrass, inland, wild)).toEqual([]);
          return;
        }
      }
    }
    throw new Error('No cell passed hash gate in 50×50 sweep');
  });

  it('is deterministic — same (x,y) always returns identical LandTree[]', () => {
    for (let x = 0; x < 30; x++) {
      for (let y = 0; y < 30; y++) {
        const a = landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild);
        const b = landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild);
        expect(a).toEqual(b);
      }
    }
  });

  it('count is always 0, 1, or 2', () => {
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        const trees = landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild);
        expect(trees.length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('key format is "land:x:y:slotIndex"', () => {
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        const trees = landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild);
        trees.forEach((t, i) => {
          expect(t.key).toBe(`land:${x}:${y}:${i}`);
          expect(t.slotIndex).toBe(i);
        });
      }
    }
  });

  it('has every kind', () => {
    const kinds = new Map<string, number>();
    for (let x = 0; x < 64; x++) {
      for (let y = 0; y < 64; y++) {
        for (const t of landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild)) kinds.set(t.kind, (kinds.get(t.kind) ?? 0) + 1);
      }
    }
    expect([...kinds.keys()].sort()).toEqual(['birch', 'bush', 'clump', 'oak', 'pine', 'poplar', 'tree0', 'tree1', 'tree2']);
  });

  it.each([
    [0x1, 589, '38c5372be3ebcadc'], [0x2, 575, '4872be858e4694ea'], [0x3, 590, 'ca7519c1545ac9e1'], [0x8f3a21c0, 600, '03801838c315e46b'], [0xc0ffee, 612, '93e0e5693064ac38'],
  ])('leaves the trees of saved cities on the tiles where they stood when there were three kinds: map %i', (seed, count, digest) => {
    const world = new World(64, 64, { regenerate: false });
    world.reset({ seed });
    const isGrass = (x: number, y: number) => world.getMap().getTile(x, y) !== null && !world.isWater(x, y);
    const cells = Array.from({ length: 64 * 64 }, (_, i) => i).filter((i) => landTreesForCell(i % 64, Math.floor(i / 64), noRoad, isGrass, inland, wild).length > 0);
    expect(cells).toHaveLength(count);
    expect(createHash('sha1').update(cells.join()).digest('hex').slice(0, 16)).toBe(digest);
  });

  it('gathers trees of one kind in groves, with some strays', () => {
    const LEAFY = ['tree0', 'tree1', 'oak', 'birch'];
    const trees = Array.from({ length: 100 * 100 }, (_, i) => [i % 100, Math.floor(i / 100)]).flatMap(([x, y]) =>
      landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild).filter(({ kind }) => LEAFY.includes(kind)).map(({ kind }) => ({ kind, x, y })));
    /** Of two trees at this distance in tiles, how many are of one kind. */
    const alike = (from: number, to: number) => {
      const pairs = trees.flatMap((a) => trees.filter((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) >= from && Math.hypot(a.x - b.x, a.y - b.y) < to).map((b) => a.kind === b.kind));
      return pairs.filter(Boolean).length / pairs.length;
    };
    expect(alike(0, 2)).toBeGreaterThan(0.7);
    expect(alike(0, 2)).toBeLessThan(0.9);
    expect(alike(12, 18)).toBeLessThan(0.35);
    for (const one of LEAFY) expect(trees.filter(({ kind }) => kind === one).length / trees.length).toBeGreaterThan(0.15);
  });

  it('has poplars in twos on meadows, and clumps alone on their tile in woods', () => {
    const cells = Array.from({ length: 100 * 100 }, (_, i) => ({ x: i % 100, y: Math.floor(i / 100) })).map((cell) => ({ ...cell, trees: landTreesForCell(cell.x, cell.y, noRoad, alwaysGrass, inland, wild) }));
    const having = (kind: string) => cells.filter(({ trees }) => trees.some((tree) => tree.kind === kind));
    /** Of the cells round one, how many have trees. */
    const company = (list: typeof cells) => {
      const near = list.flatMap(({ x, y }) => cells.filter((cell) => Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) === 1));
      return near.filter(({ trees }) => trees.length > 0).length / near.length;
    };
    const [poplars, clumps] = [having('poplar'), having('clump')];
    expect(Math.min(poplars.length, clumps.length)).toBeGreaterThan(20);
    for (const { trees } of poplars) expect(trees.map(({ kind }) => kind)).toEqual(['poplar', 'poplar']);
    for (const { trees } of clumps) {
      expect(trees).toHaveLength(1);
      expect(Math.abs(trees[0].dx)).toBeLessThanOrEqual(6);
    }
    expect(company(poplars)).toBeLessThan(0.15);
    expect(company(clumps)).toBeGreaterThan(0.4);
  });

  it('has willows only near water, at most one on a tile', () => {
    const willows = (isNearWater: () => boolean) => Array.from({ length: 2500 }, (_, i) =>
      landTreesForCell(i % 50, Math.floor(i / 50), noRoad, alwaysGrass, isNearWater, wild).filter(({ kind }) => kind === 'willow').length);
    expect(Math.max(...willows(inland))).toBe(0);
    expect(Math.max(...willows(() => true))).toBe(1);
  });

  it('has trees of many sizes, and only low ones close to what is built', () => {
    const scales = (isBuilt: (dx: number, dy: number) => boolean) => Array.from({ length: 2500 }, (_, i) => [i % 50, Math.floor(i / 50)]).flatMap(([x, y]) =>
      landTreesForCell(x, y, noRoad, alwaysGrass, inland, (bx, by) => isBuilt(bx - x, by - y)).map(({ scale }) => scale));
    const all = scales(wild);
    expect(Math.min(...all)).toBeLessThan(0.7);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0.65);
    expect(Math.max(...all)).toBeGreaterThan(1.2);
    expect(Math.max(...all)).toBeLessThan(1.27);
    for (const [ox, oy] of [[1, 0], [0, -2], [1, 1], [-1, 1]]) expect(Math.max(...scales((dx, dy) => dx === ox && dy === oy))).toBe(0.75);
  });

  it('jitter stays within tile diamond half-extents (HW*0.6=~19, HH*0.6=~9)', () => {
    // HW=32, HH=16
    const DX_BOUND = Math.floor(32 * 0.6); // 19
    const DY_BOUND = Math.floor(16 * 0.6); // 9
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        const trees = landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild);
        for (const t of trees) {
          expect(Math.abs(t.dx)).toBeLessThanOrEqual(DX_BOUND);
          expect(Math.abs(t.dy)).toBeLessThanOrEqual(DY_BOUND);
        }
      }
    }
  });

  it('overall cell-hosting density lands ~10–22% across a coordinate sweep', () => {
    let hosting = 0;
    const total = 100 * 100;
    for (let x = 0; x < 100; x++) {
      for (let y = 0; y < 100; y++) {
        if (landTreesForCell(x, y, noRoad, alwaysGrass, inland, wild).length > 0) hosting++;
      }
    }
    const rate = hosting / total;
    expect(rate).toBeGreaterThan(0.10);
    expect(rate).toBeLessThan(0.22);
  });

  it('makes woods and meadows: some parts of the map are full of trees and others almost empty', () => {
    const inBlock = (bx: number, by: number) => {
      let cells = 0;
      for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) cells += landTreesForCell(bx * 6 + x, by * 6 + y, noRoad, alwaysGrass, inland, wild).length > 0 ? 1 : 0;
      return cells / 36;
    };
    const blocks = Array.from({ length: 400 }, (_, i) => inBlock(i % 20, Math.floor(i / 20)));
    expect(blocks.filter((share) => share > 0.4).length).toBeGreaterThan(20);
    expect(blocks.filter((share) => share < 0.1).length).toBeGreaterThan(150);
  });
});

// ── pavementObjects ──────────────────────────────────────────────────────────

describe('pavementObjects', () => {
  /** A road over tile (0, 0) that also covers `offsets`. */
  const place = (x: number, y: number, offsets: [number, number][], canPlant = true, { shop = false, isBridge = false } = {}) => {
    const isRoad = (dx: number, dy: number) => offsets.some(([ox, oy]) => ox === dx && oy === dy);
    return pavementObjects(x, y, roadAutoTile(isRoad), {
      isRoad, canPlant: () => canPlant, isShop: () => shop, isBridge,
    });
  };
  const STRAIGHT: [number, number][] = [[-1, 0], [1, 0]];
  const CROSS: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  it('puts everything on the pavement, beside the asphalt and on the tile', () => {
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 20; y++) {
        for (const { u, v } of [...place(x, y, STRAIGHT), ...place(x, y, CROSS)]) {
          const out = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
          expect(out).toBeGreaterThan(0.36);
          expect(out).toBeLessThan(0.5);
        }
      }
    }
  });

  it('has one lamp at a junction and a small tree at another corner, and nothing on a road', () => {
    const corners = new Set<string>();
    for (let x = 0; x < 40; x++) {
      const [tree, lamp, ...others] = place(x, 4, CROSS);
      expect(others).toEqual([]);
      expect([tree.kind, lamp.kind]).toEqual(['street-tree', 'lamp']);
      expect(tree.scale).toBeLessThan(0.8);
      expect([tree.u, tree.v]).not.toEqual([lamp.u, lamp.v]);
      corners.add(`${tree.u},${tree.v}`);
    }
    expect(corners.size).toBe(4);
    expect(place(3, 4, CROSS, false).map(({ kind }) => kind)).toEqual(['lamp']);
    expect(place(3, 4, [...CROSS, [1, 1], [1, -1], [-1, 1], [-1, -1]])).toEqual([]);
  });

  it('keeps the lamps of a street away from those of its junctions', () => {
    // Next to a crossing, or a crossing next to one.
    const beside: [number, number][] = [...STRAIGHT, [2, 0], [1, -1], [1, 1]];
    for (let x = 0; x < 24; x++) expect(place(x, 7, beside, false)).toEqual([]);
    const second: [number, number][] = [...CROSS, [-2, 0], [-1, -1], [-1, 1]];
    expect(place(3, 4, second, false)).toEqual([]);
  });

  it('has two tubs in front of a shop on every second tile', () => {
    const tubs = Array.from({ length: 24 }, (_, x) => place(x, 7, STRAIGHT, true, { shop: true }).filter(({ kind }) => kind === 'planter').length);
    // Two on each side of the street.
    expect(tubs).toEqual(Array.from({ length: 24 }, (_, x) => (x % 2 === 0 ? 4 : 0)));
  });

  it('has a lamp on every third tile of a bridge, one side after the other, and no trees', () => {
    const lamps = Array.from({ length: 24 }, (_, x) => place(x, 7, STRAIGHT, true, { isBridge: true })).flat();
    expect(lamps.map(({ kind }) => kind)).toEqual(Array(8).fill('lamp'));
    expect(lamps.filter(({ v }) => v > 0.5)).toHaveLength(4);
    expect(place(3, 4, CROSS, true, { isBridge: true }).map(({ kind }) => kind)).toEqual(['lamp']);
  });

  it('repeats lamps along a street in one rhythm, and plants only where it may', () => {
    const lampsAt = Array.from({ length: 24 }, (_, x) => x).filter((x) => place(x, 7, STRAIGHT).some(({ kind }) => kind === 'lamp'));
    expect(lampsAt).toHaveLength(6);
    lampsAt.slice(1).forEach((x, i) => expect(x - lampsAt[i]).toBe(4));
    const all = (canPlant: boolean) => Array.from({ length: 400 }, (_, i) => place(i % 20, Math.floor(i / 20), STRAIGHT, canPlant)).flat();
    expect(all(true).some(({ kind }) => kind === 'street-tree')).toBe(true);
    expect(all(false).every(({ kind }) => kind === 'lamp')).toBe(true);
  });
});

// ── streetTreeForCell ────────────────────────────────────────────────────────

describe('streetTreeForCell', () => {
  // Helper: all orthogonal neighbors are grass, specific set are roads.
  const roadSet = (coords: [number, number][]): ((x: number, y: number) => boolean) => {
    return (x, y) => coords.some(([rx, ry]) => rx === x && ry === y);
  };

  const alwaysGrass = () => true;
  const neverGrass  = () => false;

  it('returns null when isPlainGrass is false (DIRT / owned cell)', () => {
    expect(streetTreeForCell(5, 5, roadSet([[6, 5]]), neverGrass)).toBeNull();
  });

  it('returns null when no road neighbors (not roadside)', () => {
    expect(streetTreeForCell(5, 5, roadSet([]), alwaysGrass)).toBeNull();
  });

  it('returns null when >=2 road neighbors (junction-adjacent / parallel clutter)', () => {
    // Two road neighbors
    expect(streetTreeForCell(5, 5, roadSet([[6, 5], [4, 5]]), alwaysGrass)).toBeNull();
    // Three road neighbors
    expect(streetTreeForCell(5, 5, roadSet([[6, 5], [4, 5], [5, 6]]), alwaysGrass)).toBeNull();
    // All four
    expect(streetTreeForCell(5, 5, roadSet([[6, 5], [4, 5], [5, 6], [5, 4]]), alwaysGrass)).toBeNull();
  });

  it('is deterministic — same (x,y) always returns the same NON-NULL result', () => {
    // Find a coordinate that actually passes the hash gate so we exercise the
    // placed path, not just null === null.
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 20; y++) {
        const roads = roadSet([[x + 1, y]]);
        const a = streetTreeForCell(x, y, roads, alwaysGrass);
        if (a !== null) {
          const b = streetTreeForCell(x, y, roads, alwaysGrass);
          expect(b).not.toBeNull();
          expect(a).toEqual(b);
          return;
        }
      }
    }
    throw new Error('No placed tree found in 20×20 sweep — density constant may be 0');
  });

  it('key is "street:x:y"', () => {
    // Find a coordinate that passes the hash gate with a single road neighbor.
    // We sweep until we find one (deterministic, so always the same cell).
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 20; y++) {
        const result = streetTreeForCell(x, y, roadSet([[x + 1, y]]), alwaysGrass);
        if (result !== null) {
          expect(result.key).toBe(`street:${x}:${y}`);
          return;
        }
      }
    }
    throw new Error('No placed tree found in 20×20 sweep — density constant may be 0');
  });

  it('is of one kind on both sides of a street, and not in every street of the same', () => {
    const kinds = new Set<string>();
    for (const along of ['x', 'y']) {
      for (let line = 0; line < 20; line++) {
        const isRoad = (x: number, y: number) => (along === 'x' ? y : x) === line;
        const row = Array.from({ length: 40 }, (_, i) => [-1, 1].map((side) => (along === 'x' ? streetTreeForCell(i, line + side, isRoad, alwaysGrass) : streetTreeForCell(line + side, i, isRoad, alwaysGrass)))).flat();
        const found = new Set(row.flatMap((tree) => (tree ? [tree.kind] : [])));
        expect(found.size).toBe(1);
        for (const kind of found) kinds.add(kind);
      }
    }
    expect([...kinds].sort()).toEqual(['birch', 'tree0', 'tree1']);
  });

  it('~35% gate yields a mix of placed and null over a coordinate sweep', () => {
    let placed = 0;
    let skipped = 0;
    for (let x = 0; x < 30; x++) {
      for (let y = 0; y < 30; y++) {
        const result = streetTreeForCell(x, y, roadSet([[x + 1, y]]), alwaysGrass);
        if (result !== null) placed++; else skipped++;
      }
    }
    const total = placed + skipped;
    expect(placed).toBeGreaterThan(total * 0.25);
    expect(placed).toBeLessThan(total * 0.45);
  });

  describe('dx/dy offset sign toward each of the four road directions', () => {
    // Iso basis: tileToScreen(tx,ty) = { x:(tx-ty)*32, y:(tx+ty)*16 }
    // Screen delta for each unit tile step:
    //   tile (+1,0) → screen (+32,+16)  → positive dx, positive dy
    //   tile (-1,0) → screen (-32,-16)  → negative dx, negative dy
    //   tile (0,+1) → screen (-32,+16)  → negative dx, positive dy
    //   tile (0,-1) → screen (+32,-16)  → positive dx, negative dy

    function findPlaced(
      cx: number,
      cy: number,
      road: [number, number],
    ) {
      // Sweep nearby coordinates until we find one that passes the hash gate.
      for (let ox = 0; ox < 40; ox++) {
        for (let oy = 0; oy < 40; oy++) {
          const x = cx + ox;
          const y = cy + oy;
          const rx = road[0] - cx + x;
          const ry = road[1] - cy + y;
          const result = streetTreeForCell(x, y, roadSet([[rx, ry]]), alwaysGrass);
          if (result !== null) return result;
        }
      }
      return null;
    }

    it('road to the +X side (x+1, y) → dx > 0, dy > 0', () => {
      const result = findPlaced(0, 0, [1, 0]);
      expect(result).not.toBeNull();
      expect(result!.dx).toBeGreaterThan(0);
      expect(result!.dy).toBeGreaterThan(0);
    });

    it('road to the -X side (x-1, y) → dx < 0, dy < 0', () => {
      const result = findPlaced(10, 10, [9, 10]);
      expect(result).not.toBeNull();
      expect(result!.dx).toBeLessThan(0);
      expect(result!.dy).toBeLessThan(0);
    });

    it('road to the +Y side (x, y+1) → dx < 0, dy > 0', () => {
      const result = findPlaced(0, 0, [0, 1]);
      expect(result).not.toBeNull();
      expect(result!.dx).toBeLessThan(0);
      expect(result!.dy).toBeGreaterThan(0);
    });

    it('road to the -Y side (x, y-1) → dx > 0, dy < 0', () => {
      const result = findPlaced(10, 10, [10, 9]);
      expect(result).not.toBeNull();
      expect(result!.dx).toBeGreaterThan(0);
      expect(result!.dy).toBeLessThan(0);
    });
  });
});

// ── decoHash ─────────────────────────────────────────────────────────────────

describe('decoHash', () => {
  it('is deterministic — same args always return the same value', () => {
    expect(decoHash(0, PARK_SALT)).toBe(decoHash(0, PARK_SALT));
    expect(decoHash(42, PARK_SALT)).toBe(decoHash(42, PARK_SALT));
    expect(decoHash(1, 2, 3)).toBe(decoHash(1, 2, 3));
  });

  it('returns an unsigned 32-bit integer', () => {
    for (const args of [[0], [1], [99999], [0, PARK_SALT], [7, STREET_SALT]]) {
      const v = decoHash(...args);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
    }
  });

  it('produces distinct outputs for distinct salts on the same coords', () => {
    const vPark = decoHash(10, PARK_SALT);
    const vStreet = decoHash(10, STREET_SALT);
    const vEmpty = decoHash(10, EMPTY_SALT);
    expect(vPark).not.toBe(vStreet);
    expect(vPark).not.toBe(vEmpty);
    expect(vStreet).not.toBe(vEmpty);
  });

  it('produces distinct outputs for distinct first args', () => {
    const values = new Set<number>();
    for (let i = 0; i < 50; i++) values.add(decoHash(i, PARK_SALT));
    // Out of 50 inputs expect a good spread — at least 40 distinct values.
    expect(values.size).toBeGreaterThan(40);
  });
});

describe('beachObject', () => {
  it('stands on about one shore tile in four, on the land side of the water', () => {
    // Water to the north.
    const height = (_: number, dy: number) => dy;
    const all = Array.from({ length: 400 }, (_, i) => beachObject(i % 20, Math.floor(i / 20), height, 0));
    const placed = all.filter((object) => object !== null);
    expect(placed.length).toBeGreaterThan(60);
    expect(placed.length).toBeLessThan(140);
    expect(new Set(placed.map(({ kind }) => kind))).toEqual(new Set(['boulders', 'reeds']));
    for (const { u, v } of placed) {
      expect(v).toBeCloseTo(0.25);
      expect(Math.abs(u - 0.5)).toBeLessThanOrEqual(0.25);
    }
    expect(beachObject(1, 1, () => 1, 0)).toBeNull();
    expect(beachObject(1, 1, () => 0, 0)).toBeNull();
  });
});

/** All tiles of a rectangle, with ids in the order of its rows. */
const parksIn = (left: number, top: number, w: number, h: number, firstId = 0) =>
  Array.from({ length: w * h }, (_, i) => ({ id: firstId + i, x: left + (i % w), y: top + Math.floor(i / w) }));
const level = () => 0;

describe('parkLookAt', () => {
  it('gives parks up to six tiles apart along a street different looks, and all of them about as often', () => {
    const count = new Map<string, number>();
    for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) {
      const look = parkLookAt(x, y);
      count.set(look, (count.get(look) ?? 0) + 1);
      for (const d of [1, 2, 3, 4, 5, 6]) expect([parkLookAt(x + d, y), parkLookAt(x, y + d)]).not.toContain(look);
    }
    expect(new Set(count.keys())).toEqual(new Set(PARK_LOOKS));
    for (const n of count.values()) expect(Math.abs(n / 512 - 1)).toBeLessThan(0.3);
  });
});

describe('parkPlans', () => {
  it('makes one large park of four in a square, wherever it begins, and leaves any other the look of its place', () => {
    for (const [left, top] of [[4, 4], [5, 4], [4, 5], [5, 5]]) {
      const plans = parkPlans([...parksIn(left, top, 2, 2), { id: 9, x: left + 2, y: top }], level);
      const block = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => plans.get(parkKey(left + dx, top + dy))!);
      expect(block.map(({ quarter }) => quarter)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]);
      expect(new Set(block.map(({ look }) => look)).size).toBe(1);
      expect(BLOCK_LOOKS).toContain(block[0].look);
      expect(plans.get(parkKey(left + 2, top))).toEqual({ x: left + 2, y: top, look: parkLookAt(left + 2, top) });
      expect(parkJoins(left, top, (x, y) => plans.has(parkKey(x, y)))).toEqual([false, true, true, false]);
    }
  });

  it('makes none of a row, nor of four that are not at one height', () => {
    const quarters = (plans: ReturnType<typeof parkPlans>) => [...plans.values()].filter(({ quarter }) => quarter);
    expect(quarters(parkPlans(parksIn(4, 4, 6, 1), level))).toEqual([]);
    expect(quarters(parkPlans(parksIn(4, 4, 2, 2), (x) => (x === 5 ? 1 : 0)))).toEqual([]);
  });

  it('never changes a large park when others are added', () => {
    // From the middle outwards and then all round, so that squares overlap in every way.
    const order = parksIn(0, 0, 9, 9).sort((a, b) => Math.hypot(a.x - 4, a.y - 4) - Math.hypot(b.x - 4, b.y - 4) || a.id - b.id).map(({ x, y }, id) => ({ id, x, y }));
    let before = parkPlans([], level);
    for (let n = 1; n <= order.length; n++) {
      const now = parkPlans(order.slice(0, n), level);
      for (const [key, plan] of before) if (plan.quarter) expect(now.get(key)).toEqual(plan);
      before = now;
    }
    expect([...before.values()].filter(({ quarter }) => quarter).length).toBeGreaterThan(48);
  });

  it('gives large parks side by side different looks, and all of them over a city', () => {
    const plans = parkPlans(parksIn(0, 0, 24, 24), level);
    const lookAt = (x: number, y: number) => plans.get(parkKey(x, y))?.look;
    for (let x = 0; x < 24; x += 2) for (let y = 0; y < 24; y += 2) expect([lookAt(x + 2, y), lookAt(x, y + 2)]).not.toContain(lookAt(x, y));
    const apart = parkPlans(Array.from({ length: 144 }, (_, i) => parksIn((i % 12) * 5, Math.floor(i / 12) * 5, 2, 2, i * 4)).flat(), level);
    for (const all of [plans, apart]) expect(new Set(Array.from(all.values(), ({ look }) => look))).toEqual(new Set(BLOCK_LOOKS));
  });
});

describe('parkObjectsForCell', () => {
  const alone = Array.from({ length: 64 }, (_, id) => ({ id, x: id % 8, y: Math.floor(id / 8) }))
    .map((park) => ({ id: park.id, plan: parkPlans([park], level).get(parkKey(park.x, park.y))! }));
  /** One of each look. */
  const large = BLOCK_LOOKS.map((look) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y], id) => ({ id, plan: { x, y, look, quarter: { x, y } } })));

  it('gives every object its own key and place', () => {
    for (const { id, plan } of [...alone, ...large.flat()]) {
      const slots = parkObjectsForCell(id, plan);
      expect(slots.map(({ key }) => key)).toEqual(slots.map((_, i) => `park:${id}:${i}`));
      expect(new Set(slots.map(({ dx, dy }) => `${dx},${dy}`)).size).toBe(slots.length);
      expect(parkObjectsForCell(id, plan)).toEqual(slots);
      for (const { dx, dy } of slots) expect(Math.abs(dx) / 32 + Math.abs(dy) / 16).toBeLessThan(1 + 1e-9);
    }
  });

  it('has one fir in every park on its own and one in every large park, for the lights in winter', () => {
    const firs = (parks: typeof alone) => parks.flatMap(({ id, plan }) => parkObjectsForCell(id, plan)).filter(({ kind }) => kind === 'fir').length;
    for (const park of alone) expect(firs([park])).toBe(1);
    for (const parks of large) expect(firs(parks)).toBe(1);
  });

  it('has no tree right in front of the centre of a park on its own, from whichever side', () => {
    for (const { id, plan } of alone) {
      // A grove has nothing in its centre, and a maze has its fir there.
      if (plan.look === 'grove' || plan.look === 'maze') continue;
      const trees = parkObjectsForCell(id, plan).filter(({ kind }) => kind !== 'reeds');
      for (const direction of [0, 1, 2, 3] as const) {
        for (const { dx, dy } of trees) expect(Math.abs(new Turn(direction, 9, 9).offset({ x: dx, y: dy }).x)).toBeGreaterThan(9);
      }
    }
  });

  it('has no tree on the line through what stands in the middle of a large park, from whichever side', () => {
    // The pitch has nothing high in its middle.
    for (const { id, plan } of large.flat()) for (const { kind, dx, dy } of plan.look === 'pitch' ? [] : parkObjectsForCell(id, plan)) {
      if (['bench', 'bush', 'willow'].includes(kind)) continue;
      const [u, v] = [plan.quarter.x - 0.5, plan.quarter.y - 0.5];
      const fromMiddle = { x: dx + (u - v) * 32, y: dy + (u + v) * 16 };
      for (const direction of [0, 1, 2, 3] as const) expect([plan.look, kind, Math.abs(new Turn(direction, 9, 9).offset(fromMiddle).x) > 18]).toEqual([plan.look, kind, true]);
    }
  });

  it('comes in every look', () => {
    expect(new Set(alone.map(({ plan }) => plan.look))).toEqual(new Set(PARK_LOOKS));
    const kinds = new Set(alone.flatMap(({ id, plan }) => parkObjectsForCell(id, plan).map(({ kind }) => kind)));
    expect(kinds).toEqual(new Set(['fir', 'tree0', 'tree1', 'oak', 'birch', 'bench', 'reeds']));
  });
});
