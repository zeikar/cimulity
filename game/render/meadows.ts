/**
 * Open land in several greens: golden where the grass is dry, deep green elsewhere, and drifts of flowers. The colours are one soft
 * picture of the whole map, and all open grass is filled with its part of it. So a new season paints this picture and draws no tile
 * again. Beside whatever is built, and at beaches, the grass keeps its own green, by which it is told from an empty zone.
 */

import { BufferImageSource, Texture } from 'pixi.js';
import { MAP_SIZES } from '../core/mapSizes';
import { TileType } from '../core/Tile';
import { turnOf, type CityView } from './cityView';
import { clamp01 } from './life/quadWriter';
import type { TilePoint } from './roadSurface';
import { endlessHeights } from './terrain/tileCornerHeights';
import { decoHash, noise } from './visuals/polygon/decorationPlacement';
import { isShore } from './visuals/polygon/shoreLine';
import { mixColor } from './visuals/style/daylight';
import { MEADOW } from './visuals/style/groundColors';

const GREENS = { size: 7, salt: 31 } as const;
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** At a place (see `Turn.place`), as all here: from -1 where the grass is dry to 1 where it is deep green. */
export const greenAt = (x: number, y: number): number => smooth(clamp01((noise(x, y, GREENS.size, GREENS.salt) - 0.5) * 1.4 + 0.5)) * 2 - 1;

/** A drift of flowers, in tiles of core: most of it of one colour of MEADOW.flowers, and some of the next one. */
interface Drift { x: number; y: number; r: number; flower: number }
/** Of so many tiles along both sides, every square has one or none. */
const SQUARE = 8;
const DRIFT_SALT = 37;
const DRIFTS_IN_100 = 70;

/** Out to so many of its radii a drift has flowers. */
const RIM = 1.2;

/** Those that reach the tile. */
function driftsNear(x: number, y: number): Drift[] {
  const [gx, gy] = [Math.floor(x / SQUARE), Math.floor(y / SQUARE)];
  return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => {
    const part = (i: number) => (decoHash(gx + dx, gy + dy, i, DRIFT_SALT) % 1000) / 1000;
    if (part(0) * 100 >= DRIFTS_IN_100) return [];
    return [{ x: (gx + dx + part(1)) * SQUARE, y: (gy + dy + part(2)) * SQUARE, r: 1.6 + part(3) * 2.4, flower: Math.floor(part(4) * MEADOW.flowers.length) }];
  })).filter((drift) => Math.hypot(drift.x - x - 0.5, drift.y - y - 0.5) < drift.r * RIM + 1);
}

/** The closest flowers at a point of core, 0..1, thinning out to the uneven rim of their drift. */
function flowersAt(drifts: readonly Drift[], x: number, y: number): { share: number; flower: number } {
  let [share, flower] = [0, 0];
  for (const drift of drifts) {
    const here = 2 * (RIM - Math.hypot(drift.x - x, drift.y - y) / drift.r - noise(x, y, 1.6, DRIFT_SALT) * 0.6);
    if (here > share) [share, flower] = [here, drift.flower];
  }
  return { share: Math.min(1, share), flower };
}

/** So many places on a tile where a tuft or a posy may be. */
const PLACES = 8;
/** Dry grass stands in loose groups of about so many tiles. */
const GROUP = 1.8;
/** The flowers of a posy, in px round its foot. */
const POSY = [[0, 0], [5.2, 1], [1.6, 4.7]].map(([dx, dy]) => {
  const moved = (shape: MeadowPlant['shape']) => shape.map(([x, y]) => [x + dx, y + dy] as const);
  return { petals: moved(MEADOW.bloom), heart: moved(MEADOW.heartShape) };
});

/** `color`: one of MEADOW, as is `shape`, in px round its foot. */
export interface MeadowPlant { at: TilePoint; color: number; shape: readonly (readonly [number, number])[]; scale: number }

const plants = new Map<string, MeadowPlant[]>();

/** What grows on the tile at a place, always the same: it is worked out once. */
export function meadowPlants(x: number, y: number): MeadowPlant[] {
  const key = `${x},${y}`;
  const known = plants.get(key);
  if (known !== undefined) return known;
  const drifts = driftsNear(x, y);
  const found = Array.from({ length: PLACES }, (_, i): MeadowPlant[] => {
    const part = (salt: number) => (decoHash(x, y, i, salt) % 1000) / 1000;
    const at: TilePoint = [0.05 + part(61) * 0.8, 0.05 + part(62) * 0.8];
    const [px, py] = [x + at[0], y + at[1]];
    const scale = 0.8 + part(66) * 0.4;
    const { share, flower } = flowersAt(drifts, px, py);
    if (part(63) < share) {
      if (part(64) < 0.25) return [{ at, color: MEADOW.tall, shape: MEADOW.blades, scale }];
      const kind = (flower + (part(65) < 0.2 ? 1 : 0)) % MEADOW.flowers.length;
      return POSY.slice(0, 1 + Math.floor(part(67) * POSY.length)).flatMap(({ petals, heart }): MeadowPlant[] =>
        [{ at, color: MEADOW.flowers[kind], shape: petals, scale }, { at, color: kind === 2 ? MEADOW.darkHeart : MEADOW.heart, shape: heart, scale }]);
    }
    const isGold = share === 0 && noise(px, py, GROUP, GREENS.salt) > 0.62 && part(63) < -2 * greenAt(px, py) - 1;
    return isGold ? [{ at, color: MEADOW.gold, shape: MEADOW.blades, scale }] : [];
  }).flat();
  plants.set(key, found);
  return found;
}

/** The colours at a point of core that no building changes, worked out once too. */
const spots = new Map<number, { green: number; share: number }>();
function spotAt(x: number, y: number) {
  // Twice as wide as any map, because places can be negative.
  const key = Math.round(y * DENSE) * 2 * SIDE + Math.round(x * DENSE);
  let spot = spots.get(key);
  if (spot === undefined) spots.set(key, (spot = { green: greenAt(x, y), share: flowersAt(driftsNear(x, y), x, y).share }));
  return spot;
}

/** Open grass on which nothing is built, and no beach. */
function isMeadow(world: CityView, heightAt: (x: number, y: number) => number, x: number, y: number): boolean {
  return world.getMap().getTile(x, y)?.type === TileType.GRASS && world.getStructureMap().getStructureAt(x, y) === null
    && !world.isWater(x, y) && !isShore((dx, dy) => heightAt(x + dx, y + dy));
}

/** Pixels for each tile along a side. */
const DENSE = 2;
/** One of them lies on every corner of a tile. */
const SIDE = MAP_SIZES.large * DENSE + 1;
const pixels = new Uint8Array(SIDE * SIDE * 4);
/** All open land takes from it, and there is one map. It lies over the picture of the grass. */
export const MEADOW_TEXTURE = new Texture({
  source: new BufferImageSource({ resource: pixels, width: SIDE, height: SIDE, alphaMode: 'premultiplied-alpha', scaleMode: 'linear', addressMode: 'repeat', autoGarbageCollect: false }),
});
/** Where in it a corner of the ground is, in pixels. */
export const meadowUv = (vx: number, vy: number) => ({ u: vx * DENSE + 0.5, v: vy * DENSE + 0.5 });

/** What each pixel shows of its green, as `greenAt`, and how thickly flowers stand there. */
const greens = new Float32Array(SIDE * SIDE);
const shares = new Float32Array(SIDE * SIDE);
let colorIn = (color: number): number => color;

function paint(): void {
  // One light green for all flowers: their own colours over grass are mud.
  const [dry, lush, drift] = [MEADOW.dry, MEADOW.lush, MEADOW.drift].map(colorIn);
  greens.forEach((green, n) => {
    const under = Math.abs(green) * (green < 0 ? MEADOW.dryCover : MEADOW.lushCover);
    const over = shares[n] * MEADOW.driftCover;
    const cover = 1 - (1 - under) * (1 - over);
    const color = mixColor(green < 0 ? dry : lush, drift, cover === 0 ? 0 : over / cover);
    pixels[n * 4] = (color >> 16) * cover;
    pixels[n * 4 + 1] = ((color >> 8) & 255) * cover;
    pixels[n * 4 + 2] = (color & 255) * cover;
    pixels[n * 4 + 3] = 255 * cover;
  });
  MEADOW_TEXTURE.source.update();
}

/** Call it when something was built or pulled down, or the ground or the side it is seen from changed. */
export function layMeadows(world: CityView): void {
  const turn = turnOf(world);
  const heightAt = endlessHeights(world.getTerrain());
  const [w, h] = [world.getMap().getWidth(), world.getMap().getHeight()];
  /** By corner of the tiles: is there meadow all round it? */
  const isOpen = new Uint8Array((w + 1) * (h + 1)).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!isMeadow(world, heightAt, x, y)) for (const at of [y * (w + 1) + x, (y + 1) * (w + 1) + x]) isOpen[at] = isOpen[at + 1] = 0;
  }
  greens.fill(0);
  shares.fill(0);
  for (let j = 0; j <= h * DENSE; j++) for (let i = 0; i <= w * DENSE; i++) {
    const [u, v] = [i / DENSE, j / DENSE];
    const ends = [[Math.floor(u), Math.floor(v)], [Math.ceil(u), Math.floor(v)], [Math.floor(u), Math.ceil(v)], [Math.ceil(u), Math.ceil(v)]];
    const open = ends.reduce((sum, [vx, vy]) => sum + isOpen[vy * (w + 1) + vx], 0) / 4;
    if (open === 0) continue;
    const { x, y } = turn.place(turn.corePoint({ x: u, y: v }));
    const n = j * SIDE + i;
    const { green, share } = spotAt(x, y);
    greens[n] = green * open;
    shares[n] = share * open;
  }
  paint();
}

/** `look`: from a colour in summer to that of the season. */
export function showMeadows(look: (color: number) => number): void {
  colorIn = look;
  paint();
}
