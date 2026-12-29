/**
 * New land beside a city of the normal size: once, on one side, TRACT_DEPTH tiles deep. Nothing can grow in place, because every map of
 * a World has a fixed size, so the city is copied into a larger one. Pure.
 */

import type { TileCoord } from '../types/coordinates';
import type { Rect } from './buildingFootprint';
import { workingHarbours } from './harbour';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';
import type { MapKind } from './mapKinds';
import { MAP_SIZES } from './mapSizes';
import { MAX_ELEVATION, MAX_PLAYER_SLOPE_DELTA, MIN_LAND_ELEVATION, SEA_LEVEL, projectTileHeightsToVertexHeights } from './Terrain';
import type { Terrain } from './Terrain';
import { generateLand } from './terrainGenerator';
import { World } from './World';

/** Of core, where the city has not been turned. */
export const SIDES = ['north', 'east', 'south', 'west'] as const;
export type Side = (typeof SIDES)[number];

export const TRACT_DEPTH = 32;
/** People from whom on a city may open new land, and below whom it no longer may: one that swings about the first number must not get the offer and lose it again every few days. */
export const LAND_FROM = 24_000;
const LAND_UNTIL = 23_000;
/** With less land than this share of its tiles, a tract is the open sea. */
const LEAST_LAND = 0.4;
/** From these shares of its tiles on, water and hills are worth a word; a hill begins at height HILL. */
const [MUCH_WATER, MANY_HILLS, HILL] = [0.06, 0.12, 4];

/** What the city was made of. Without the seed, as when the list of cities was lost, other land follows: it joins without a step too, but a river ends. */
export interface CityLand {
  readonly seed?: number;
  readonly kind?: MapKind;
}

/** What the player reads about a side before they choose. */
export interface Tract {
  readonly side: Side;
  /** Or flat land. */
  readonly hasHills: boolean;
  readonly water: 'coast' | 'river' | 'lakes' | null;
  /** Why it cannot be opened: there is hardly any land, or a harbour or ferry terminal that works now would get no ships. */
  readonly closed: 'sea' | 'ships' | null;
  /** Heights of its corners, by row, for a picture of it. */
  readonly heights: readonly (readonly number[])[];
}

/** Whether a city can open new land. `before`: it could a moment ago. */
export function offersLand(population: number, mapTiles: number, before: boolean): boolean {
  return mapTiles === SIZE ** 2 && population >= (before ? LAND_UNTIL : LAND_FROM);
}

/** The tract on each of `sides` of a city that can still get one; none for any other. Harbours on every side can close them all, until one is gone. */
export function landBeside(city: World, land: CityLand, sides: readonly Side[] = SIDES): Tract[] {
  if (!hasSides(city)) return [];
  const made = madeOf(land);
  return sides.map((side) => survey(city, side, made).tract);
}

/** The same city with the land on `side` open. What stands and lies in it stays as it is, tile by tile, and `getOrigin` tells where it is now. */
export function openLand(city: World, side: Side, land: CityLand): World {
  if (!hasSides(city)) throw new Error('openLand: only a city of the normal size gets new land');
  const { tract, larger } = survey(city, side, madeOf(land));
  if (tract.closed) throw new Error(`openLand: the ${side} is closed (${tract.closed})`);
  return larger();
}

const SIZE = MAP_SIZES.normal;
const hasSides = (city: World): boolean => city.getMap().getWidth() === SIZE && city.getMap().getHeight() === SIZE;

/** The new tiles of a city of `width` by `height` that has opened the land on `side`. */
export function newLandIn(side: Side, width: number, height: number): Rect {
  const isAcross = side === 'west' || side === 'east';
  return {
    x: side === 'east' ? width - TRACT_DEPTH : 0,
    y: side === 'south' ? height - TRACT_DEPTH : 0,
    w: isAcross ? TRACT_DEPTH : width,
    h: isAcross ? height : TRACT_DEPTH,
  };
}

/** What the seed made and makes, whatever the player did since. */
const madeOf = ({ seed, kind }: CityLand) => ({ ...generateLand(SIZE, SIZE, seed, kind), kind });
type Made = ReturnType<typeof madeOf>;

function survey(city: World, side: Side, made: Made): { tract: Tract; larger: () => World } {
  const by = { x: side === 'west' ? TRACT_DEPTH : 0, y: side === 'north' ? TRACT_DEPTH : 0 };
  const heights = widerHeights(city.getTerrain(), side, by, made);
  const larger = () => onWiderMap(city, by, heights);
  const tiles = tractOf(heights, by);
  const share = (test: (tile: NewTile) => boolean) => tiles.filter(test).length / tiles.length;
  const wet = share(({ corners }) => Math.min(...corners) <= SEA_LEVEL);
  // A tile of water at its edge is more than the river or the sea itself, so here half as many are enough.
  const hasMainWater = share(({ x, y }) => made.isMainWater(x, y)) >= MUCH_WATER / 2;
  const water = wet < MUCH_WATER ? null : hasMainWater && (made.kind === 'coast' || made.kind === 'river') ? made.kind : 'lakes';
  const closed = 1 - wet < LEAST_LAND ? 'sea' : losesShips(city, larger) ? 'ships' : null;
  const { x, y, w, h } = newLandIn(side, heights[0].length - 1, heights.length - 1);
  const own = heights.slice(y, y + h + 1).map((row) => row.slice(x, x + w + 1));
  return { tract: { side, hasHills: share(({ corners }) => Math.max(...corners) >= HILL) >= MANY_HILLS, water, closed, heights: own }, larger };
}

interface NewTile extends TileCoord {
  /** Heights. */
  readonly corners: readonly number[];
}

/** Every tile that is new, counted from the first of the old ones. */
function tractOf(heights: number[][], by: TileCoord): NewTile[] {
  const tiles: NewTile[] = [];
  for (let y = 0; y < heights.length - 1; y++) for (let x = 0; x < heights[y].length - 1; x++) {
    if (x >= by.x && y >= by.y && x < by.x + SIZE && y < by.y + SIZE) continue;
    tiles.push({ x: x - by.x, y: y - by.y, corners: [heights[y][x], heights[y][x + 1], heights[y + 1][x], heights[y + 1][x + 1]] });
  }
  return tiles;
}

/** Ships come from the edge of the map, so new land can cut them off. */
function losesShips(city: World, larger: () => World): boolean {
  const working = workingHarbours(city);
  if (working.length === 0) return false;
  const still = new Set(workingHarbours(larger()).map(({ id }) => id));
  return working.some(({ id }) => !still.has(id));
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * The corners of the larger map, by row: those of `terrain` with the first at `by`, and round them what the seed makes there. Where the
 * player changed the ground at the old edge, the new land begins with the same change, which fades out within a few tiles.
 */
function widerHeights(terrain: Terrain, side: Side, by: TileCoord, { elevations, beyond }: Made): number[][] {
  const tract = {
    north: () => [...beyond(0, -TRACT_DEPTH, SIZE, TRACT_DEPTH), ...elevations],
    south: () => [...elevations, ...beyond(0, SIZE, SIZE, TRACT_DEPTH)],
    west: () => beyond(-TRACT_DEPTH, 0, TRACT_DEPTH, SIZE).map((row, y) => [...row, ...elevations[y]]),
    east: () => beyond(SIZE, 0, TRACT_DEPTH, SIZE).map((row, y) => [...elevations[y], ...row]),
  };
  const made = projectTileHeightsToVertexHeights(tract[side]());
  const madeAtFirst = projectTileHeightsToVertexHeights(elevations);
  const isOld = (vx: number, vy: number) => vx >= by.x && vy >= by.y && vx <= by.x + SIZE && vy <= by.y + SIZE;

  const begin = (vx: number, vy: number): number => {
    const [x, y] = [vx - by.x, vy - by.y];
    if (isOld(vx, vy)) return terrain.getVertexHeight(x, y);
    // The corner of the old edge straight across, and those beside it: the further out, the more of them count, or each would draw a stripe.
    const [ex, ey] = [Math.min(SIZE, Math.max(0, x)), Math.min(SIZE, Math.max(0, y))];
    const away = Math.abs(x - ex) + Math.abs(y - ey);
    const wide = Math.floor(away / 2);
    let sum = 0, weights = 0;
    for (let k = -wide; k <= wide; k++) {
      const [cx, cy] = x === ex ? [ex + k, ey] : [ex, ey + k];
      if (cx < 0 || cy < 0 || cx > SIZE || cy > SIZE) continue;
      const weight = 1 + wide - Math.abs(k);
      sum += weight * (terrain.getVertexHeight(cx, cy) - madeAtFirst[cy][cx]);
      weights += weight;
    }
    const change = sum / weights;
    const left = 1 - smooth(Math.min(1, away / (4 + 2 * Math.abs(change))));
    // Ground that was cut down to the lowest step must not go on as a pit full of water.
    const least = made[vy][vx] > SEA_LEVEL && terrain.getVertexHeight(ex, ey) > SEA_LEVEL ? MIN_LAND_ELEVATION : SEA_LEVEL;
    return Math.min(MAX_ELEVATION, Math.max(least, made[vy][vx] + Math.round(change * left)));
  };
  const heights = made.map((row, vy) => row.map((_, vx) => begin(vx, vy)));

  // No step that the terrain tools could not make: first what is too low rises, then what is too high sinks. The old corners stay.
  const settle = (rise: 1 | -1, back: 1 | -1) => {
    for (let i = 0; i < heights.length; i++) for (let j = 0; j < heights[i].length; j++) {
      const [vx, vy] = back === 1 ? [j, i] : [heights[i].length - 1 - j, heights.length - 1 - i];
      if (isOld(vx, vy)) continue;
      for (const [dx, dy] of [[-1, 0], [-1, -1], [0, -1], [1, -1]]) {
        const beside = heights[vy + dy * back]?.[vx + dx * back];
        if (beside !== undefined) heights[vy][vx] = rise * Math.max(rise * heights[vy][vx], rise * beside - MAX_PLAYER_SLOPE_DELTA);
      }
    }
  };
  for (const rise of [1, -1] as const) for (const back of [1, -1] as const) settle(rise, back);
  return heights;
}

/** The city on a map with the corners `heights`, each of its tiles `by` farther on. It goes through its save, which has all that belongs to it. */
export function onWiderMap(city: World, by: TileCoord, heights: number[][]): World {
  const save = JSON.parse(serializeWorld(city));
  const [width, height] = [heights[0].length - 1, heights.length - 1];
  const cell = (old: number): number => (Math.floor(old / save.w) + by.y) * width + (old % save.w) + by.x;
  const at = ([x, y]: [number, number]) => [x + by.x, y + by.y];
  const [t, l] = [new Array(width * height).fill('grass'), new Array(width * height).fill(0)];
  for (let old = 0; old < save.w * save.h; old++) [t[cell(old)], l[cell(old)]] = [save.t[old], save.l[old]];
  for (const one of [...save.b, ...save.s]) {
    one.foot = one.foot.map(at);
    one.anc = at(one.anc);
    if (one.sr) one.sr = [...at(one.sr), ...one.sr.slice(2)];
  }
  for (const layer of ['rl', 'bs', 'se']) save[layer] = save[layer]?.map(cell);
  const terrain = { ...save.terrain, width, height, vertexHeights: heights, baseTiles: Array.from({ length: height }, () => new Array(width).fill('grass')) };
  const wider = new World(width, height, { regenerate: false });
  if (!deserializeWorldInto(wider, JSON.stringify({ ...save, w: width, h: height, t, l, o: [by.x, by.y], terrain }))) throw new Error('onWiderMap: the city does not load');
  return wider;
}
