import { beforeEach, describe, expect, it } from 'vitest';
import { Tool } from './Tool';
import { trackWay } from './RailTool';
import { RAIL_FROM } from '../core/milestones';
import { createRng } from '../core/prng';
import { canCarryTrack, tracksBeside } from '../core/railway';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';
import type { TileCoord } from '../types/coordinates';

type Cell = readonly [number, number];
const at = ([x, y]: Cell): TileCoord => ({ x, y });

let world: World;

beforeEach(() => {
  world = new World(12, 12, { regenerate: false });
  world.setMilestone(RAIL_FROM);
  world.setMoney(1_000_000);
});

const lay = (...cells: Cell[]) => cells.forEach(([x, y]) => world.getRails().set(x, y, true));
const station = (x: number, y: number) => expect(executeClick(Tool.CENTRAL_STATION, { x, y }, world).changedTiles).toHaveLength(4);
const way = (start: Cell, end: Cell) => trackWay(world, at(start), at(end));
const cells = (start: Cell, end: Cell): Cell[] => {
  const found = way(start, end);
  if ('refusal' in found) throw new Error(found.refusal);
  return found.tiles.map(({ x, y }) => [x, y]);
};
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y]);

describe('trackWay between two ends', () => {
  it('starts and ends beside a station, whichever of its cells is meant', () => {
    station(0, 4);
    station(8, 4);
    expect(cells([1, 4], [8, 4])).toEqual(row(4, 2, 7));
    for (const start of [[0, 4], [0, 5], [1, 5]] as const) for (const end of [[9, 4], [8, 5], [9, 5]] as const) expect(cells(start, end)).toHaveLength(6);
  });

  it('goes on from a loose end, and joins two of them', () => {
    lay(...row(4, 2, 4), ...row(4, 8, 9));
    expect(cells([4, 4], [6, 4])).toEqual([[5, 4], [6, 4]]);
    expect(cells([4, 4], [8, 4])).toEqual(row(4, 5, 7));
    expect(cells([6, 6], [4, 4])).toHaveLength(4);
  });

  it('one tile may close the gap between two loose ends, a longer way may touch one at each end', () => {
    lay(...row(4, 2, 4), ...row(4, 6, 8));
    expect(cells([5, 4], [5, 4])).toEqual([[5, 4]]);
    expect(cells([4, 4], [6, 4])).toEqual([[5, 4]]);
    expect(way([5, 4], [5, 7])).toEqual({ refusal: 'branch', at: { x: 5, y: 4 } });
  });

  it('takes the shortest way, then the one with the fewest bends, and always the same one', () => {
    const found = cells([1, 1], [5, 4]);
    expect(found).toHaveLength(8);
    expect(found.filter((_, i) => i > 1 && found[i - 2][0] !== found[i][0] && found[i - 2][1] !== found[i][1])).toHaveLength(1);
    expect(cells([1, 1], [5, 4])).toEqual(found);
  });

  it('runs over road, water and slope', () => {
    executeDrag(Tool.ROAD, { x: 3, y: 0 }, { x: 3, y: 8 }, world);
    for (const [vx, vy] of [[5, 4], [6, 4], [5, 5], [6, 5]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    world.getTerrain().unsafeSetVertexHeight(8, 4, 3);
    expect(cells([1, 4], [10, 4])).toEqual(row(4, 1, 10));
  });

  it('goes round buildings, zoned land and other tracks', () => {
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 3 }, { x: 4, y: 5 }, world);
    station(5, 3);
    lay([3, 7], [4, 7], [5, 7], [6, 7], [7, 7]);
    const found = cells([2, 4], [8, 4]);
    // Over the top, two rows up: below, the track leaves no free row between itself and the zone.
    expect(found).toHaveLength(11);
    expect(found.every(([x, y]) => canCarryTrack(world.getMap().getTile(x, y)!.type) && tracksBeside(world.getRails(), x, y).length === 0)).toBe(true);
  });

  it('does not join both ends to the same loose end, and takes the longer way instead', () => {
    lay([5, 5]);
    expect(way([5, 4], [6, 5])).toEqual({ refusal: 'no-way', at: { x: 6, y: 5 } });
    station(3, 3);
    // From the tile 5, 4 beside the station it would be three tiles.
    const found = cells([4, 4], [6, 5]);
    expect(found).not.toContainEqual([5, 4]);
    expect(found[found.length - 1]).toEqual([6, 5]);
  });
});

describe('trackWay refusals', () => {
  it('one tile on open land that touches neither a station nor a track, but not one that adds to a line, nor a drag', () => {
    station(0, 0);
    lay(...row(6, 2, 4), ...row(6, 6, 8));
    for (const tile of [[8, 2], [2, 2], [9, 7]] as const) expect(way(tile, tile)).toEqual({ refusal: 'lone', at: at(tile) });
    // Beside the station, beside a loose end, and in the gap between two.
    for (const tile of [[2, 1], [9, 6], [5, 6]] as const) expect(cells(tile, tile)).toEqual([tile]);
    expect(cells([8, 2], [9, 2])).toEqual([[8, 2], [9, 2]]);
  });

  it('before City, whatever lies there', () => {
    lay([3, 3]);
    world.setMilestone(RAIL_FROM - 1);
    for (const start of [[3, 3], [6, 6]] as const) expect(way(start, [6, 6])).toEqual({ refusal: 'locked', at: at(start) });
  });

  it('names the end that is to blame', () => {
    executeClick(Tool.ZONE_COMMERCIAL, { x: 2, y: 2 }, world);
    executeClick(Tool.ZONE_COMMERCIAL, { x: 2, y: 8 }, world);
    const home = { x: 2, y: 8 };
    world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [home], anchor: home, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { ...home, w: 1, h: 1 } });
    executeClick(Tool.PARK, { x: 6, y: 2 }, world);
    for (const [tile, refusal] of [[[2, 2], 'zone'], [[2, 8], 'building'], [[6, 2], 'building'], [[12, 2], 'off-map']] as const) {
      expect(way(tile, [9, 9])).toEqual({ refusal, at: at(tile) });
      expect(way([9, 9], tile)).toEqual({ refusal, at: at(tile) });
      expect(way(tile, tile)).toEqual({ refusal, at: at(tile) });
    }
  });

  it('a click on a track, and one on a station', () => {
    station(0, 0);
    lay(...row(6, 2, 4));
    for (const x of [2, 3]) expect(way([x, 6], [x, 6])).toEqual({ refusal: 'same', at: { x, y: 6 } });
    expect(way([0, 0], [0, 0])).toEqual({ refusal: 'one-station', at: { x: 0, y: 0 } });
    expect(way([1, 1], [0, 0])).toEqual({ refusal: 'one-station', at: { x: 1, y: 1 } });
  });

  it('a branch: from the middle of a track, and from land beside it', () => {
    lay(...row(6, 2, 6));
    for (const tile of [[4, 6], [4, 5]] as const) {
      expect(way(tile, [4, 1])).toEqual({ refusal: 'branch', at: at(tile) });
      expect(way([4, 1], tile)).toEqual({ refusal: 'branch', at: at(tile) });
    }
    expect(way([4, 5], [4, 5])).toEqual({ refusal: 'branch', at: { x: 4, y: 5 } });
  });

  it('when nothing is left to go through', () => {
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 6, y: 0 }, { x: 6, y: 10 }, world);
    expect(cells([3, 3], [9, 3]).length).toBeGreaterThan(7);
    lay([6, 11]);
    expect(way([3, 3], [9, 3])).toEqual({ refusal: 'no-way', at: { x: 9, y: 3 } });
  });
});

const isAlone = (w: World, { x, y }: TileCoord) => tracksBeside(w.getRails(), x, y).length === 0
  && [[0, -1], [1, 0], [0, 1], [-1, 0]].every(([dx, dy]) => w.getStructureMap().getStructureAt(x + dx, y + dy) === null);

/** Every way that keeps the rules, tried one by one: how long and how bent the best one is. */
function bestByHand(w: World, start: TileCoord, end: TileCoord): { length: number; bends: number } | null {
  const rails = w.getRails();
  const map = w.getMap();
  const key = ({ x, y }: TileCoord) => `${x},${y}`;
  const around = ({ x, y }: TileCoord) => [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter((n) => map.getTile(n.x, n.y) !== null);
  const isOpen = (p: TileCoord) => !rails.has(p.x, p.y) && canCarryTrack(map.getTile(p.x, p.y)!.type);
  const ends = (p: TileCoord) => {
    const structure = w.getStructureMap().getStructureAt(p.x, p.y);
    return (structure ? structure.footprint.flatMap(around) : rails.has(p.x, p.y) ? around(p) : [p]).filter(isOpen);
  };
  const goals = new Set(ends(end).map(key));
  let best: { length: number; bends: number } | null = null;
  const allowed = (path: TileCoord[]): boolean => {
    const met = path.map((p) => tracksBeside(rails, p.x, p.y));
    if (met.flat().some((cell) => tracksBeside(rails, cell % rails.width, Math.floor(cell / rails.width)).length > 1)) return false;
    if (path.length === 1) return met[0].length <= 2;
    const [a, b] = [met[0], met[met.length - 1]];
    return a.length <= 1 && b.length <= 1 && met.slice(1, -1).every((list) => list.length === 0) && (a.length === 0 || a[0] !== b[0]);
  };
  const go = (path: TileCoord[], bends: number) => {
    if (best !== null && (path.length > best.length || (path.length === best.length && bends >= best.bends))) return;
    const here = path[path.length - 1];
    if (goals.has(key(here)) && allowed(path)) best = { length: path.length, bends };
    if (path.length > 1 && tracksBeside(rails, here.x, here.y).length > 0) return;
    for (const n of around(here)) {
      if (!isOpen(n) || path.some((p) => key(p) === key(n))) continue;
      const before = path[path.length - 2];
      go([...path, n], bends + (before !== undefined && before.x !== n.x && before.y !== n.y ? 1 : 0));
    }
  };
  for (const p of ends(start)) go([p], 0);
  return best;
}

describe('trackWay on random maps', () => {
  it('finds the best way there is, and never makes a branch', () => {
    const rand = createRng(11);
    const int = (n: number) => Math.floor(rand() * n);
    const seen: Record<string, number> = {};
    for (let round = 0; round < 1500; round++) {
      const size = 5;
      const w = new World(size, size, { regenerate: false });
      w.setMilestone(RAIL_FROM);
      w.setMoney(1_000_000);
      for (let i = int(3); i > 0; i--) executeClick(Tool.CENTRAL_STATION, { x: int(size), y: int(size) }, w);
      for (let i = int(6); i > 0; i--) {
        const { x, y } = { x: int(size), y: int(size) };
        if (canCarryTrack(w.getMap().getTile(x, y)!.type)) w.getMap().setTile(x, y, createTile(x, y, i % 2 === 0 ? TileType.ZONE_RESIDENTIAL : TileType.ROAD));
      }
      for (let i = 0; i < 4; i++) {
        const [start, end] = [{ x: int(size), y: int(size) }, { x: int(size), y: int(size) }];
        const found = trackWay(w, start, end);
        expect(trackWay(w, start, end)).toEqual(found);
        if ('refusal' in found) {
          seen[found.refusal] = (seen[found.refusal] ?? 0) + 1;
          if (found.refusal === 'no-way') expect(bestByHand(w, start, end), `${round}`).toBeNull();
          if (found.refusal === 'lone') expect([start, isAlone(w, start)], `${round}`).toEqual([end, true]);
          continue;
        }
        const { tiles } = found;
        if (tiles.length === 1) expect(isAlone(w, tiles[0]), `${round}`).toBe(false);
        const bends = tiles.filter((_, i) => i > 1 && tiles[i - 2].x !== tiles[i].x && tiles[i - 2].y !== tiles[i].y).length;
        expect({ length: tiles.length, bends }, `${round}`).toEqual(bestByHand(w, start, end));
        seen.way = (seen.way ?? 0) + 1;
        for (const { x, y } of tiles) w.getRails().set(x, y, true);
        for (const cell of w.getRails().cells()) expect(tracksBeside(w.getRails(), cell % size, Math.floor(cell / size)).length).toBeLessThanOrEqual(2);
      }
    }
    for (const kind of ['way', 'no-way', 'branch', 'zone', 'same', 'one-station', 'lone']) expect(seen[kind], kind).toBeGreaterThan(20);
  });
});
