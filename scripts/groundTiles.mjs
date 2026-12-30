/**
 * Draws the pictures in public/textures from the colours in game/render/visuals/style.
 *
 *   node scripts/groundTiles.mjs [season]
 *
 * Needs Node 23.6 or later, which reads TypeScript. The map can turn, so a ground tile has
 * no upright or one-way motif: round spots, or the same along both axes. Every tile joins itself at its edges.
 */

import sharp from 'sharp';
import { SHADOW_COLOR, SHADOW_LAYERS, inShade, ink } from '../game/render/visuals/style/tone.ts';
import { colors, fileOf, season } from './season.mjs';

const {
  BIRCH, BIRCH_BARK, CAP, DIRT, FIR_LAMP_GLINT, FIR_LIGHTS, FIR_STAR, FLOWERS, GRASS, HEATH, HOME_YARD, LAMP_GLASS, LAMP_POST, LEAF, LEAF_2, LEAF_LINE_ALPHA, OAK, PARK, PINE, PINE_BARK, PLANT_YARD,
  PLOT, POPLAR, ROCK, SAND, SHOP_YARD, SNOW, SOIL, TEXTURE_PX_PER_TILE: TILE, TRUNK, WATER, WILLOW, WOOD, WOOD_DARK, CROWN = LEAF, TALL_CROWN = LEAF_2,
} = colors;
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
    // Drifts of snow: any stronger, and flat land looks hilly.
    const [r, color, alpha] = [70 + next() * 90, i % 2 ? light : dark, SNOW ? (i % 2 ? 0.11 : 0.075) : i % 2 ? 0.08 : 0.045];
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
  grass: ground(12, GRASS.base, 11, meadow(GRASS, 22, 70, season === 'spring' ? 26 : 9)),
  // Half as wide as the grass: none of the others lies in such wide pieces that one could see it repeat.
  park: ground(6, PARK.base, 12, meadow(PARK, 5, 19, 3)),
  'yard-residential': ground(6, HOME_YARD.base, 13, grassy(HOME_YARD, 14, 34, 0)),
  // A sheet of 36 pieces of one tile each, and the first has nothing: `waterPiece` says which one lies where. So nothing crosses their edges, and the water between is plain.
  // Round spots: on the screen every one is a short flat glint, whichever way the map is turned. A few together.
  water: ground(6, WATER.base, 14, ({ next }) => many(36, (i) => {
    const spot = (r, alpha) => {
      const inside = () => 5 + r + next() * (TILE - 2 * (5 + r));
      return dot((i % 6) * TILE + inside(), Math.floor(i / 6) * TILE + inside(), r, WATER.light, alpha);
    };
    return i === 0 ? [] : [spot(5 + next() * 2, 0.55), ...many(1 + Math.floor(next() * 4), () => [spot(2.2 + next() * 2, 0.7)])];
  })),
  sand: ground(6, SAND.base, 15, ({ next, at }) => [
    ...many(9, (i) => patch(next, ...at(), 34 + next() * 50, i % 2 ? SAND.light : SAND.dark, i % 2 ? 0.5 : 0.25)),
    ...many(34, () => dot(...at(), 1.4 + next(), SAND.dark)),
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
/** Drawn with the light on the left and then turned over, because the sun of the city is on the right (`SUN_DIR_WORLD`). `asDrawn`: it lies along an axis of the map. */
const sprite = (shapes, asDrawn = false) => picture(48 * SPRITE, 60 * SPRITE, [`<g transform="${asDrawn ? '' : `translate(${48 * SPRITE} 0) `}scale(${asDrawn ? '' : '-'}${SPRITE} ${SPRITE})">${shapes.flat().join('')}</g>`]);
const line = (color) => `stroke="${hex(ink(color))}" stroke-width="1" stroke-opacity="0.85" stroke-linejoin="round"`;
const groundShadow = (x, y, rx, ry) => SHADOW_LAYERS.map(({ grow, alpha }) =>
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

/** Bare branches below a cap of snow, which hangs down between them. */
function snowy(x, y, r, high, { light }, turn) {
  const id = `crown${crowns++}`;
  const outline = cloud(x, y, r, high, 9, turn);
  const at = (dx, dy) => `${x + r * dx} ${y + high * dy}`;
  const cap = `M${at(-1.2, -1.3)}L${at(1.2, -1.3)}L${at(1.2, 0.16)}Q${at(0.82, 0.62)} ${at(0.55, 0.3)}Q${at(0.3, 0.78)} ${at(0.02, 0.42)}Q${at(-0.28, 0.84)} ${at(-0.5, 0.36)}Q${at(-0.8, 0.66)} ${at(-1.2, 0.1)}Z`;
  const branch = ([dx, dy, width]) => `<path d="M${at(0, 1.05)}Q${at(dx * 0.3, 0.75)} ${at(dx, dy)}" fill="none" stroke="${hex(TRUNK)}" stroke-width="${width * Math.max(0.6, r / 14)}" stroke-linecap="round"/>`;
  return [
    `<clipPath id="${id}"><path d="${outline}"/></clipPath>`,
    `<g clip-path="url(#${id})"><path d="${outline}" fill="${hex(CAP.twig)}" fill-opacity="0.5"/>`,
    ...[[-0.62, 0.35, 1.8], [0.62, 0.35, 1.8], [-0.28, 0.2, 1.6], [0.3, 0.2, 1.6], [-0.85, 0.5, 1.2], [0.85, 0.5, 1.2]].map(branch),
    `<path d="${cap}" fill="${hex(CAP.shade)}"/><path d="${cap}" transform="translate(${-r * 0.1} ${-high * 0.17})" fill="${hex(light)}"/>`,
    `<path d="${cloud(x + r * 0.42, y + high * 0.02, r * 0.34, high * 0.24, 5, turn)}" fill="${hex(CAP.lobe)}" fill-opacity="0.75"/>`,
    `<path d="${cloud(x - r * 0.34, y - high * 0.42, r * 0.44, high * 0.36, 6, turn)}" fill="${hex(CAP.glow)}"/></g>`,
  ];
}

/** Leaves: their own shade on one side below, the light on the other side above, a spot where the light falls, and two soft lobes. */
function leafy(x, y, r, high, { light, shade, glow }, turn) {
  const id = `crown${crowns++}`;
  const outline = cloud(x, y, r, high, 9, turn);
  const lobe = (dx, dy, size, color, alpha) => `<path d="${cloud(x + dx * r, y + dy * high, r * size, high * size * 0.8, 5, turn + dx)}" fill="${hex(color)}" fill-opacity="${alpha}"/>`;
  return [
    `<clipPath id="${id}"><path d="${outline}"/></clipPath>`,
    `<g clip-path="url(#${id})"><path d="${outline}" fill="${hex(shade)}"/>`,
    `<path d="${cloud(x - r * 0.13, y - high * 0.2, r * 0.97, high * 0.95, 8, turn + 0.4)}" fill="${hex(light)}"/>`,
    `<path d="${cloud(x - r * 0.34, y - high * 0.42, r * 0.44, high * 0.36, 6, turn)}" fill="${hex(glow)}"/>`,
    lobe(0.4, 0.1, 0.24, shade, 0.4), lobe(-0.22, 0.36, 0.2, shade, 0.35), '</g>',
  ];
}

const inside = SNOW ? snowy : leafy;
const crownLine = (edge) => (SNOW ? `stroke="${hex(SNOW.line)}" stroke-width="1.1" stroke-opacity="0.72" stroke-linejoin="round"` : leafLine(edge));
const crown = (x, y, r, high, leaves, turn = 0.3) => [...inside(x, y, r, high, leaves, turn), `<path d="${cloud(x, y, r, high, 9, turn)}" fill="none" ${crownLine(leaves.line)}/>`];

/** One line round all the shapes, to be drawn below what fills them. */
const around = (paths, edge) => `<g opacity="${LEAF_LINE_ALPHA}">${paths.map((d) => `<path d="${d}" fill="none" stroke="${hex(SNOW ? SNOW.line : edge)}" stroke-width="1.6" stroke-linejoin="round"/>`).join('')}</g>`;

/** A crown of several parts, [x, y, r, high, leaves] from the back to the front, with one line round them all. `between`: over the first part and below the others. */
const crownOf = (parts, between = []) => [
  around(parts.map(([x, y, r, high], i) => cloud(x, y, r, high, 9, i)), parts[0][4].line),
  ...parts.flatMap(([x, y, r, high, leaves], i) => [...(i === 1 ? between : []), ...inside(x, y, r, high, SNOW ? LEAF : leaves, i)]),
];

/** Four petals round (x, y). */
const blossom = (x, y, color, alpha) => [[0, -1], [1.1, 0.1], [-1, 0.3], [0.1, 1]].map(([dx, dy]) => `<circle cx="${x + dx}" cy="${y + dy}" r="0.85" fill="${hex(color)}" fill-opacity="${alpha}"/>`).join('');

/** The crown of a tree that flowers in spring, `parts` as [x, y, r, high]. Then bare `twigs` and the first `leaves`, like the parts, show between them, and on each are single blossoms. */
const flowering = (color, parts, twigs, leaves) => {
  const own = parts.map((part) => [...part, color]);
  if (season !== 'spring') return crownOf(own);
  return [
    ...crownOf(own, [
      ...leaves.map(([x, y, r, high], i) => `<path d="${cloud(x, y, r, high, 6, i)}" fill="${hex(i % 2 ? LEAF.shade : LEAF.light)}"/>`),
      ...twigs.map((d) => `<path d="${d}" fill="none" stroke="${hex(TRUNK)}" stroke-width="0.9" stroke-linecap="round"/>`),
    ]),
    ...parts.flatMap(([x, y, r, high]) => [
      blossom(x + 0.32 * r, y - 0.36 * high, color.shade, 0.7),
      ...[[0.62, 0.3], [0.05, 0.66], [-0.62, 0.36]].map(([dx, dy]) => blossom(x + dx * r, y + dy * high, color.glow, 1)),
    ]),
  ];
};

/** Snow on the shoulders of a skirt of branches, which leaves a green fringe. */
function shoulders(x, y, half, high) {
  const at = (dx, down) => `${x + half * dx} ${y + down}`;
  const right = `M${at(0, -high)}Q${at(0.45, -high * 0.4)} ${at(0.92, -2.2)}Q${at(0.62, 0.6)} ${at(0.42, -3)}`;
  return `<path d="${right}Q${at(0.16, 1.4)} ${at(-0.06, -2.4)}Q${at(-0.34, 1.4)} ${at(-0.52, -3)}Q${at(-0.74, 0.4)} ${at(-0.92, -2.2)}Q${at(-0.45, -high * 0.4)} ${at(0, -high)}Z" fill="${hex(SNOW.light)}"/>`
    + `<path d="${right}Q${at(0.4, -high * 0.45)} ${at(0, -high)}Z" fill="${hex(SNOW.shade)}"/>`;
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
    SNOW ? shoulders(x, y, half, high) : '',
    `<path d="${skirt}" fill="none" ${leafLine(edge)}/>`,
  ].join('');
});
const trunk = (x, top, bottom, half, bark = TRUNK) =>
  `<path d="M${x - half} ${top}L${x + half} ${top}L${x + half * 1.3} ${bottom}Q${x} ${bottom + 1.6} ${x - half * 1.3} ${bottom}Z" fill="${hex(bark)}" stroke="${hex(ink(bark))}" stroke-width="1" stroke-opacity="0.85"/>`;
const branch = (d, bark, width) => [[ink(bark), width + 1.6], [bark, width]].map(([color, w]) => `<path d="${d}" fill="none" stroke="${hex(color)}" stroke-width="${w}" stroke-linecap="round"/>`).join('');

/** A flat cushion of needles. */
function cushion(x, y, r, high, { light, shade, glow, line: edge }) {
  const outline = cloud(x, y, r, high, 9, 0.2);
  const id = `crown${crowns++}`;
  return [
    around([outline], edge),
    `<clipPath id="${id}"><path d="${outline}"/></clipPath><g clip-path="url(#${id})"><path d="${outline}" fill="${hex(shade)}"/>`,
    `<path d="${cloud(x - r * 0.1, y - high * 0.42, r, high, 8, 0.6)}" fill="${hex(SNOW ? SNOW.light : light)}"/>`,
    SNOW ? '' : [[-0.62, -0.3], [-0.2, -0.55], [0.24, -0.4]].map(([dx, dy]) => `<path d="M${x + r * dx} ${y + high * dy}l${r * 0.2} ${-high * 0.12}" stroke="${hex(glow)}" stroke-width="1.5" stroke-linecap="round"/>`).join(''),
    '</g>',
  ];
}

/** The column of a poplar, which bulges like a cloud on both sides. In winter twigs, with snow on the side of the light. */
function poplar({ light, shade, glow, line: edge }) {
  const half = [[46.4, 1.6], [40, 5.6], [31, 6.5], [21.5, 5.6], [12.5, 3.7], [4, 0.4]];
  const column = (x, y, wide) => {
    const side = (sign, points) => points.slice(1).map(([to, out], i) => `Q${x + sign * wide * (Math.max(out, points[i][1]) + 1.1)} ${y + (to + points[i][0]) / 2} ${x + sign * wide * out} ${y + to}`).join('');
    return `M${x + wide * half[0][1]} ${y + half[0][0]}${side(1, half)}${side(-1, [...half].reverse())}Z`;
  };
  const outline = column(24, 0, 1);
  const id = `crown${crowns++}`;
  const twigs = (list, color, width, alpha) => list.map(([dx, from, to]) => `<path d="M${24 + dx * 0.6} ${from}Q${24 + dx * 1.3} ${(from + to) / 2} ${24 + dx * 0.5} ${to}" fill="none" stroke="${hex(color)}" stroke-width="${width}" stroke-linecap="round" stroke-opacity="${alpha}"/>`).join('');
  const snow = 'M25.6 0L16 0L14 35Q17.4 39.4 18.8 34Q20 30 21.4 33.4Q22.8 35.6 23.2 29Q23.6 22.6 25 24.6Q26.4 26 26.4 18Q26.6 13 27.8 13.6Q28.8 9 25.6 0Z';
  return [
    around([outline], edge),
    `<clipPath id="${id}"><path d="${outline}"/></clipPath><g clip-path="url(#${id})">`,
    ...(SNOW ? [
      `<path d="${outline}" fill="${hex(CAP.twig)}" fill-opacity="0.5"/>`, twigs([[0, 47, 8], [-6, 46, 18], [6, 46, 14], [-3, 47, 16], [3.4, 47, 10], [8.6, 43, 22]], TRUNK, 1.3, 1),
      `<path d="${snow}" fill="${hex(CAP.shade)}"/><path d="${snow}" transform="translate(-1.3 -2.4)" fill="${hex(SNOW.light)}"/><path d="${cloud(21.4, 18, 1.7, 6.4, 6, 0.2)}" fill="${hex(CAP.glow)}"/>`,
    ] : [
      `<path d="${outline}" fill="${hex(shade)}"/><path d="${column(22, -1.4, 0.86)}" fill="${hex(light)}"/>`, twigs([[-3, 41, 18], [0.6, 43, 11], [3.4, 40, 21], [-1.4, 27, 9]], shade, 1.3, 0.6),
      `<path d="${cloud(21.6, 21, 1.9, 8.6, 6, 0.2)}" fill="${hex(glow)}"/>`,
    ]), '</g>',
  ];
}

/** Strands of a willow, which fall from its top in a bow: [x and y of the foot], from the back to the front. */
const STRANDS = [[6.4, 40], [41.6, 40.6], [35.4, 44.6], [12, 45.4], [29.4, 43], [18.4, 42.4], [24.2, 38.6]];
/** In winter thin bare twigs hang down in place of the strands, with snow where they bend. */
const TWIGS = [[7, 35], [41.2, 36.4], [10.4, 42.6], [37.2, 43], [14.4, 37.4], [33.4, 38.4], [18, 44], [29.8, 44.6], [22, 36], [26.2, 34]];
function bareWillow({ light, shade, line: edge }) {
  const twig = ([x, y]) => {
    const [dx, side] = [x - 24, Math.sign(x - 24)];
    return `M${24 + dx * 0.1} 7Q${24 + dx * 1.2} ${5.6 + Math.abs(dx) * 0.12} ${x + side * 0.6} ${y - 8}L${x} ${y}L${x - side * 1.2} ${y - 8}Q${24 + dx * 0.94} ${11 + Math.abs(dx) * 0.12} ${24 + dx * 0.1} 14Z`;
  };
  const cap = 'M9.4 17Q10.4 6.4 24 6Q37.6 6.4 38.6 17Q36.6 20.4 34.6 15.6Q32.4 21.6 29.8 16.2Q27.4 23 24.6 16.8Q21.6 22 18.8 16Q16.4 20.6 14.4 15.6Q11.6 20 9.4 17Z';
  return [
    around(TWIGS.map(twig), edge),
    ...TWIGS.map((t, i) => `<path d="${twig(t)}" fill="${hex(i % 2 ? light : shade)}"/>`),
    around([cap], edge),
    `<path d="${cap}" fill="${hex(CAP.shade)}"/><path d="${cap}" transform="translate(0.6 0.3) scale(0.94 0.84)" fill="${hex(SNOW.light)}"/><path d="${cloud(18.6, 10.6, 5.4, 2.8, 6, 0.3)}" fill="${hex(CAP.glow)}"/>`,
  ];
}
function willow({ light, shade, glow, line: edge }) {
  const strand = ([x, y]) => {
    const dx = x - 24;
    return `M${24 - dx * 0.1} 7Q${24 + dx * 1.16} ${5.4 + Math.abs(dx) * 0.1} ${x + Math.sign(dx) * 1.2} ${y - 7}Q${x + 1} ${y} ${x - Math.sign(dx) * 0.8} ${y}Q${x - Math.sign(dx) * 6} ${y - 6} ${24 + dx * 0.32} 21Z`;
  };
  const dome = cloud(24, 18.6, 14.4, 12.4, 9, 0.35);
  const all = [...STRANDS.map(strand), dome];
  return [
    around(all, edge),
    `<path d="${dome}" fill="${hex(shade)}"/>`,
    ...STRANDS.map((s, i) => `<path d="${strand(s)}" fill="${hex(i % 2 ? light : shade)}"/>`),
    `<path d="${cloud(22.6, 15.6, 12.2, 8.6, 9, 0.35)}" fill="${hex(SNOW ? SNOW.light : light)}"/>`,
    ...STRANDS.map(([x, y], i) => { const dx = x - 24; return `<path d="M${24 + dx * 0.5} ${13 + i % 3}Q${24 + dx * 0.98} 17 ${x - Math.sign(dx) * 0.6} ${y - 6}" fill="none" stroke="${hex(i % 2 ? shade : glow)}" stroke-width="1" stroke-opacity="0.75" stroke-linecap="round"/>`; }),
    `<path d="${cloud(19, 12.6, 5.6, 3.6, 6, 0.3)}" fill="${hex(SNOW ? CAP.glow : glow)}"/>`,
  ];
}

const TUB = 0xf1dcc0;
/** On (x, y), `r` px to each side and `h` high. */
const boulder = (x, y, r, h) => {
  const outline = `M${x - r} ${y - h * 0.18}Q${x - r * 0.95} ${y - h * 0.8} ${x - r * 0.25} ${y - h}Q${x + r * 0.6} ${y - h} ${x + r * 0.92} ${y - h * 0.45}Q${x + r * 1.15} ${y + h * 0.05} ${x + r * 0.5} ${y + h * 0.14}L${x - r * 0.6} ${y + h * 0.14}Q${x - r} ${y + h * 0.1} ${x - r} ${y - h * 0.18}Z`;
  return [
    `<path d="${outline}" fill="${hex(ROCK.dark)}"/>`,
    `<path d="M${x - r} ${y - h * 0.18}Q${x - r * 0.95} ${y - h * 0.8} ${x - r * 0.25} ${y - h}Q${x + r * 0.6} ${y - h} ${x + r * 0.7} ${y - h * 0.62}Q${x + r * 0.1} ${y - h * 0.3} ${x - r * 0.05} ${y + h * 0.14}L${x - r * 0.6} ${y + h * 0.14}Q${x - r} ${y + h * 0.1} ${x - r} ${y - h * 0.18}Z" fill="${hex(ROCK.light)}"/>`,
    `<path d="${outline}" fill="none" ${line(ROCK.dark)}/>`,
  ].join('');
};

/** Dry grass at the foot of a stone. */
const stalks = (...feet) => feet.map(([x, y]) => `<path d="M${x} ${y}l-1.8 -3.6M${x} ${y}l0.1 -4.8M${x} ${y}l2 -3.4" fill="none" stroke="${hex(HEATH.stalk)}" stroke-width="1.2" stroke-linecap="round"/>`);

/** On the grass round a tree a leaf here and there in autumn, and in spring a few petals of one that flowers. */
const fallen = ({ light, shade }, flowers = false) => (season === 'autumn' ? [[14, 53.6], [18.5, 55.4], [31, 55.6], [35, 53], [39, 54.6], [22, 57], [27.5, 57.4], [11, 51.6]] : flowers && season === 'spring' ? [[16.6, 53], [19.4, 56], [30, 54.4], [36.4, 53.6], [32.8, 57]] : []).map(([x, y], i) =>
  `<ellipse cx="${x}" cy="${y}" rx="1.3" ry="0.8" fill="${hex(i % 3 ? light : shade)}"/>`);
const drift = (cx, cy, rx, ry) => (SNOW ? `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${hex(SNOW.light)}" stroke="${hex(SNOW.line)}" stroke-width="0.7" stroke-opacity="0.6"/>` : '');

/** [x, y, colour] on `tree-2`, which they lie over. */
const FIR_LAMPS = [[21.6, 23.6, 1], [26.4, 25.2, 2], [18.6, 30.6, 3], [23.4, 32.4, 0], [28.6, 31.4, 1], [17, 39.4, 2], [21.4, 41, 1], [26, 40.2, 3], [30.6, 38.8, 0], [14.4, 44, 0], [19, 46.4, 3], [24.2, 46.8, 2], [29.4, 46, 1], [33.4, 43.6, 3]];
const firLights = () => [
  ...FIR_LAMPS.map(([x, y, i]) => {
    const [halo, lamp] = FIR_LIGHTS[i];
    return `<circle cx="${x}" cy="${y}" r="2.5" fill="${hex(halo)}" fill-opacity="0.35"/><circle cx="${x}" cy="${y}" r="1.45" fill="${hex(lamp)}"/><circle cx="${x - 0.4}" cy="${y - 0.45}" r="0.5" fill="${hex(FIR_LAMP_GLINT)}"/>`;
  }),
  `<path d="M24 9.2L25.5 13.2L29.6 13.3L26.4 15.9L27.6 20L24 17.6L20.4 20L21.6 15.9L18.4 13.3L22.5 13.2Z" fill="${hex(FIR_STAR.light)}" stroke="${hex(FIR_STAR.line)}" stroke-width="0.9" stroke-linejoin="round"/>`,
];

const SPRITES = {
  // Low and wide, on a trunk that forks near the ground: an oak has a dome over it, and a birch a long white stem.
  'tree-0': sprite([
    groundShadow(29, 52.5, 13.5, 4.6), fallen(CROWN, true), branch('M24 45L24.6 32', TRUNK, 1.4), trunk(24, 42, 52, 2.2), branch('M23.8 45L16 33M24.2 45L32.6 35', TRUNK, 2.2),
    flowering(CROWN, [[22.6, 24, 10.4, 7.8], [33.8, 28, 7.8, 6.6], [14.6, 31, 8.4, 6.8]], ['M24.6 34L24.8 26M24.7 30.6L21.6 26M24.8 29L28 24.6'], [[21.6, 29.4, 3, 2.4], [28.4, 28.6, 2.4, 2.4]]),
  ]),
  // Tall and narrow, with one part on each side of its foot.
  'tree-1': sprite([
    groundShadow(28, 52.5, 11, 4), fallen(TALL_CROWN, true), trunk(24, 36, 52, 1.9),
    flowering(TALL_CROWN, [[24.6, 20.8, 9, 11.8], [30.8, 29.4, 7.6, 7.2], [19, 32.2, 8.6, 7.4]], ['M25.4 30L25.8 23.4L28.4 19.4M25.6 25.8L22.6 23'], [[22.6, 26.4, 2.6, 2.4], [28.8, 23.6, 2.4, 2]]),
  ]),
  // The same height, but another outline and a darker green, so that woods are not one pattern.
  'tree-2': sprite([groundShadow(28.5, 52.5, 11, 4), trunk(24, 44, 52, 1.8), conifer(24, 46, PINE)]),
  'tree-oak': sprite([
    groundShadow(28.5, 52.5, 15, 5), fallen(OAK), trunk(24, 36, 52, 3), branch('M24 42L17 33M24 41L31 33', TRUNK, 2.6),
    crownOf([[24, 19.5, 12.5, 11, OAK], [13.8, 26.5, 9.4, 8.6, OAK], [34.2, 27, 9.4, 8.6, OAK], [24, 29, 10.5, 8.6, OAK]]),
  ]),
  'tree-birch': sprite([
    groundShadow(28, 52.5, 9.5, 3.6), fallen(BIRCH), trunk(24, 14, 52, 1.7, BIRCH_BARK),
    ...[[23, 36.6, 2], [24.4, 41, 1.8], [22.6, 46.4, 2]].map(([x, y, w]) => `<path d="M${x} ${y}l${w} 0.3" stroke="${hex(ink(BIRCH_BARK))}" stroke-width="1.1"/>`),
    crownOf([[24.6, 13.6, 7.6, 8, BIRCH], [17.8, 25, 7.4, 6.8, BIRCH], [30.4, 26.6, 7.2, 6.6, BIRCH]]),
  ]),
  'tree-poplar': sprite([
    groundShadow(27, 52.3, 7.5, 3), fallen(POPLAR), trunk(24, 44, 52, 1.7), poplar(POPLAR),
  ]),
  'tree-pine': sprite([
    groundShadow(28, 52.4, 11, 3.8), branch('M24.6 51Q22.4 38 25 16M23.8 36Q20 33 15.4 28.6M24 32Q28 29.6 33 26.4', PINE_BARK, 2.6),
    cushion(14.8, 27.4, 8.6, 4.6, PINE), cushion(33.8, 25.4, 7.8, 4.4, PINE), cushion(24.6, 14.6, 14, 7.6, PINE),
  ]),
  'tree-willow': sprite([groundShadow(27, 52.4, 15.5, 5), fallen(WILLOW), trunk(24, SNOW ? 13 : 30, 52, 2.6), (SNOW ? bareWillow : willow)(WILLOW)]),
  // Oaks. Fills a cell in the middle of a wood, for the price of one tree.
  'wood-clump': sprite([
    groundShadow(26.4, 52, 18, 6), fallen(OAK), trunk(16.4, 38, 51.6, 1.9), trunk(32, 38, 52.6, 1.9),
    crownOf([[24.6, 20.5, 11, 10.6, { ...OAK, light: inShade(OAK.light, 0.88) }], [14.6, 30, 10.4, 9.6, OAK], [33.6, 31, 10.2, 9.8, OAK]]),
  ]),
  bush: sprite([groundShadow(27, 51.5, 9, 3.2), crown(28.5, 47.8, 5.6, 4.8, LEAF_2, 1), crown(21, 47, 7.2, 6.2, LEAF)]),
  // On pavements. With its own drawing, because a big one made this small loses its outline.
  'tree-street': sprite([
    groundShadow(26.5, 52.2, 6.5, 2.4),
    `<ellipse cx="24" cy="52" rx="4" ry="2" fill="${hex(SOIL)}"/>`,
    trunk(24, 42, 52, 1.2), crownOf([[24.4, 35.6, 5.6, 5.2, CROWN], [28.4, 40.6, 4.9, 4.4, CROWN], [19.8, 41.2, 5.2, 4.4, CROWN]]),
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
    drift(18.2, 48, 3.4, 1.6), drift(27, 46.6, 4.8, 2.2),
  ]),
  // Stone that breaks through the heath, worn round, with dry grass at its foot: a broad one and a tall one.
  outcrop: sprite([
    groundShadow(26.6, 52.6, 15, 4.4),
    boulder(18.4, 51, 8.6, 11.5), boulder(32, 52.6, 8.2, 8.4), boulder(23.6, 55, 5, 4.6),
    drift(17.4, 41.6, 5.6, 2.2), drift(31.4, 45.4, 5.4, 1.9),
    ...stalks([11.4, 53.6], [36.8, 55.4], [29.6, 57]),
  ]),
  crag: sprite([
    groundShadow(26.4, 52.8, 14, 4.2),
    boulder(29, 51.4, 8.4, 16), boulder(18.6, 52.8, 7.2, 6.4), boulder(35.4, 54.8, 4, 3.6),
    drift(28, 37.6, 5.2, 2.1), drift(18.2, 47.4, 4.6, 1.6),
    ...stalks([12.6, 55], [25.8, 55.8]),
  ]),
  // Lies on the ground, as high as a bush.
  'dwarf-pine': sprite([
    groundShadow(26.6, 52, 13, 4), branch('M20 51.4Q22 48 19 44M25 51.8Q27 48 31 45.6', PINE_BARK, 1.8),
    cushion(24.6, 42.6, 9.4, 5.6, PINE), cushion(16.2, 47, 7.8, 4.6, PINE), cushion(31.6, 48, 8.6, 4.8, PINE),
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
    // In the middle: along the other axis the bench is this picture mirrored, and its shadow may not lie on the other side then.
    groundShadow(24, 51.6, 8, 2.6),
    `<g ${line(WOOD)}>`,
    `<path d="M18 45.5L18 49.5M30 51.5L30 54.5" stroke="${hex(WOOD_DARK)}" stroke-width="1.5"/>`,
    `<path d="M17 46L20 44.5L32 50.5L29 52Z" fill="${hex(WOOD)}"/>`,
    `<path d="M20 40.5L32 46.5L32 50L20 44Z" fill="${hex(WOOD)}"/>`,
    SNOW ? `<path d="M17 45.6L20 44.1L32 50.1L29 51.6Z" fill="${hex(SNOW.light)}"/><path d="M20 40.6L32 46.6" stroke="${hex(SNOW.light)}" stroke-width="1.6"/>` : '',
    '</g>',
  ], true),
  ...(FIR_LIGHTS && { 'fir-lights': sprite(firLights()) }),
};

for (const [name, svg] of Object.entries({ ...GROUNDS, ...SPRITES })) {
  const file = fileOf(name);
  if (file === null) continue;
  const image = sharp(Buffer.from(svg));
  const { channels } = await image.clone().stats();
  const mean = channels.slice(0, 3).map(({ mean: c }) => Math.round(c).toString(16).padStart(2, '0')).join('');
  const { size } = await image.png({ palette: true, quality: 100, effort: 10 }).toFile(file);
  console.log(season, name.padEnd(18), `0x${mean}`, `${(size / 1024).toFixed(1)} KB`);
}
