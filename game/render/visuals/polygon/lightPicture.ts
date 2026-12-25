/**
 * The light of the time of day as a picture of a few pixels. Every fill of a building is multiplied with one of them, so a new
 * light is a new picture and no new drawing: one pixel for what is built, one for what lies on the ground, and one for each group of windows, which
 * goes from clear to white. Lit panes lie as fills of their own over the panes of the day.
 * What changes with the season is a white fill that takes all its colour from a pixel: flat paint on the ground, plants and pools.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { BINS, HOME_DOORS } from '../style/buildingColors';
import { LAMP_GROUPS, NOON, isLeafy, times, type Daylight } from '../style/daylight';
import { FLATS, POOLS } from '../style/seasons';
import { LIGHT, inShade } from '../style/tone';

const BUILT = 0;
const GROUND = 1;
const LAMPS = 2;
const FLAT = LAMPS + LAMP_GROUPS;
const PLANTS = FLAT + FLATS.length;
const MOST_PLANTS = 64;
const COUNT = PLANTS + MOST_PLANTS;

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
/** Colours of plants and pools on buildings, each with its light, in the order of their pixels. They come as they are first drawn. */
const plants: { color: number; light: typeof BUILT | typeof GROUND }[] = [];
let daylight = NOON;

const put = (i: number, color: number): void => pixels.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);

function paint(): void {
  const lights = [daylight.built, daylight.ground];
  lights.forEach((light, i) => put(i, light));
  daylight.lamps.forEach((on, group) => pixels.fill(Math.round(on * 255), (LAMPS + group) * 4, (LAMPS + group + 1) * 4));
  plants.forEach(({ color, light }, i) => put(PLANTS + i, times(color, lights[light])));
  texture.source.update();
}

export function showDaylight(now: Daylight): void {
  daylight = now;
  paint();
}

/** For a fill or stroke that takes the light of the day. `onGround`: a park, whose stones lie in the light of the ground too. */
export function inDaylight(color: number, onGround = false) {
  const leafy = isLeafy(color);
  const light = onGround || leafy ? GROUND : BUILT;
  if (POOLS.includes(color) || (leafy && !NO_PLANTS.includes(color))) {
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

type Style = { color: number; matrix?: Matrix | null };
const pixelOf = ({ matrix }: Style): number => styles.findIndex((style) => style.matrix === matrix);
export const isByLamp = (style: Style): boolean => pixelOf(style) >= LAMPS && pixelOf(style) < FLAT;

/** The same fill of a building with its colour of the summer, and in a pixel only its light. */
export function summerFill<S extends Style>(style: S): S {
  const plant = plants[pixelOf(style) - PLANTS];
  return plant ? { ...style, color: plant.color, matrix: styles[plant.light].matrix } : style;
}

FLATS.forEach((color, i) => put(FLAT + i, color));
paint();
