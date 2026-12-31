/**
 * Colours of the seasons. Summer is the look of all other files here; a season names only what differs from it. The pictures of
 * the ground, of trees and of what stands in yards are files of their own, in the colours of seasonGround.ts.
 * Looks only: no rule asks for the season, and no save knows it. Pure.
 */

import { lightBetween, lowSun, mixColor, sunOn, times, type Daylight } from './daylight';
import { FOAM, HEATH, HEATH_TURF, LONG_BRIDGE, MEADOW, PAVEMENT, PLANT_PAVEMENT, BRIDGE, ROAD, SLOPE, SQUARE, TUFT, TURF, WATER } from './groundColors';
import { BANK, LAWN, PARK_COLORS, POOL, WALL_STONE } from './sharedColors';
import { inGroundShadow } from './tone';
import { DECK, PARKING, PLAZA, TERRACE, WILD_GROUND } from './yardColors';

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** From one season to the next by the share `t`; both are the same while nothing passes. */
export interface SeasonNow { from: Season; to: Season; t: number }
export const SUMMER: SeasonNow = { from: 'summer', to: 'summer', t: 0 };

/** Flat paint on the ground that has a pixel of its own, so that a season changes it without drawing a tile again. */
export const FLATS: readonly number[] = [
  LAWN, TUFT.color, MEADOW.tall, MEADOW.gold, ...MEADOW.flowers, MEADOW.heart, MEADOW.darkHeart, ROAD.asphalt, ROAD.mark, ROAD.kerb, PAVEMENT.base, PAVEMENT.joint, PLANT_PAVEMENT.base, PLANT_PAVEMENT.joint, SQUARE.stone, SQUARE.tile, FOAM, BRIDGE.cap, LONG_BRIDGE.cap, BRIDGE.under.color, HEATH.gravel, HEATH.stone, HEATH.stoneShade, HEATH.stalk, HEATH.tuft, HEATH.cushion, HEATH.cushionShade, HEATH.heath, HEATH.heather, HEATH.gentian,
  TERRACE.base, TERRACE.joint, WILD_GROUND.lawn, PARKING.base, PARKING.bay, POOL, DECK.base, DECK.joint, PLAZA.base, PLAZA.ring,
  PARK_COLORS.mown, PARK_COLORS.surround, ...Object.values(PARK_COLORS.yew), ...Object.values(BANK), WALL_STONE.cap,
];

/** What lies in the shadow of its own home has colours of its own, which the seasons have to know too. */
const SHADED = { pool: inGroundShadow(POOL), slabs: inGroundShadow(TERRACE.base) } as const;
/**
 * Flat paint that is drawn with a building: slabs before doors, and pools, ponds and fountains. The ice of lakes is in `waterDepth.ts`.
 */
export const LOT_FLATS: readonly number[] = [POOL, SHADED.pool, WATER.base, TERRACE.base, SHADED.slabs];

interface Look {
  /** Of flat paint, also with buildings: colour in summer to colour in this season. */
  flat: ReadonlyMap<number, number>;
  /** What lies on slopes in the shade and in the sun. */
  slope: { shade: number; sun: number };
  /** Plants on buildings, from the darkest to the lightest; null leaves them. */
  leaf: readonly [number, number] | null;
  /** The lines of the grid. White cannot be seen on snow. */
  grid: { color: number; alpha: number };
}

const { mown, surround, yew } = PARK_COLORS;
const [daisy, buttercup, poppy, pink, violet] = MEADOW.flowers;
const EVERGREEN = Object.values(yew).map((color) => [color, color] as const);

const [ICE, SLABS_IN_SNOW] = [0xcfe4ef, 0xe9e0d8];
const GRID = { color: 0xffffff, alpha: 0.45 };

export const LOOKS: Record<Season, Look> = {
  spring: { flat: new Map([[BANK.sun, 0xc4db80], [BANK.shade, 0x8bb353], [BANK.line, 0x55802a], [BANK.leafLight, 0xb6dc68], [BANK.leaf, 0x9fcb58], [BANK.leafShade, 0x6fa03e], [LAWN, 0xafcf6b], [TURF.light, 0x97c45c], [TURF.dark, 0x7ba84a], [TUFT.color, 0x8fb54a], [mown, 0x95c253], [surround, 0x669a42], ...EVERGREEN,
    [MEADOW.dry, 0xf6e66e], [MEADOW.lush, 0x48a352], [MEADOW.drift, 0xdcf58c], [MEADOW.tall, 0x8fbb4c], [MEADOW.gold, 0xdde070], [HEATH.straw, 0xdccd86], [HEATH.cushion, 0xafbf5c]]), slope: SLOPE.grass, leaf: [0x5d9438, 0xb6dc68], grid: GRID },
  summer: { flat: new Map(), slope: SLOPE.grass, leaf: null, grid: GRID },
  autumn: {
    flat: new Map([[BANK.sun, 0xccca72], [BANK.shade, 0x98a049], [BANK.line, 0x6b6a2a], [BANK.leafLight, 0xe0a944], [BANK.leaf, 0xc98a3a], [BANK.leafShade, 0x99602c], [LAWN, 0xb5bf5c], [TUFT.color, 0x9a8f3c], [TURF.light, 0xa9a648], [TURF.dark, 0x8b8a3c], [mown, 0xa0ad4b], [surround, 0x7d8a40], ...EVERGREEN,
      [MEADOW.dry, 0xf0b444], [MEADOW.lush, 0x549038], [MEADOW.drift, 0xe6dc82], [MEADOW.tall, 0x9a8f3c], [MEADOW.gold, 0xe3c052],
      [HEATH.straw, 0xd0b264], [HEATH.ochre, 0xbd9f5a], [HEATH.gravel, 0xc7ae78], [HEATH.cushion, 0xaaa052], [HEATH.cushionShade, 0x8f8846], [HEATH.heath, 0xa08a50], [HEATH.heather, 0xb87c86], [HEATH_TURF.light, 0xaea54c], [HEATH_TURF.dark, 0x8f8840],
      [daisy, 0xf6e8cc], [buttercup, 0xe9ab3c], [poppy, 0xcb623c], [pink, 0xcf8fa6], [violet, 0xa58abf]]),
    slope: { shade: 0x6b7a34, sun: 0xeee08a }, leaf: [0x8f3d1a, 0xe9a63c], grid: GRID,
  },
  winter: {
    flat: new Map([
      [BANK.sun, 0xfcf8f2], [BANK.shade, 0xc6cfe4], [BANK.line, 0x8fa0b8], [BANK.leafLight, 0xf4f5fa], [BANK.leaf, 0xdfe5f1], [BANK.leafShade, 0x9a9384], [WALL_STONE.cap, 0xf5f6fb], [LAWN, 0xe9ebf5], [TUFT.color, 0xb7a793], [ROAD.asphalt, 0x877c80], [ROAD.mark, 0xf6efe4], [ROAD.kerb, 0xb9aaa4], [PAVEMENT.base, 0xe6dcd8], [PAVEMENT.joint, 0xcfc3c1],
      [PLANT_PAVEMENT.base, 0xcfcbd0], [PLANT_PAVEMENT.joint, 0xb3adb5], [SQUARE.stone, 0xd9ccc8], [SQUARE.tile, 0xb39a94],
      // Thin snow, through which the ground, stalks and stones look out.
      [HEATH.straw, 0xf6f1ea], [HEATH.ochre, 0xeee8e4],
      [HEATH.gravel, 0xe6dfd8], [HEATH.stalk, 0xa08763], [HEATH.tuft, 0xc4aa7a], [HEATH.cushion, 0xf7f3ee], [HEATH.cushionShade, 0x9aa58c], [HEATH.heath, 0xcdc3bb], [HEATH.heather, 0xf4f0ee],
      [HEATH_TURF.light, 0xe4e2e8], [HEATH_TURF.dark, 0xbcc3d6],
      [FOAM, 0xffffff], [BRIDGE.cap, 0xfbf8f4], [LONG_BRIDGE.cap, 0xfbf8f4], [BRIDGE.under.color, 0x263f5e], [TURF.light, 0xe4e8f2], [TURF.dark, 0xb9c6de], [TERRACE.base, SLABS_IN_SNOW], [SHADED.slabs, inGroundShadow(SLABS_IN_SNOW)], [TERRACE.joint, 0xd5cac2], [WILD_GROUND.lawn, 0xe6e4e2],
      [PARKING.base, 0xb9adab], [PARKING.bay, 0xada1a1], [DECK.base, 0xe6d6c6], [DECK.joint, 0xc9ad92], [PLAZA.base, 0xeaddd6], [PLAZA.ring, 0xd3b3a4], [POOL, ICE], [SHADED.pool, inGroundShadow(ICE)], [WATER.base, 0xb9cfe4],
      [mown, 0xd9dfec], [surround, 0xc6d0dc], [yew.light, 0xf6f5f4], [yew.shade, 0x7d9c84], [yew.dark, 0x6c8a78],
      // Drifts of snow in the sun and in the shade, with dry stalks in them.
      [MEADOW.dry, 0xfff4de], [MEADOW.lush, 0xa6b8e6], [MEADOW.drift, 0xf3f4fa], [MEADOW.tall, 0xb7a793], [MEADOW.gold, 0xc9b28c],
    ]),
    slope: { shade: 0x7f9bd0, sun: 0xfff1da }, leaf: [0x6f8474, 0xf8f5ef], grid: { color: 0x3d4a66, alpha: 0.3 },
  },
};

const flatIn = (season: Season, color: number): number => LOOKS[season].flat.get(color) ?? color;

/** A lawn, flat paint or a plant on a building: plants go by their lightness from dark to light. */
function leafIn(season: Season, color: number): number {
  const { flat, leaf } = LOOKS[season];
  if (leaf === null || flat.has(color) || LOT_FLATS.includes(color)) return flatIn(season, color);
  const luma = (((color >> 16) & 255) * 0.3 + ((color >> 8) & 255) * 0.59 + (color & 255) * 0.11) / 255;
  return mixColor(leaf[0], leaf[1], Math.min(1, Math.max(0, (luma - 0.35) / 0.4)));
}

export function lookOf({ from, to, t }: SeasonNow) {
  const [a, b] = [LOOKS[from], LOOKS[to]];
  return {
    flat: (color: number) => mixColor(flatIn(from, color), flatIn(to, color), t),
    leaf: (color: number) => mixColor(leafIn(from, color), leafIn(to, color), t),
    slope: { shade: mixColor(a.slope.shade, b.slope.shade, t), sun: mixColor(a.slope.sun, b.slope.sun, t) },
    grid: { color: mixColor(a.grid.color, b.grid.color, t), alpha: a.grid.alpha * (1 - t) + b.grid.alpha * t },
  };
}

/** How much of a season is there, 0..1. */
export const shareOf = (season: Season, { from, to, t }: SeasonNow): number => (from === season ? 1 - t : 0) + (to === season ? t : 0);

/** Share of one of `count` groups that turn one after the other, each over `spread` of their steps. */
export const partOf = (t: number, group: number, count: number, spread = 1.5): number =>
  Math.min(1, Math.max(0, (t * (count - 1 + spread) - group) / spread));

/** Roofs get their snow in so many groups. */
export const SNOW_GROUPS = 8;
/** Snow on each group of roofs. It is gone from them before it is from the ground. */
export const roofSnow = (now: SeasonNow): number[] => Array.from({ length: SNOW_GROUPS }, (_, group) => {
  if (now.from === now.to) return now.to === 'winter' ? 1 : 0;
  if (now.to === 'winter') return partOf(now.t, group, SNOW_GROUPS, 3);
  return now.from === 'winter' ? 1 - partOf(Math.min(1, now.t * 1.5), group, SNOW_GROUPS, 3) : 0;
});

/** How thickly snow falls, 0..1: on the way into winter, with a soft begin and end. */
export const snowfallOf = ({ from, to, t }: SeasonNow): number => (to === 'winter' && from !== to ? Math.max(0, Math.min(1, t / 0.1, (1 - t) / 0.2)) : 0);

const SNOW = { light: 0xfbf6ee, shade: 0xccd7ec } as const;
/** Snow on a face with this much light: blue in the shade, cream in the sun. */
export const snowIn = (light: number): number => mixColor(SNOW.shade, SNOW.light, Math.max(0, Math.min(1, (light - 0.62) / 0.38)));

/** Snow gives light back, less red and green being missing then: without it a night on snow is one large strong blue. By day nothing changes. */
const GIVEN_BACK = [0.36, 0.34, 0] as const;
/** And it takes this share of the colour of a low sun, or it would be as grey as on a dull day beside glowing walls. Less once street lamps are on, when it has to stay apart from pavement and sand. */
const SUN_ON_SNOW = 0.32;
/** The light of an hour with this share of snow. */
export function onSnow(light: Daylight, share: number): Daylight {
  const white = [16, 8, 0].reduce((sum, s, i) => { const c = (light.ground >> s) & 255; return sum * 256 + Math.round(c + (255 - c) * GIVEN_BACK[i] * share); }, 0);
  const ground = mixColor(white, sunOn(light), SUN_ON_SNOW * share * lowSun(light) * (1 - light.street) ** 3);
  return {
    ...light,
    ground,
    // No snow lies on water.
    water: times(light.water, lightBetween(ground, light.ground)),
    // On snow the light is less blue already: with much less of it stones would be khaki.
    stone: mixColor(light.stone, 0xffffff, 0.7 * share),
  };
}
