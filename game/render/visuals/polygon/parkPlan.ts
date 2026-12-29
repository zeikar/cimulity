/**
 * What is where in the parks of a city: tiles that touch are one park, with large scenes that need room, small ones, paths that link
 * them with each other and with the streets, and quiet lawn between them.
 *
 * Pure module: no Pixi, no DOM. All of it is in the tiles of core, so that a park is the same from every side.
 */

import type { TileCoord } from '../../../types/coordinates';
import { decoHash, PARK_SALT, restOf, type DecoKind } from './decorationPlacement';
import { shuffled } from './zoneLooks';

/** What a park of one tile is, and the small places in a larger one. What it is built of is drawn in `parkDrawing.ts`. */
export const PARK_LOOKS = ['roses', 'pond', 'playground', 'court', 'plaza', 'bandstand', 'maze', 'grove'] as const;
export type ParkLook = (typeof PARK_LOOKS)[number];
const columnLook = shuffled(47, PARK_LOOKS.length);
const rowLook = shuffled(51, PARK_LOOKS.length);

/** By the place alone (see `Turn.place`), so that a park keeps its look whatever comes beside it. Two up to six tiles apart along a street never have the same. */
export const parkLookAt = (x: number, y: number): ParkLook => PARK_LOOKS[(columnLook(x) + rowLook(y)) % PARK_LOOKS.length];
/** One has no middle that a path could lead to, and the other lets nobody through. */
const NO_PLACES: ReadonlySet<ParkLook> = new Set(['grove', 'maze']);

/** Scenes on a square of tiles. */
export const BLOCK_LOOKS = ['lake', 'pitch', 'garden', 'fair', 'meadow'] as const;
export type BlockLook = (typeof BLOCK_LOOKS)[number];
/** Tiles from one scene of four to the next, from one small place to the next, and from lamp to lamp. */
const APART = 3;
/** The same for great lakes. */
const LAKES_APART = 13;
/** So that scenes side by side on the grid of `spaced` are never alike. */
const blockLookAt = (x: number, y: number): number => restOf(Math.floor(x / APART) + 2 * Math.floor(y / APART), BLOCK_LOOKS.length);
const PATHS_SALT = 14;
const LAKES_SALT = 15;

/** In tiles from the top corner of a tile. */
export type Spot = readonly [number, number];
/** North, east, south and west. */
export const SIDES_OF_TILE = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
export type ParkJoins = readonly [boolean, boolean, boolean, boolean];

/** Of the park on a tile of core. */
export interface ParkPlan extends TileCoord {
  /** Whatever is chosen by the tile is chosen by this: see `Turn.place`. */
  place: TileCoord;
  /** A `walk` has paths, a `lawn` only grass and trees. */
  look: ParkLook | BlockLook | 'walk' | 'lawn';
  /** Of a scene on several tiles: which of them this is, as the offset from the one with the lowest x and y in core. */
  part?: TileCoord & { readonly size: number };
  /** Is there more of the park at the north, east, south and west side? It has a hedge at the others. */
  joins: ParkJoins;
  /** Where paths from the middle of the tile leave it. */
  ways: readonly Spot[];
  /** Straight paths over the edges of tiles, into the middle of a scene. */
  spurs: readonly (readonly [Spot, Spot])[];
  /** The tiles round the whole park, all its own share them: its lamps hang on the streets there. */
  beside: readonly TileCoord[];
  hasLamp: boolean;
}

/** Of every park of a city, by `parkKey`. */
export type ParkPlans = ReadonlyMap<number, ParkPlan>;
/** Also for tiles a little outside the map. No text: a drag asks for it some ten thousand times. */
export const parkKey = (x: number, y: number): number => (x + 16) * 1024 + y + 16;

type Tile = TileCoord & { readonly id: number; readonly place: TileCoord };
type Block = TileCoord & { readonly place: TileCoord; readonly size: number; readonly look: BlockLook; /** The id of the tile that made it whole. */ readonly complete: number };
type Is = (x: number, y: number) => boolean;
/** By `parkKey`, a number that all tiles of one park share. */
type Groups = ReadonlyMap<number, number>;

const cells = (x: number, y: number, w: number, h = w): TileCoord[] => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
/** Does it hold on every tile of a square? Without a list of them, for what every park is asked. */
function everywhere(x: number, y: number, size: number, is: Is): boolean {
  for (let cy = y; cy < y + size; cy++) for (let cx = x; cx < x + size; cx++) if (!is(cx, cy)) return false;
  return true;
}

/**
 * Whatever was complete first takes its tiles first, so a tile that comes later never breaks up a scene or changes its look, but for
 * the largest lakes: where one gets its room, it takes the place of what was there. And one that joins two parks can bring two
 * scenes too close to each other. `origin`: that of the World.
 */
export function parkPlans(parks: Iterable<Omit<Tile, 'place'>>, heightAt: (x: number, y: number) => number, isRoad: Is = () => false, origin: TileCoord = { x: 0, y: 0 }): ParkPlans {
  const tiles = new Map<number, Tile>();
  for (const { id, x, y } of parks) tiles.set(parkKey(x, y), { id, x, y, place: { x: x - origin.x, y: y - origin.y } });
  const byAge = [...tiles.values()].sort((a, b) => a.id - b.id);
  const heights = new Map(byAge.map(({ x, y }) => [parkKey(x, y), heightAt(x, y)]));
  const isJoined = (x: number, y: number, [dx, dy]: Spot) => heights.get(parkKey(x + dx, y + dy)) === heights.get(parkKey(x, y));
  const joins = new Map(byAge.map(({ x, y }) => [parkKey(x, y), SIDES_OF_TILE.map((side) => isJoined(x, y, side)) as unknown as ParkJoins]));
  const isAlone = ({ x, y }: TileCoord) => !joins.get(parkKey(x, y))!.includes(true);
  const groups = groupsOf(byAge, isJoined);
  /** Two parks can meet at a corner or at a step, and are nothing to each other. */
  const isInPark = (own: TileCoord, x: number, y: number) => groups.get(parkKey(x, y)) === groups.get(parkKey(own.x, own.y));

  const blocks = blocksOf(tiles, byAge, groups);
  const blockAt = new Map(blocks.flatMap((block) => cells(block.x, block.y, block.size).map(({ x, y }) => [parkKey(x, y), block] as const)));
  const touchesBlock = (tile: TileCoord) => !everywhere(tile.x - 1, tile.y - 1, 3, (x, y) => !blockAt.has(parkKey(x, y)) || !isInPark(tile, x, y));

  const free = byAge.filter((tile) => !isAlone(tile) && !blockAt.has(parkKey(tile.x, tile.y)));
  const places = new Set(spaced(free.filter((tile) => !NO_PLACES.has(parkLookAt(tile.place.x, tile.place.y)) && !touchesBlock(tile)), groups).map(({ x, y }) => parkKey(x, y)));
  const walks = walksOf(free, places, blockAt, touchesBlock, groups);
  const isWalk: Is = (x, y) => walks.has(parkKey(x, y));

  const spurs = new Map<number, [Spot, Spot][]>();
  const ways = new Map<number, Spot[]>();
  for (const { x, y } of free) {
    if (!isWalk(x, y)) continue;
    const open = SIDES_OF_TILE.filter((side) => isJoined(x, y, side) && isWalk(x + side[0], y + side[1]));
    // A path goes on to the street at its end, and from a place there is always a gate.
    const gates = SIDES_OF_TILE.filter(([dx, dy]) => isRoad(x + dx, y + dy) && (open.length < 2 || places.has(parkKey(x, y)) || open.some(([ox, oy]) => ox === -dx && oy === -dy)));
    ways.set(parkKey(x, y), [...open, ...gates].map(([dx, dy]) => [0.5 + dx / 2, 0.5 + dy / 2]));
  }
  const walkGroups = groupsOf(free.filter(({ x, y }) => isWalk(x, y)), (x, y, side) => isJoined(x, y, side) && isWalk(x + side[0], y + side[1]));
  for (const { x, y, place, size } of blocks) {
    const middle: Spot = [x + size / 2, y + size / 2];
    /** The tiles at that side that are `is`: the one or two in its middle, or else any. */
    const beside = ([dx, dy]: Spot, is: Is): TileCoord[] => {
      const all = cells(dx === 0 ? x : dx < 0 ? x - 1 : x + size, dy === 0 ? y : dy < 0 ? y - 1 : y + size, dx === 0 ? size : 1, dx === 0 ? 1 : size);
      const inMiddle = all.slice((size - 1) >> 1, (size >> 1) + 1);
      return inMiddle.every((cell) => is(cell.x, cell.y)) ? inMiddle : all.filter((cell) => is(cell.x, cell.y)).slice(0, 1);
    };
    const link = ([dx, dy]: Spot, to: readonly TileCoord[], isPath: boolean) => {
      const at = [0, 1].map((axis) => to.reduce((sum, cell) => sum + (axis ? cell.y : cell.x) + 0.5, 0) / to.length) as unknown as Spot;
      // Between two tiles it begins at the path that runs past there.
      const isBetween = isPath && to.length > 1;
      const from: Spot = isBetween ? at : [at[0] - dx / 2, at[1] - dy / 2];
      for (const cell of [...cells(x, y, size), ...(isBetween ? to : [])]) {
        const key = parkKey(cell.x, cell.y);
        spurs.set(key, [...(spurs.get(key) ?? []), [from, middle].map(([u, v]) => [u - cell.x, v - cell.y]) as unknown as [Spot, Spot]]);
      }
      if (isPath && !isBetween) ways.get(parkKey(to[0].x, to[0].y))!.push([0.5 - dx / 2, 0.5 - dy / 2]);
    };
    // One goes in and out again on the other side. More paths than two only to those that no other way leads to.
    const across = SIDES_OF_TILE.map((_, i) => SIDES_OF_TILE[(i * 2 + (i >> 1) + (decoHash(place.x, place.y, PATHS_SALT) & 1)) % 4]);
    const paths = across.map((side) => ({ side, to: beside(side, (cx, cy) => isWalk(cx, cy) && isInPark({ x, y }, cx, cy)) })).filter(({ to }) => to.length > 0);
    const opposite = paths.filter(({ side }) => paths.some((other) => other.side[0] === -side[0] && other.side[1] === -side[1]));
    const linked = new Set<number>();
    let count = 0;
    for (const { side, to } of new Set([...opposite, ...paths])) {
      const group = walkGroups.get(parkKey(to[0].x, to[0].y))!;
      if (++count > 2 && linked.has(group)) continue;
      linked.add(group);
      link(side, to, true);
    }
    for (const side of SIDES_OF_TILE) {
      const streets = beside(side, isRoad);
      if (streets.length > 0) link(side, streets, false);
    }
  }

  const beside = new Map<number, TileCoord[]>();
  for (const { x, y } of byAge) {
    const group = groups.get(parkKey(x, y))!;
    const own = beside.get(group) ?? [];
    beside.set(group, own);
    for (const side of SIDES_OF_TILE) if (!isJoined(x, y, side)) own.push({ x: x + side[0], y: y + side[1] });
  }
  const plans = byAge.map((tile): ParkPlan => {
    const { x, y, place } = tile;
    const key = parkKey(x, y);
    const block = blockAt.get(key);
    const look = block?.look ?? (places.has(key) || isAlone(tile) ? parkLookAt(place.x, place.y) : isWalk(x, y) ? 'walk' : 'lawn');
    return {
      x, y, place, look, joins: joins.get(key)!, ways: ways.get(key) ?? [], spurs: spurs.get(key) ?? [], beside: beside.get(groups.get(key)!)!, hasLamp: false,
      ...(block && { part: { x: x - block.x, y: y - block.y, size: block.size } }),
    };
  });
  // At the end of a path there is a bench already.
  const lamps = new Set(spaced(plans.filter((plan) => plan.look === 'walk' && sidesFree(plan).length > (plan.ways.length > 1 ? 0 : 1)), groups, () => 0));
  return new Map(plans.map((plan) => [parkKey(plan.x, plan.y), lamps.has(plan) ? { ...plan, hasLamp: true } : plan]));
}

/** How well a spot lies on a grid over the whole map: with its column and its row, with one of them, or not at all. */
const fitOf = ({ place: { x, y } }: Pick<Tile, 'place'>): number => Number(x % APART === 0) + Number(y % APART === 0);

/**
 * Of `spots`, the oldest first, so many that no two in a park are less than `APART` tiles from each other. An older one keeps out a
 * younger one if it was taken, but also if it only lies better on the grid. So what follows a gap is soon on the grid again, and a
 * tile that is taken away does not move everything after it, all through the park. For lamps that is no matter, and with a `fit` that
 * is the same everywhere there are more of them.
 */
function spaced<T extends Omit<Tile, 'id'>>(spots: readonly T[], groups: Groups, fitAt = fitOf): T[] {
  const older = new Map<number, { isTaken: boolean; fit: number }>();
  return spots.filter((spot) => {
    const { x, y } = spot;
    const [own, fit] = [groups.get(parkKey(x, y)), fitAt(spot)];
    const isTaken = everywhere(x - APART + 1, y - APART + 1, 2 * APART - 1, (cx, cy) => {
      const other = older.get(parkKey(cx, cy));
      return !other || (!other.isTaken && other.fit <= fit) || groups.get(parkKey(cx, cy)) !== own;
    });
    older.set(parkKey(x, y), { isTaken, fit });
    return isTaken;
  });
}

/** Squares with a tile between one and the next. */
function blocksOf(tiles: ReadonlyMap<number, Tile>, byAge: readonly Tile[], groups: Groups): Block[] {
  /** All of one size with so much more `room` round them, the oldest first. */
  const squares = (from: readonly Tile[], size: number, room: number) => from.flatMap(({ x, y, place }) => {
    const group = groups.get(parkKey(x, y));
    let complete = 0;
    const isWhole = everywhere(x - room, y - room, size + 2 * room, (cx, cy) => {
      const key = parkKey(cx, cy);
      complete = Math.max(complete, tiles.get(key)?.id ?? 0);
      return groups.get(key) === group;
    });
    return isWhole ? [{ x, y, place, complete }] : [];
  }).sort((a, b) => a.complete - b.complete || fitOf(b) - fitOf(a) || a.y - b.y || a.x - b.x);

  const lakes: Block[] = [];
  // Only for a park with room for a way round it, and on one place in two: or every park that fills the ground between four streets would be the same.
  for (const square of squares(byAge.filter(({ place }) => decoHash(place.x, place.y, LAKES_SALT) % 2 === 0), 3, 1)) {
    if (lakes.every(({ x, y }) => Math.max(Math.abs(x - square.x), Math.abs(y - square.y)) >= LAKES_APART)) lakes.push({ ...square, size: 3, look: 'lake' });
  }
  const inLake = new Set(lakes.flatMap(({ x, y, size }) => cells(x, y, size)).map(({ x, y }) => parkKey(x, y)));
  const blocks = [...lakes];
  for (const square of spaced(squares(byAge, 2, 0).filter(({ x, y }) => everywhere(x - 1, y - 1, 4, (cx, cy) => !inLake.has(parkKey(cx, cy)))), groups)) {
    // By the place, but unlike those side by side with it if that can be. Farther ones do not count, or a change would go on from scene to scene, nor does a lake that another park gets later.
    const beside = blocks.filter((block) => block.x - square.x < 4 && square.x - block.x < block.size + 2 && block.y - square.y < 4 && square.y - block.y < block.size + 2
      && (block.complete < square.complete || groups.get(parkKey(block.x, block.y)) === groups.get(parkKey(square.x, square.y))));
    const alike = (look: BlockLook) => beside.filter((block) => block.look === look).length;
    const first = blockLookAt(square.place.x, square.place.y);
    const look = BLOCK_LOOKS.map((_, i) => BLOCK_LOOKS[(first + i) % BLOCK_LOOKS.length]).reduce((best, other) => (alike(other) < alike(best) ? other : best));
    blocks.push({ ...square, size: 2, look });
  }
  return blocks;
}

/** The tiles with paths: where the ground between the scenes is wide, only so many that all of it is still linked. The rest is lawn. */
function walksOf(free: readonly Tile[], places: ReadonlySet<number>, blockAt: ReadonlyMap<number, Block>, touchesBlock: (tile: TileCoord) => boolean, groups: Groups): ReadonlySet<number> {
  const walks = new Set(free.map(({ x, y }) => parkKey(x, y)));
  const sidesOf = ({ x, y }: TileCoord) => SIDES_OF_TILE.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter((cell) => groups.get(parkKey(cell.x, cell.y)) === groups.get(parkKey(x, y)));
  const scenesAt = (tile: TileCoord) => sidesOf(tile).flatMap((cell) => blockAt.get(parkKey(cell.x, cell.y)) ?? []);
  // Asked before any is taken away, so that a strip is never cut short.
  const wide = free.filter(({ x, y }) => {
    const own = groups.get(parkKey(x, y));
    return !places.has(parkKey(x, y)) && !everywhere(x - 1, y - 1, 2, (cx, cy) => !everywhere(cx, cy, 2, (tx, ty) => walks.has(parkKey(tx, ty)) && groups.get(parkKey(tx, ty)) === own));
  });
  // Those round a scene stay the longest, and of the others the newest goes first: then what comes later changes little of what was there.
  const order = wide.map((tile) => ({ ...tile, touches: touchesBlock(tile) })).sort((a, b) => Number(a.touches) - Number(b.touches) || b.id - a.id);
  for (const { x, y } of order) {
    const beside = sidesOf({ x, y }).filter((cell) => walks.has(parkKey(cell.x, cell.y)));
    // Can one still go from each to each of them, without a step out of the ring round this tile?
    const seen = beside.slice(0, 1);
    for (const at of seen) {
      for (const next of sidesOf(at)) {
        if (Math.max(Math.abs(next.x - x), Math.abs(next.y - y)) !== 1 || !walks.has(parkKey(next.x, next.y)) || seen.some((cell) => cell.x === next.x && cell.y === next.y)) continue;
        seen.push(next);
      }
    }
    // And from there into every scene that one gets to from here?
    if (beside.every((cell) => seen.some((other) => other.x === cell.x && other.y === cell.y)) && scenesAt({ x, y }).every((scene) => seen.some((cell) => scenesAt(cell).includes(scene)))) walks.delete(parkKey(x, y));
  }
  return walks;
}

/** Which of `tiles` hang together: for each the id of the first one of its group. */
function groupsOf(tiles: readonly Tile[], isLinked: (x: number, y: number, side: Spot) => boolean): Groups {
  const groups = new Map<number, number>();
  for (const first of tiles) {
    if (groups.has(parkKey(first.x, first.y))) continue;
    groups.set(parkKey(first.x, first.y), first.id);
    const found: TileCoord[] = [first];
    for (const { x, y } of found) for (const side of SIDES_OF_TILE) {
      const next = { x: x + side[0], y: y + side[1] };
      if (!isLinked(x, y, side) || groups.has(parkKey(next.x, next.y))) continue;
      groups.set(parkKey(next.x, next.y), first.id);
      found.push(next);
    }
  }
  return groups;
}

// ── Trees, benches and lamps ─────────────────────────────────────────────────

export interface ParkSlot {
  /** Unique stable key for this decoration. */
  key: string;
  kind: DecoKind;
  /** Of the full-size picture. */
  scale: number;
  /** Sub-tile screen-space X offset (px) added to the tile-center position. */
  dx: number;
  /** Sub-tile screen-space Y offset (px) added to the tile-center position. */
  dy: number;
  /** The picture stands the other way round: a bench along the other axis. */
  mirrored: boolean;
}
type Placed = readonly [kind: DecoKind, u: number, v: number, scale: number, mirrored?: boolean];

/** Every park has one, for the lights in winter. */
const FIR_SCALE = 0.72;

/** On the four sides, so far from the middle that none is behind what stands there. Where a path leads in there is none. */
const benchesRound = (far: number, scale: number): Placed[] =>
  SIDES_OF_TILE.map(([dx, dy]) => ['bench', 1 + dx * far, 1 + dy * far, scale, dx !== 0]);
/** Of a scene, in tiles from its first corner. Where something stands in the middle, trees are beside it from every side: behind it they would seem to grow out of it. Paths come in at the middle of each side. */
const BLOCK_OBJECTS: Record<BlockLook, readonly Placed[]> = {
  lake: [['fir', 0.74, 0.12, 0.72], ['willow', 1, 1, 0.72], ['birch', 0.14, 1.28, 0.68], ['bush', 1.82, 0.2, 0.8], ['bush', 0.2, 1.8, 0.8], ['bench', 1.62, 1.84, 0.8]],
  pitch: [['fir', 0.15, 0.15, 0.75], ['tree1', 1.86, 0.14, 0.6], ['tree0', 0.14, 1.86, 0.6]],
  garden: [['fir', 0.76, 0.1, 0.62], ...benchesRound(0.68, 0.7)],
  fair: [['fir', 0.74, 0.12, 0.7], ...benchesRound(0.86, 0.75)],
  meadow: [['oak', 1, 1, 1.05], ['fir', 0.17, 0.72, 0.8], ['birch', 1.83, 0.7, 0.85], ['birch', 1.9, 0.54, 0.7], ['tree1', 0.7, 1.84, 0.85], ['bush', 1.86, 1.3, 0.8]],
};
const GREAT_LAKE: readonly Placed[] = [['willow', 1.5, 1.5, 0.85], ['fir', 0.4, 0.2, 0.8], ['fir', 0.2, 0.42, 0.65], ['birch', 2.8, 0.3, 0.8], ['oak', 0.24, 2.74, 0.8], ['bush', 2.5, 0.2, 0.8], ['bush', 2.76, 2.72, 0.9], ['bench', 2.28, 2.88, 0.8]];

const fromMiddle = (u: number, v: number) => ({ dx: (u - v) * 32, dy: (u + v - 1) * 16 });
const PARK_TREES = ['oak', 'birch', 'tree0', 'tree1'] as const;
/** The trees along the paths are of one kind for so many tiles. */
const AVENUE_TILES = 6;
const AVENUE_SALT = 12;

/** `id`: of the structure on that tile. */
export function parkObjectsForCell(id: number, plan: ParkPlan): ParkSlot[] {
  const { place: { x, y }, look, part, joins } = plan;
  const placed = (objects: readonly Placed[]): ParkSlot[] =>
    objects.map(([kind, u, v, scale, mirrored = false], i) => ({ key: `park:${id}:${i}`, kind, scale, ...fromMiddle(u, v), mirrored }));
  if (part) {
    const all = part.size === 3 ? GREAT_LAKE : BLOCK_OBJECTS[look as BlockLook];
    return placed(all.filter(([, u, v]) => Math.floor(u) === part.x && Math.floor(v) === part.y)
      .map(([kind, u, v, scale, mirrored]): Placed => [kind, u - part.x, v - part.y, scale, mirrored])
      .filter(([kind, u, v]) => kind !== 'bench' || isClear(plan, u, v)));
  }
  if (look === 'walk' || look === 'lawn') return placed(greenery(plan));
  const h = decoHash(x, y, PARK_SALT);
  if (joins.includes(true)) {
    // At the west or north side, as in a park of one tile. Where paths come from both none is: it would stand before what one comes to see. On a plaza people walk there.
    const free = look !== 'plaza' && [SIDES_OF_TILE[3], SIDES_OF_TILE[0]].find((side) => !hasWay(plan, side));
    return placed([...(free ? [['fir', 0.5 + free[0] * 0.36, 0.5 + free[1] * 0.36, FIR_SCALE]] as const : []), ...(look === 'pond' ? [['reeds', 0.86, 0.32, 0.5]] as const : [])]);
  }
  const mirrored = (h & 1) === 1;
  const slot = (kind: DecoKind, dx: number, dy: number, scale: number) => ({ kind, dx: mirrored ? -dx : dx, dy, scale, mirrored });
  const tree = (bit: number, dx: number, dy: number) => slot(PARK_TREES_ALONE[(h >>> bit) & 3], dx, dy, 0.9);
  const slots = [
    // That of a maze is what one looks for in it. Any other stands at the back of a city that is not turned, and beside the middle from every side.
    look === 'maze' ? slot('fir', 0, 0, FIR_SCALE) : slot('fir', -12, -7.5, FIR_SCALE),
    ...(look === 'grove' ? [tree(1, 13, -5), tree(3, -19, 3), slot('bench', 15, 5, 0.8)] : []),
    ...(look === 'pond' ? [slot('reeds', 15, 4, 0.5)] : []),
  ];
  return slots.map((s, i) => ({ key: `park:${id}:${i}`, ...s }));
}
/** In the order that gave the groves of older cities their trees. */
const PARK_TREES_ALONE = ['tree0', 'tree1', 'oak', 'birch'] as const;

/** Whether no path into a scene runs there. */
const isClear = ({ spurs }: ParkPlan, u: number, v: number) => spurs.every(([[u0, v0], [u1, v1]]) => {
  const t = Math.min(1, Math.max(0, ((u - u0) * (u1 - u0) + (v - v0) * (v1 - v0)) / ((u1 - u0) ** 2 + (v1 - v0) ** 2)));
  return Math.hypot(u - u0 - t * (u1 - u0), v - v0 - t * (v1 - v0)) > 0.2;
});

const hasWay = ({ ways }: ParkPlan, [dx, dy]: Spot) => ways.some(([u, v]) => u === 0.5 + dx / 2 && v === 0.5 + dy / 2);

/** The spots beside a path, at the sides that none leads to. Where paths meet it is wider, with a bed that nothing should hide. */
function sidesFree(plan: ParkPlan): Spot[] {
  const far = plan.ways.length > 2 ? 0.33 : 0.22;
  return SIDES_OF_TILE.filter((side) => !hasWay(plan, side)).map(([dx, dy]): Spot => [0.5 + dx * far, 0.5 + dy * far]).filter(([u, v]) => isClear(plan, u, v));
}

/** Beside paths and on lawns: most trees at the outer edge of the park, and few in it, so that one sees across. */
function greenery(plan: ParkPlan): Placed[] {
  const { place: { x, y }, look, joins, ways, hasLamp } = plan;
  const pick = (channel: number) => decoHash(x, y, channel, AVENUE_SALT) % 100;
  const avenue = PARK_TREES[decoHash(Math.floor(x / AVENUE_TILES), Math.floor(y / AVENUE_TILES), AVENUE_SALT) % PARK_TREES.length];
  const isStrip = (!joins[0] && !joins[2]) || (!joins[1] && !joins[3]);
  const beat = restOf(x + y, 3);
  const corners = [[0.18, 0.18, 0, 3], [0.82, 0.18, 0, 1], [0.82, 0.82, 2, 1], [0.18, 0.82, 2, 3]].flatMap(([u, v, a, b], i): Placed[] => {
    const isEdge = !joins[a] || !joins[b];
    // A strip is an avenue: on every third tile two trees, one on each side.
    const grows = isStrip && look === 'walk' ? beat === 0 && i % 2 === 0 : pick(i) < (isEdge ? 45 : 7);
    if (!grows || !isClear(plan, u, v)) return [];
    if (!isEdge) return [['bush', u, v, 0.8]];
    return [pick(i + 10) < 14 ? ['fir', u, v, FIR_SCALE] : [avenue, u, v, 0.62 + (pick(i + 20) % 16) / 100]];
  });
  if (look === 'lawn') return pick(30) < 35 ? [...corners, [pick(31) < 50 ? 'oak' : avenue, 0.5, 0.5, 0.95]] : corners;
  const [first, second] = sidesFree(plan);
  // At the end of a path a bench, and the lamp opposite.
  const hasBench = first && (ways.length === 1 || (beat === 2 && !hasLamp));
  const lamp = hasBench ? second : first;
  return [...corners, ...(hasBench ? [['bench', ...first, 0.75, first[0] !== 0.5]] as const : []), ...(hasLamp ? [['lamp', ...lamp, 1]] as const : [])];
}
