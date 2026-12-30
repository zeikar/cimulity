/**
 * Open land in several greens: golden where the grass is dry, deep green elsewhere, drifts of flowers, and on the heights a hint of dry
 * heath. The colours are one soft picture of the whole map, and all open grass is filled with its part of it. So a new season paints this
 * picture and draws no tile again. Beside whatever is built, and at beaches, the grass keeps its own green, by which it is told from an
 * empty zone and pavement.
 */

import { BufferImageSource, Texture } from 'pixi.js';
import { MAP_SIZES } from '../core/mapSizes';
import { TileType } from '../core/Tile';
import { turnOf, type CityView } from './cityView';
import { clamp01 } from './life/quadWriter';
import type { TilePoint } from './roadSurface';
import { endlessHeights } from './terrain/tileCornerHeights';
import { decoHash, noise } from './visuals/polygon/decorationPlacement';
import { isShore, type VertexHeight } from './visuals/polygon/shoreLine';
import { LIGHTING_Z_SCALE, faceBrightness, normalize } from './visuals/lighting';
import { mixColor } from './visuals/style/daylight';
import { HEATH, MEADOW, SLOPE } from './visuals/style/groundColors';
import type { lookOf } from './visuals/style/seasons';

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

/** The colours at a point of core that no building changes, worked out once too; `edge` and `ochre` are the dice of the heath. */
const spots = new Map<number, { green: number; share: number; edge: number; ochre: number }>();
function spotAt(x: number, y: number) {
  // Twice as wide as any map, because places can be negative.
  const key = Math.round(y * DENSE) * 2 * SIDE + Math.round(x * DENSE);
  let spot = spots.get(key);
  if (spot === undefined) spots.set(key, (spot = {
    green: greenAt(x, y), share: flowersAt(driftsNear(x, y), x, y).share, edge: noise(x, y, 2.3, HEATH_SALT), ochre: smooth(noise(x, y, 3.4, HEATH_SALT + 1)),
  }));
  return spot;
}

/** Open grass on which nothing is built, and no beach. */
function isMeadow(world: CityView, heightAt: (x: number, y: number) => number, x: number, y: number): boolean {
  return world.getMap().getTile(x, y)?.type === TileType.GRASS && world.getStructureMap().getStructureAt(x, y) === null
    && !world.isWater(x, y) && !isShore((dx, dy) => heightAt(x + dx, y + dy));
}

const HEATH_SALT = 43;
/** Land from this height on has a trace of heath, and from the second on nothing but heath. */
const HEATH_HEIGHTS = [3.6, 5.8] as const;
/** So many corners to each side the height counts, less the farther: the green goes over into the heath in two or three tiles. */
const REACH = 2;

/** Can there be heath on this tile? */
export function hasHeath(height: VertexHeight): boolean {
  for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) if (height(x, y) > HEATH_HEIGHTS[0]) return true;
  return false;
}

/** How high the land round each corner of the ground is, 0..1 between the two heights of the heath, row by row. */
function heathByCorner(heightAt: (x: number, y: number) => number, across: number, down: number): Float32Array {
  const [low, high] = HEATH_HEIGHTS;
  const wide = across + 2 * REACH;
  /** Each value with those beside it, `step` apart, in a grid that has no neighbours at its rim. */
  const spread = (from: Float32Array, step: number) => from.map((value, n) => {
    let sum = value * (REACH + 1);
    for (let k = 1; k <= REACH; k++) sum += ((from[n - k * step] ?? 0) + (from[n + k * step] ?? 0)) * (REACH + 1 - k);
    return sum / (REACH + 1) ** 2;
  });
  const own = Float32Array.from({ length: wide * (down + 2 * REACH) }, (_, n) => clamp01((heightAt((n % wide) - REACH, Math.floor(n / wide) - REACH) - low) / (high - low)));
  const round = spread(spread(own, 1), wide);
  return Float32Array.from({ length: across * down }, (_, n) => round[(Math.floor(n / across) + REACH) * wide + (n % across) + REACH]);
}

/** How much brighter or darker than level ground the land round each corner is, row by row, and 0 where `isAsked` says no. */
const reliefByCorner = (heightAt: (x: number, y: number) => number, across: number, down: number, isAsked: (corner: number) => boolean): Float32Array =>
  Float32Array.from({ length: across * down }, (_, n) => {
    if (!isAsked(n)) return 0;
    const [x, y] = [n % across, Math.floor(n / across)];
    const fall = (dx: number, dy: number) => ((heightAt(x - dx, y - dy) - heightAt(x + dx, y + dy)) / 2) * LIGHTING_Z_SCALE;
    return faceBrightness(normalize([fall(1, 0), fall(0, 1), 1])) - 1;
  });

/** Pixels for each tile along a side. */
const DENSE = 2;
/** One of them lies on every corner of a tile. */
const SIDE = MAP_SIZES.large * DENSE + 1;
/** All land takes from it, and there is one map. */
const newPicture = () => new Texture({
  source: new BufferImageSource({ resource: new Uint8Array(SIDE * SIDE * 4), width: SIDE, height: SIDE, alphaMode: 'premultiplied-alpha', scaleMode: 'linear', addressMode: 'repeat', autoGarbageCollect: false }),
});
/** It lies over the picture of the grass. */
export const MEADOW_TEXTURE = newPicture();
/** And this one over the light of the slopes too, which would leave nothing of so faint a colour. */
export const HEATH_TEXTURE = newPicture();
/** Where in them a corner of the ground is, in pixels. */
export const meadowUv = (vx: number, vy: number) => ({ u: vx * DENSE + 0.5, v: vy * DENSE + 0.5 });

/** What each pixel shows of its green, as `greenAt`, how thickly flowers stand there, and how much heath, of which so much is ochre, and how much light its slope takes or adds. */
const greens = new Float32Array(SIDE * SIDE);
const shares = new Float32Array(SIDE * SIDE);
const dries = new Float32Array(SIDE * SIDE);
const ochres = new Float32Array(SIDE * SIDE);
const reliefs = new Float32Array(SIDE * SIDE);
/** How much of the land there is heath, also beside whatever is built. */
const heaths = new Float32Array(SIDE * SIDE);
type SeasonLook = Pick<ReturnType<typeof lookOf>, 'flat' | 'slope'>;
let look: SeasonLook = { flat: (color) => color, slope: SLOPE.grass };

function put(pixels: Uint8Array, n: number, color: number, cover: number): void {
  pixels[n * 4] = (color >> 16) * cover;
  pixels[n * 4 + 1] = ((color >> 8) & 255) * cover;
  pixels[n * 4 + 2] = (color & 255) * cover;
  pixels[n * 4 + 3] = 255 * cover;
}

function paint(): void {
  // One light green for all flowers: their own colours over grass are mud.
  const [dry, lush, drift, straw, ochre] = [MEADOW.dry, MEADOW.lush, MEADOW.drift, HEATH.straw, HEATH.ochre].map(look.flat);
  const [meadow, heath] = [MEADOW_TEXTURE, HEATH_TEXTURE].map(({ source }) => source.resource as Uint8Array);
  greens.forEach((green, n) => {
    const under = Math.abs(green) * (green < 0 ? MEADOW.dryCover : MEADOW.lushCover);
    const over = shares[n] * MEADOW.driftCover;
    const cover = 1 - (1 - under) * (1 - over);
    const plain = green < 0 ? dry : lush;
    // Most of the land has no drift, and all of this runs at every change of the land.
    put(meadow, n, over === 0 ? plain : mixColor(plain, drift, over / cover), cover);
    if (dries[n] === 0) return put(heath, n, 0, 0);
    // Light and shade of the slopes once more: the heath lies over theirs, and they say how high it is.
    const [dyed, relief] = [dries[n] * HEATH.cover, dries[n] * Math.abs(reliefs[n]) * HEATH.relief];
    const all = 1 - (1 - dyed) * (1 - relief);
    put(heath, n, mixColor(mixColor(straw, ochre, ochres[n]), reliefs[n] < 0 ? look.slope.shade : look.slope.sun, relief / all), all);
  });
  for (const { source } of [MEADOW_TEXTURE, HEATH_TEXTURE]) source.update();
}

/** How much of the ground at a point of the city last given to `layMeadows` is heath, 0..1. */
export const heathAt = (x: number, y: number): number => heaths[Math.round(y * DENSE) * SIDE + Math.round(x * DENSE)];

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
  const high = heathByCorner(heightAt, w + 1, h + 1);
  const lights = reliefByCorner(heightAt, w + 1, h + 1, (corner) => high[corner] > 0);
  for (const layer of [greens, shares, dries, heaths]) layer.fill(0);
  for (let j = 0; j <= h * DENSE; j++) for (let i = 0; i <= w * DENSE; i++) {
    const [u, v] = [i / DENSE, j / DENSE];
    const [left, right, back, front] = [Math.floor(u), Math.ceil(u), Math.floor(v) * (w + 1), Math.ceil(v) * (w + 1)];
    const mean = (corners: ArrayLike<number>) => (corners[back + left] + corners[back + right] + corners[front + left] + corners[front + right]) / 4;
    const open = mean(isOpen);
    const above = mean(high);
    if (open + above === 0) continue;
    const { x, y } = turn.place(turn.corePoint({ x: u, y: v }));
    const n = j * SIDE + i;
    const { green, share, edge, ochre } = spotAt(x, y);
    // It begins in bays and tongues.
    heaths[n] = smooth(clamp01(above * 1.5 - edge * 0.5));
    // No deep green up there.
    greens[n] = green * open * (green > 0 ? 1 - heaths[n] : 1);
    shares[n] = share * open;
    dries[n] = heaths[n] * open;
    ochres[n] = ochre;
    if (above > 0) reliefs[n] = mean(lights);
  }
  paint();
}

/** `now`: from a colour in summer to that of the season, and its light on slopes. */
export function showMeadows(now: SeasonLook): void {
  look = now;
  paint();
}
