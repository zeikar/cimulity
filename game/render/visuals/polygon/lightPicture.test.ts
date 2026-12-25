import { afterAll, beforeAll, expect, it } from 'vitest';
import { Matrix, Rectangle, generateTextureMatrix } from 'pixi.js';
import { LEAF } from '../style/sharedColors';
import { LAMP_GROUPS, NOON } from '../style/daylight';
import { byLamp, inDaylight, showDaylight } from './lightPicture';

/** The pixel [r, g, b, a] that a fill with this style is multiplied with at a point of the drawing, found the way Pixi does. */
function lightOn(style: ReturnType<typeof inDaylight>, x: number, y: number): number[] {
  const { source } = style.texture;
  const u = generateTextureMatrix(new Matrix(), style as unknown as Parameters<typeof generateTextureMatrix>[1], new Rectangle(), new Matrix()).apply({ x, y }).x;
  const pixel = Math.floor(u * source.width);
  return [...(source.resource as Uint8Array).slice(pixel * 4, pixel * 4 + 4)];
}

const WALL = 0xffeecc;
const LAMPS = Array.from({ length: LAMP_GROUPS }, (_, group) => (group + 1) / 20);

beforeAll(() => showDaylight({ ...NOON, built: 0x102030, ground: 0x405060, lamps: LAMPS }));
afterAll(() => showDaylight(NOON));

it.each([[0, 0], [-400, -900], [400, 300]])('gives every fill the pixel of its own light, at %d, %d of the drawing', (x, y) => {
  const [built, ground] = [[0x10, 0x20, 0x30, 255], [0x40, 0x50, 0x60, 255]];
  expect(lightOn(inDaylight(WALL), x, y)).toEqual(built);
  expect(lightOn(inDaylight(LEAF.light), x, y)).toEqual(ground);
  expect(lightOn(inDaylight(WALL, true), x, y)).toEqual(ground);
  expect(LAMPS.map((_, group) => lightOn(byLamp(WALL, group), x, y))).toEqual(LAMPS.map((on) => Array(4).fill(Math.round(on * 255))));
});
