import { describe, expect, it } from 'vitest';
import { STEP_COLORS, TRAFFIC_RAMP, greyGround } from './dataViewColors';
import { Container, type Graphics } from 'pixi.js';
import { PREVIEW_OUTLINE, SelectionRenderer } from './SelectionRenderer';
import { LOT_ALPHA } from './overlays/DataViewOverlay';
import { contrast, GROUND, groundOf, over } from './groundTestColors';
import { BRIGHTEST, DARKEST } from './visuals/lighting';
import { shadeColor } from './visuals/polygon/cubePalette';

describe('SelectionRenderer', () => {
  it('has stripes over refused tiles and a line of their colour round them, so that nobody needs to see the red', () => {
    const container = new Container();
    const renderer = new SelectionRenderer(container);
    /** Of all that is drawn, how many fills and strokes have that colour. */
    const dark = (rejectedTiles: { x: number; y: number }[], affectedFootprintTiles: { x: number; y: number }[] = []) => {
      renderer.setDragPreview({ standardTiles: [{ x: 1, y: 1 }], rejectedTiles, affectedFootprintTiles, muted: false, standardColor: 0x00ff00 });
      const drawn = (container.children as Graphics[]).flatMap(({ context }) => context.instructions)
        .filter(({ action, data }) => action !== 'texture' && data.style.color === 0x8c1d18);
      return ['fill', 'stroke'].map((action) => drawn.filter((instruction) => instruction.action === action).length);
    };
    expect(dark([])).toEqual([0, 0]);
    const [stripes, lines] = dark([{ x: 2, y: 1 }]);
    expect(stripes).toBeGreaterThan(2);
    expect(lines).toBe(1);
    // What the action would tear down has only the line: it is not refused.
    expect(dark([], [{ x: 2, y: 1 }])).toEqual([0, 1]);
    expect(dark([{ x: 2, y: 1 }], [{ x: 2, y: 1 }, { x: 3, y: 1 }])).toEqual([stripes, 1]);
    renderer.destroy();
  });
});

describe('PREVIEW_OUTLINE', () => {
  const [edge, line] = PREVIEW_OUTLINE;
  const grounds: [string, number][] = [
    ...Object.entries(GROUND),
    ...Object.entries(GROUND).flatMap(([name, color]) =>
      [DARKEST, BRIGHTEST].map((brightness): [string, number] => [`${name} on a slope at ${brightness}`, shadeColor(color, brightness)])),
    ...(['autumn', 'winter'] as const).flatMap((season) => Object.entries(groundOf(season)).flatMap(([name, color]) =>
      [DARKEST, 1, BRIGHTEST].map((brightness): [string, number] => [`${name} in ${season} at ${brightness}`, shadeColor(color, brightness)]))),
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
