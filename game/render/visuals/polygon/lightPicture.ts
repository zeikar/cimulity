/**
 * The light of the time of day as a picture of a few pixels. Every fill of a building is multiplied with one of them, so a new
 * light is a new picture and no new drawing: one pixel for what is built, one for what lies on the ground, and one for each group of windows, which
 * goes from clear to white, as does one for the snow on each group of roofs. Lit panes and snow lie as fills of their own over the look of a summer day.
 * What else changes with the season is a white fill that takes all its colour from a pixel: flat paint on the ground, plants, pools and slabs.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { BINS, HOME_DOORS } from '../style/buildingColors';
import { LAMP_GROUPS, NOON, isLeafy, times, type Daylight } from '../style/daylight';
import { MEADOW } from '../style/groundColors';
import { FLATS, LOT_FLATS, SNOW_GROUPS, SUMMER, lookOf, roofSnow, shareOf, type SeasonNow } from '../style/seasons';
import { LIGHT, inShade } from '../style/tone';

const BUILT = 0;
const GROUND = 1;
const LAMPS = 2;
const SNOWS = LAMPS + LAMP_GROUPS;
const FLAT = SNOWS + SNOW_GROUPS;
const PLANTS = FLAT + FLATS.length;
const MOST_PLANTS = 64;
const COUNT = PLANTS + MOST_PLANTS;

/** Under the snow they are gone. */
const BLOOMS: readonly number[] = [...MEADOW.flowers, MEADOW.heart, MEADOW.darkHeart];

const pixels = new Uint8Array(COUNT * 4);
const texture = new Texture({
  source: new BufferImageSource({ resource: pixels, width: COUNT, height: 1, alphaMode: 'premultiplied-alpha', scaleMode: 'nearest', addressMode: 'repeat', autoGarbageCollect: false }),
});

/** So large that all of a building lies in the middle of one pixel. */
const SPREAD = 1e6;
const styles = Array.from({ length: COUNT }, (_, i) => ({
  texture,
  matrix: new Matrix(SPREAD, 0, 0, SPREAD, -(i + 0.5) * SPREAD, -0.5 * SPREAD),
  textureSpace: 'global' as const,
}));

/** Green, but paint: doors and bins, whose lids are darker. */
const NO_PLANTS: readonly number[] = [...BINS, ...BINS.map((color) => inShade(color, 0.7)), ...HOME_DOORS].flatMap((color) => [color, inShade(color, LIGHT.left)]);
/** Colours of plants, pools and slabs on buildings, each with its light, in the order of their pixels. They come as they are first drawn. */
const plants: { color: number; light: typeof BUILT | typeof GROUND }[] = [];
let daylight = NOON;
let season = SUMMER;

const put = (i: number, color: number): void => pixels.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);

function paint(): void {
  const look = lookOf(season);
  const lights = [daylight.built, daylight.ground];
  lights.forEach((light, i) => put(i, light));
  daylight.lamps.forEach((on, group) => pixels.fill(Math.round(on * 255), (LAMPS + group) * 4, (LAMPS + group + 1) * 4));
  roofSnow(season).forEach((share, group) => {
    put(SNOWS + group, daylight.ground);
    for (let k = 0; k < 4; k++) pixels[(SNOWS + group) * 4 + k] *= share;
  });
  const blooming = 1 - shareOf('winter', season);
  FLATS.forEach((color, i) => {
    put(FLAT + i, look.flat(color));
    if (BLOOMS.includes(color)) for (let k = 0; k < 4; k++) pixels[(FLAT + i) * 4 + k] *= blooming;
  });
  plants.forEach(({ color, light }, i) => put(PLANTS + i, times(look.leaf(color), lights[light])));
  texture.source.update();
}

export function showDaylight(now: Daylight): void {
  daylight = now;
  paint();
}

export function showSeason(now: SeasonNow): void {
  season = now;
  paint();
}

/** For a fill or stroke that takes the light of the day. `onGround`: a park, whose stones lie in the light of the ground too. */
export function inDaylight(color: number, onGround = false) {
  const leafy = isLeafy(color);
  const light = onGround || leafy ? GROUND : BUILT;
  if (LOT_FLATS.includes(color) || (leafy && !NO_PLANTS.includes(color))) {
    let i = plants.findIndex((plant) => plant.color === color && plant.light === light);
    if (i < 0 && plants.length < MOST_PLANTS) {
      i = plants.push({ color, light }) - 1;
      paint();
    }
    if (i >= 0) return { color: 0xffffff, ...styles[PLANTS + i] };
  }
  return { color, ...styles[light] };
}

/** For flat paint on the ground, whose container has the light. `tint`: that of a slope. */
export function groundPaint(color: number, tint = 0xffffff) {
  const i = FLATS.indexOf(color);
  return i < 0 ? { color: times(color, tint) } : { color: tint, ...styles[FLAT + i] };
}

/** For one that is only there while the lamps of `group` are on. */
export const byLamp = (color: number, group: number) => ({ color, ...styles[LAMPS + group] });
/** For one that is only there while snow lies on the roofs of `group`. */
export const inSnow = (color: number, group: number) => ({ color, ...styles[SNOWS + group] });

type Style = { color: number; matrix?: Matrix | null };
const pixelOf = ({ matrix }: Style): number => styles.findIndex((style) => style.matrix === matrix);
/** A lamp or snow, which lies over the look of a summer day. */
export const isOverlay = (style: Style): boolean => pixelOf(style) >= LAMPS && pixelOf(style) < FLAT;

/** The same without a light of its own: null for a lamp, and what shines at night in the light of the day. */
export function unlit<S extends Style>(style: S): S | null {
  const pixel = pixelOf(style);
  if (pixel < 0) return { ...style, ...inDaylight(style.color) };
  return pixel >= LAMPS && pixel < SNOWS ? null : style;
}

/** The same fill of a building with its colour of the summer, and in a pixel only its light. */
export function summerFill<S extends Style>(style: S): S {
  const plant = plants[pixelOf(style) - PLANTS];
  return plant ? { ...style, color: plant.color, matrix: styles[plant.light].matrix } : style;
}

paint();
