/**
 * The evening: every colour of the day times one light, and lamps, which are not dimmed by it. A light over the finished look,
 * not a second set of colours. Pure and without imports.
 */

/** On everything built: rose on cream walls. */
export const BUILT_LIGHT = 0xd6b9d8;
/** On the ground, trees and what moves. Bluer, because rose turns grass to mud. */
export const GROUND_LIGHT = 0xbcbfe2;
/** A window with a lamp behind it, and the share of windows that have one. */
export const LAMPLIGHT = 0xffdc86;
export const LIT_SHARE = 0.5;

/** So much more green than anything else is a plant. The pale green walls of homes have less. */
const LEAFY = 24;

const channels = (color: number): number[] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const times = (color: number, light: number): number => {
  const by = channels(light);
  return channels(color).reduce((sum, c, i) => sum * 256 + Math.round((c * by[i]) / 255), 0);
};

export const duskOnGround = (color: number): number => times(color, GROUND_LIGHT);

/** `color` as a part of a building, on which there can be gardens too. */
export function dusk(color: number): number {
  const [r, g, b] = channels(color);
  return times(color, g - Math.max(r, b) > LEAFY ? GROUND_LIGHT : BUILT_LIGHT);
}
