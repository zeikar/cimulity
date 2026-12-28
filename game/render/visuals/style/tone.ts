/**
 * Light, shade, outlines and shadows of everything that is drawn by code. The colours themselves are in the files beside this
 * one. Pure and without imports, so that scripts can read it too.
 */

const channels = (color: number): [number, number, number] => [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
const pack = (rgb: readonly number[]): number =>
  rgb.reduce((sum, c) => sum * 256 + Math.round(255 * Math.min(1, Math.max(0, c))), 0);

/**
 * Light on each surface: walls to the left and right on the screen, and roof slopes. The light stays where it is when the map turns.
 */
export const LIGHT = { left: 0.68, right: 1, slopeSW: 0.82, slopeSE: 1, slopeBack: 0.62 } as const;

/** What full shade takes from red, green and blue: less than half of each, so that white turns to a clear stone and cream to sand. Less from red would make a dull pink of them, and less from blue mauve. */
const SHADE_TAKES = [0.4, 0.43, 0.36] as const;
/** How much richer full shade makes a colour. */
const SHADE_RICHER = 0.9;
/** The same for the glass of offices, which goes the other way: to a deeper teal, jade or blue. Warm shade would grey it. */
const GLASS_TAKES = [0.5, 0.36, 0.42] as const;
const GLASS_RICHER = 1.5;

const shaded = (color: number, light: number, takes: readonly number[], richer: number): number => {
  const dark = 1 - Math.min(1, light);
  if (dark === 0) return color;
  return pack(channels(color).map((c, i) => c ** (1 + dark * richer) * (1 - dark * takes[i])));
};

/** `color` on a surface with `light` 0..1. Shade is darker and also richer: cream turns to sand, white to stone. */
export const inShade = (color: number, light: number): number => shaded(color, light, SHADE_TAKES, SHADE_RICHER);

/** `inShade` for large panes of glass. Bronze takes the shade of walls: in that of blue and green glass it would turn to mud. */
export const glassInShade = (color: number, light: number): number =>
  ((color >> 16) & 255) > (color & 255) ? inShade(color, light) : shaded(color, light, GLASS_TAKES, GLASS_RICHER);

/** Every outline leans towards this, so that the lines of a building with many colours belong together. */
const INK = [0x44, 0x32, 0x38].map((c) => c / 255);
const INK_PART = 0.3;
/** Less than full, because a line has to be 1.4 px wide to stay whole. */
export const OUTLINE_ALPHA = 0.6;
/** Of small things that stand on a roof or a wall, and of the edge between two faces of one solid: fainter, so that the big shapes are seen first. */
export const DETAIL_LINE = { px: 1, alpha: 0.46 } as const;
export const FOLD_LINE = { px: 1, alpha: 0.34 } as const;

/** The outline of a surface of this colour, as it is drawn: a dark tone of the same colour, never black. */
export function ink(color: number): number {
  return pack(channels(color).map((c, i) => c ** 1.6 * 0.46 * (1 - INK_PART) + INK[i] * INK_PART));
}

/** Of cars, trains and other things too small for a line of their own colour. */
export const DARK_INK = 0x4a3f52;

/** On the ground: a soft wide rim below the shadow itself. `grow` in px. Blue, because the sun is warm: a brown one looks like dirt on grass. */
export const SHADOW_COLOR = 0x2c3e66;
export const SHADOW_LAYERS = [{ grow: 3, alpha: 0.12 }, { grow: 0, alpha: 0.22 }] as const;
/** Of both layers together, for a shadow without a rim. */
export const SHADOW_ALPHA = 0.31;
/** Paint that lies on the ground, where the shadow falls on it. */
export const inGroundShadow = (color: number): number =>
  pack(channels(color).map((c, i) => c * (1 - SHADOW_ALPHA) + channels(SHADOW_COLOR)[i] * SHADOW_ALPHA));
/** Multiplied with SHADOW_COLOR it is grey: a data view speaks in blue, and a patch of blue shadow would say something there. */
export const DATA_VIEW_SHADOW_TINT = pack(channels(SHADOW_COLOR).map((c, _, all) => Math.min(...all) / c));
/** Close round the foot of a building, whichever way its shadow falls, so that it stands on the ground. */
export const CONTACT = { grow: 2.5, alpha: 0.16 } as const;
