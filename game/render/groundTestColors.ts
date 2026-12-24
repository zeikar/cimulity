/**
 * Colours of the ground as it is drawn, and how to compare them. For tests only.
 */

import { TILE_COLORS } from './visuals/palette';
import { DIRT, GRASS, PARK, PLOT, ROAD, ROCK, SAND, WATER } from './visuals/style/groundColors';
import { LEAF, LEAF_2 } from './visuals/style/sharedColors';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from './visuals/style/yardColors';

/** Mean colour of each ground picture in public/textures: `scripts/groundTiles.mjs` draws them round these. */
export const GROUND = {
  grass: GRASS.base,
  treeRound: LEAF.light,
  treeConifer: LEAF_2.light,
  road: ROAD.asphalt,
  water: WATER.base,
  sand: SAND.base,
  rock: ROCK.base,
  dirt: DIRT.base,
  park: PARK.base,
  yardResidential: HOME_YARD.base,
  yardCommercial: SHOP_YARD.base,
  yardIndustrial: PLANT_YARD.base,
};

export const channels = (color: number) => [16, 8, 0].map((shift) => (color >> shift) & 255);
/** An empty zone: its near-white ground, tinted. */
const tinted = (tint: number) => channels(tint).reduce((sum, c, i) => sum * 256 + Math.round((c * channels(PLOT.base)[i]) / 255), 0);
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
