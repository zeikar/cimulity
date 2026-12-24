/**
 * Draws the pictures in public/textures from the colours in game/render/visuals/style.
 *
 *   node scripts/groundTiles.mjs
 *
 * Needs Node 23.6 or later, which reads TypeScript. The map can turn, so a ground tile has
 * no upright or one-way motif: round spots, or the same along both axes. Every tile joins itself at its edges.
 */

import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DIRT, GRASS, LAMP_POST, PARK, PINE, PLOT, ROCK, SAND, TEXTURE_PX_PER_TILE as TILE, WATER } from '../game/render/visuals/style/groundColors.ts';
import { FLOWERS, LAMP_GLASS, LEAF, LEAF_2, LEAF_LINE_ALPHA, SOIL, TRUNK, WHITE, WOOD, WOOD_DARK } from '../game/render/visuals/style/sharedColors.ts';
import { SHADOW_COLOR, ink } from '../game/render/visuals/style/tone.ts';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from '../game/render/visuals/style/yardColors.ts';

const OUT = fileURLToPath(new URL('../public/textures/', import.meta.url));
const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;

/** Same numbers every time, so a tile changes only when its recipe does. */
function random(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const picture = (width, height, shapes) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${shapes.join('')}</svg>`;

/** A ground tile of `tiles` by `tiles` tiles. `draw` returns shapes with a reach; what leaves on one side comes in on the other. */
function ground(tiles, base, seed, draw) {
  const size = tiles * TILE;
  const next = random(seed);
  const shapes = draw({ size, next, at: () => [next() * size, next() * size] });
  const copies = shapes.flatMap(({ x, y, reach, svg }) => [-size, 0, size].flatMap((dx) => [-size, 0, size]
    .filter((dy) => x + dx > -reach && x + dx < size + reach && y + dy > -reach && y + dy < size + reach)
    .map((dy) => svg(x + dx, y + dy))));
  return picture(size, size, [`<rect width="${size}" height="${size}" fill="${hex(base)}"/>`, ...copies]);
}

const dot = (x, y, r, color, alpha = 1) => ({ x, y, reach: r, svg: (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${hex(color)}" fill-opacity="${alpha}"/>` });

/** An uneven round patch: a smooth line through points on a circle. Many points and much `wave` give it bays, few and little an oval. */
function patch(next, x, y, r, color, alpha, count = 7, wave = 0.35) {
  const radii = Array.from({ length: count }, () => r * (1.1 - wave * next()));
  const turn = next() * Math.PI;
  const point = (cx, cy, i) => {
    const angle = turn + (2 * Math.PI * i) / count;
    const at = radii[(i + count) % count];
    return [cx + at * Math.cos(angle), cy + at * Math.sin(angle)];
  };
  const middle = ([ax, ay], [bx, by]) => [(ax + bx) / 2, (ay + by) / 2];
  return {
    x, y, reach: r * 1.2,
    svg: (cx, cy) => {
      const p = Array.from({ length: count + 1 }, (_, i) => point(cx, cy, i));
      const parts = p.slice(0, count).map((q, i) => `Q${q} ${middle(q, p[i + 1])}`);
      return `<path d="M${middle(point(cx, cy, -1), p[0])} ${parts.join(' ')}Z" fill="${hex(color)}" fill-opacity="${alpha}"/>`;
    },
  };
}

const many = (count, make) => Array.from({ length: count }, (_, i) => make(i)).flat();

/** Three blades seen from above: small, and the same from every side. */
function tuft(next, x, y, r, color) {
  const turn = next() * 2;
  return [0, 1, 2].map((i) => dot(x + r * 1.5 * Math.cos(turn + i * 2.09), y + r * 1.5 * Math.sin(turn + i * 2.09), r, color));
}

const grassy = ({ light, dark }, patches, tufts, flowers) => ({ next, at }) => [
  ...many(patches, (i) => patch(next, ...at(), 34 + next() * 60, i % 2 ? light : dark, i % 2 ? 0.55 : 0.32)),
  ...many(tufts, (i) => tuft(next, ...at(), 1.7 + next() * 0.7, i % 3 ? dark : light)),
  ...many(flowers, (i) => dot(...at(), 1.8, [FLOWERS[3], FLOWERS[1], FLOWERS[3]][i % 3])),
];

/** Open land: wide patches one can hardly see, and here and there a few tufts or flowers together. Calm, because it fills most of the screen. */
const meadow = ({ light, dark }, patches, tufts, flowers) => ({ next, at }) => [
  // Two of one shape, the inner one a little smaller: a rim in one step looks like a stain on a lens.
  ...many(patches, (i) => {
    const [x, y] = at();
    const [r, color, alpha] = [70 + next() * 90, i % 2 ? light : dark, i % 2 ? 0.08 : 0.045];
    const seed = Math.floor(next() * 1e6);
    return [1, 0.86].map((size) => patch(random(seed), x, y, r * size, color, alpha, 13, 0.62));
  }),
  ...many(tufts, (i) => {
    const [x, y] = at();
    return many(1 + Math.floor(next() * 3), () => tuft(next, x + (next() - 0.5) * 34, y + (next() - 0.5) * 34, 1.5 + next() * 0.6, i % 3 ? dark : light));
  }),
  ...many(flowers, (i) => {
    const [x, y] = at();
    return many(3, () => dot(x + (next() - 0.5) * 26, y + (next() - 0.5) * 26, 1.9, i % 3 ? FLOWERS[3] : FLOWERS[1]));
  }),
];

/** Lines along both axes, every `step` px, and slabs that are a little lighter. */
const slabs = ({ light, joint }, step, line, share) => ({ size, next }) => {
  const count = size / step;
  const cells = many(count * count, (i) => (next() < share
    ? [{ x: (i % count) * step, y: Math.floor(i / count) * step, reach: step, svg: (x, y) => `<rect x="${x}" y="${y}" width="${step}" height="${step}" fill="${hex(light)}"/>` }]
    : []));
  const lines = many(count, (i) => [
    { x: 0, y: i * step, reach: line, svg: (x, y) => `<rect x="0" y="${y - line / 2}" width="${size}" height="${line}" fill="${hex(joint)}"/>` },
    { x: i * step, y: 0, reach: line, svg: (x) => `<rect x="${x - line / 2}" y="0" width="${line}" height="${size}" fill="${hex(joint)}"/>` },
  ]);
  return [...cells, ...lines];
};

const GROUNDS = {
  grass: ground(12, GRASS.base, 11, meadow(GRASS, 22, 70, 9)),
  // Half as wide as the grass: none of the others lies in such wide pieces that one could see it repeat.
  park: ground(6, PARK.base, 12, meadow(PARK, 5, 19, 3)),
  'yard-residential': ground(6, HOME_YARD.base, 13, grassy(HOME_YARD, 14, 34, 0)),
  // Round spots: on the screen every one is a short flat glint, whichever way the map is turned. A few together, then calm water.
  water: ground(6, WATER.base, 14, ({ next, at }) => [
    ...many(8, (i) => patch(next, ...at(), 70 + next() * 70, i % 2 ? WATER.light : WATER.dark, i % 2 ? 0.045 : 0.075, 13, 0.62)),
    ...many(8, () => {
      const [x, y] = at();
      return many(2 + Math.floor(next() * 4), (i) => dot(x + (i ? next() - 0.5 : 0) * 74, y + (i ? next() - 0.5 : 0) * 74, i ? 2.2 + next() * 2 : 5 + next() * 2, WATER.light, i ? 0.7 : 0.55));
    }),
  ]),
  sand: ground(6, SAND.base, 15, ({ next, at }) => [
    ...many(9, (i) => patch(next, ...at(), 34 + next() * 50, i % 2 ? SAND.light : SAND.dark, i % 2 ? 0.5 : 0.25)),
    ...many(34, () => dot(...at(), 1.4 + next(), SAND.dark)),
  ]),
  rock: ground(6, ROCK.base, 16, ({ next, at }) => [
    ...many(10, (i) => patch(next, ...at(), 34 + next() * 50, i % 2 ? ROCK.light : ROCK.dark, i % 2 ? 0.5 : 0.28)),
    ...many(25, (i) => patch(next, ...at(), 3 + next() * 5, i % 2 ? ROCK.light : ROCK.dark, 0.8)),
  ]),
  dirt: ground(6, DIRT.base, 17, ({ next, at }) => [
    ...many(9, (i) => patch(next, ...at(), 34 + next() * 50, i % 2 ? DIRT.light : DIRT.dark, i % 2 ? 0.45 : 0.22)),
    ...many(32, (i) => dot(...at(), 1.8 + next() * 1.8, i % 3 ? DIRT.dark : DIRT.light)),
  ]),
  // One lot line round every tile: land for building, whatever its colour.
  plot: ground(1, PLOT.base, 18, () => [{
    x: 0, y: 0, reach: 1,
    svg: (x, y) => `<rect x="${x + 5}" y="${y + 5}" width="${TILE - 10}" height="${TILE - 10}" rx="9" fill="${hex(PLOT.dark)}" stroke="${hex(PLOT.light)}" stroke-width="4"/>`,
  }]),
  'yard-commercial': ground(6, SHOP_YARD.base, 19, slabs(SHOP_YARD, TILE / 2, 2, 0.3)),
  'yard-industrial': ground(6, PLANT_YARD.base, 20, (tile) => [
    ...slabs(PLANT_YARD, TILE, 2.5, 0.25)(tile),
    ...many(7, () => patch(tile.next, ...tile.at(), 8 + tile.next() * 12, PLANT_YARD.joint, 0.5)),
  ]),
};

// ---- sprites: in world px, three pixels each; all 48 by 60, and the foot of each at (24, 52), so that its shadow has room ----

const SPRITE = 3;
const sprite = (shapes) => picture(48 * SPRITE, 60 * SPRITE, [`<g transform="scale(${SPRITE})">${shapes.flat().join('')}</g>`]);
const line = (color) => `stroke="${hex(ink(color))}" stroke-width="1" stroke-opacity="0.85" stroke-linejoin="round"`;
const groundShadow = (x, y, rx, ry) => [[2.5, 0.11], [0, 0.17]].map(([grow, alpha]) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx + grow}" ry="${ry + grow / 2}" fill="${hex(SHADOW_COLOR)}" fill-opacity="${alpha}"/>`);

/** A closed line round (x, y) with `lobes` soft bulges. */
function cloud(x, y, r, high, lobes, turn) {
  const at = (i, out) => {
    const angle = turn + (2 * Math.PI * i) / lobes;
    return `${(x + r * out * Math.cos(angle)).toFixed(2)} ${(y + high * out * Math.sin(angle)).toFixed(2)}`;
  };
  return `M${at(0, 0.96)}${many(lobes, (i) => `Q${at(i + 0.5, 1.1)} ${at(i + 1, 0.96)}`).join('')}Z`;
}

let crowns = 0;
const leafLine = (color) => `stroke="${hex(color)}" stroke-width="1.1" stroke-opacity="${LEAF_LINE_ALPHA}" stroke-linejoin="round"`;

/** A crown of leaves: its own shade at the lower right, the light at the upper left, a spot where the light falls, and two soft lobes. */
function crown(x, y, r, high, { light, shade, glow, line: edge }, turn = 0.3) {
  const id = `crown${crowns++}`;
  const outline = cloud(x, y, r, high, 9, turn);
  const lobe = (dx, dy, size, color, alpha) => `<path d="${cloud(x + dx * r, y + dy * high, r * size, high * size * 0.8, 5, turn + dx)}" fill="${hex(color)}" fill-opacity="${alpha}"/>`;
  return [
    `<clipPath id="${id}"><path d="${outline}"/></clipPath>`,
    `<g clip-path="url(#${id})"><path d="${outline}" fill="${hex(shade)}"/>`,
    `<path d="${cloud(x - r * 0.13, y - high * 0.2, r * 0.97, high * 0.95, 8, turn + 0.4)}" fill="${hex(light)}"/>`,
    `<path d="${cloud(x - r * 0.34, y - high * 0.42, r * 0.44, high * 0.36, 6, turn)}" fill="${hex(glow)}"/>`,
    lobe(0.4, 0.1, 0.24, shade, 0.4), lobe(-0.22, 0.36, 0.2, shade, 0.35), '</g>',
    `<path d="${outline}" fill="none" ${leafLine(edge)}/>`,
  ];
}

/** A conifer: three skirts of branches, the widest at the bottom. */
const conifer = (x, bottom, { light, shade, glow, line: edge }) => [
  [13, 15, 0], [10.5, 14, 8.5], [7.5, 13, 16.5],
].map(([half, high, up]) => {
  const y = bottom - up;
  const skirt = `M${x} ${y - high}Q${x + half * 0.45} ${y - high * 0.4} ${x + half} ${y - 1}Q${x + half * 0.5} ${y + 2.4} ${x} ${y + 2.6}Q${x - half * 0.5} ${y + 2.4} ${x - half} ${y - 1}Q${x - half * 0.45} ${y - high * 0.4} ${x} ${y - high}Z`;
  return [
    `<path d="${skirt}" fill="${hex(light)}"/>`,
    `<path d="M${x} ${y - high}Q${x + half * 0.45} ${y - high * 0.4} ${x + half} ${y - 1}Q${x + half * 0.5} ${y + 2.4} ${x + half * 0.1} ${y + 2.6}Q${x + half * 0.35} ${y - high * 0.3} ${x} ${y - high}Z" fill="${hex(shade)}"/>`,
    `<path d="M${x - half * 0.2} ${y - high * 0.52}L${x - half * 0.5} ${y - 1.8}" stroke="${hex(glow)}" stroke-width="1.4" stroke-linecap="round"/>`,
    `<path d="${skirt}" fill="none" ${leafLine(edge)}/>`,
  ].join('');
});
const trunk = (x, top, bottom, half) =>
  `<path d="M${x - half} ${top}L${x + half} ${top}L${x + half * 1.3} ${bottom}Q${x} ${bottom + 1.6} ${x - half * 1.3} ${bottom}Z" fill="${hex(TRUNK)}" stroke="${hex(ink(TRUNK))}" stroke-width="1" stroke-opacity="0.85"/>`;

const TUB = 0xf1dcc0;
/** On (x, y), `r` px to each side and `h` high, lit from the upper left. */
const boulder = (x, y, r, h) => {
  const outline = `M${x - r} ${y - h * 0.18}Q${x - r * 0.95} ${y - h * 0.8} ${x - r * 0.25} ${y - h}Q${x + r * 0.6} ${y - h} ${x + r * 0.92} ${y - h * 0.45}Q${x + r * 1.15} ${y + h * 0.05} ${x + r * 0.5} ${y + h * 0.14}L${x - r * 0.6} ${y + h * 0.14}Q${x - r} ${y + h * 0.1} ${x - r} ${y - h * 0.18}Z`;
  return [
    `<path d="${outline}" fill="${hex(ROCK.dark)}"/>`,
    `<path d="M${x - r} ${y - h * 0.18}Q${x - r * 0.95} ${y - h * 0.8} ${x - r * 0.25} ${y - h}Q${x + r * 0.6} ${y - h} ${x + r * 0.7} ${y - h * 0.62}Q${x + r * 0.1} ${y - h * 0.3} ${x - r * 0.05} ${y + h * 0.14}L${x - r * 0.6} ${y + h * 0.14}Q${x - r} ${y + h * 0.1} ${x - r} ${y - h * 0.18}Z" fill="${hex(ROCK.light)}"/>`,
    `<path d="${outline}" fill="none" ${line(ROCK.dark)}/>`,
  ].join('');
};

const petals = (x, y, color) => `<circle cx="${x}" cy="${y}" r="1.7" fill="${hex(color)}"/>`;

const SPRITES = {
  'tree-0': sprite([groundShadow(29, 52.5, 13, 4.6), trunk(24, 38, 52, 2.1), crown(24, 29.5, 14.5, 13.8, LEAF)]),
  'tree-1': sprite([groundShadow(28, 52.5, 11.5, 4.2), trunk(24, 38, 52, 1.9), crown(24, 28.5, 12, 14.6, LEAF_2, 0.8)]),
  // The same height, but another outline and a darker green, so that woods are not one pattern.
  'tree-2': sprite([groundShadow(28.5, 52.5, 11, 4), trunk(24, 44, 52, 1.8), conifer(24, 46, PINE)]),
  bush: sprite([groundShadow(27, 51.5, 9, 3.2), crown(28.5, 47.8, 5.6, 4.8, LEAF_2, 1), crown(21, 47, 7.2, 6.2, LEAF)]),
  // On pavements. With its own drawing, because a big one made this small loses its outline.
  'tree-street': sprite([
    groundShadow(26.5, 52.2, 6.5, 2.4),
    `<ellipse cx="24" cy="52" rx="4" ry="2" fill="${hex(SOIL)}"/>`,
    trunk(24, 44, 52, 1.2), crown(24, 38.6, 7.6, 7.4, LEAF),
  ]),
  // A clipped bush in a round tub, for pavements beside buildings.
  planter: sprite([
    groundShadow(25.6, 52, 4.6, 1.9),
    `<path d="M20.4 48.6L27.6 48.6L26.8 52.2Q24 53.6 21.2 52.2Z" fill="${hex(TUB)}" ${line(TUB)}/>`,
    crown(24, 45.4, 4.3, 4, LEAF, 0.6),
  ]),
  // Boulders and reeds on beaches.
  boulders: sprite([
    groundShadow(26.4, 52.4, 10, 3.2),
    boulder(18.6, 52, 4.6, 5), boulder(27.6, 53, 6.4, 7.4), boulder(21.4, 54.4, 3, 3.2),
  ]),
  reeds: sprite([
    groundShadow(25.4, 52.2, 6, 2.2),
    ...[[-5, 9, -3], [-3, 13, -1.4], [-1, 11, -0.4], [1, 15, 0.6], [3, 12, 1.8], [5, 9, 3.4]].map(([dx, high, lean], i) =>
      `<path d="M${24 + dx * 0.7} 52.4L${24 + dx + lean} ${52 - high}" stroke="${hex(i % 2 ? LEAF_2.shade : LEAF.shade)}" stroke-width="1.7" stroke-linecap="round"/>`),
    ...[[-4.4, 13], [1.6, 15], [4.8, 12]].map(([dx, high]) => `<path d="M${24 + dx} ${52 - high}L${24 + dx * 1.02} ${49.4 - high}" stroke="${hex(WOOD_DARK)}" stroke-width="2.4" stroke-linecap="round"/>`),
  ]),
  lamp: sprite([
    `<ellipse cx="26" cy="52.4" rx="4" ry="1.4" fill="${hex(SHADOW_COLOR)}" fill-opacity="0.2"/>`,
    `<path d="M24 52L24 37" stroke="${hex(LAMP_POST)}" stroke-width="1.4"/>`,
    `<path d="M22.9 52.2L25.1 52.2" stroke="${hex(LAMP_POST)}" stroke-width="1.6" stroke-linecap="round"/>`,
    `<circle cx="24" cy="34.8" r="2.7" fill="${hex(LAMP_GLASS)}" ${line(WOOD)}/>`,
  ]),
  bench: sprite([
    groundShadow(25.5, 51, 8, 2.6),
    `<g ${line(WOOD)}>`,
    `<path d="M18 45.5L18 49.5M30 51.5L30 54.5" stroke="${hex(WOOD_DARK)}" stroke-width="1.5"/>`,
    `<path d="M17 46L20 44.5L32 50.5L29 52Z" fill="${hex(WOOD)}"/>`,
    `<path d="M20 40.5L32 46.5L32 50L20 44Z" fill="${hex(WOOD)}"/>`,
    '</g>',
  ]),
  flowerbed: sprite([
    `<ellipse cx="25" cy="52.6" rx="12" ry="6" fill="${hex(SHADOW_COLOR)}" fill-opacity="0.17"/>`,
    `<ellipse cx="24" cy="51.6" rx="11" ry="5.5" fill="${hex(SOIL)}" ${line(SOIL)}/>`,
    `<ellipse cx="24" cy="50.2" rx="9.4" ry="4.5" fill="${hex(LEAF.light)}"/>`,
    ...[[17.5, 50], [20.6, 47.9], [24.3, 47.3], [28, 48.2], [30.6, 50.2], [27.3, 52], [23.6, 52.7], [20, 51.9], [24, 50]].map(([x, y], i) => petals(x, y, [FLOWERS[0], FLOWERS[1], FLOWERS[2], WHITE][i % 4])),
  ]),
};

for (const [name, svg] of Object.entries({ ...GROUNDS, ...SPRITES })) {
  const image = sharp(Buffer.from(svg));
  const { channels } = await image.clone().stats();
  const mean = channels.slice(0, 3).map(({ mean: c }) => Math.round(c).toString(16).padStart(2, '0')).join('');
  const { size } = await image.png({ palette: true, quality: 100, effort: 10 }).toFile(`${OUT}${name}.png`);
  console.log(name.padEnd(18), `0x${mean}`, `${(size / 1024).toFixed(1)} KB`);
}
