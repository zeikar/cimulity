import { describe, expect, it } from 'vitest';
import { RAMP_GREEN, RAMP_RED, RAMP_YELLOW, NO_DATA_COLOR } from './dataViewColors';
import { PREVIEW_OUTLINE } from './SelectionRenderer';
import { contrast, GROUND, over } from './groundTestColors';
import { BRIGHTEST, DARKEST } from './visuals/lighting';
import { shadeColor } from './visuals/polygon/cubePalette';

describe('PREVIEW_OUTLINE', () => {
  const [edge, line] = PREVIEW_OUTLINE;
  const views = [RAMP_GREEN, RAMP_YELLOW, RAMP_RED, NO_DATA_COLOR];
  const grounds: [string, number][] = [
    ...Object.entries(GROUND),
    ...Object.entries(GROUND).flatMap(([name, color]) =>
      [DARKEST, BRIGHTEST].map((brightness): [string, number] => [`${name} on a slope at ${brightness}`, shadeColor(color, brightness)])),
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
