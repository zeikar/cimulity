/**
 * The line between land and water, and the beach along it, with round corners: heights are smoothed before a contour is drawn
 * through them. Each tile draws its part of the same smooth field, so the parts meet at the edges of the tiles. Only the look:
 * which tile is water does not change. Pure.
 */

import { SEA_LEVEL } from '@/game/core/Terrain';
import type { ScreenCoord } from '@/game/types/coordinates';
import type { TilePoint } from '../../roadSurface';
import { NOT_TURNED } from '../../turn';
import { decoHash } from './decorationPlacement';

/** Height of a corner of the ground, counted in tiles from the top corner of the tile that is drawn. */
export type VertexHeight = (dx: number, dy: number) => number;

/** Cells per tile that the field is sampled in. */
const CELLS = 4;
/** Points are told apart by their place in 1/4096 of a tile; two of them make one safe integer. */
const KEYS_ACROSS = 8192;
/** In tiles: how round corners become. */
const ROUND = 0.34;
const RING = Array.from({ length: 8 }, (_, i) => [ROUND * Math.cos((i * Math.PI) / 4), ROUND * Math.sin((i * Math.PI) / 4)] as const);
/** The smooth height on a straight coast, right on the edge of the water tiles; a hair less, or rounding would decide on which side of it the line runs. */
const WATERLINE = RING.reduce((sum, [d]) => sum + Math.max(0, d), 0) / RING.length - 1e-7;
/** Of a beach, above the water line. */
const BEACH = 0.3;
const FOAM_WIDTH = 0.062;
const SALT = 41;

/** The heights at the corners of a tile and of those round it, read once: light, rock and shore all ask for them many times. */
export function heightsAround(height: VertexHeight): VertexHeight {
  const heights = Array.from({ length: 16 }, (_, n) => height((n % 4) - 1, Math.floor(n / 4) - 1));
  return (dx, dy) => heights[(dy + 1) * 4 + dx + 1];
}

/** Is there both land and water at the corners of this tile and of those round it? */
export function isShore(height: VertexHeight): boolean {
  let [wet, dry] = [false, false];
  for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
    if (height(x, y) <= SEA_LEVEL) wet = true;
    else dry = true;
  }
  return wet && dry;
}

function smoothHeight(height: VertexHeight, u: number, v: number): number {
  let sum = 0;
  for (const [du, dv] of RING) {
    const [x, y] = [u + du, v + dv];
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [tx, ty] = [x - x0, y - y0];
    sum += (height(x0, y0) * (1 - tx) + height(x0 + 1, y0) * tx) * (1 - ty) + (height(x0, y0 + 1) * (1 - tx) + height(x0 + 1, y0 + 1) * tx) * ty;
  }
  return sum / RING.length;
}

/** 0..1, smooth over about half a tile, at a point of core. */
function wave({ x, y }: ScreenCoord): number {
  const [gx, gy] = [Math.floor(x * 1.7), Math.floor(y * 1.7)];
  const [tx, ty] = [x * 1.7 - gx, y * 1.7 - gy];
  const at = (cx: number, cy: number) => (decoHash(cx, cy, SALT) % 100) / 99;
  return (at(gx, gy) * (1 - tx) + at(gx + 1, gy) * tx) * (1 - ty) + (at(gx, gy + 1) * (1 - tx) + at(gx + 1, gy + 1) * tx) * ty;
}

/** Outlines of the part of the tile where the sampled values are below 0. */
function regionBelow(value: (i: number, j: number) => number): TilePoint[][] {
  // Most tiles are all inside or all outside, and a turn draws every tile again.
  const values = Array.from({ length: (CELLS + 1) ** 2 }, (_, n) => value(n % (CELLS + 1), Math.floor(n / (CELLS + 1))));
  const inside = values.filter((v) => v < 0).length;
  if (inside === 0) return [];
  if (inside === values.length) return [[[0, 0], [1, 0], [1, 1], [0, 1]]];

  const edges = new Map<number, [number, TilePoint]>();
  const points = new Map<number, TilePoint>();
  const keyOf = ([u, v]: TilePoint): number => {
    const key = Math.round(u * 4096) * KEYS_ACROSS + Math.round(v * 4096);
    points.set(key, [u, v]);
    return key;
  };
  const edgeOf = (key: number, next: number) => key * KEYS_ACROSS ** 2 + next;
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const corners = ([[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const).map(([a, b]) => ({ a, b, value: values[b * (CELLS + 1) + a] }));
    if (corners.every((corner) => corner.value >= 0)) continue;
    const part = corners.flatMap((p, k): number[] => {
      const q = corners[(k + 1) % 4];
      const own = p.value < 0 ? [keyOf([p.a / CELLS, p.b / CELLS])] : [];
      if (p.value < 0 === q.value < 0) return own;
      // From the same end in both cells that share this side, so that both get the same point.
      const [from, to] = p.a + p.b < q.a + q.b ? [p, q] : [q, p];
      const t = from.value / (from.value - to.value);
      return [...own, keyOf([(from.a + (to.a - from.a) * t) / CELLS, (from.b + (to.b - from.b) * t) / CELLS])];
    }).filter((key, k, all) => key !== all[(k + 1) % all.length]);
    if (part.length < 3) continue;
    part.forEach((key, k) => {
      const next = part[(k + 1) % part.length];
      // A side that two cells share is inside.
      if (!edges.delete(edgeOf(next, key))) edges.set(edgeOf(key, next), [next, points.get(key)!]);
    });
  }

  const from = new Map<number, number[]>();
  for (const edge of edges.keys()) {
    const start = Math.floor(edge / KEYS_ACROSS ** 2);
    const others = from.get(start);
    if (others) others.push(edge);
    else from.set(start, [edge]);
  }
  const loops: TilePoint[][] = [];
  for (const first of edges.keys()) {
    const loop: TilePoint[] = [];
    let key: number | undefined = first;
    while (key !== undefined && edges.has(key)) {
      const [next, point]: [number, TilePoint] = edges.get(key)!;
      edges.delete(key);
      loop.push(point);
      key = from.get(next)?.find((other) => edges.has(other));
    }
    // Without the points in the middle of a straight line.
    const bent = loop.filter(([u, v], k) => {
      const [[pu, pv], [nu, nv]] = [loop[(k + loop.length - 1) % loop.length], loop[(k + 1) % loop.length]];
      return Math.abs((u - pu) * (nv - v) - (v - pv) * (nu - u)) > 1e-7;
    });
    if (bent.length > 2) loops.push(bent);
  }
  return loops;
}

/** Land above this is rock. Most land lies at 1 to 3 steps, so this is the caps of the highest hills, and on a map of hills also whole ridges. */
export const ROCK_MIN_HEIGHT = 4.5;

/** The rock on this tile, with round corners like the beaches. */
export function rockParts(height: VertexHeight): TilePoint[][] {
  let highest = 0;
  for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) highest = Math.max(highest, height(x, y));
  return highest > ROCK_MIN_HEIGHT ? regionBelow((i, j) => ROCK_MIN_HEIGHT - smoothHeight(height, i / CELLS, j / CELLS)) : [];
}

/** What lies on a tile of the shore, each on top of the one before. */
export interface ShoreParts { sand: TilePoint[][]; foam: TilePoint[][]; water: TilePoint[][] }

/** `x`, `y`: the tile of the picture. The beach is wide and narrow at the same places from every side. */
export function shoreParts(x: number, y: number, height: VertexHeight, turn = NOT_TURNED): ShoreParts {
  const size = CELLS + 1;
  const nodes = Array.from({ length: size * size }, (_, n) => {
    const [u, v] = [(n % size) / CELLS, Math.floor(n / size) / CELLS];
    return { above: smoothHeight(height, u, v) - SEA_LEVEL - WATERLINE, wave: wave(turn.place(turn.corePoint({ x: x + u, y: y + v }))) };
  });
  const region = (limit: (node: (typeof nodes)[number]) => number) => regionBelow((i, j) => {
    const node = nodes[j * size + i];
    return node.above - limit(node);
  });
  return {
    sand: region((node) => BEACH + 0.12 * (node.wave - 0.5)),
    // It gets thin and breaks off here and there.
    foam: region((node) => FOAM_WIDTH * Math.min(1, Math.max(-0.1, (node.wave - 0.24) * 2.2))),
    water: region(() => 0),
  };
}
