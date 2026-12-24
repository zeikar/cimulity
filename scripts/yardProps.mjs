/**
 * Draws what stands on the verges of streets into one picture, public/textures/yard-props.png, and writes where each thing is in it
 * to game/render/visuals/polygon/yardPropFrames.ts.
 *
 *   node scripts/yardProps.mjs
 *
 * Needs what groundTiles.mjs needs. Colours, light and outlines come from game/render/visuals/style. Lengths are in tiles,
 * heights in world px. Names ending in -x and -y are the same thing along the two axes of the screen's tiles.
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FLOWERS, LEAF, LEAF_LINE_ALPHA } from '../game/render/visuals/style/sharedColors.ts';
import { LIGHT, SHADOW_COLOR, inShade, ink } from '../game/render/visuals/style/tone.ts';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const OUT_PICTURE = path('../public/textures/yard-props.png');
const OUT_FRAMES = path('../game/render/visuals/polygon/yardPropFrames.ts');

/** Pixels per world px: the largest zoom on a screen with two pixels per px. */
const SCALE = 4;
/** Clear px round every picture, for its smaller copies. */
const GAP = 16;
const LINE = 0.8;

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;
const P = (x, y, z = 0) => [(x - y) * 32, (x + y) * 16 - z];
/** Lengths along and across `axis` as x and y. */
const on = (axis, along, across) => (axis === 'x' ? [along, across] : [across, along]);
const rectOn = (axis, [a0, a1], [b0, b1]) => (axis === 'x' ? { x0: a0, x1: a1, y0: b0, y1: b1 } : { x0: b0, x1: b1, y0: a0, y1: a1 });
const round = (n) => Math.round(n * 100) / 100;

// ---- shapes ----

const edge = (color, width = LINE) => (width === 0 ? '' : ` stroke="${hex(ink(color))}" stroke-width="${width}" stroke-opacity="0.85" stroke-linejoin="round"`);
const poly = (points, color, width = LINE, alpha = 1) =>
  `<path d="M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z" fill="${hex(color)}" fill-opacity="${alpha}"${edge(color, width)}/>`;
const line = (points, color, width, alpha = 1) =>
  `<path d="M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}" fill="none" stroke="${hex(color)}" stroke-width="${width}" stroke-opacity="${alpha}" stroke-linejoin="round" stroke-linecap="round"/>`;
const oval = ([x, y], rx, ry, color) => `<ellipse cx="${round(x)}" cy="${round(y)}" rx="${rx}" ry="${ry}" fill="${hex(color)}"/>`;

/** Away from the light, as long as `h` px high things have it in the game. */
const shadowOf = (r, h) => {
  const d = h * 0.22;
  const { x0, y0, x1, y1 } = r;
  const hull = (g) => {
    const q = { x0: x0 - g, y0: y0 - g, x1: x1 + g, y1: y1 + g };
    return [P(q.x0, q.y1), P(q.x0, q.y0), P(q.x1, q.y0), [P(x1, y0)[0] + g * 32 + d, P(x1, y0)[1] + d * 0.5], [P(x1, y1)[0] + d, P(x1, y1)[1] + g * 32 + d * 0.5], [P(x0, y1)[0] - g * 32, P(x0, y1)[1]]];
  };
  return [[0.05, 0.11], [0, 0.17]].map(([g, alpha]) => poly(hull(g), SHADOW_COLOR, 0, alpha)).join('');
};

const box = ({ x0, y0, x1, y1 }, h, color) => [
  poly([P(x0, y1), P(x1, y1), P(x1, y1, h), P(x0, y1, h)], inShade(color, LIGHT.left)),
  poly([P(x1, y1), P(x1, y0), P(x1, y0, h), P(x1, y1, h)], color),
  poly([P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)], color),
].join('');

// ---- plants ----

/** Balls that have one line round all of them: [x, y, r] in px. */
const balls = (list, { light, shade, glow, line: outline }, width) => [
  `<g opacity="${LEAF_LINE_ALPHA}">${list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r + width / 2)}" fill="${hex(outline)}"/>`).join('')}</g>`,
  ...list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r - width / 2)}" fill="${hex(shade)}"/>`),
  ...list.map(([x, y, r]) => `<circle cx="${round(x + r * 0.08)}" cy="${round(y - r * 0.2)}" r="${round(r * 0.8 - width / 2)}" fill="${hex(light)}"/>`),
  ...list.map(([x, y, r]) => `<ellipse cx="${round(x - r * 0.22)}" cy="${round(y - r * 0.44)}" rx="${round(r * 0.32)}" ry="${round(r * 0.22)}" fill="${hex(glow)}"/>`),
].join('');

/** `length` of hedge from its place on along `axis`. Pieces of half a tile join: each begins where the one before ends. */
const hedge = (axis, leaf, length, count) => {
  const list = Array.from({ length: count }, (_, i) => {
    const [x, y] = P(...on(axis, ((i + 0.5) / count) * length, 0));
    const r = [2.5, 2.7, 2.5, 2.65, 2.55][i];
    return [x, y - r * 0.75, r];
  });
  const [from, to] = [P(...on(axis, 0.02, 0)), P(...on(axis, length, 0))];
  return line([[from[0] + 1, from[1] + 1.2], [to[0] + 1, to[1] + 1.2]], SHADOW_COLOR, 4, 0.2)
    // A long line, so a thin and soft one.
    + `<g opacity="${LEAF_LINE_ALPHA}">${list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${r + 0.3}" fill="${hex(leaf.line)}"/>`).join('')}</g>`
    + list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${r - 0.3}" fill="${hex(leaf.shade)}"/>`).join('')
    + list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y - r * 0.24)}" r="${round(r * 0.84 - 0.3)}" fill="${hex(leaf.light)}"/>`).join('')
    + list.filter((_, i) => i % 2 === 0).map(([x, y, r]) => oval([x - 0.4, y - r * 0.5], 0.9, 0.55, leaf.glow)).join('');
};

const trough = (axis) => {
  const r = rectOn(axis, [-0.2, 0.2], [-0.06, 0.06]);
  const list = [-0.15, -0.05, 0.05, 0.15].map((a) => P(...on(axis, a, 0)));
  const petals = list.flatMap(([x, y]) => [[x - 0.9, y - 5.4], [x + 1.1, y - 4.6]]).map((at, i) => oval(at, 1, 1, FLOWERS[i % 3])).join('');
  return shadowOf(r, 5) + box(r, 3.4, 0xf1dcc0) + balls(list.map(([x, y]) => [x, y - 4.6, 2.5]), LEAF, 0.6) + petals;
};

// ---- the picture ----

const PROPS = Object.fromEntries(['x', 'y'].flatMap((axis) => [
  [`hedge-${axis}`, hedge(axis, LEAF, 0.5, 5)],
  // Beside the way to a door.
  [`hedge-short-${axis}`, hedge(axis, LEAF, 0.31, 3)],
  [`trough-${axis}`, trough(axis)],
]));

/** Room for one thing, with its place on the ground in the middle. */
const [ROOM_W, ROOM_H] = [120, 100];
const pictures = [];
for (const [name, svg] of Object.entries(PROPS)) {
  const [w, h] = [ROOM_W * SCALE, ROOM_H * SCALE];
  const whole = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="translate(${w / 2} ${h / 2}) scale(${SCALE})">${svg}</g></svg>`);
  const { data, info } = await sharp(whole).png().trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 0 }).toBuffer({ resolveWithObject: true });
  // sharp counts what it cut off as negative.
  pictures.push({ name, data, w: info.width, h: info.height, left: -info.trimOffsetLeft - w / 2, top: -info.trimOffsetTop - h / 2 });
}

// Shelves, the highest first.
const WIDTH = 256;
let [x, y, shelf] = [GAP, GAP, 0];
for (const picture of [...pictures].sort((a, b) => b.h - a.h)) {
  if (x + picture.w + GAP > WIDTH) [x, y, shelf] = [GAP, y + shelf + GAP, 0];
  Object.assign(picture, { x, y });
  x += picture.w + GAP;
  shelf = Math.max(shelf, picture.h);
}
const height = Math.ceil((y + shelf + GAP) / 64) * 64;
const { size } = await sharp({ create: { width: WIDTH, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(pictures.map(({ data, x: left, y: top }) => ({ input: data, left, top }))).png({ palette: true, quality: 100, effort: 10 }).toFile(OUT_PICTURE);

const rows = pictures.map(({ name, x: left, y: top, w, h, left: ox, top: oy }) => `  '${name}': [${left}, ${top}, ${w}, ${h}, ${ox}, ${oy}],`);
writeFileSync(OUT_FRAMES, `/** Written by scripts/yardProps.mjs, not by hand: where each thing is in public/textures/yard-props.png. */

/** Pixels of the picture per world px. */
export const PROP_SCALE = ${SCALE};

/** Left, top, width and height in the picture, and from the thing's place on the ground to its left and top edge. In pixels of the picture. */
export const PROP_FRAMES = {
${rows.join('\n')}
} as const satisfies Record<string, readonly [number, number, number, number, number, number]>;

export type Prop = keyof typeof PROP_FRAMES;
`);
console.log(`${pictures.length} things, ${WIDTH}x${height}, ${(size / 1024).toFixed(0)} KB`);
