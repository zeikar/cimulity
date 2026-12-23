/**
 * Colours of the ground as it is drawn, and how to compare them. For tests only.
 */

import { TILE_COLORS } from './visuals/palette';

/** Mean colour of each ground texture in public/textures. */
export const GROUND = {
  grass: 0x74b936,
  treeRound: 0x6b7c4c,
  treeConifer: 0x385a33,
  road: 0x676763,
  water: 0x0354b2,
  sand: 0xe1bc71,
  rock: 0x87898d,
  dirt: 0x6e5031,
  park: 0x588434,
  yardResidential: 0x6a8c2e,
  yardCommercial: 0xb4b0a9,
  yardIndustrial: 0x645d56,
};

export const channels = (color: number) => [16, 8, 0].map((shift) => (color >> shift) & 255);
/** An empty zone: the grass, tinted. */
const tinted = (tint: number) => channels(tint).reduce((sum, c, i) => sum * 256 + Math.round((c * channels(GROUND.grass)[i]) / 255), 0);
export const ZONED = {
  residential: tinted(TILE_COLORS.zone_residential),
  commercial: tinted(TILE_COLORS.zone_commercial),
  industrial: tinted(TILE_COLORS.zone_industrial),
};
/** `top` drawn over `bottom`. */
export const over = (top: number, alpha: number, bottom: number) => {
  const under = channels(bottom);
  return channels(top).reduce((sum, c, i) => sum * 256 + Math.round(c * alpha + under[i] * (1 - alpha)), 0);
};
function luminance(color: number): number {
  const [r, g, b] = channels(color).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a: number, b: number) => {
  const [low, high] = [luminance(a), luminance(b)].sort((p, q) => p - q);
  return (high + 0.05) / (low + 0.05);
};
