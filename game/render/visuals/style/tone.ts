/**
 * Light, shade, outlines and shadows of everything that is drawn by code. The colours themselves are in the files beside this
 * one. Pure and without imports, so that scripts can read it too.
 */

const channels = (color: number): [number, number, number] => [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
const pack = (rgb: readonly number[]): number =>
  rgb.reduce((sum, c) => sum * 256 + Math.round(255 * Math.min(1, Math.max(0, c))), 0);

/**
 * Light on each surface: walls to the left and right on the screen, roof slopes, and flat things that lie on the shadow of their
 * own building. The light stays where it is when the map turns.
 */
export const LIGHT = { left: 0.74, right: 1, slopeSW: 0.86, slopeSE: 1, slopeBack: 0.66, inShadow: 0.88 } as const;

/** What full shade takes from red, green and blue: least from red and most from blue, so that white and cream turn to sand and peach, never to mauve. */
const SHADE_TAKES = [0.24, 0.42, 0.6] as const;
/** How much richer full shade makes a colour. */
const SHADE_RICHER = 0.9;
/** The same for the glass of offices, which goes the other way: to a deeper teal, jade or blue. Warm shade would grey it. */
const GLASS_TAKES = [0.5, 0.36, 0.42] as const;
const GLASS_RICHER = 1.7;

const shaded = (color: number, light: number, takes: readonly number[], richer: number): number => {
  const dark = 1 - Math.min(1, light);
  if (dark === 0) return color;
  return pack(channels(color).map((c, i) => c ** (1 + dark * richer) * (1 - dark * takes[i])));
};

/** `color` on a surface with `light` 0..1. Shade is darker and also richer: cream turns to peach, white to sand. */
export const inShade = (color: number, light: number): number => shaded(color, light, SHADE_TAKES, SHADE_RICHER);

/** `inShade` for large panes of glass. Bronze takes the warm shade of walls: in that of blue and green glass it would turn to mud. */
export const glassInShade = (color: number, light: number): number =>
  ((color >> 16) & 255) > (color & 255) ? inShade(color, light) : shaded(color, light, GLASS_TAKES, GLASS_RICHER);

/** Every outline leans towards this, so that the lines of a building with many colours belong together. */
const INK = [0x44, 0x32, 0x38].map((c) => c / 255);
const INK_PART = 0.3;
/** Less than full, because a line has to be 1.4 px wide to stay whole. */
export const OUTLINE_ALPHA = 0.68;

/** The outline of a surface of this colour, as it is drawn: a dark tone of the same colour, never black. */
export function ink(color: number): number {
  return pack(channels(color).map((c, i) => c ** 1.6 * 0.46 * (1 - INK_PART) + INK[i] * INK_PART));
}

/** Of cars, trains and other things too small for a line of their own colour. */
export const DARK_INK = 0x4a3f52;

/** On the ground: a soft wide rim below the shadow itself. `grow` in px. */
export const SHADOW_COLOR = 0x473a3e;
export const SHADOW_LAYERS = [{ grow: 4, alpha: 0.11 }, { grow: 0, alpha: 0.17 }] as const;
/** Of both layers together, for a shadow without a rim. */
export const SHADOW_ALPHA = 0.26;
