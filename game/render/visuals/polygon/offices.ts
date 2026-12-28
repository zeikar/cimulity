/** Recipes for shops and offices: much glass in the colour of the quarter, flat or sloping roofs, a striped awning at the street. Pure. */

import { both, hash01, inset, mix, wallPx, type Axis, type BuildingKit, type Side, type Wall, type Walls } from './buildingKit';
import {
  BINS, DECK, GLASSES, GLASS_FRAMES, ROOF_UNIT, SHOP_ROOFS, SHOP_WALLS, SHOP_WINDOWS, SHUTTER, SIGNS,
} from '../style/buildingColors';
import { LAWN, METAL_DARK, POOL, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LIGHT, glassInShade, inShade } from '../style/tone';
import { SHOP_YARD } from '../style/yardColors';
import { massingBoxFaces, type FracRect, type Point } from './massingGeometry';
import { ROUND_WALLS, longAxis, lot, onAxis, onCircle, parapet, rectOnAxis, split } from './recipeParts';
import { furnishCourt, siteOf, table, type Site } from './shopCourts';
import { silhouetteTopPx, type ZoneLook } from './zoneLooks';

const [UNIT_WALL, UNIT_ROOF] = ROOF_UNIT;
export const MAST = inShade(WHITE, 0.8);
/** Height of the shop floor under an office. */
export const SHOP_FLOOR = 13;

type Facade = 'ribbons' | 'grid' | 'piers' | 'curtain';
/** Which facades a quarter has: brick and sandstone houses have windows in a wall, the other two more glass. */
const QUARTER_FACADES: readonly (readonly Facade[])[] = [
  ['grid', 'piers', 'grid', 'ribbons'],
  ['ribbons', 'curtain', 'ribbons', 'grid'],
  ['grid', 'ribbons', 'piers', 'grid'],
  ['curtain', 'piers', 'ribbons', 'curtain'],
];

export type Style = {
  top: number;
  wall: number;
  second: number;
  /** Colour of the posts of a glass front, if it is not that of the glass itself. */
  frame?: number;
  /** Frame of the all-glass tower. */
  steel: number;
  /** Height of a storey in px. */
  storey: number;
  sign: number;
  roof: number;
  glass: number;
  darkGlass: number;
  /** Glass that mirrors the sky, and the sky itself in it. */
  lit: number;
  sky: number;
  facade: Facade;
  form: number;
  flip: boolean;
  variant: number;
  quarter: number;
  deck: Deck;
};

const [BRONZE, , TEAL] = GLASSES;
/** The palest warm walls: bronze is as light as brick, and would be lost in it. */
export const [, BRONZE_WALL, , BRONZE_SECOND] = SHOP_WALLS[2];
export const glassOf = ([glass, darkGlass, lit, sky]: readonly [number, number, number, number]) => ({ glass, darkGlass, lit, sky });

export function styleOf(look: ZoneLook): Style {
  const { level, density, variant, quarter, form } = look;
  const facade = QUARTER_FACADES[quarter][(variant >> 2) % 4];
  // One in four has the glass and the deck of the next quarter, so that no district is of one piece.
  const taste = variant % 4 === 3 ? (quarter + 1) % 4 : quarter;
  // Bronze only in the large sheets of a skyscraper: on anything lower it looks like boards.
  const family = GLASSES[taste] === BRONZE && density < 2 ? TEAL : GLASSES[taste];
  const isBronze = family === BRONZE;
  const top = silhouetteTopPx(look);
  return {
    top,
    // Up to level 5 there is one floor more above the shop at every level.
    storey: density > 0 || level === 1 ? 12.5 : (top - SHOP_FLOOR) / (level - 1),
    wall: isBronze ? BRONZE_WALL : SHOP_WALLS[quarter][variant % 4],
    second: isBronze ? BRONZE_SECOND : SHOP_WALLS[quarter][(variant + 1) % 4],
    steel: isBronze ? WHITE : GLASS_FRAMES[quarter],
    sign: SIGNS[(variant >> 2) % 4],
    roof: SHOP_ROOFS[(variant >> 1) % 4],
    ...glassOf(family),
    facade,
    form,
    flip: ((variant >> 1) + form) % 2 === 0,
    variant,
    quarter,
    deck: DECKS[taste],
  };
}

export function shops(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, form, variant } = look;
  const style = styleOf(look);
  if (level === 1) {
    KIOSKS[form](k, lot(w, h, 0.12), style);
    return;
  }
  const site = siteOf(look);
  office(k, site, level, density, style);
  if (site.court) furnishCourt(k, site.court, variant);
}

// ---- level 1: one floor ----

type Kiosk = (k: BuildingKit, base: FracRect, style: Style) => void;

const KIOSKS: readonly Kiosk[] = [
  (k, r, s) => {
    shopFront(k, k.box(r, 0, s.top, s.wall, s.roof), s.top, s);
    parapet(k, r, s.top, WHITE, s.roof);
    roofSign(k, r, s.top, 8, s);
  },
  // Cafe: half a hall, half a terrace with parasols.
  (k, r, s) => {
    const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip);
    const [hall, terrace] = split(r, axis, 0.56);
    shopFront(k, k.box(hall, 0, s.top, s.wall, s.roof), s.top, s);
    parapet(k, hall, s.top, WHITE, s.roof, 3);
    k.flat(terrace, 0, SHOP_YARD.light);
    for (const t of [0.28, 0.74]) {
      const [x, y] = axis === 'x' ? [(terrace.x0 + terrace.x1) / 2, r.y0 + (r.y1 - r.y0) * t] : [r.x0 + (r.x1 - r.x0) * t, (terrace.y0 + terrace.y1) / 2];
      table(k, x, y, s.sign);
    }
  },
  // Round pavilion, with a porch at the street.
  (k, r, s) => {
    k.flat(r, 0, SHOP_YARD.light);
    const radius = Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.44;
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const porch = (rect: FracRect, side: 'sw' | 'se'): void => k.pane(k.prop(rect, 0, s.top - 5, s.sign, WHITE)[side], 0.2, 0.8, 0, s.top - 8, SHOP_WINDOWS.lit);
    k.drum(x, y, radius, 0, s.top - 3, 1, 7, { wall: s.wall, roof: s.roof, glass: s.glass, dark: s.darkGlass, lit: SHOP_WINDOWS.lit, fill: 0.7 });
    // Where the goods come in, unless the porch stands there.
    const at = onCircle(x, y, radius);
    const half = 0.09 / (Math.PI * radius);
    for (const [, turn, light] of ROUND_WALLS) k.poly([at(turn + half, s.top - 5), at(turn - half, s.top - 5), at(turn - half, 0), at(turn + half, 0)], inShade(SHUTTER.door, light));
    k.round(x, y, [[s.top - 3, radius * 1.16, s.sign], [s.top, radius * 1.16, 0]], WHITE, 10);
    k.round(x, y, [[s.top, 0.09, MAST], [s.top + 5, 0.09, 0]], s.sign, 6);
    k.atStreet('SW', () => porch({ x0: x - 0.13, y0: y + radius * 0.8, x1: x + 0.13, y1: r.y1 }, 'sw'));
    k.atStreet('SE', () => porch({ x0: x + radius * 0.8, y0: y - 0.13, x1: r.x1, y1: y + 0.13 }, 'se'));
  },
  // Diner with a rising roof and a sign on a pole.
  (k, r, s) => {
    const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip);
    shopFront(k, k.wedge(r, 0, s.top - 4, s.top + 4, axis, s.wall, s.sign), s.top - 4, s);
    k.line([k.point(r.x1 - 0.06, r.y0 + 0.06, 0), k.point(r.x1 - 0.06, r.y0 + 0.06, s.top + 13)], METAL_DARK, 2);
    k.round(r.x1 - 0.06, r.y0 + 0.06, [[s.top + 8, 0.1, s.sign], [s.top + 15, 0.1, 0]], WHITE, 6);
  },
  // Two shops of different height.
  (k, r, s) => {
    const [a, b] = split(r, longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip), 0.5);
    shopFront(k, k.box(a, 0, s.top + 3, s.wall, s.roof), s.top - 1, s);
    parapet(k, a, s.top + 3, WHITE, s.roof);
    const next = { ...s, wall: s.second, sign: SIGNS[(s.variant + 1) % 4] };
    shopFront(k, k.box(b, 0, s.top - 3, s.second, s.roof), s.top - 3, next);
    parapet(k, b, s.top - 3, WHITE, s.roof);
  },
];

// ---- levels 2 to 5 and Medium ----

function office(k: BuildingKit, { body: base, wing }: Site, level: number, density: number, style: Style): void {
  if (density === 0) {
    massing(k, base, 0, level, style, wing);
    return;
  }
  // Medium: any of the forms on a base.
  const baseH = 27;
  const walls = k.box(base, 0, baseH, style.wall, style.roof);
  shopFront(k, walls, SHOP_FLOOR, style, true, wing && besideWing(base, wing));
  floors(k, walls, SHOP_FLOOR, baseH, 1, style);
  parapet(k, base, baseH, WHITE, style.roof, 2.5);
  const [long, short] = [Math.max(base.x1 - base.x0, base.y1 - base.y0), Math.min(base.x1 - base.x0, base.y1 - base.y0)];
  const room = short < 0.7 ? 0.03 : short < 1.2 ? 0.05 : 0.1;
  massing(k, { x0: base.x0 + room, y0: base.y0 + room, x1: base.x0 + Math.min(2.2, base.x1 - base.x0 - room * (long > 1.2 ? 4 : 1.4)), y1: base.y0 + Math.min(2.2, base.y1 - base.y0 - room * (long > 1.2 ? 4 : 1.4)) }, baseH, 6, style);
  if (wing) lowWing(k, wing, style);
}

/** A pavilion: one floor of shops under a roof garden, or another deck. */
export function lowWing(k: BuildingKit, r: FracRect, style: Style, deck: Deck = ROOF_GARDEN): void {
  const h = SHOP_FLOOR + 1;
  shopFront(k, k.box(r, 0, h, style.wall, style.roof), SHOP_FLOOR, style);
  parapet(k, r, h, WHITE, style.roof);
  roofDeck(k, inset(r, 0.08), h, { ...style, deck });
}

/** One of the five forms from `z0` to the top. On the ground its lowest floor is a shop. `level` 6 stands for Medium. */
function massing(k: BuildingKit, r: FracRect, z0: number, level: number, s: Style, wing?: FracRect): void {
  const { top, wall, second, roof, form, flip } = s;
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, flip);
  /** A box with its floors. */
  const block = (rect: FracRect, to: number, style: Style, row: number, from = z0): void => {
    const walls = k.box(rect, from, to - from, style.wall, roof);
    const shop = from === 0;
    if (shop) shopFront(k, walls, SHOP_FLOOR, style, true, wing && rect !== wing ? besideWing(rect, wing) : undefined);
    floors(k, walls, shop ? SHOP_FLOOR : 0, to - from, row, style);
    parapet(k, rect, to, WHITE, roof);
  };
  const sign = level === 5 || level === 2;

  if (form === 0) {
    block(r, top, s, 1);
    // At the far edge the roof unit stands in front of it.
    if (sign) roofSign(k, r, top, level === 5 ? 11 : 8, s, ['away']);
    roofUnit(k, r, top, s);
    if (sign) roofSign(k, r, top, level === 5 ? 11 : 8, s, ['SW', 'SE']);
    else if (level === 4 && !hasRoofDeck(s)) stairHut(k, r, top, s);
  } else if (form === 1) {
    // Steps down towards the street, on most with a deck on the step.
    const [back, front] = wing ? [r, wing] : split(r, axis, 0.56);
    const step = z0 > 0 ? Math.round(z0 + (top - z0) * 0.6) : Math.round(SHOP_FLOOR + 1 + (level > 2 ? s.storey : 0));
    block(back, top, { ...s, wall: second }, 20);
    // On one tile a second floor would make a crate of it.
    if (wing && Math.min(wing.x1 - wing.x0, wing.y1 - wing.y0) < 0.5) lowWing(k, wing, s, s.deck);
    else {
      block(front, step, s, 1);
      if (s.variant % 4 !== 1) roofDeck(k, inset(front, 0.08), step, s);
    }
    if (sign) roofSign(k, back, top, level === 5 ? 11 : 8, s);
    else roofUnit(k, back, top, { ...s, variant: s.variant % 2 });
  } else if (form === 2) {
    // A round house on a square ground floor.
    const from = z0 === 0 ? SHOP_FLOOR : z0;
    if (z0 === 0) {
      shopFront(k, k.box(r, 0, SHOP_FLOOR, wall, roof), SHOP_FLOOR, s);
      parapet(k, r, SHOP_FLOOR, WHITE, roof);
    }
    const [w, d] = [r.x1 - r.x0, r.y1 - r.y0];
    const radius = Math.min(w, d) * 0.47;
    if (Math.max(w, d) > 1.4 * Math.min(w, d)) block(rectOnAxis(axis, [axis === 'x' ? r.x0 + 0.05 : r.y0 + 0.05, axis === 'x' ? r.x1 - radius * 1.2 : r.y1 - radius * 1.2], axis === 'x' ? [r.y0 + 0.08, r.y1 - 0.08] : [r.x0 + 0.08, r.x1 - 0.08]), Math.round(from + (top - from) * 0.55), { ...s, wall: second }, 30, from);
    const [x, y] = [r.x1 - radius, r.y1 - radius];
    k.drum(x, y, radius, from, top - from, Math.max(1, Math.round((top - from) / s.storey)), 7, { wall, roof, ...roundGlass(s), fill: 0.62 });
    k.round(x, y, [[top, radius * 0.45, s.sign], [top + 5, radius * 0.45, 0]], UNIT_ROOF, 8);
    if (level === 5) k.round(x, y, [[top + 5, 0.03, MAST], [top + 17, 0.012, 0]], s.sign, 4);
  } else if (form === 3) {
    // A roof that slopes to the street: painted metal, or in the two quarters with the most glass all of glass.
    const slope = level === 2 ? 8 : level >= 6 ? 18 : 13;
    const low = top - slope - z0;
    const metal = s.quarter % 2 === 0 ? mix(s.sign, SHOP_ROOFS[0], 0.15) : null;
    const walls = k.wedge(r, z0, low, top - z0, axis, wall, metal ?? s.glass);
    if (z0 === 0) shopFront(k, walls, SHOP_FLOOR, s);
    floors(k, walls, z0 === 0 ? SHOP_FLOOR : 0, low, 1, s);
    if (metal === null) glassRoof(k, r, z0 + low, top, axis, s);
    else metalRoof(k, r, z0 + low, top, axis, s, metal);
    const part = (from: number, to: number, a: Axis): number => from + (to - from) * (axis === a ? 0.5 : 1);
    if (sign) {
      roofSign(k, { ...r, y1: r.y0 + 0.2, x1: part(r.x0, r.x1, 'x') }, top - 2, 9, s, ['away', 'SW']);
      roofSign(k, { ...r, x1: r.x0 + 0.2, y1: part(r.y0, r.y1, 'y') }, top - 2, 9, s, ['SE']);
    }
  } else {
    // A slab with a pavilion before it, or on a base two slabs of different height and facade.
    const [back, front] = wing ? [r, wing] : split(r, axis, 0.5);
    const low = Math.round(top - (top - z0) * 0.22);
    block(back, top, s, 1);
    if (!wing) block(front, low, { ...s, wall: second, facade: s.facade === 'curtain' ? 'grid' : 'curtain' }, 40);
    if (sign) roofSign(k, back, top, level === 5 ? 11 : 8, s);
    else roofUnit(k, back, top, s);
    if (wing) lowWing(k, wing, { ...s, wall: second });
    else if (sign || !hasRoofDeck(s)) roofDeck(k, inset(front, 0.09), low, s);
  }
}

/** Points on a roof that slopes along `axis`, in parts of its length and width, and both in tiles. */
function slopeOf(k: BuildingKit, r: FracRect, low: number, high: number, axis: Axis) {
  const [a0, a1, b0, b1] = axis === 'x' ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1];
  const P = (a: number, b: number) => k.point(...onAxis(axis, a0 + (a1 - a0) * a, b0 + (b1 - b0) * b), high + (low - high) * a);
  return { P, length: a1 - a0, width: b1 - b0 };
}

/** Seams down a sloping metal roof, and a row of skylights near its ridge. */
function metalRoof(k: BuildingKit, r: FracRect, low: number, high: number, axis: Axis, { glass, sky }: Style, color: number): void {
  const light = axis === 'x' ? LIGHT.slopeSE : LIGHT.slopeSW;
  const { P, width } = slopeOf(k, r, low, high, axis);
  const strips = Math.max(4, Math.round(width / 0.19));
  const seam = inShade(color, 0.8 * light);
  for (let i = 1; i < strips; i++) k.line([P(0.03, i / strips), P(0.97, i / strips)], seam);
  // Once more, or the seams would lie on the snow as bright stripes.
  k.snow([P(0, 0), P(1, 0), P(1, 1), P(0, 1)], light);
  for (const i of [0, 1, 2]) {
    const [from, to] = [0.16 + i * 0.25, 0.34 + i * 0.25];
    const quad = (a0: number, a1: number, rim: number) => [P(a0, from - rim), P(a0, to + rim), P(a1, to + rim), P(a1, from - rim)];
    k.poly(quad(0.16, 0.42, 0.025), WHITE);
    k.glassPoly(quad(0.2, 0.38, 0), mix(glass, sky, 0.3));
  }
}

/** Frames on a sloping glass roof. */
export function glassRoof(k: BuildingKit, r: FracRect, low: number, high: number, axis: Axis, { glass, darkGlass, sky }: Style): void {
  const { P, length, width } = slopeOf(k, r, low, high, axis);
  const rows = Math.max(2, Math.round(length / 0.3));
  const columns = Math.max(2, Math.round(width / 0.26));
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
    const quad = [P((i + 0.12) / rows, (j + 0.1) / columns), P((i + 0.12) / rows, (j + 0.9) / columns), P((i + 0.88) / rows, (j + 0.9) / columns), P((i + 0.88) / rows, (j + 0.1) / columns)];
    // It mirrors the sky, so it is brighter towards the top and calmer than the windows.
    k.glassPoly(quad, mix(i === rows - 1 ? darkGlass : glass, sky, 0.5 - (0.4 * i) / rows), 1, hash01(k.seed, 12, i, j));
  }
}

// ---- parts ----

/** From where to where a wall is seen, in parts of its length. Behind a wing it has no front, or a turn would draw the whole wing again over it. */
type SeenPart = Partial<Record<Side, readonly [number, number]>>;

/** How far an awning stands out: any nearer to a wing it would hang into it. */
const AWNING = 0.1;

function besideWing(r: FracRect, wing: FracRect): SeenPart {
  return wing.x0 >= r.x1 ? { SE: [0, (r.y1 - wing.y1 - AWNING) / (r.y1 - r.y0)] } : { SW: [(wing.x1 + AWNING - r.x0) / (r.x1 - r.x0), 1] };
}

/**
 * Shop windows and a striped awning at the street. They cover what every other wall shows, where the goods come in. The band in
 * the colour of the sign is on all of them: so one knows a shop from its other sides too.
 */
export function shopFront(k: BuildingKit, walls: Walls | readonly Wall[], height: number, s: Style, hasAwning = true, seen: SeenPart = {}): void {
  for (const w of 'sw' in walls ? both(walls) : walls) {
    const span = seen[w.side] ?? [0, 1];
    deliveries(k, w, height - 5, ...span);
    k.patch(w, 0.02, 0.98, height - 4, height - 1, s.sign);
    k.atStreet(w.side, () => shopWindows(k, w, height, s, hasAwning, span));
  }
}

export function shopWindows(k: BuildingKit, w: Wall, height: number, { sign, wall }: Style, hasAwning = true, [u0, u1]: readonly [number, number] = [0, 1]): void {
  k.patch(w, u0 + 0.01, u1 - 0.01, 0.8, height - 4, wall);
  k.windows(w, 1, height - 5, 0, { ...SHOP_WINDOWS, pitch: 14, fill: 0.86, share: 0.7, u0: u0 + 0.04, u1: u1 - 0.04 });
  if (hasAwning) k.awning(w, u0 + 0.02, u1 - 0.02, height - 1, sign, WHITE);
}

/** A shutter and two bins on a plain wall, again on a long one. All below `top`, or the shop windows would not cover them. */
function deliveries(k: BuildingKit, w: Wall, top: number, u0: number, u1: number): void {
  const tiles = w.tiles * (u1 - u0);
  const count = Math.max(1, Math.floor(tiles / 1.2));
  // Narrower where two shops share the lot.
  const scale = Math.min(1, tiles / 0.76);
  const px = (width: number) => wallPx(w, width * scale);
  for (let i = 0; i < count; i++) {
    const middle = u0 + ((u1 - u0) * (i + 0.5)) / count;
    const [from, to] = [middle - px(11), middle + px(1)];
    k.patch(w, from, to, 0.8, top, SHUTTER.door);
    for (let z = 3; z + 1 < top; z += 2.4) k.patch(w, from, to, z, z + 0.8, SHUTTER.slat);
    BINS.forEach((color, bin) => {
      const at = middle + px(2.7 + bin * 4.5);
      k.patch(w, at, at + px(3.8), 0.8, 4.8, color);
      k.patch(w, at - px(0.3), at + px(4.1), 4.8, 6.2, inShade(color, 0.7));
    });
  }
}

/** The floors of both walls, or of any others, between `z0` and `z1`, in the facade of the style. Up to level 5 there are as many as the level says. */
export function floors(k: BuildingKit, walls: Walls | readonly Wall[], z0: number, z1: number, firstRow: number, s: Style): void {
  // No room above the shop.
  if (z1 - z0 < 6) return;
  const count = Math.max(1, Math.round((z1 - z0) / s.storey));
  for (const w of 'sw' in walls ? both(walls) : walls) FACADES[s.facade](k, w, z0, (z1 - z0) / count, count, firstRow, s);
}

/** Reflections of the sky are slanted bands over a whole face, never single panes at random: those look like a chequerboard. In px along the wall and up. */
const SHEEN = { every: 118, first: 42, wide: 26, narrow: 9, gap: 6, slant: 0.95 };
/** How far the bands of the left wall lie from those of the right one. */
const SHEEN_LEFT = 58;

/** Part of the sky's light in a pane whose middle is `x` px along the wall and `z` px up. */
function sheenAt(x: number, z: number, side: Wall['side']): number {
  const { every, first, wide, narrow, gap, slant } = SHEEN;
  const at = (((z - x * slant - first + (side === 'SW' ? SHEEN_LEFT : 0)) % every) + every) % every;
  return at < wide ? 0.5 : at > wide + gap && at < wide + gap + narrow ? 0.34 : 0;
}

/** A round body has panes that differ little, so that it reads as one curve. */
export const roundGlass = ({ glass, darkGlass, lit }: Style) => {
  const pane = mix(glass, darkGlass, 0.6);
  return { glass: pane, dark: mix(pane, darkGlass, 0.35), lit: mix(pane, lit, 0.32) };
};

const rollOf = (k: BuildingKit, w: Wall, i: number, row: number): number => hash01(k.seed, w.side === 'SW' ? 1 : 2, i, row);

/** One storey of separate panes. */
function panes(k: BuildingKit, w: Wall, z0: number, z1: number, row: number, glass: number, lit: number, pitch: number, fill: number): void {
  const n = Math.max(1, Math.round((w.tiles * 32 * 0.92) / pitch));
  const du = 0.92 / n;
  for (let i = 0; i < n; i++) {
    const u = 0.04 + du * (i + (1 - fill) / 2);
    const sheen = sheenAt((u + (du * fill) / 2) * w.tiles * 32, (z0 + z1) / 2, w.side);
    const color = glassInShade(mix(glass, lit, sheen), w.shade);
    const roll = rollOf(k, w, i, row);
    k.glassPoly([w.at(u, z1), w.at(u + du * fill, z1), w.at(u + du * fill, z0), w.at(u, z0)], color, w.shade, roll, k.hasLamp(roll));
  }
}

/** Lines `width` px high between floors, and posts `pier` px wide every `pitch` px. */
type Sheet = { glass: number; lit: number; line: number; post: number; pitch: number; pier: number; width: number };

/** One sheet of glass over all floors, with the sky in it, and the frames on top. Few large shapes, so the tallest towers cost least. */
function glassSheet(k: BuildingKit, w: Wall, z0: number, storey: number, count: number, row: number, { glass, lit, line, post, pitch, pier, width }: Sheet): void {
  const [z1, px] = [z0 + storey * count, w.tiles * 32];
  const [u0, u1] = [0.03, 0.97];
  k.pane(w, u0, u1, z0 + 0.8, z1 - 0.8, glass, false);
  const { every, first, wide, narrow, gap, slant } = SHEEN;
  const rise = (u1 - u0) * px * slant;
  const sky = (part: number) => glassInShade(mix(glass, lit, part), w.shade);
  /** Cut off at the top and the bottom of the sheet. */
  const band = (from: number, height: number, color: number): void => {
    let points: [number, number][] = [[u0, from], [u1, from + rise], [u1, from + rise + height], [u0, from + height]];
    for (const [limit, sign] of [[z0 + 0.8, 1], [z1 - 0.8, -1]] as const) {
      points = points.flatMap((p, i) => {
        const q = points[(i + 1) % points.length];
        const [a, b] = [(p[1] - limit) * sign, (q[1] - limit) * sign];
        const cut: [number, number][] = a * b < 0 ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), limit]] : [];
        return a >= 0 ? [p, ...cut] : cut;
      });
    }
    if (points.length > 2) k.glassPoly(points.map(([u, z]): Point => w.at(u, z)), color, w.shade);
  };
  const isDerelict = k.condition === 'derelict';
  // Dust mirrors nothing.
  for (let from = z0 + first - rise - (w.side === 'SW' ? SHEEN_LEFT : 0) - every; from < z1 && !isDerelict; from += every) {
    band(from, wide, sky(0.5));
    band(from + wide + gap, narrow, sky(0.34));
  }
  const n = Math.max(1, Math.round(((u1 - u0) * px) / pitch));
  for (let floor = 0; floor < count; floor++) {
    const z = z0 + storey * floor;
    const cell = (i: number, from: number, to: number, cells = 1): Point[] => {
      const [a, b] = [u0 + ((u1 - u0) * i) / n, u0 + ((u1 - u0) * (i + cells)) / n];
      return [w.at(a, z + to), w.at(b, z + to), w.at(b, z + from), w.at(a, z + from)];
    };
    if (isDerelict) {
      for (let i = 0; i < n; i++) k.glassPoly(cell(i, 1, storey - 1), glass, w.shade, rollOf(k, w, i, row + floor));
    } else if (floor % 2) {
      // A pane here and there with its blind down.
      k.glassPoly(cell(Math.floor(hash01(k.seed, 5, w.side === 'SW' ? 1 : 2, row + floor) * n), storey * 0.45, storey - 1), sky(0.28), w.shade);
    }
    // People work side by side, so the lamps are on in runs of panes.
    const roll = (salt: number): number => hash01(k.seed, salt, w.side === 'SW' ? 1 : 2, row + floor);
    if (k.hasLamp(roll(21))) {
      const cells = Math.ceil(n * (0.35 + 0.65 * roll(22)));
      k.lampPoly(cell(Math.floor(roll(23) * (n - cells + 1)), storey * 0.24, storey - 1.6, cells), w.shade, roll(24));
    }
    if (floor > 0) k.poly([w.at(u0, z + width / 2), w.at(u1, z + width / 2), w.at(u1, z - width / 2), w.at(u0, z - width / 2)], glassInShade(line, w.shade));
  }
  const half = pier / 2 / px;
  for (let i = 1; i < n; i++) k.patch(w, u0 + ((u1 - u0) * i) / n - half, u0 + ((u1 - u0) * i) / n + half, z0 + 0.8, z1 - 0.8, post);
}

type DrawFacade = (k: BuildingKit, w: Wall, z0: number, storey: number, count: number, row: number, s: Style) => void;
/** Blocks up to this many floors may have stripes of their wall; on a tower those would vibrate. */
const LOW_FLOORS = 4;

const FACADES: Record<Facade, DrawFacade> = {
  // A band of glass per floor. On a tower almost all is glass, with a pale line between two floors.
  ribbons(k, w, z0, storey, count, row, { glass, darkGlass, lit }) {
    if (count > LOW_FLOORS) {
      const pane = mix(glass, darkGlass, 0.7);
      glassSheet(k, w, z0, storey, count, row, { glass: pane, lit, line: mix(pane, WHITE, 0.55), post: mix(pane, WHITE, 0.25), pitch: 26, pier: 1.2, width: 2 });
      cornerPosts(k, w, z0, z0 + storey * count);
      return;
    }
    for (let i = 0; i < count; i++) {
      k.pane(w, 0.04, 0.96, z0 + storey * i + 3, z0 + storey * (i + 1) - 2.5, darkGlass, false);
      panes(k, w, z0 + storey * i + 3, z0 + storey * (i + 1) - 2.5, row + i, darkGlass, lit, 14, 0.9);
    }
  },
  // Single windows in a wall, with a ledge below every other row.
  grid(k, w, z0, storey, count, row, { darkGlass, lit }) {
    for (let i = 0; i < count; i++) {
      panes(k, w, z0 + storey * i + 2.5, z0 + storey * (i + 1) - 3, row + i, darkGlass, lit, 9, 0.58);
      if (count <= LOW_FLOORS && (row + i) % 2) k.patch(w, 0, 1, z0 + storey * i, z0 + storey * i + 1.4, WHITE);
    }
  },
  // Glass from the bottom to the top between piers of the wall.
  piers(k, w, z0, storey, count, row, { wall, darkGlass, lit }) {
    glassSheet(k, w, z0, storey, count, row, { glass: darkGlass, lit, line: mix(darkGlass, WHITE, 0.3), post: wall, pitch: 12, pier: 3.2, width: 1.2 });
  },
  curtain(k, w, z0, storey, count, row, { glass, darkGlass, lit, frame }) {
    const pane = mix(glass, darkGlass, 0.6);
    glassSheet(k, w, z0, storey, count, row, { glass: pane, lit, line: mix(pane, WHITE, 0.42), post: mix(pane, frame ?? WHITE, frame ? 0.8 : 0.24), pitch: frame ? 16 : 10.5, pier: 1.3, width: 1.3 });
    if (count > LOW_FLOORS) cornerPosts(k, w, z0, z0 + storey * count);
  },
};

/** Both ends of a wall in warm white, so that a tower reads as glass in a frame. */
function cornerPosts(k: BuildingKit, w: Wall, z0: number, z1: number): void {
  const post = wallPx(w, 2.4);
  for (const u of [0, 1 - post]) k.patch(w, u, u + post, z0, z1, WHITE);
}

type Deck = { floor: number; furnish: (k: BuildingKit, r: FracRect, z: number, style: Style) => void };

const middle = (r: FracRect) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2] as const;

const DRUM_LID = mix(WOOD, WOOD_DARK, 0.4);

/** Where people go up for a break, by quarter. */
const DECKS: readonly Deck[] = [
  {
    // A wooden water drum on legs.
    floor: DECK.gravel,
    furnish(k, r, z) {
      const [x, y] = middle(r);
      const radius = Math.min(0.13, Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.4);
      // Any slimmer, and it would look like a bird house.
      if (radius < 0.1) return;
      const leg = radius * 0.6;
      for (const [dx, dy] of [[-leg, -leg], [leg, -leg], [-leg, leg], [leg, leg]]) k.line([k.point(x + dx, y + dy, z), k.point(x + dx, y + dy, z + 5)], WOOD_DARK, 1.4);
      k.round(x, y, [[z + 4, radius, WOOD], [z + 9, radius * 1.1, DRUM_LID], [z + 13, 0.01, 0]], DRUM_LID, 6);
    },
  },
  {
    floor: LAWN,
    furnish(k, r, z) {
      const [x, y] = [r.x1 - 0.12, r.y1 - 0.12];
      k.bush(x, y, z, 3.8);
      k.bush(...(r.x1 - r.x0 > r.y1 - r.y0 ? [r.x0 + 0.13, y] as const : [x, r.y0 + 0.13] as const), z, 3.8);
    },
  },
  {
    // Joints between the tiles, and a parasol.
    floor: DECK.tiles,
    furnish(k, r, z, { sign }) {
      for (const t of [0.25, 0.5, 0.75]) {
        const x = r.x0 + (r.x1 - r.x0) * t;
        k.line([k.point(x, r.y0, z), k.point(x, r.y1, z)], inShade(DECK.tiles, 0.86));
      }
      // Over the joints.
      k.snow(massingBoxFaces(r, z, 0).top, 1);
      const [x, y] = middle(r);
      k.line([k.point(x, y, z), k.point(x, y, z + 7)], WOOD_DARK, 1.5);
      k.round(x, y, [[z + 6, 0.13, sign], [z + 10.5, 0.012, 0]], sign, 6);
    },
  },
  {
    // A pool in a white rim, and loungers beside it.
    floor: DECK.planks,
    furnish(k, r, z) {
      const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, false);
      const [back, front] = split(r, axis, 0.62);
      const pool = inset(back, Math.min(back.x1 - back.x0, back.y1 - back.y0) * 0.16);
      k.flat(inset(pool, -0.035), z, WHITE);
      k.flat(pool, z, POOL);
      // Its water lies lower than the rim.
      k.line([k.point(pool.x0, pool.y1, z), k.point(pool.x0, pool.y0, z), k.point(pool.x1, pool.y0, z)], inShade(POOL, 0.6), 1.2);
      const [from, to] = axis === 'x' ? [r.y0, r.y1] : [r.x0, r.x1];
      const near = axis === 'x' ? front.x0 : front.y0;
      for (const t of [0.3, 0.62]) {
        const across = from + (to - from) * t;
        k.flat(rectOnAxis(axis, [near + 0.02, near + 0.14], [across, across + 0.055]), z, WHITE);
      }
    },
  },
];

const ROOF_GARDEN = DECKS[1];

function roofDeck(k: BuildingKit, r: FracRect, z: number, style: Style): void {
  const { floor, furnish } = style.deck;
  if (floor === LAWN) k.flat(r, z, LAWN);
  else k.topPoly(massingBoxFaces(r, z, 0).top, floor, 1);
  furnish(k, r, z, style);
}

const hasRoofDeck = ({ variant }: Style): boolean => variant % 4 >= 2;

/** Roof deck, water tank or air conditioner, by look. */
function roofUnit(k: BuildingKit, r: FracRect, z: number, style: Style): void {
  if (hasRoofDeck(style)) {
    roofDeck(k, inset(r, 0.12), z, style);
  } else if (style.variant % 4 === 1) {
    k.round(r.x0 + 0.3, r.y0 + 0.22, [[z, 0.11, MAST], [z + 9, 0.11, 0]], UNIT_ROOF);
  } else {
    k.prop({ x0: r.x0 + 0.1, y0: r.y0 + 0.1, x1: r.x0 + 0.34, y1: r.y0 + 0.36 }, z, 5, UNIT_WALL, UNIT_ROOF);
  }
}

/** Board on the roof edge above the street, one of these `sides`. If that is at the back, one sees the plain back of the board. A corner has one too. */
function roofSign(k: BuildingKit, r: FracRect, z: number, height: number, { sign }: Style, sides: readonly ('away' | 'SW' | 'SE')[] = ['away', 'SW', 'SE']): void {
  for (const side of sides) k.atStreet(side === 'SW' ? ['SW', 'SW+SE'] : [side], () => {
    const axis: Axis = side === 'SE' ? 'y' : 'x';
    const [from, to] = axis === 'x' ? [r.x0, r.x1] : [r.y0, r.y1];
    const margin = (to - from) * 0.16;
    const edge = axis === 'y' ? r.x1 - 0.1 : side === 'away' ? r.y0 + 0.1 : r.y1 - 0.1;
    const draw = (): void => {
      const board = k.prop(rectOnAxis(axis, [from + margin, to - margin], [edge - 0.07, edge]), z, height, sign, WHITE);
      if (side !== 'away') k.patch(axis === 'x' ? board.sw : board.se, 0.12, 0.88, height * 0.35, height * 0.65, WHITE);
    };
    if (side === 'away') draw();
    else k.shining(draw);
  });
}

/** Stands in the other back corner than the tank or the air conditioner of `roofUnit`: a deck would leave it no room. */
function stairHut(k: BuildingKit, r: FracRect, z: number, { wall }: Style): void {
  const hut = k.prop({ x0: r.x1 - 0.36, y0: r.y0 + 0.12, x1: r.x1 - 0.12, y1: r.y0 + 0.4 }, z, 9, wall, UNIT_ROOF);
  k.patch(hut.sw, 0.3, 0.75, 0, 7, METAL_DARK);
}
