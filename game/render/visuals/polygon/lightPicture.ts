/**
 * The light of the time of day as a picture of a few pixels. Every fill of a building is multiplied with one of them, so a new
 * light is a new picture and no new drawing: one pixel for what is built, one for walls that face away from the sun, one for what lies on the ground, two for low blocks,
 * and one for each group of windows, which goes from clear to white, as does one for the snow on each group of roofs. Lit panes and snow lie as fills of
 * their own over the look of a summer day, and what swims on the lake of a park has a pixel that is clear while there is ice. What else changes, with the season or by a low sun, is a white fill that takes all its colour from a pixel:
 * flat paint on the ground, plants, pools, slabs, and glass towards the sun.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { BINS, GLASSES, HOME_DOORS, NO_POWER_GLASS, OFFICE_GLASSES } from '../style/buildingColors';
import { LAMP_GROUPS, NOON, blockLight, isLeafy, lowSun, mixColor, plateLight, times, type Daylight } from '../style/daylight';
import { BRIDGE, HEATH, MEADOW, PAVEMENT, PLANT_PAVEMENT, ROAD, SQUARE } from '../style/groundColors';
import { beforeIce } from '../../frozenLakes';
import { FLATS, LOT_FLATS, SNOW_GROUPS, SUMMER, lookOf, roofSnow, shareOf, type SeasonNow } from '../style/seasons';
import { LIGHT, glassInShade, inShade } from '../style/tone';
import { PARKING } from '../style/yardColors';

const BUILT = 0;
const GROUND = 1;
/** Walls that face away from the sun. */
const SHADE = 2;
/** Panes without power, which are black holes at night. */
const DARK_PANE = 3;
/** Low blocks, and those with the sign of a structure. */
const LOW = { block: 4, plate: 5 } as const;
export type LowBlock = keyof typeof LOW;
/** What swims on the lakes of parks. */
const AFLOAT = 6;
const LAMPS = 7;
const SNOWS = LAMPS + LAMP_GROUPS;
const FLAT = SNOWS + SNOW_GROUPS;
const PLANTS = FLAT + FLATS.length;
const MOST_PLANTS = 64;
const PANES = PLANTS + MOST_PLANTS;
const MOST_PANES = 256;
const COUNT = PANES + MOST_PANES;

/** Flat paint in the lights `road` and `paved`. */
export const ROADWAY: readonly number[] = [ROAD.asphalt, SQUARE.tile, BRIDGE.under.color, PARKING.base, PARKING.bay];
export const PAVED: readonly number[] = [ROAD.mark, ROAD.kerb, PAVEMENT.base, PAVEMENT.joint, PLANT_PAVEMENT.base, PLANT_PAVEMENT.joint, SQUARE.stone];
/** And in the light `stone`. */
const STONES: readonly number[] = [HEATH.stone, HEATH.stoneShade];
/** `NO_POWER_GLASS` in every shade that a wall can have. */
const DARK_GLASS: ReadonlySet<number> = new Set(Array.from({ length: 101 }, (_, i) => glassInShade(NO_POWER_GLASS, i / 100)));
/** Whole faces of towers are of these, and no part of their recipes says that it is glass. */
const CURTAINS: ReadonlySet<number> = new Set([...GLASSES, ...OFFICE_GLASSES].flat());
/** What glass towards the low sun turns to: gold, and amber where the pane is dark, because a dark gold is khaki. */
const GLINT = { pale: 0xfff0d0, dark: 0xc47c50 } as const;

/** Under the snow they are gone. */
const BLOOMS: readonly number[] = [...MEADOW.flowers, MEADOW.heart, MEADOW.darkHeart, HEATH.gentian];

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
/** The same of glass towards the sun: light only takes away, so blue glass turns to gold only in a pixel of its own. */
const panes: number[] = [];
let daylight = NOON;
let season = SUMMER;

const put = (i: number, color: number): void => pixels.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);

function paintPane(i: number): void {
  const color = panes[i];
  const gold = mixColor(GLINT.dark, GLINT.pale, ((color >> 8) & 255) / 255);
  put(PANES + i, times(mixColor(color, gold, 0.85 * Math.min(1, Math.max(0, lowSun(daylight) - 0.3) / 0.4)), daylight.built));
}

function paint(): void {
  const look = lookOf(season);
  const lights = [daylight.built, daylight.ground, daylight.shade, times(daylight.built, daylight.pane), blockLight(daylight), plateLight(daylight)];
  lights.forEach((light, i) => put(i, light));
  panes.forEach((_, i) => paintPane(i));
  daylight.lamps.forEach((on, group) => pixels.fill(Math.round(on * 255), (LAMPS + group) * 4, (LAMPS + group + 1) * 4));
  roofSnow(season).forEach((share, group) => {
    put(SNOWS + group, daylight.ground);
    for (let k = 0; k < 4; k++) pixels[(SNOWS + group) * 4 + k] *= share;
  });
  put(AFLOAT, daylight.ground);
  const open = beforeIce(shareOf('winter', season));
  for (let k = 0; k < 4; k++) pixels[AFLOAT * 4 + k] *= open;
  const blooming = 1 - shareOf('winter', season);
  FLATS.forEach((color, i) => {
    put(FLAT + i, times(look.flat(color), ROADWAY.includes(color) ? daylight.road : PAVED.includes(color) ? daylight.paved : STONES.includes(color) ? daylight.stone : 0xffffff));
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

/**
 * For a fill or stroke that takes the light of the day. `onGround`: a park, whose stones lie in the light of the ground too.
 * `away`: a wall that faces away from the sun. `glass`: a pane that faces it.
 */
export function inDaylight(color: number, onGround = false, away = false, glass = false) {
  if (DARK_GLASS.has(color)) return { color, ...styles[DARK_PANE] };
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
  if (light === BUILT && !away && (glass || CURTAINS.has(color))) {
    let i = panes.indexOf(color);
    if (i < 0 && panes.length < MOST_PANES) {
      i = panes.push(color) - 1;
      paintPane(i);
      texture.source.update();
    }
    if (i >= 0) return { color: 0xffffff, ...styles[PANES + i] };
  }
  return { color, ...styles[away && light === BUILT ? SHADE : light] };
}

/** For all of a low block. */
export const onLowBlock = (color: number, which: LowBlock) => ({ color, ...styles[LOW[which]] });

/** For flat paint on the ground, whose container has the light. `tint`: that of a slope. */
export function groundPaint(color: number, tint = 0xffffff) {
  const i = FLATS.indexOf(color);
  return i < 0 ? { color: times(color, tint) } : { color: tint, ...styles[FLAT + i] };
}

/** For one that is only there while the lamps of `group` are on. */
export const byLamp = (color: number, group: number) => ({ color, ...styles[LAMPS + group] });
/** For one that is only there while there is no ice. */
export const onOpenWater = (color: number) => ({ color, ...styles[AFLOAT] });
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
  const pixel = pixelOf(style);
  if (pixel >= PANES) return { ...style, color: panes[pixel - PANES], matrix: styles[BUILT].matrix };
  const plant = plants[pixel - PLANTS];
  return plant ? { ...style, color: plant.color, matrix: styles[plant.light].matrix } : style;
}

paint();
