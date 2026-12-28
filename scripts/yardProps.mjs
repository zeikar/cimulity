/**
 * Draws what stands in yards and on the verges of streets into one picture, public/textures/yard-props.png, and writes where each
 * thing is in it to game/render/visuals/polygon/yardPropFrames.ts. The pictures of the other seasons share these places.
 *
 *   node scripts/yardProps.mjs [season]
 *
 * Needs what groundTiles.mjs needs. Colours, light and outlines come from game/render/visuals/style. Lengths are in tiles,
 * heights in world px. Names ending in -x and -y are the same thing along the two axes of the screen's tiles; those ending in
 * -e, -s, -w, -n look towards +x, +y, -x and -y.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { shadowOffsetScreen } from '../game/render/visuals/lighting.ts';
import { LIGHT, SHADOW_COLOR, SHADOW_LAYERS, inShade, ink } from '../game/render/visuals/style/tone.ts';
import { colors, fileOf, season } from './season.mjs';

const {
  CAR_COLORS, CAR_GLASS, CONCRETE, CONTAINERS, CRATE, FLOWERS, ICE, LEAF, LEAF_2, LEAF_LINE_ALPHA, METAL, METAL_DARK, PARASOLS, PARK_COLORS, POOL, SOIL, TERRACE, TRUNK, WHITE, WILD, WOOD, WOOD_DARK,
  AWNINGS, GLASSHOUSE, LAMP_GLASS, LAMP_STRING, POT, SOLAR,
  LID: SNOW, YARD_CROWN = LEAF, FRUIT = 0xe8604c, YEW = PARK_COLORS.yew,
} = colors;
const OUT_FRAMES = fileURLToPath(new URL('../game/render/visuals/polygon/yardPropFrames.ts', import.meta.url));

/** Pixels per world px: the largest zoom on a screen with two pixels per px. */
const SCALE = 4;
/** Clear px round every picture, for its smaller copies. */
const GAP = 16;
const LINE = 0.8;

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;
const P = (x, y, z = 0) => [(x - y) * 32, (x + y) * 16 - z];
const mix = (a, b, t) => [16, 8, 0].reduce((sum, at) => sum + (Math.round(((a >> at) & 255) * (1 - t) + ((b >> at) & 255) * t) << at), 0);
const flip = (axis) => (axis === 'x' ? 'y' : 'x');
/** Lengths along and across `axis` as x and y. */
const on = (axis, along, across) => (axis === 'x' ? [along, across] : [across, along]);
const rectOn = (axis, [a0, a1], [b0, b1]) => (axis === 'x' ? { x0: a0, x1: a1, y0: b0, y1: b1 } : { x0: b0, x1: b1, y0: a0, y1: a1 });
const round = (n) => Math.round(n * 100) / 100;

// ---- shapes ----

const edge = (color, width = LINE) => (width === 0 ? '' : ` stroke="${hex(ink(color))}" stroke-width="${width}" stroke-opacity="0.85" stroke-linejoin="round"`);
const pathOf = (points) => `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`;
const poly = (points, color, width = LINE, alpha = 1) =>
  `<path d="${pathOf(points)}Z" fill="${hex(color)}" fill-opacity="${alpha}"${edge(color, width)}/>`;
const line = (points, color, width, alpha = 1, cap = 'round') =>
  `<path d="${pathOf(points)}" fill="none" stroke="${hex(color)}" stroke-width="${width}" stroke-opacity="${alpha}" stroke-linejoin="round" stroke-linecap="${cap}"/>`;
const oval = ([x, y], rx, ry, color, width = 0, alpha = 1) =>
  `<ellipse cx="${round(x)}" cy="${round(y)}" rx="${rx}" ry="${ry}" fill="${hex(color)}" fill-opacity="${alpha}"${edge(color, width)}/>`;
/** On the ground, in tiles: a circle or a rect with round corners there lies flat. */
const onGround = (...shapes) => `<g transform="matrix(32 16 -32 16 0 0)">${shapes.join('')}</g>`;
const tileRect = ({ x0, y0, x1, y1 }, color, r = 0.03, alpha = 1) =>
  `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="${r}" fill="${hex(color)}" fill-opacity="${alpha}"/>`;
const grow = ({ x0, y0, x1, y1 }, d) => ({ x0: x0 - d, y0: y0 - d, x1: x1 + d, y1: y1 + d });
/** A flat rect with a line round it. */
const slab = (r, color, corner = 0.03) => onGround(tileRect(grow(r, 0.02), ink(color), corner + 0.02, 0.8), tileRect(r, color, corner));

const [RIM, CORE] = SHADOW_LAYERS;
/** Away from the sun, to the left, as long as `h` px high things have it in the game. */
const shadowOf = (r, h) => {
  // 12 px are one step of height.
  const { dx, dy } = shadowOffsetScreen(h / 12);
  const away = ([x, y]) => [x + dx, y + dy];
  const hull = (g) => {
    const q = grow(r, g);
    return [P(q.x0, q.y0), P(q.x1, q.y0), P(q.x1, q.y1), away(P(q.x1, q.y1)), away(P(q.x0, q.y1)), away(P(q.x0, q.y0))];
  };
  return [[0.05, RIM.alpha], [0, CORE.alpha]].map(([g, alpha]) => poly(hull(g), SHADOW_COLOR, 0, alpha)).join('');
};
const shadowUnder = (x, y, rx, ry = rx * 0.45) =>
  [[1.6, RIM.alpha], [0, CORE.alpha]].map(([g, alpha]) => oval([P(x, y)[0] - rx * 0.35, P(x, y)[1] + ry * 0.2], rx + g, ry + g / 2, SHADOW_COLOR, 0, alpha)).join('');

const box = ({ x0, y0, x1, y1 }, z, h, wall, roof = wall, width = LINE) => [
  poly([P(x0, y1, z), P(x1, y1, z), P(x1, y1, z + h), P(x0, y1, z + h)], inShade(wall, LIGHT.left), width),
  poly([P(x1, y1, z), P(x1, y0, z), P(x1, y0, z + h), P(x1, y1, z + h)], wall, width),
  // Snow on every lid, but what is this low is ground.
  poly([P(x0, y0, z + h), P(x1, y0, z + h), P(x1, y1, z + h), P(x0, y1, z + h)], SNOW && h > 1.3 ? SNOW.light : roof, width),
].join('');

/** Part of the wall of `r` that looks to the lower left ('x' runs along it) or to the lower right. */
const onWall = (r, side, a0, a1, z0, z1, color, width = 0) => {
  const at = side === 'x' ? (a, z) => P(a, r.y1, z) : (a, z) => P(r.x1, a, z);
  return poly([at(a0, z0), at(a1, z0), at(a1, z1), at(a0, z1)], inShade(color, side === 'x' ? LIGHT.left : LIGHT.right), width);
};

/** House roof with its ridge along `axis`. */
const gable = (r, z, rise, axis, wall, roof) => {
  const o = 0.02;
  if (axis === 'x') {
    const mid = (r.y0 + r.y1) / 2;
    return poly([P(r.x1, r.y0, z), P(r.x1, r.y1, z), P(r.x1, mid, z + rise)], wall)
      + poly([P(r.x0 - o, r.y0 - o, z), P(r.x1 + o, r.y0 - o, z), P(r.x1 + o, mid, z + rise), P(r.x0 - o, mid, z + rise)], inShade(roof, LIGHT.slopeBack))
      + poly([P(r.x0 - o, r.y1 + o, z - 0.5), P(r.x1 + o, r.y1 + o, z - 0.5), P(r.x1 + o, mid, z + rise), P(r.x0 - o, mid, z + rise)], SNOW?.shade ?? inShade(roof, LIGHT.slopeSW));
  }
  const mid = (r.x0 + r.x1) / 2;
  return poly([P(r.x0, r.y1, z), P(r.x1, r.y1, z), P(mid, r.y1, z + rise)], inShade(wall, LIGHT.left))
    + poly([P(r.x0 - o, r.y0 - o, z), P(r.x0 - o, r.y1 + o, z), P(mid, r.y1 + o, z + rise), P(mid, r.y0 - o, z + rise)], inShade(roof, LIGHT.slopeBack))
    + poly([P(r.x1 + o, r.y0 - o, z - 0.5), P(r.x1 + o, r.y1 + o, z - 0.5), P(mid, r.y1 + o, z + rise), P(mid, r.y0 - o, z + rise)], SNOW?.light ?? roof);
};

/** Upright round body; `r` in px on the screen. */
const drum = ([x, y], r, z, h, color, top = color, width = LINE) => {
  const ry = r / 2;
  const [foot, head, split] = [y - z, y - z - h, x - r * 0.34];
  const body = (c, to, lower, attributes = '') => `<path d="M${x - r} ${foot}A${r} ${ry} 0 0 0 ${to} ${foot + lower}L${to} ${head + lower}L${x - r} ${head}Z" fill="${hex(c)}"${attributes}/>`;
  return body(color, x + r, 0, edge(color, width)) + body(inShade(color, LIGHT.left), split, ry * 0.94) + oval([x, head], r, ry, SNOW?.light ?? top, width);
};

// ---- plants ----

/** Balls that have one line round all of them: [x, y, r] in px. */
const balls = (list, { light, shade, glow, line: outline = ink(shade) }, width = 0.7) => [
  `<g opacity="${LEAF_LINE_ALPHA}">${list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r + width / 2)}" fill="${hex(outline)}"/>`).join('')}</g>`,
  ...list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r - width / 2)}" fill="${hex(shade)}"/>`),
  ...list.map(([x, y, r]) => `<circle cx="${round(x + r * 0.08)}" cy="${round(y - r * 0.2)}" r="${round(r * 0.8 - width / 2)}" fill="${hex(light)}"/>`),
  ...list.map(([x, y, r]) => `<ellipse cx="${round(x + r * 0.22)}" cy="${round(y - r * 0.44)}" rx="${round(r * 0.32)}" ry="${round(r * 0.22)}" fill="${hex(glow)}"/>`),
].join('');

const petals = (points, colors, r = 1.15) => points.map((at, i) => oval(at, r, r, colors[i % colors.length])).join('');

const tree = (r, top, leaf) =>
  shadowUnder(0, 0, r * 0.85) + poly([[-1.1, r - top], [1.1, r - top], [1.4, 0], [0, 0.6], [-1.4, 0]], TRUNK, 0.6) + balls([[0, r - top, r]], leaf);

const bush = (r, leaf, flowers) =>
  shadowUnder(0, 0, r * 1.5) + balls([[-r * 0.75, -r * 0.62, r * 0.78], [r * 0.8, -r * 0.6, r * 0.74], [0, -r * 0.95, r]], leaf)
  + (flowers ? petals([[-r * 0.9, -r * 0.9], [r * 0.2, -r * 1.5], [r * 0.9, -r * 0.8], [-r * 0.2, -r * 0.6]], flowers) : '');

/** `length` of hedge from its place on along `axis`. Pieces of half a tile join: each begins where the one before ends. */
const hedge = (axis, leaf, length, sizes) => {
  const list = sizes.map((r, i) => {
    const [x, y] = P(...on(axis, ((i + 0.5) / sizes.length) * length, 0));
    return [x, y - r * 0.75, r];
  });
  const [from, to] = [P(...on(axis, 0.02, 0)), P(...on(axis, length, 0))];
  return line([[from[0] - 1, from[1] + 1.2], [to[0] - 1, to[1] + 1.2]], SHADOW_COLOR, 4, 0.26)
    // A long line, so a thin and soft one.
    + `<g opacity="${LEAF_LINE_ALPHA}">${list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${r + 0.3}" fill="${hex(leaf.line ?? ink(leaf.shade))}"/>`).join('')}</g>`
    + list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y)}" r="${r - 0.3}" fill="${hex(leaf.shade)}"/>`).join('')
    + list.map(([x, y, r]) => `<circle cx="${round(x)}" cy="${round(y - r * 0.24)}" r="${round(r * 0.84 - 0.3)}" fill="${hex(leaf.light)}"/>`).join('')
    + list.filter((_, i) => i % 2 === 0).map(([x, y, r]) => oval([x + 0.4, y - r * 0.5], 0.9, 0.55, leaf.glow)).join('');
};
const CLIPPED = [2.5, 2.7, 2.5, 2.65, 2.55];

const trough = (axis) => {
  const r = rectOn(axis, [-0.2, 0.2], [-0.06, 0.06]);
  const list = [-0.15, -0.05, 0.05, 0.15].map((a) => P(...on(axis, a, 0)));
  return shadowOf(r, 5) + box(r, 0, 3.4, 0xf1dcc0) + balls(list.map(([x, y]) => [x, y - 4.6, 2.5]), LEAF, 0.6)
    + petals(list.flatMap(([x, y]) => [[x - 0.9, y - 5.4], [x + 1.1, y - 4.6]]), FLOWERS.slice(0, 3), 1);
};

// ---- gardens ----

const pool = (axis) => {
  const water = rectOn(axis, [-0.29, 0.29], [-0.18, 0.18]);
  const chair = (a, color) => box(rectOn(axis, [a - 0.035, a + 0.035], [0.275, 0.37]), 0, 1.4, WHITE, color, 0.5);
  const glint = (from, to) => line([P(...on(axis, ...from)), P(...on(axis, ...to))], 0xd6f3fa, 0.9);
  const { light, shade } = ICE ?? { light: POOL, shade: inShade(POOL, 0.72) };
  return slab(rectOn(axis, [-0.36, 0.36], [-0.25, 0.25]), TERRACE.base)
    + onGround(tileRect(grow(water, 0.025), WHITE, 0.05), tileRect(water, shade, 0.035), tileRect({ ...water, x0: water.x0 + 0.035, y0: water.y0 + 0.035 }, light, 0.03))
    + glint([-0.1, -0.03], [0.04, -0.03]) + glint([0.03, 0.05], [0.13, 0.05]) + (ICE ? '' : chair(-0.1, PARASOLS[0]) + chair(0.06, PARASOLS[2]));
};

/** Four rows; every second one has fruit. */
const beds = (axis) => {
  const rows = [-0.19, -0.065, 0.065, 0.19].map((across, row) => {
    const plants = Array.from({ length: 6 }, (_, i) => P(...on(axis, -0.285 + i * 0.114, across)));
    const leaf = row % 2 ? LEAF_2 : LEAF;
    return line([P(...on(axis, -0.31, across + 0.045)), P(...on(axis, 0.31, across + 0.045))], inShade(SOIL, 0.8), 1.2)
      + plants.map(([x, y]) => oval([x, y - 1.4], 2.2, 2, leaf.shade)).join('')
      + plants.map(([x, y]) => oval([x + 0.1, y - 1.9], 1.7, 1.45, leaf.light)).join('')
      + (row % 2 || SNOW ? '' : petals(plants.map(([x, y]) => [x, y - 2.3]), [row ? 0xf4a043 : 0xe8604c], 1.05));
  });
  return box(rectOn(axis, [-0.35, 0.35], [-0.27, 0.27]), 0, 1.2, WOOD, SNOW?.bed ?? SOIL, 0.6) + rows.join('');
};

const shed = (axis) => {
  const r = rectOn(axis, [-0.15, 0.15], [-0.12, 0.12]);
  const wall = 0xd98f62;
  return shadowOf(r, 11) + box(r, 0, 7, wall) + gable(r, 7, 4.5, axis, wall, 0x6f86a8) + onWall(r, flip(axis), -0.05, 0.05, 0, 5.4, WHITE, 0.5);
};

/** A parasol over a table with chairs. */
const parasol = (color) => {
  const [rx, ry, z, tip] = [7.6, 3.7, 10, 14.6];
  const chairs = [[-0.1, -0.02], [0.02, -0.1], [0.1, 0.02], [-0.02, 0.1]].map(([x, y]) => box({ x0: x - 0.025, y0: y - 0.025, x1: x + 0.025, y1: y + 0.025 }, 0, 2.2, WOOD, WOOD, 0.5));
  const rim = Array.from({ length: 8 }, (_, i) => [rx * Math.cos(((i + 0.5) * Math.PI) / 4), -z + ry * Math.sin(((i + 0.5) * Math.PI) / 4)]);
  const parts = [5, 4, 6, 3, 7, 2, 0, 1].map((i) => poly([rim[i], rim[(i + 1) % 8], [0, -tip]], inShade(SNOW?.light ?? (i % 2 ? WHITE : color), [1, 0.86, 0.78, 0.74, 0.86, 1, 1, 1][i]), 0));
  return shadowUnder(0, 0, 7) + chairs[0] + chairs[1] + drum([0, 0], 2.6, 1.6, 0.8, WHITE, WHITE, 0.6) + chairs[2] + chairs[3]
    + line([[0, -2.5], [0, -z]], WOOD_DARK, 1) + poly(rim, inShade(color, 0.7), 0.9) + parts.join('') + `<path d="${pathOf(rim)}Z" fill="none"${edge(inShade(color, 0.8), 0.9)}/>`;
};

const sandpit = () => {
  const r = { x0: -0.16, y0: -0.16, x1: 0.16, y1: 0.16 };
  return box(r, 0, 1.6, WOOD, WOOD, 0.6) + `<g transform="translate(0 -1.6)">${onGround(tileRect(grow(r, -0.035), 0xf7e3b0, 0.01))}</g>`
    + box({ x0: -0.06, y0: -0.05, x1: 0, y1: 0.01 }, 1.6, 2, 0xe8604c, 0xe8604c, 0.5) + oval([3, -2.6], 1.5, 1.1, 0x5d93d4, 0.5) + poly([[-5, -1.4], [-2, -1.4], [-3.5, -4]], 0xeccf8e, 0.4);
};
const swing = (axis) => {
  const at = (a, b, z) => P(...on(axis, a, b), z);
  const color = 0xe8604c;
  const frame = (a) => line([at(a, -0.09, 0), at(a, 0, 11), at(a, 0.09, 0)], color, 1.3);
  const seat = (a, b) => line([at(a, 0, 11), at(a, b, 3)], METAL_DARK, 0.6) + line([at(a + 0.07, 0, 11), at(a + 0.07, b, 3)], METAL_DARK, 0.6) + line([at(a, b, 3), at(a + 0.07, b, 3)], 0x5d93d4, 1.7);
  return shadowUnder(0, 0, 8) + frame(-0.18) + seat(-0.13, 0.04) + seat(0.03, -0.03) + line([at(-0.18, 0, 11), at(0.18, 0, 11)], color, 1.5) + frame(0.18);
};

// ---- car parks and works yards ----

const wheel = (axis, a, b, r) => {
  const [x, y] = P(...on(axis, a, b));
  return oval([x, y - r * 0.9], r * 0.86, r, 0x4a4048);
};
/** As big as those on the roads. `ahead` 1: it looks towards the end of the axis, which is in view. */
const car = (axis, ahead, color) => {
  const [l, w] = [0.17, 0.082];
  const body = rectOn(axis, [-l, l], [-w, w]);
  const cabin = rectOn(axis, ahead > 0 ? [-0.12, 0.065] : [-0.065, 0.12], [-w * 0.84, w * 0.84]);
  const lamps = [-0.052, 0.052].map((b) => onWall(body, flip(axis), b - 0.018, b + 0.018, 2.4, 3.7, ahead > 0 ? 0xfff2c0 : 0xe25a45)).join('');
  return shadowOf(body, 6) + box(body, 1.1, 3.2, color, color, 0.75) + [-0.1, 0.1].map((a) => wheel(axis, a, w, 1.5)).join('') + lamps + box(cabin, 4.3, 2.5, CAR_GLASS, color, 0.75);
};
const lorry = (axis, ahead, color) => {
  const w = 0.105;
  const end = flip(axis);
  const [l0, l1] = ahead > 0 ? [-0.32, 0.13] : [-0.13, 0.32];
  const [c0, c1] = ahead > 0 ? [0.16, 0.31] : [-0.31, -0.16];
  const [load, cab] = [rectOn(axis, [l0, l1], [-w, w]), rectOn(axis, [c0, c1], [-w * 0.95, w * 0.95])];
  const lamps = (r, z, lamp) => [-0.07, 0.07].map((b) => onWall(r, end, b - 0.018, b + 0.018, z, z + 1.4, lamp)).join('');
  const cabPart = box(cab, 1.6, 7.6, color, color) + onWall(cab, axis, c0 + (ahead > 0 ? 0.04 : 0.015), c1 - (ahead > 0 ? 0.015 : 0.04), 5, 8, CAR_GLASS)
    + (ahead > 0 ? onWall(cab, end, -0.08, 0.08, 5, 8, CAR_GLASS) + lamps(cab, 2.4, 0xfff2c0) : '');
  const loadPart = box(load, 2, 11, WHITE, WHITE) + onWall(load, axis, l0 + 0.02, l1 - 0.02, 5.6, 7.6, color) + (ahead > 0 ? '' : onWall(load, end, -0.003, 0.003, 3, 12, METAL) + lamps(load, 2.6, 0xe25a45));
  return shadowOf(rectOn(axis, [-0.32, 0.32], [-w, w]), 13) + [-0.24, -0.14, 0.23].map((a) => wheel(axis, a * ahead, w, 1.9)).join('') + (ahead > 0 ? loadPart + cabPart : cabPart + loadPart);
};

const container = (axis, color) => {
  const [l, w, h] = [0.3, 0.12, 9.5];
  const r = rectOn(axis, [-l, l], [-w, w]);
  const ribs = Array.from({ length: 9 }, (_, i) => -l + 0.06 + i * 0.06).map((a) => onWall(r, axis, a, a + 0.022, 1.2, h - 1.2, inShade(color, 0.86))).join('');
  return shadowOf(r, h) + box(r, 0, h, color) + ribs + [-0.06, 0, 0.06].map((b) => onWall(r, flip(axis), b - 0.007, b + 0.007, 1, h - 1, inShade(color, 0.76))).join('');
};
const crates = () => {
  const one = (x, y, z, h, color) => {
    const r = { x0: x - 0.085, y0: y - 0.085, x1: x + 0.085, y1: y + 0.085 };
    return box(r, z, h, color) + line([P(x, r.y0, z + h), P(x, r.y1, z + h), P(x, r.y1, z)], inShade(color, 0.78), 1);
  };
  const base = { x0: -0.2, y0: -0.2, x1: 0.2, y1: 0.2 };
  return shadowOf(base, 9) + box(base, 0, 1.4, WOOD) + one(-0.095, -0.095, 1.4, 6, CRATE) + one(0.095, -0.095, 1.4, 6, CRATE) + one(-0.095, 0.095, 1.4, 6, 0xe6b45a) + one(0.095, 0.095, 1.4, 6, CRATE)
    + one(-0.06, -0.05, 7.4, 5.4, CRATE);
};
const barrels = () => shadowUnder(0, 0, 11) + [[-0.13, -0.05, 0], [0.03, -0.13, 1], [-0.05, 0.1, 0], [0.11, 0.03, 0]].map(([x, y, i]) => {
  const [at, color] = [P(x, y), CONTAINERS[i]];
  return drum(at, 3.6, 0, 7, color, inShade(color, 0.86), 0.7) + line([[-3.5, -3], [-1.8, -1.6], [1.8, -1.6], [3.5, -3]].map(([dx, dy]) => [at[0] + dx, at[1] + dy]), inShade(color, 0.7), 0.6);
}).join('');

const TANK = 0xf4ede0;
const TANK_TOP = 0xfaf9f6;
const silo = () =>
shadowUnder(0, 0, 8) + drum([0, 0], 7.4, 0, 13, TANK) + drum([0, 0], 7.4, 4.4, 2.2, 0x7ba3bb, 0x7ba3bb, 0) + drum([0, 0], 7.4, 6.6, 6.4, TANK, TANK_TOP, 0)
  + `<path d="M-7.4 0L-7.4 -13M7.4 0L7.4 -13" fill="none"${edge(TANK)}/>` + oval([0, -13], 7.4, 3.7, TANK_TOP, LINE) + oval([0, -14], 3, 1.5, 0xd5d6da, 0.6);
/** On its side, on two feet. */
const lyingTank = (axis) => {
  const [l, r, z] = [0.24, 5, 7.4];
  const at = (a) => { const [x, y] = P(...on(axis, a, 0)); return [x, y - z]; };
  const capsule = (width, color, dx = 0, dy = 0) => line([at(-l), at(l)].map(([x, y]) => [x + dx, y + dy]), color, width);
  return shadowOf(rectOn(axis, [-l - 0.05, l + 0.05], [-0.1, 0.1]), 12) + [-0.17, 0.17].map((a) => box(rectOn(axis, [a - 0.03, a + 0.03], [-0.09, 0.09]), 0, 5, CONCRETE, CONCRETE, 0.6)).join('')
    + capsule(r * 2 + LINE, ink(TANK)) + capsule(r * 2 - LINE, inShade(TANK, 0.76)) + capsule(r * 1.35, TANK, axis === 'x' ? -0.6 : 0.6, -1.3) + capsule(1.6, 0xffffff, 0, -3)
    + line([at(-0.03), at(0.03)].map(([x, y]) => [x, y + 0.4]), 0xe25a45, r * 2 - 3.4, 1, 'butt') + drum([at(0)[0], at(0)[1] + 1], 1.8, r, 1.6, METAL, METAL, 0.6);
};
const pipes = (axis) => {
  const color = 0xcbb8a4;
  const pipe = (b, z) => {
    const [from, to] = [-0.28, 0.28].map((a) => P(...on(axis, a, b), z + 2.4));
    return line([from, to], ink(color), 5.4, 1, 'butt') + line([from, to], inShade(color, 0.8), 4, 1, 'butt') + line([[from[0], from[1] - 0.8], [to[0], to[1] - 0.8]], color, 2.2, 1, 'butt')
      + oval(to, 2, 2.4, inShade(color, 0.9), 0.7) + oval(to, 1.1, 1.4, 0x4a4048);
  };
  return shadowOf(rectOn(axis, [-0.28, 0.28], [-0.13, 0.13]), 8) + [[-0.09, 0], [0, 0], [0.09, 0], [-0.045, 4], [0.045, 4]].map(([b, z]) => pipe(b, z)).join('');
};
/** Round a plant: posts, a rail and wire that one can see through. Half a tile. */
const wire = (axis) => {
  const at = (a, z) => P(...on(axis, a, 0), z);
  const h = 6.5;
  return line([at(0, 0), at(0.5, 0)].map(([x, y]) => [x - 0.8, y + 0.8]), SHADOW_COLOR, 2, 0.18) + poly([at(0, 0.4), at(0.5, 0.4), at(0.5, h), at(0, h)], METAL, 0, 0.42)
    + line([at(0, h), at(0.5, h)], METAL_DARK, 0.9) + [0, 0.25].map((a) => line([at(a, 0), at(a, h + 0.4)], METAL_DARK, 1.1)).join('');
};

// ---- squares, markets and what else is behind shops ----

/** Moved along the ground, by tiles. */
const moved = (svg, x, y) => `<g transform="translate(${P(x, y).map(round).join(' ')})">${svg}</g>`;

const FRUITS = [0xe8604c, 0xf4a043, 0x94b94a];
/** Open on all sides, below a striped awning that slopes to both. */
const stall = (axis, color) => {
  const [l, w, eaves, ridge] = [0.2, 0.12, 8.8, 13];
  const counter = rectOn(axis, [-l + 0.03, l - 0.03], [-w + 0.025, w - 0.025]);
  const at = (a, b, z) => P(...on(axis, a, b), z);
  const post = (a, b) => line([at(a, b, 0), at(a, b, eaves + 0.6)], WOOD_DARK, 1.1);
  const goods = [-0.13, -0.065, 0, 0.065, 0.13].flatMap((a, i) => [-0.04, 0.045].map((b) => oval(at(a, b, 5.2), 1.5, 1.3, FRUITS[(i + (b > 0 ? 1 : 0)) % 3], 0.4))).join('');
  /** One side of the awning. */
  const slope = (b, shade) => {
    const [a0, a1, count] = [-l - 0.02, l + 0.02, 7];
    const stripe = (i) => a0 + ((a1 - a0) * i) / count;
    const paint = (i) => (SNOW ? (i % 2 ? SNOW.light : mix(SNOW.light, color, 0.38)) : i % 2 ? WHITE : color);
    return Array.from({ length: count }, (_, i) => poly([at(stripe(i), b, eaves), at(stripe(i + 1), b, eaves), at(stripe(i + 1), 0, ridge), at(stripe(i), 0, ridge)], inShade(paint(i), shade), 0)
      // Below the eaves it hangs down.
      + poly([at(stripe(i), b, eaves - 1.8), at(stripe(i + 1), b, eaves - 1.8), at(stripe(i + 1), b, eaves), at(stripe(i), b, eaves)], inShade(i % 2 ? WHITE : color, shade * 0.9), 0)).join('')
      + `<path d="${pathOf([at(a0, b, eaves - 1.8), at(a1, b, eaves - 1.8), at(a1, b, eaves), at(a1, 0, ridge), at(a0, 0, ridge), at(a0, b, eaves)])}Z" fill="none"${edge(inShade(color, 0.8), 0.8)}/>`;
  };
  return shadowOf(rectOn(axis, [-l, l], [-w, w]), 13) + post(-l, -w) + post(l, -w) + box(counter, 0, 4.4, WOOD, CRATE, 0.7) + goods + post(-l, w) + post(l, w)
    + slope(-w - 0.03, LIGHT.slopeBack) + slope(w + 0.03, axis === 'x' ? LIGHT.slopeSW : 1);
};
const fruit = () => shadowUnder(0, 0, 9) + [[-0.09, -0.05, 0], [0.06, -0.1, 1], [0.03, 0.08, 2]].map(([x, y, i]) => {
  const r = { x0: x - 0.065, y0: y - 0.065, x1: x + 0.065, y1: y + 0.065 };
  return box(r, 0, 3.2, i === 1 ? 0xe6b45a : CRATE, i === 1 ? 0xe6b45a : CRATE, 0.7)
    + [[-0.032, -0.032], [0.032, -0.032], [-0.032, 0.032], [0.032, 0.032]].map(([dx, dy]) => oval(P(x + dx, y + dy, 4), 1.6, 1.4, SNOW?.light ?? FRUITS[i], 0.4)).join('');
}).join('');
/** Without a back, so that it is the same from both sides. */
const seat = (axis) => {
  const [l, w] = [0.17, 0.045];
  return shadowOf(rectOn(axis, [-l, l], [-w, w]), 3) + [-0.12, 0.12].map((a) => box(rectOn(axis, [a - 0.02, a + 0.02], [-w * 0.8, w * 0.8]), 0, 2, CONCRETE, CONCRETE, 0.5)).join('') + box(rectOn(axis, [-l, l], [-w, w]), 2, 1.4, WOOD, WOOD, 0.7);
};

const fountain = () => {
  const stone = 0xf0dfc6;
  const { light, shade } = ICE ?? { light: POOL, shade: inShade(POOL, 0.72) };
  const jet = (x, y) => `<path d="M0 -15.5Q${x * 0.8} ${-18} ${x} ${y}" fill="none" stroke="#f2fcff" stroke-width="1.1" stroke-opacity="0.95" stroke-linecap="round"/>`;
  const bowl = (r, z) => oval([0, -z], r, r / 2, stone, 0.7) + oval([0, -z - 0.4], r - 1, r / 2 - 0.6, light);
  return shadowUnder(0, 0, 13) + drum([0, 0], 12.6, 0, 3.2, stone) + oval([0, -3], 10.6, 5.1, shade) + oval([0.6, -2.6], 9.8, 4.5, light)
    + (ICE ? '' : [[-5.4, -1.6], [5.8, -2.4], [1, 0.4]].map(([x, y]) => line([[x - 1.6, y], [x + 1.6, y]], 0xe8fbff, 0.8)).join(''))
    + drum([0, 0], 1.7, 3, 7, stone, stone, 0.7) + bowl(5.4, 9.6) + drum([0, 0], 1, 10, 4.4, stone, stone, 0.6)
    // In winter they hang there as ice.
    + jet(-4.4, -9.6) + jet(4.4, -9.6) + jet(-1.8, -7.6) + jet(2, -7.6);
};
/** With a bench all round its trunk. */
const seatTree = () => shadowUnder(0, 0, 10) + drum([0, 0], 8.6, 0, 2.8, WOOD) + oval([0, -2.8], 6.4, 3.2, SNOW ? SNOW.light : SOIL, 0.5)
  + poly([[-1.2, -12], [1.2, -12], [1.6, -2.8], [0, -2.2], [-1.6, -2.8]], TRUNK, 0.6) + balls([[-3.8, -10.9, 4.8], [3.9, -10.5, 4.6], [0, -13.8, 6]], YARD_CROWN);
/** A round bed: a ring of flowers and a clipped ball in the middle. */
const flowerbed = () => shadowUnder(0, 0, 11.5) + drum([0, 0], 11, 0, 2.6, 0xf0dfc6) + oval([0, -2.6], 9.4, 4.5, SNOW?.bed ?? SOIL, 0.5)
  + [[-6.6, -2.9], [-3.6, -5.3], [0.6, -5.9], [4.6, -4.8], [7, -2.6]].map(([x, y], i) => balls([[x, y - 0.6, 2.2]], i % 2 ? LEAF_2 : LEAF, 0.5) + petals([[x - 0.7, y - 1.7], [x + 1, y - 0.9]], [FLOWERS[i % 3]], 1.1)).join('')
  + balls([[0, -7, 4.2]], LEAF_2) + [[-4.6, -0.9], [0, 0.2], [4.6, -0.6]].map(([x, y], i) => balls([[x, y - 0.6, 2.2]], i % 2 ? LEAF_2 : LEAF, 0.5) + petals([[x - 1, y - 1.3], [x + 0.6, y - 1.7], [x + 0.8, y - 0.1]], [FLOWERS[i]], 1.1)).join('');
const cone = () => {
  const { light, shade, dark } = YEW;
  const slice = (from, to, r, z0, z1) => [[0, -z1], ...Array.from({ length: 7 }, (_, i) => { const t = to + ((from - to) * i) / 6; return [r * t, -z0 + r * 0.45 * Math.sqrt(1 - t * t)]; })];
  return shadowUnder(0, 0, 5) + poly(slice(-1, 1, 4.6, 1.4, 14), dark, 0, 0.9) + poly(slice(-1, 1, 3.9, 1.8, 13), shade, 0) + poly(slice(-0.15, 1, 3.9, 1.8, 13), light, 0)
    + (SNOW ? poly(slice(-0.8, 0.9, 2.9, 7, 13.6), SNOW.light, 0) : '');
};
/** Between two posts. The bulbs shine at night, see LAMP_STRING. */
const lamps = (axis) => {
  const { half, high, bulbs } = LAMP_STRING;
  const at = (a, z) => P(...on(axis, a, 0), z);
  const post = (a) => shadowUnder(...on(axis, a, 0), 1.8) + line([at(a, 0), at(a, high)], ink(WOOD_DARK), 1.9) + line([at(a, 0), at(a, high)], WOOD_DARK, 1.1);
  return post(-half) + line([at(-half, high), ...bulbs.map(([a, z]) => at(a, z + 1.4)), at(half, high)], 0x5c5668, 0.7) + bulbs.map(([a, z]) => oval(at(a, z), 1.35, 1.45, LAMP_GLASS, 0.6)).join('') + post(half);
};

const glasshouse = (axis) => {
  const [l, w, wall, rise] = [0.27, 0.16, 6.4, 4.8];
  const r = rectOn(axis, [-l, l], [-w, w]);
  const frame = WHITE;
  const ribs = [-0.162, -0.054, 0.054, 0.162];
  const at = (a, b, z) => P(...on(axis, a, b), z);
  const plants = [-0.21, -0.105, 0, 0.105, 0.21].map((a, i) => { const [x, y] = at(a, w - 0.02, 2.4); return oval([x, y], 2.6, 2, i % 2 ? LEAF_2.light : LEAF.light, 0, 0.8); }).join('');
  const bars = ribs.map((a) => line([at(a, w, 0.4), at(a, w, wall)], frame, 0.7) + line([at(a, w + 0.02, wall), at(a, 0, wall + rise)], frame, 0.7)).join('');
  return shadowOf(r, 10) + box(r, 0, wall, GLASSHOUSE.wall) + plants + onWall(r, flip(axis), -0.045, 0.045, 0.2, 5.6, frame, 0.5) + gable(r, wall, rise, axis, GLASSHOUSE.wall, GLASSHOUSE.roof)
    // The warmth inside melts the snow on some panes.
    + (SNOW ? [[ribs[0], ribs[1]], [ribs[2], l]].map(([a0, a1]) => poly([at(a0, w + 0.02, wall), at(a1, w + 0.02, wall), at(a1, 0, wall + rise), at(a0, 0, wall + rise)], inShade(GLASSHOUSE.roof, axis === 'x' ? LIGHT.slopeSW : 1), 0)).join('') : '')
    + bars + line([at(-l - 0.02, 0, wall + rise), at(l + 0.02, 0, wall + rise)], frame, 1.1);
};
/** Potted flowers on a low table. */
const pots = (axis, petalsOf) => {
  const [l, w] = [0.36, 0.055];
  return shadowOf(rectOn(axis, [-l, l], [-w, w]), 4) + box(rectOn(axis, [-l, l], [-w, w]), 0, 1.6, WOOD, WOOD, 0.6) + [-0.3, -0.18, -0.06, 0.06, 0.18, 0.3].map((a, i) => {
    const [x, y] = P(...on(axis, a, 0), 1.6);
    const color = petalsOf[i === 1 || i === 4 ? 1 : 0];
    return poly([[x - 1.7, y - 2.6], [x + 1.7, y - 2.6], [x + 1.2, y + 0.3], [x - 1.2, y + 0.3]], POT, 0.5) + balls([[x, y - 4.2, 2.5]], i % 2 ? LEAF_2 : LEAF, 0.6) + petals([[x - 1.1, y - 5], [x + 1.2, y - 4.9], [x, y - 3.6], [x + 0.1, y - 6]], [color], 1.05);
  }).join('');
};

/** Four cars side by side below solar panels, their fronts or backs outside. */
const solar = (axis, ahead, first) => {
  const side = flip(axis);
  const [l, w, z] = [0.37, 0.15, 7.3];
  // The roof ends where the lane begins.
  const middle = -0.05 * ahead;
  const roof = rectOn(side, [-l, l], [middle - w, middle + w]);
  const at = (a, b, up = z + 1.2) => P(...on(side, a, b), up);
  // From every side in the same order along the row, those in the background first.
  const order = (axis === 'x') === (ahead > 0) ? [0, 1, 2, 3] : [3, 2, 1, 0];
  const cars = order.map((i, k) => moved(car(axis, ahead, CAR_COLORS[(first + i * 2) % 5]), ...on(side, -0.273 + k * 0.182, 0))).join('');
  const post = (a, b) => line([at(a, b, 0), at(a, b, z)], ink(METAL_DARK), 2) + line([at(a, b, 0), at(a, b, z)], METAL, 1.1);
  const [near, far] = [middle + w - 0.02, middle - w + 0.02];
  const cells = Array.from({ length: 6 }, (_, i) => {
    const [a0, a1] = [-l + 0.02 + i * 0.12, -l + 0.02 + (i + 1) * 0.12 - 0.012];
    return poly([at(a0, far), at(a1, far), at(a1, near), at(a0, near)], SOLAR.cell, 0) + poly([at(a0 + 0.02, far), at(a0 + 0.07, far), at(a1 - 0.03, near), at(a0 + 0.01, near)], SOLAR.glint, 0, 0.5)
      + line([at(a0, (near + far) / 2), at(a1, (near + far) / 2)], SOLAR.line, 0.6);
  }).join('');
  // It slides off the panels: some lies along one edge.
  const snow = SNOW ? poly([at(-l, far - 0.02), at(l, far - 0.02), at(l, middle + 0.01), at(0.24, middle - 0.03), at(0.05, middle + 0.02), at(-0.2, middle - 0.02), at(-l, middle + 0.02)], SNOW.light, 0) : '';
  return shadowOf(roof, 9) + post(-l + 0.03, far) + post(l - 0.03, far) + cars + post(-l + 0.03, near) + post(l - 0.03, near)
    + poly([at(-l, middle + w, z), at(l, middle + w, z), at(l, middle + w), at(-l, middle + w)], inShade(WHITE, side === 'x' ? LIGHT.left : LIGHT.right))
    + poly([at(l, middle - w, z), at(l, middle + w, z), at(l, middle + w), at(l, middle - w)], inShade(WHITE, side === 'x' ? LIGHT.right : LIGHT.left))
    + poly([at(-l, middle - w), at(l, middle - w), at(l, middle + w), at(-l, middle + w)], WHITE) + cells + snow;
};

/** With stones round it, lilies and reeds. */
const pond = (axis, ahead) => {
  // Turned, not mirrored: its reeds stay at one end.
  const turned = (a, b) => (axis === 'x' ? [a * ahead, b * ahead] : [-b * ahead, a * ahead]);
  const { light, shade } = ICE ?? { light: POOL, shade: inShade(POOL, 0.72) };
  const rim = (more) => Array.from({ length: 28 }, (_, i) => {
    const t = (i * Math.PI) / 14;
    const [a, b] = [(0.3 + more) * Math.cos(t), (0.19 + more) * Math.sin(t) * (1 + 0.28 * Math.cos(t))];
    return P(...turned(a, b));
  });
  const stones = Array.from({ length: 14 }, (_, i) => ({ i, at: rim(0.03)[i * 2] })).sort((one, other) => one.at[1] - other.at[1]).map(({ i, at: [x, y] }) => {
    return oval([x, y - 0.8], 2.3 - (i % 3) * 0.3, 1.5, SNOW?.light ?? [0xd9d0c8, 0xc9beb4, 0xe6ddd2][i % 3], 0.6);
  }).join('');
  const lily = (a, b, flower) => { const [x, y] = P(...turned(a, b)); return oval([x, y], 2.5, 1.3, LEAF_2.light, 0.4) + (flower ? oval([x + 0.4, y - 0.9], 1.1, 0.9, 0xf5b3c4, 0.3) : ''); };
  const reeds = [-3.2, -1.4, 0.4, 2.2].map((dx, i) => { const [x, y] = P(...turned(-0.27, -0.04)); return line([[x + dx * 0.6, y], [x + dx, y - 6.4 - (i % 2) * 2.4]], SNOW ? 0xb7a793 : i % 2 ? LEAF.shade : LEAF_2.shade, 1.2); }).join('');
  return poly(rim(0.05), 0xd9d0c8, 0.8) + poly(rim(0), shade, 0) + poly(rim(-0.012).map(([x, y]) => [x * 0.97, y]), light, 0)
    + (ICE ? line([[-4, 1], [2, -1.4]], 0xffffff, 0.7) : line([[-1, 2.4], [5, 2.4]], 0xd6f3fa, 0.9) + line([[-6, -1], [-2.4, -1]], 0xd6f3fa, 0.8) + lily(0.14, -0.05, true) + lily(0.06, 0.09, false) + lily(0.2, 0.05, false)) + (turned(-0.27, -0.04)[0] + turned(-0.27, -0.04)[1] < 0 ? reeds + stones : stones + reeds);
};

// ---- abandoned ----

const weeds = () => shadowUnder(0, 0, 3.6)
  + [[-3.4, 4.4], [-2, 6.6], [-0.4, 5], [1, 7.4], [2.4, 5], [3.8, 3.8]].map(([x, h], i) => line([[x * 0.45, 0], [x - 0.6, -h]], i % 2 ? WILD.light : WILD.shade, 1.5)).join('');
const wildBush = () => shadowUnder(0, 0, 8) + balls([[-5, -3, 3.6], [4.6, -2.8, 3.2], [-1, -5.6, 4.6], [2.8, -5.8, 2.8]], WILD) + line([[1, -8], [3.4, -12]], WILD.shade, 1.2) + line([[-2.5, -8], [-4, -11]], WILD.shade, 1.1);
const deadTree = () => shadowUnder(0, 0, 4) + [[ink(TRUNK), 1.2], [0x9b7b62, 0]].flatMap(([color, more]) =>
  [[[[0, 0], [0, -9]], 2], [[[0, -8], [-3.6, -14]], 1.4], [[[0, -9], [3, -16]], 1.4], [[[-1.8, -11], [-5, -11.6]], 1], [[[1.6, -12.6], [4.8, -13]], 1]].map(([points, width]) => line(points, color, width + more))).join('');
const boards = () => shadowUnder(0, 0, 9, 4)
  + [[[-9, -1], [6, 2.4], 0xb99c78], [[-7, 2.6], [7, -3.4], 0xa98a68], [[-3, -3], [4, 3.4], 0xc7ab86]].map(([a, b, color]) => line([a, b], ink(color), 3.2) + line([a, b], color, 1.9)).join('');

// ---- the picture ----

const AXES = ['x', 'y'];
const WAYS = [['e', 'x', 1], ['s', 'y', 1], ['w', 'x', -1], ['n', 'y', -1]];
/** The same drawing along both axes, or looking in all four ways. */
const lying = (name, draw) => AXES.map((axis) => [`${name}-${axis}`, draw(axis)]);
const driven = (name, draw) => WAYS.map(([way, axis, ahead]) => [`${name}-${way}`, draw(axis, ahead)]);

const PROPS = Object.fromEntries([
  ...lying('hedge', (axis) => hedge(axis, LEAF, 0.5, CLIPPED)),
  // Beside the way to a door.
  ...lying('hedge-short', (axis) => hedge(axis, LEAF, 0.31, CLIPPED.slice(0, 3))),
  ...lying('trough', trough),
  ['tree', tree(7.6, 19.5, YARD_CROWN)], ['tree-small', tree(5.8, 14.5, LEAF_2)],
  ['tree-fruit', tree(7, 17.5, YARD_CROWN) + (SNOW ? '' : petals([[-3, -13], [2.4, -12.4], [0, -9.2], [4, -9], [-4.4, -9]], [FRUIT]))],
  ['bush', bush(3.6, LEAF)], ['bush-flowers', bush(3.6, LEAF_2, [FLOWERS[2], FLOWERS[3]])], ['bush-roses', bush(3.6, LEAF, [FLOWERS[0], FLOWERS[1]])],
  ...lying('pool', pool), ...lying('beds', beds), ...lying('shed', shed), ...lying('swing', swing), ['sandpit', sandpit()],
  ...PARASOLS.map((color, i) => [`parasol-${i}`, parasol(color)]),
  ...CAR_COLORS.slice(0, 5).flatMap((color, i) => driven(`car-${i}`, (axis, ahead) => car(axis, ahead, color))),
  ...CONTAINERS.flatMap((color, i) => lying(`container-${i}`, (axis) => container(axis, color))),
  ...driven('lorry', (axis, ahead) => lorry(axis, ahead, CONTAINERS[0])),
  ['crates', crates()], ['barrels', barrels()], ['silo', silo()], ...lying('tank', lyingTank), ...lying('pipes', pipes), ...lying('wire', wire),
  ...AWNINGS.flatMap((color, i) => lying(`stall-${i}`, (axis) => stall(axis, color))), ['fruit', fruit()], ...lying('seat', seat), ['fountain', fountain()], ['tree-seat', seatTree()], ['flowerbed', flowerbed()], ['yew', cone()], ...lying('lamps', lamps),
  ...lying('glasshouse', glasshouse), ...[[FLOWERS[0], FLOWERS[1]], [FLOWERS[2], FLOWERS[3]]].flatMap((two, i) => lying(`pots-${i}`, (axis) => pots(axis, two))),
  ...[0, 1].flatMap((first) => driven(`solar-${first}`, (axis, ahead) => solar(axis, ahead, first))), ...driven('pond', pond),
  ['weeds', weeds()], ['wild-bush', wildBush()], ['dead-tree', deadTree()], ['boards', boards()], ...lying('hedge-wild', (axis) => hedge(axis, WILD, 0.5, [2.4, 3.3, 2, 3.6, 2.8])),
]);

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
const WIDTH = 1024;
let [x, y, shelf] = [GAP, GAP, 0];
for (const picture of [...pictures].sort((a, b) => b.h - a.h)) {
  if (x + picture.w + GAP > WIDTH) [x, y, shelf] = [GAP, y + shelf + GAP, 0];
  Object.assign(picture, { x, y });
  x += picture.w + GAP;
  shelf = Math.max(shelf, picture.h);
}
const height = Math.ceil((y + shelf + GAP) / 64) * 64;
const { size } = await sharp({ create: { width: WIDTH, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(pictures.map(({ data, x: left, y: top }) => ({ input: data, left, top }))).png({ palette: true, quality: 100, effort: 10 }).toFile(fileOf('yard-props'));

const rows = pictures.map(({ name, x: left, y: top, w, h, left: ox, top: oy }) => `  '${name}': [${left}, ${top}, ${w}, ${h}, ${ox}, ${oy}],`);
const frames = `/** Written by scripts/yardProps.mjs, not by hand: where each thing is in public/textures/yard-props.png. */

/** Pixels of the picture per world px. */
export const PROP_SCALE = ${SCALE};

/** Left, top, width and height in the picture, and from the thing's place on the ground to its left and top edge. In pixels of the picture. */
export const PROP_FRAMES = {
${rows.join('\n')}
} as const satisfies Record<string, readonly [number, number, number, number, number, number]>;

export type Prop = keyof typeof PROP_FRAMES;
`;
if (season === 'summer') writeFileSync(OUT_FRAMES, frames);
else if (frames !== readFileSync(OUT_FRAMES, 'utf8')) throw new Error(`in ${season} something has another outline than in summer, so its picture does not fit yardPropFrames.ts`);
console.log(`${season}: ${pictures.length} things, ${WIDTH}x${height}, ${(size / 1024).toFixed(0)} KB`);
