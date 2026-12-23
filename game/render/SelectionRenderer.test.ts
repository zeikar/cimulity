import { describe, expect, it } from 'vitest';
import { RAMP_GREEN, RAMP_RED, RAMP_YELLOW, NO_DATA_COLOR } from './dataViewColors';
import { PREVIEW_OUTLINE } from './SelectionRenderer';

/** Mean colour of each ground texture in public/textures. */
const GROUND = {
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

const channels = (color: number) => [16, 8, 0].map((shift) => (color >> shift) & 255);
/** `top` drawn over `bottom`. */
const over = (top: number, alpha: number, bottom: number) => {
  const under = channels(bottom);
  return channels(top).reduce((sum, c, i) => sum * 256 + Math.round(c * alpha + under[i] * (1 - alpha)), 0);
};
function luminance(color: number): number {
  const [r, g, b] = channels(color).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: number, b: number) => {
  const [low, high] = [luminance(a), luminance(b)].sort((p, q) => p - q);
  return (high + 0.05) / (low + 0.05);
};

describe('PREVIEW_OUTLINE', () => {
  const [edge, line] = PREVIEW_OUTLINE;
  const views = [RAMP_GREEN, RAMP_YELLOW, RAMP_RED, NO_DATA_COLOR];
  const grounds: [string, number][] = [
    ...Object.entries(GROUND),
    ...views.map((color): [string, number] => [`road in the traffic view ${color.toString(16)}`, over(color, 0.55, GROUND.road)]),
    ...views.flatMap((color) =>
      [GROUND.yardResidential, GROUND.yardCommercial, GROUND.yardIndustrial].map((yard): [string, number] =>
        [`lot in the jobs view ${color.toString(16)}`, over(color, 0.5, yard)])),
  ];

  it.each(grounds)('stands out from %s, by its dark edge or by its light line', (_, ground) => {
    const dark = over(edge.color, edge.alpha, ground);
    const light = over(line.color, line.alpha, dark);
    expect(Math.max(contrast(dark, ground), contrast(light, ground))).toBeGreaterThanOrEqual(3);
    // The two lie side by side, so the line shows on any ground.
    expect(contrast(light, dark)).toBeGreaterThanOrEqual(3);
  });
});
