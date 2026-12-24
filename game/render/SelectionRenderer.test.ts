import { describe, expect, it } from 'vitest';
import { STEP_COLORS, TRAFFIC_RAMP, greyGround } from './dataViewColors';
import { PREVIEW_OUTLINE } from './SelectionRenderer';
import { LOT_ALPHA } from './overlays/DataViewOverlay';
import { contrast, GROUND, over } from './groundTestColors';
import { BRIGHTEST, DARKEST } from './visuals/lighting';
import { shadeColor } from './visuals/polygon/cubePalette';

describe('PREVIEW_OUTLINE', () => {
  const [edge, line] = PREVIEW_OUTLINE;
  const grounds: [string, number][] = [
    ...Object.entries(GROUND),
    ...Object.entries(GROUND).flatMap(([name, color]) =>
      [DARKEST, BRIGHTEST].map((brightness): [string, number] => [`${name} on a slope at ${brightness}`, shadeColor(color, brightness)])),
    ...Object.entries(GROUND).map(([name, color]): [string, number] => [`${name} in a data view`, greyGround(color)]),
    ...TRAFFIC_RAMP.map((color): [string, number] => [`road in the traffic view ${color.toString(16)}`, color]),
    ...STEP_COLORS.flatMap((color) =>
      [GROUND.yardResidential, GROUND.yardCommercial, GROUND.yardIndustrial].map((yard): [string, number] =>
        [`lot in the jobs view ${color.toString(16)}`, over(color, LOT_ALPHA, greyGround(yard))])),
  ];

  it.each(grounds)('stands out from %s, by its dark edge or by its light line', (_, ground) => {
    const dark = over(edge.color, edge.alpha, ground);
    const light = over(line.color, line.alpha, dark);
    expect(Math.max(contrast(dark, ground), contrast(light, ground))).toBeGreaterThanOrEqual(3);
    // The two lie side by side, so the line shows on any ground.
    expect(contrast(light, dark)).toBeGreaterThanOrEqual(3);
  });
});
