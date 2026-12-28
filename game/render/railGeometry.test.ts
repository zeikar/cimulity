import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import { railLines, tracksBeside } from '../core/railway';
import { ORTHOGONAL } from '../core/roadGraph';
import type { Structure } from '../core/StructureMap';
import { ELEVATION_HEIGHT, roadHeight, Terrain } from '../core/Terrain';
import { TileLayer } from '../core/TileLayer';
import {
  DECK_HALF, deckShapes, gateShapes, hasPillar, layTrack, pillarShapes, plainDeckShapes, pierShapes, platformShapes, trackShadow, type Track, type TrackPoint, type TrackTile,
} from './railGeometry';
import type { Shape } from './visuals/polygon/buildingKit';
import { fracToLocal } from './visuals/polygon/massingGeometry';
import { RAIL } from './visuals/style/buildingColors';

const SIZE = 24;
type Cell = readonly [number, number];

const station = (id: number, x: number, y: number): Structure => ({
  id, type: 'central_station', anchor: { x, y },
  footprint: [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }],
});
/** The one line of these tiles. */
function lay(cells: readonly Cell[], stations: Structure[] = [], terrain = new Terrain(SIZE, SIZE)): Track {
  const rails = new TileLayer(SIZE, SIZE);
  for (const [x, y] of cells) rails.set(x, y, true);
  const lines = railLines(rails, stations);
  expect(lines).toHaveLength(1);
  return layTrack(lines[0], SIZE, terrain);
}
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);

function hills(random: () => number): Terrain {
  const terrain = new Terrain(SIZE, SIZE);
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) terrain.unsafeSetVertexHeight(x, y, Math.floor(random() * 4));
  return terrain;
}
/** A track that wanders until it is shut in or long enough, and never branches. */
function wander(random: () => number): Cell[] {
  const rails = new TileLayer(SIZE, SIZE);
  const cells: Cell[] = [[2 + Math.floor(random() * 20), 2 + Math.floor(random() * 20)]];
  rails.set(...cells[0], true);
  while (cells.length < 40) {
    const [x, y] = cells[cells.length - 1];
    const free = ORTHOGONAL.map(({ dx, dy }) => [x + dx, y + dy] as const).filter(([nx, ny]) =>
      nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && !rails.has(nx, ny) && tracksBeside(rails, nx, ny).length === 1);
    if (free.length === 0) break;
    cells.push(free[Math.floor(random() * free.length)]);
    rails.set(...cells[cells.length - 1], true);
  }
  return cells;
}
const RING: Cell[] = [[5, 5], [6, 5], [7, 5], [7, 6], [7, 7], [6, 7], [5, 7], [5, 6]];

/** Left edge, middle and right edge of the deck at a point. */
const across = ({ x, y, z, nx, ny }: TrackPoint) => [-DECK_HALF, 0, DECK_HALF].map((d) => fracToLocal(x + nx * d, y + ny * d, z));
const colors = (shapes: Shape[]) => new Set(shapes.map(({ color }) => color));
const RED = RAIL.buffer;

describe('layTrack', () => {
  it('lets neighbouring decks meet edge to edge on every slope and over water, 26 px above the middle of their common edge, or of that of a bridge', () => {
    const random = createRng(3);
    let bends = 0;
    for (let i = 0; i < 200; i++) {
      const terrain = hills(random);
      const { tiles, ring } = lay(i % 10 === 0 ? RING : wander(random), [], terrain);
      tiles.forEach((tile, k) => {
        const next = tiles[k + 1] ?? (ring ? tiles[0] : undefined);
        if (tile.points.length > 2) bends++;
        if (next === undefined) return;
        const [end, start] = [tile.points[tile.points.length - 1], next.points[0]];
        expect(across(end)).toEqual(across(start));
        const [x, y] = [Math.max(tile.x, next.x), Math.max(tile.y, next.y)];
        const corners = tile.y === next.y
          ? [terrain.getVertexHeight(x, y), terrain.getVertexHeight(x, y + 1)]
          : [terrain.getVertexHeight(x, y), terrain.getVertexHeight(x + 1, y)];
        expect([end.x, end.y]).toEqual(tile.y === next.y ? [x, y + 0.5] : [x + 0.5, y]);
        expect(end.z).toBe(((roadHeight(corners[0]) + roadHeight(corners[1])) / 2) * ELEVATION_HEIGHT + 26);
      });
    }
    expect(bends).toBeGreaterThan(100);
  });

  it('keeps the deck over its own tile, also in a bend', () => {
    const { tiles } = lay([[5, 5], [6, 5], [7, 5], [7, 6], [7, 7]]);
    const [, , corner] = tiles;
    expect(corner.points).toHaveLength(7);
    for (const { x, y, nx, ny } of corner.points) for (const d of [-DECK_HALF, DECK_HALF]) {
      expect(x + nx * d).toBeGreaterThanOrEqual(7);
      expect(x + nx * d).toBeLessThanOrEqual(8);
      expect(y + ny * d).toBeGreaterThanOrEqual(5);
      expect(y + ny * d).toBeLessThanOrEqual(6);
      expect(Math.hypot(nx, ny)).toBeCloseTo(1);
    }
    // The same distance from the corner that it goes round.
    for (const { x, y } of corner.points) expect(Math.hypot(x - 7, y - 6)).toBeCloseTo(0.5);
  });

  it('cuts straight through a staircase', () => {
    const { tiles } = lay([[5, 5], [6, 5], [6, 6], [7, 6], [7, 7], [8, 7]]);
    const cut = tiles.slice(1, -1).map(({ points }) => points);
    expect(cut.map((points) => points.length)).toEqual([2, 2, 2, 2]);
    for (const [a, b] of cut) expect([b.x - a.x, b.y - a.y]).toEqual([0.5, 0.5]);
  });

  it('leads an end into the station beside it, straight on if it can', () => {
    // Ends below one station and beside the other.
    const { gates, platforms, tiles } = lay(row(5, 5, 8), [station(1, 5, 3), station(2, 9, 5)]);
    expect(gates.map(({ x, y, side }) => ({ x, y, side }))).toEqual([
      { x: 5, y: 4, side: { dx: 0, dy: 1 } },
      { x: 9, y: 5, side: { dx: -1, dy: 0 } },
    ]);
    expect(platforms).toEqual([]);
    expect(tiles.some(({ looseStart, looseEnd }) => looseStart || looseEnd)).toBe(false);
    // Straight on, although another station lies beside the end, which gets a platform.
    const both = lay(row(5, 5, 8), [station(1, 8, 3), station(2, 9, 5)]);
    expect(both.gates.map(({ x, y }) => [x, y])).toEqual([[9, 5]]);
    expect(both.platforms.map(({ tile }) => [tile.x, tile.y])).toEqual([[8, 5]]);
  });

  it('runs through a line of one tile from station to station', () => {
    const across = lay([[5, 5]], [station(1, 5, 3), station(2, 3, 5), station(3, 6, 5)]);
    expect(across.gates.map(({ x, y }) => [x, y]).sort()).toEqual([[4, 5], [6, 5]]);
    expect(across.platforms).toHaveLength(1);
    const round = lay([[5, 5]], [station(1, 5, 3), station(2, 3, 5)]);
    expect(round.gates).toHaveLength(2);
    expect(round.tiles[0].points).toHaveLength(7);
    const one = lay([[5, 5]], [station(2, 3, 5)]);
    expect([one.gates.length, one.tiles[0].looseStart, one.tiles[0].looseEnd]).toEqual([1, false, true]);
  });

  it('ends a loose track just past the middle of its tile', () => {
    const { tiles, gates } = lay(row(5, 5, 7));
    expect(gates).toEqual([]);
    expect(tiles[0]).toMatchObject({ looseStart: true, looseEnd: false });
    expect(tiles[2]).toMatchObject({ looseStart: false, looseEnd: true });
    expect([tiles[0].points[0].x, tiles[2].points[1].x]).toEqual([5.38, 7.62]);
    // Alone and with nothing beside it, it has two ends.
    expect(lay([[5, 5]]).tiles[0]).toMatchObject({ looseStart: true, looseEnd: true });
  });

  it('has a platform on the side of every station that it passes, and none on a ring without stations', () => {
    for (const [x, y] of [[6, 3], [6, 6]]) {
      const track = lay(row(5, 5, 8), [station(1, x, y)]);
      expect(track.gates).toEqual([]);
      const [{ tile, side }] = track.platforms;
      const { ny } = tile.points[0];
      expect(Math.sign(ny * side)).toBe(Math.sign(y - 5));
    }
    const ring = lay(RING, [station(1, 8, 5)]);
    expect([ring.ring, ring.gates.length, ring.platforms.length]).toEqual([true, 0, 1]);
    expect(lay(RING).platforms).toEqual([]);
  });
});

describe('the shapes', () => {
  it('have a buffer at a loose end only', () => {
    const { tiles } = lay(row(5, 5, 7), [station(1, 8, 5)]);
    expect(tiles.map((tile) => colors(deckShapes(tile)).has(RED))).toEqual([true, false, false]);
  });

  it('show only the walls that face the viewer', () => {
    const walls = (cells: Cell[], k: number) => plainDeckShapes(lay(cells).tiles[k]).length - 1;
    expect(walls(row(5, 5, 7), 1)).toBe(1);
    expect(walls([[5, 5], [5, 6], [5, 7]], 1)).toBe(1);
    // Straight towards the viewer both long sides are edge on.
    expect(walls([[5, 5], [6, 5], [6, 6], [7, 6], [7, 7]], 2)).toBe(0);
  });

  it('of a half clear deck do not lie over each other', () => {
    for (const { points, line, outline } of lay(RING).tiles.flatMap(plainDeckShapes)) {
      expect([line, Boolean(outline)]).toEqual([undefined, false]);
      expect(points.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('put the platform beside the deck, not under it', () => {
    const { platforms, tiles } = lay(row(5, 5, 8), [station(1, 6, 3)]);
    const top = platformShapes(platforms[0], true).at(-1)!.points;
    const deck = plainDeckShapes(tiles[1]).at(-1)!.points;
    // The far side of the deck is the near side of the platform.
    expect(Math.max(...top.map(({ y }) => y))).toBeCloseTo(Math.max(...deck.map(({ y }) => y)) - 2 * DECK_HALF * 16);
  });

  it('lay the shadow on the ground, to the left of the track', () => {
    const [tile] = lay(row(5, 5, 7), [station(1, 3, 5)]).tiles;
    const middle = (points: { x: number; y: number }[]) => points.reduce((sum, { y }) => sum + y, 0) / points.length;
    const deck = plainDeckShapes(tile).at(-1)!.points;
    const shadow = trackShadow(tile);
    expect(middle(shadow) - middle(deck)).toBeGreaterThan(26);
    expect(shadow[0].x).toBeLessThan(deck[0].x);
  });

  it('open the gatehouse towards the viewer only on the sides that he sees', () => {
    const mouth = (dx: number, dy: number) => gateShapes({ x: 5, y: 5, side: ORTHOGONAL.find((side) => side.dx === dx && side.dy === dy)!, ground: 12 }).length > 3;
    expect([mouth(1, 0), mouth(0, 1), mouth(-1, 0), mouth(0, -1)]).toEqual([true, true, false, false]);
  });

  it('goes on over a low block without a gap, from every side and on high ground', () => {
    const high = new Terrain(SIZE, SIZE);
    for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) high.unsafeSetVertexHeight(x, y, 2);
    const lines: [Cell, Cell][] = [[[7, 5], [8, 5]], [[4, 5], [3, 5]], [[5, 7], [5, 8]], [[5, 4], [5, 3]]];
    for (const terrain of [new Terrain(SIZE, SIZE), high]) for (const cells of lines) {
      const { tiles, gates: [gate] } = lay(cells, [station(1, 5, 5)], terrain);
      const over: TrackTile[] = [];
      expect(pierShapes(gate, (tile) => { over.push(tile); return []; })).toHaveLength(4); // its pillar
      const [edge, end] = over[0].points;
      const ends = tiles.flatMap(({ points }) => [points[0], points[points.length - 1]]);
      expect(ends.some(({ x, y, z }) => x === edge.x && y === edge.y && z === edge.z)).toBe(true);
      // The roof begins 0.1 tiles inside the lot.
      for (const at of [end.x, end.y]) expect(Math.abs(at - 6)).toBeLessThan(0.9 - DECK_HALF);
    }
  });

  it('keep the gatehouse on the tile of its station, at the edge to the track', () => {
    for (const side of ORTHOGONAL) {
      const roof = gateShapes({ x: 5, y: 5, side, ground: 0 })[2].points.map(({ x, y }) => ({ x: (x / 32 + (y + 43) / 16) / 2, y: ((y + 43) / 16 - x / 32) / 2 }));
      const [xs, ys] = [roof.map(({ x }) => x), roof.map(({ y }) => y)];
      for (const n of [...xs, ...ys]) expect(n > 5 && n < 6).toBe(true);
      const along = side.dx !== 0 ? xs : ys;
      expect(side.dx + side.dy > 0 ? Math.max(...along) : Math.min(...along)).toBeCloseTo(side.dx + side.dy > 0 ? 5.98 : 5.02);
    }
  });
});

describe('hasPillar', () => {
  const nowhere = () => false;
  const along = (x: number, y: number) => y === 5 && x >= 0;
  const crossing = (x: number, y: number) => y === 5 || x === 6;

  it('stands on open ground everywhere, and under the end of a track', () => {
    for (const tile of [...lay(RING).tiles, ...lay(row(5, 5, 7)).tiles]) {
      expect(hasPillar(tile, nowhere)).toBe(true);
      expect(pillarShapes(tile)).toHaveLength(4); // the post and its wide top, two walls each
    }
  });

  it('stands on a road only between its lanes: not in a junction, a bend or at an end, nor where the track bends', () => {
    const { tiles } = lay(row(5, 5, 7));
    expect(tiles.map((tile) => hasPillar(tile, along))).toEqual([true, true, true]);
    expect(tiles.map((tile) => hasPillar(tile, crossing))).toEqual([true, false, true]);
    expect(tiles.map((tile) => hasPillar(tile, (x, y) => y === 5 && x >= 5 && x <= 7))).toEqual([false, true, false]);
    // Across a road.
    expect(hasPillar(tiles[1], (x) => x === 6)).toBe(true);
    const bend = lay([[5, 5], [6, 5], [6, 6]]).tiles[1];
    expect(hasPillar(bend, along)).toBe(false);
  });
});
