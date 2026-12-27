/** Recipes for the shops that one can name from afar: a cinema, a hotel, a department store or its market hall, and a bank. Pure. */

import { both, hash01, inset, mix, wallPx, type BuildingKit, type Wall } from './buildingKit';
import { SHOP_WINDOWS, SIGNS, TRADE } from '../style/buildingColors';
import { LAMP_GLASS, METAL_DARK, POOL, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import type { FracRect, Point } from './massingGeometry';
import { MAST, SHOP_FLOOR, floors, shopFront, styleOf, type Style } from './offices';
import { longAxis, onAxis, onCircle, parapet, rectOnAxis, split } from './recipeParts';
import { furnishCourt, siteOf } from './shopCourts';
import type { Trade, ZoneLook } from './zoneLooks';

const [RED, TEAL, GOLD, BLUE] = SIGNS;
/** Stands for Medium after the levels 2 to 5. */
const MEDIUM = 6;

export function tradeShop(k: BuildingKit, look: ZoneLook, trade: Trade): void {
  const { body, court } = siteOf(look);
  RECIPES[trade](k, body, look.density === 1 ? MEDIUM : look.level, styleOf(look));
  if (court) furnishCourt(k, court, look.variant);
}

/** What tells the trade over the roofs of the neighbours is larger on a large lot. */
const sizeOn = (r: FracRect): number => Math.max(1, Math.min(1.7, Math.min(r.x1 - r.x0, r.y1 - r.y0) / 0.76));

type Recipe = (k: BuildingKit, r: FracRect, level: number, style: Style) => void;

/** Walls end at `style.top`, as those of any other shop: height tells the level. */
const RECIPES: Record<Trade, Recipe> = {
  // A hall without windows, a lit canopy over the street, and popcorn on the roof.
  cinema(k, r, level, style) {
    const s = { ...style, wall: TRADE.plum[style.variant % 2], sign: RED };
    const hall = level === MEDIUM ? 62 : level > 3 ? s.top - 7 : s.top;
    const walls = k.box(r, 0, hall, s.wall, s.roof);
    shopFront(k, walls, SHOP_FLOOR, s, false);
    for (const w of both(walls)) {
      const count = Math.max(1, Math.round(w.tiles / 0.9));
      for (let i = 0; i < count; i++) for (const rib of [-7, 0, 7]) {
        const u = (i + 0.5) / count + wallPx(w, rib);
        k.patch(w, u - wallPx(w, 1.5), u + wallPx(w, 1.5), 16, hall - 5, mix(s.wall, WHITE, 0.28));
      }
    }
    parapet(k, r, hall, WHITE, s.roof);
    const roof = hall < s.top ? inset(r, 0.1) : r;
    if (hall < s.top) {
      const upper = k.box(roof, hall, s.top - hall, s.wall, s.roof);
      if (level === MEDIUM) floors(k, upper, 0, s.top - hall, 10, { ...s, facade: 'piers' });
      parapet(k, roof, s.top, WHITE, s.roof);
    }
    popcorn(k, (roof.x0 + roof.x1) / 2, (roof.y0 + roof.y1) / 2, s.top, sizeOn(r));
    k.moveBadge(roof.x0 + 0.1, roof.y1 - 0.1);
    for (const w of both(walls)) k.atStreet(w.side, () => k.shining(() => marquee(k, r, w)));
    cornerSign(k, r, 16, level === MEDIUM ? hall + 26 : s.top + 2, [RED, GOLD], (w, h) => {
      for (let z = 5; z + 4 < h; z += 5) k.patch(w, 0.3, 0.7, z, z + 2.6, WHITE);
    });
  },
  // Rose or lilac walls, a blue awning over every window, and a pool on the roof.
  hotel(k, r, level, style) {
    const s = { ...style, wall: TRADE.hotel[style.variant % 2], sign: BLUE };
    const walls = k.box(r, 0, s.top, s.wall, s.roof);
    shopFront(k, walls, SHOP_FLOOR, s);
    const count = Math.max(1, Math.round((s.top - SHOP_FLOOR) / s.storey));
    const storey = (s.top - SHOP_FLOOR) / count;
    for (const w of both(walls)) for (let floor = 0; floor < count; floor++) {
      const [z, top] = [SHOP_FLOOR + storey * floor, SHOP_FLOOR + storey * (floor + 1)];
      k.patch(w, 0, 1, z, z + 1.2, WHITE);
      k.windows(w, z + 2, top - 4.5, 1 + floor, { lit: SHOP_WINDOWS.lit, dark: s.darkGlass, pitch: 8, fill: 0.55, share: 0.2, u0: 0.04, u1: 0.96 });
      // On a tower they would flicker, so only every other floor has them.
      if (level === MEDIUM && (count - floor) % 2 === 0) continue;
      const windows = Math.max(1, Math.round((w.tiles * 0.92 * 32) / 8));
      for (let i = 0; i < windows; i++) {
        const u = 0.04 + (0.92 * (i + 0.5)) / windows;
        const half = wallPx(w, 3);
        k.poly([w.at(u - half * 0.8, top - 3), w.at(u + half * 0.8, top - 3), w.at(u + half, top - 5.4, 0.03), w.at(u - half, top - 5.4, 0.03)], inShade(BLUE, w.shade));
      }
    }
    parapet(k, r, s.top, WHITE, TRADE.terrace);
    // From behind its star still stands over the roof.
    k.atStreet(['away'], () => k.shining(() => {
      k.prop({ x0: r.x0 + 0.02, y0: r.y0 + 0.02, x1: r.x0 + 0.17, y1: r.y0 + 0.17 }, s.top, 5, BLUE, WHITE);
      star(k, k.point(r.x0 + 0.095, r.y0 + 0.095, s.top + 9));
    }));
    poolDeck(k, inset(r, 0.1), s.top);
    // In the middle it would lie on the star of the sign.
    k.moveBadge(r.x0 + 0.1, r.y1 - 0.1);
    cornerSign(k, r, Math.max(14, s.top - 42), s.top + 10, [BLUE, WHITE], (w, h) => letters(k, w, 'HOTEL', h), true);
  },
  // Arched windows, a dome of glass on the street corner, and flags. Before level 4 it is a market hall.
  store(k, r, level, style) {
    if (level < 4) {
      marketHall(k, r, style);
      return;
    }
    const s = { ...style, wall: TRADE.stone[style.variant % 2], sign: TEAL };
    const arcade = level === MEDIUM ? 60 : s.top;
    const walls = k.box(r, 0, arcade, s.wall, s.roof);
    shopFront(k, walls, SHOP_FLOOR, s);
    const rows = Math.round((arcade - SHOP_FLOOR - 4) / 20);
    const storey = (arcade - SHOP_FLOOR - 4) / rows;
    for (const w of both(walls)) {
      const count = Math.round((w.tiles * 32) / 11);
      for (let row = 0; row < rows; row++) {
        const z = SHOP_FLOOR + storey * row;
        if (row > 0) k.patch(w, 0, 1, z - 0.6, z + 0.8, WHITE);
        for (let i = 0; i < count; i++) arch(k, w, (i + 0.5) / count, z + 2.5, z + storey - 2, s.glass, hash01(k.seed, 3, row, i, w.side === 'SW' ? 1 : 2));
      }
    }
    parapet(k, r, arcade, WHITE, s.roof, 4);
    const roof = level === MEDIUM ? inset(r, 0.08) : r;
    if (level === MEDIUM) {
      floors(k, k.box(roof, arcade, s.top - arcade, s.wall, s.roof), 0, s.top - arcade, 10, { ...s, facade: 'piers' });
      parapet(k, roof, s.top, WHITE, s.roof, 4);
    }
    flags(k, inset(roof, 0.05), s.top);
    dome(k, roof, s.top, s);
  },
  // A temple with a gold coin: on the street at first, from level 4 on top of its offices.
  bank(k, r, level, style) {
    const s = { ...style, wall: TRADE.stone[1], sign: GOLD, facade: 'grid' as const };
    const size = sizeOn(r);
    const rise = 9 * size;
    const eave = s.top - rise;
    const foot = level < 4 ? 0 : eave - (level === MEDIUM ? 34 : 24);
    const lower = k.box(r, 0, foot || eave, s.wall, s.roof);
    shopFront(k, lower, SHOP_FLOOR, s, false);
    const temple = foot > 0 ? inset(r, 0.05) : r;
    if (foot > 0) {
      floors(k, lower, SHOP_FLOOR, foot, 1, s);
      parapet(k, r, foot, WHITE, s.roof);
      k.box(temple, foot, eave - foot, s.wall, s.roof);
    }
    for (const w of both(k.walls(temple, foot, eave - foot))) {
      colonnade(k, w, eave - foot);
      if (foot === 0) k.atStreet(w.side, () => bankDoor(k, r, w));
    }
    const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip);
    k.gable(temple, eave, 0.01, rise, axis, WHITE, TRADE.marble);
    const front = k.walls(temple, eave, rise)[axis === 'x' ? 'se' : 'sw'];
    k.poly([front.at(0.2, 1.6), front.at(0.8, 1.6), front.at(0.5, rise - 2)], inShade(TRADE.recess, front.shade));
    k.shining(() => coin(k, front, rise + 2 * size, 7 * size));
  },
};

// ---- parts ----

/** What stands before a part of a wall of `r`, `out` tiles deep. */
const before = (r: FracRect, w: Wall, u0: number, u1: number, out: number): FracRect => (
  w.side === 'SW' ? { x0: w.along(u0), x1: w.along(u1), y0: r.y1, y1: r.y1 + out } : { y0: w.along(u1), y1: w.along(u0), x0: r.x1, x1: r.x1 + out });

/** The canopy of a cinema: a white board with lines of black letters, and bulbs along its lower edge. */
function marquee(k: BuildingKit, r: FracRect, w: Wall): void {
  // The sign stands at one end of it.
  const sign = 0.1 / w.tiles;
  const [from, to] = w.side === 'SW' ? [0.04, 1 - sign] : [sign, 0.96];
  const board = k.prop(before(r, w, from, to, 0.11), 13, 8, WHITE, RED);
  const face = w.side === 'SW' ? board.sw : board.se;
  const px = wallPx(face, 1);
  k.patch(face, 0, 1, 0, 1.6, RED);
  for (const [z, indent] of [[2.6, 2], [5.2, 3.5]]) for (let u = indent * px; u + 3 * px < 1; u += 4.6 * px) k.patch(face, u, u + 3.2 * px, z, z + 1.5, METAL_DARK);
  for (let u = 1.5 * px; u < 1; u += 3 * px) k.poly([face.at(u - 0.8 * px, 1.6), face.at(u + 0.8 * px, 1.6), face.at(u + 0.8 * px, 0), face.at(u - 0.8 * px, 0)], LAMP_GLASS);
}

/** Climbs the corner next to the viewer and reaches over the roof. One for each street, because a front has shapes of its own. */
function cornerSign(k: BuildingKit, r: FracRect, z0: number, z1: number, [color, rim]: readonly [number, number], write: (w: Wall, h: number) => void, hasStar = false): void {
  const [out, wide] = [0.07, 0.2];
  const at = { x0: r.x1 + out - wide, y0: r.y1 + out - wide, x1: r.x1 + out, y1: r.y1 + out };
  for (const on of [['SW', 'SW+SE'], ['SE']] as const) k.atStreet(on, () => k.shining(() => {
    for (const w of both(k.prop(at, z0, z1 - z0, rim, rim))) {
      k.patch(w, 0.14, 0.86, 1.2, z1 - z0 - 1.2, color);
      write(w, z1 - z0);
    }
    if (hasStar) star(k, k.point(at.x1 - wide / 2, at.y1 - wide / 2, z1 + 4));
  }));
}

function star(k: BuildingKit, { x, y }: Point): void {
  k.poly(Array.from({ length: 10 }, (_, i) => {
    const [r, angle] = [i % 2 ? 2.8 : 6, ((i - 2.5) * Math.PI) / 5];
    return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
  }), TRADE.coin, true);
}

/** Strokes on a field of 2 x 4. */
const GLYPHS: Record<string, readonly (readonly [number, number][])[]> = {
  H: [[[0, 0], [0, 4]], [[2, 0], [2, 4]], [[0, 2], [2, 2]]],
  O: [[[0, 0], [0, 4], [2, 4], [2, 0], [0, 0]]],
  T: [[[1, 0], [1, 4]], [[0, 4], [2, 4]]],
  E: [[[2, 0], [0, 0], [0, 4], [2, 4]], [[0, 2], [2, 2]]],
  L: [[[0, 4], [0, 0], [2, 0]]],
};

/** One below the other, on a wall `h` px high. */
function letters(k: BuildingKit, w: Wall, text: string, h: number): void {
  const step = (h - 3) / text.length;
  const size = Math.min(1.1, (step - 1.4) / 4);
  [...text].forEach((letter, i) => {
    const foot = h - 0.8 - step * (i + 1);
    for (const stroke of GLYPHS[letter]) k.line(stroke.map(([x, z]) => w.at(0.5 + wallPx(w, (x - 1) * size), foot + z * size)), WHITE, 0.9);
  });
}

function popcorn(k: BuildingKit, x: number, y: number, z: number, size: number): void {
  const [low, high, h] = [0.1 * size, 0.145 * size, 13 * size];
  /** On the side of the box: -1 to 1 across it, and at its foot or its brim. */
  const P = (dx: number, dy: number, up: 0 | 1): Point => {
    const half = up ? high : low;
    return k.point(x + dx * half, y + dy * half, z + h * up);
  };
  k.shining(() => {
    k.solid([[[P(-1, 1, 1), P(1, 1, 1), P(1, 1, 0), P(-1, 1, 0)], inShade(WHITE, LIGHT.left)], [[P(1, 1, 1), P(1, -1, 1), P(1, -1, 0), P(1, 1, 0)], WHITE]]);
    for (const [a, b] of [[-1, -0.6], [-0.2, 0.2], [0.6, 1]]) {
      k.poly([P(a, 1, 1), P(b, 1, 1), P(b, 1, 0), P(a, 1, 0)], inShade(RED, LIGHT.left));
      k.poly([P(1, a, 1), P(1, b, 1), P(1, b, 0), P(1, a, 0)], RED);
    }
    for (const [dx, dy, up] of [[-0.7, -0.7, 1], [0.6, -0.6, 1], [-0.6, 0.6, 1], [0, 0, 4], [0.5, 0.5, 1.5]]) k.ball(x + dx * high, y + dy * high, z + h - 2 + up * size, 3 * size, TRADE.corn);
  });
}

function poolDeck(k: BuildingKit, r: FracRect, z: number): void {
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, false);
  const [back, front] = split(r, axis, 0.6);
  const pool = inset(back, 0.05);
  k.flat(inset(pool, -0.03), z, WHITE);
  k.flat(pool, z, POOL);
  for (const [t, color] of [[0.22, RED], [0.75, GOLD]]) {
    const [x, y] = axis === 'x' ? [(front.x0 + front.x1) / 2, r.y0 + (r.y1 - r.y0) * t] : [r.x0 + (r.x1 - r.x0) * t, (front.y0 + front.y1) / 2];
    k.line([k.point(x, y, z), k.point(x, y, z + 7)], WOOD_DARK, 1.3);
    k.round(x, y, [[z + 6, 0.11, color], [z + 10, 0.012, 0]], color, 6);
  }
}

/** A window with a round top in a pale frame. */
function arch(k: BuildingKit, w: Wall, u: number, z0: number, z1: number, glass: number, roll: number): void {
  const outline = (rim: number): Point[] => (
    [[-1, z0], [-1, z1 - 4], [-0.7, z1 - 1.2], [0, z1 + rim], [0.7, z1 - 1.2], [1, z1 - 4], [1, z0]].map(([side, z]) => w.at(u + side * wallPx(w, 3.8 + rim), z)));
  k.poly(outline(1.1), inShade(WHITE, w.shade));
  k.glassPoly(outline(0), inShade(roll < 0.25 ? SHOP_WINDOWS.lit : glass, w.shade), w.shade, roll, k.hasLamp(0));
}

/** On the three corners of a roof that have no dome. */
function flags(k: BuildingKit, r: FracRect, z: number): void {
  for (const [x, y, color] of [[r.x0, r.y1, TEAL], [r.x0, r.y0, RED], [r.x1, r.y0, GOLD]]) {
    const top = k.point(x, y, z + 14);
    k.line([k.point(x, y, z), top], MAST, 1.2);
    k.poly([[0, 0], [8, 1.4], [7, 4], [8, 6.4], [0, 5]].map(([dx, dy]) => ({ x: top.x + dx, y: top.y + dy })), color);
  }
}

/** Of glass with white ribs, over the corner next to the viewer. At night it glows. */
function dome(k: BuildingKit, r: FracRect, z: number, { glass }: Style): void {
  const size = sizeOn(r);
  const radius = 0.21 * size;
  const [x, y] = [r.x1 - radius - 0.03, r.y1 - radius - 0.03];
  k.round(x, y, [[z, radius, WHITE], [z + 4, radius, 0]], WHITE, 10);
  const curve = [[0, 1], [5, 0.93], [9, 0.7], [12, 0.32], [13, 0.1]].map(([up, part]) => [z + 4 + up * size, radius * part] as const);
  /** From the foot to the tip. */
  const rib = (turn: number): Point[] => curve.map(([up, at]) => onCircle(x, y, at)(turn, up));
  k.round(x, y, curve.map(([up, at]) => [up, at, k.glass(glass)] as const), GOLD, 10);
  if (k.hasLamp(0)) k.lampPoly([...rib(1), ...rib(0).reverse(), ...[0.25, 0.5, 0.75].map((turn) => rib(turn)[0])], 1);
  for (const turn of [0.18, 0.4, 0.62, 0.84]) k.line(rib(turn), WHITE, 1.2);
  k.shining(() => k.ball(x, y, z + 3 + 13 * size, 3, TRADE.coin));
}

/** Striped roofs side by side, and at the street stalls with fruit. */
function marketHall(k: BuildingKit, r: FracRect, style: Style): void {
  const s = { ...style, wall: TRADE.hall, sign: TRADE.iron };
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip);
  const [a0, a1, b0, b1] = axis === 'x' ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1];
  const rise = 11;
  const eave = s.top - rise;
  const walls = k.box(r, 0, eave, s.wall, s.roof);
  shopFront(k, walls, SHOP_FLOOR, s, false);
  floors(k, walls, SHOP_FLOOR, eave, 1, { ...s, wall: TRADE.iron, facade: 'piers' });
  const count = Math.max(2, Math.round((b1 - b0) / 0.4));
  const width = (b1 - b0) / count;
  const stripes = 2 * Math.round((a1 - a0) / 0.22) + 1;
  const light = axis === 'x' ? LIGHT.slopeSW : LIGHT.slopeSE;
  for (let i = 0; i < count; i++) {
    const hall = rectOnAxis(axis, [a0, a1], [b0 + width * i, b0 + width * (i + 1)]);
    k.gable(hall, eave, 0.01, rise, axis, TRADE.iron, WHITE);
    /** On the slope that one sees, with its eaves, from the ridge (0) down (1). */
    const P = (along: number, down: number) => k.point(...onAxis(axis, a0 - 0.04 + (a1 - a0 + 0.08) * along, b0 + width * (i + 0.5) + (width / 2 + 0.04) * down), s.top - (rise + 1) * down);
    for (let stripe = 0; stripe < stripes; stripe += 2) {
      const [from, to] = [stripe / stripes, (stripe + 1) / stripes];
      k.poly([P(from, 0), P(to, 0), P(to, 1), P(from, 1)], inShade(TRADE.iron, light));
    }
    // Once more, or the stripes would lie on it.
    k.snow([P(0, 0), P(1, 0), P(1, 1), P(0, 1)], light);
    const end = k.walls(hall, eave, rise)[axis === 'x' ? 'se' : 'sw'];
    k.glassPoly([end.at(0.16, 1), end.at(0.84, 1), end.at(0.5, rise - 2.5)], inShade(SHOP_WINDOWS.lit, end.shade), end.shade, 1, k.hasLamp(0));
  }
  for (const w of both(walls)) k.atStreet(w.side, () => {
    const stalls = Math.max(3, Math.round(w.tiles / 0.26));
    for (let i = 0; i < stalls; i++) {
      const [u0, u1] = [(i + 0.04) / stalls, (i + 0.96) / stalls];
      k.poly([w.at(u0, 5, 0.03), w.at(u1, 5, 0.03), w.at(u1, 3.4, 0.1), w.at(u0, 3.4, 0.1)], inShade(TRADE.fruit[i % 3], w.shade));
      k.poly([w.at(u0, 3.4, 0.1), w.at(u1, 3.4, 0.1), w.at(u1, 0, 0.1), w.at(u0, 0, 0.1)], inShade(WOOD, w.shade));
      k.awning(w, u0, u1, SHOP_FLOOR, [RED, GOLD, BLUE][i % 3], WHITE);
    }
  });
}

/** Columns before a deep hall, which is lit at night, and a beam with a gold line on them. */
function colonnade(k: BuildingKit, w: Wall, top: number): void {
  const count = Math.max(4, Math.round((w.tiles * 32) / 7));
  const u = (i: number) => 0.07 + (0.86 * i) / (count - 1);
  const half = wallPx(w, 1.5);
  const beam = top - 5;
  for (let i = 0; i + 1 < count; i++) {
    const roll = hash01(k.seed, 6, w.side === 'SW' ? 1 : 2, i);
    k.glassPoly([w.at(u(i), beam), w.at(u(i + 1), beam), w.at(u(i + 1), 0), w.at(u(i), 0)], inShade(TRADE.recess, w.shade), w.shade, roll, k.hasLamp(roll));
  }
  for (let i = 0; i < count; i++) {
    k.patch(w, u(i) - half, u(i) + half, 0, beam, WHITE);
    k.patch(w, u(i) + half * 0.25, u(i) + half, 0, beam, inShade(WHITE, 0.8));
    for (const z of [0, beam - 1.6]) k.patch(w, u(i) - half * 1.5, u(i) + half * 1.5, z, z + 1.6, WHITE);
  }
  k.patch(w, 0, 1, beam, top, WHITE);
  k.patch(w, 0.06, 0.94, beam + 1.6, beam + 3.4, GOLD);
}

/** With two steps. */
function bankDoor(k: BuildingKit, r: FracRect, w: Wall): void {
  const px = wallPx(w, 1);
  k.patch(w, 0.5 - 4.6 * px, 0.5 + 4.6 * px, 0, 12, GOLD);
  k.patch(w, 0.5 - 3.4 * px, 0.5 + 3.4 * px, 0, 10.6, TRADE.door);
  for (const [half, out, h] of [[8, 0.1, 1.2], [6, 0.06, 2.4]]) k.prop(before(r, w, 0.5 - half * px, 0.5 + half * px, out), 0, h, WHITE, WHITE);
}

/** It stands on the tip of the gable `w`, `r` px in radius. */
function coin(k: BuildingKit, w: Wall, z: number, r: number): void {
  const disc = (radius: number, dx = 0): Point[] => Array.from({ length: 14 }, (_, i) => {
    const angle = (i * Math.PI) / 7;
    return w.at(0.5 + wallPx(w, dx + radius * Math.cos(angle)), z + radius * Math.sin(angle));
  });
  const slot = wallPx(w, r / 7);
  k.poly(disc(r, w.side === 'SW' ? 1.4 : -1.4), TRADE.coinEdge, true);
  k.poly(disc(r), TRADE.coin, true);
  k.poly(disc(r * 0.68), TRADE.coinEdge);
  k.poly(disc(r * 0.56), TRADE.coin);
  k.patch(w, 0.5 - slot, 0.5 + slot, z - r / 3, z + r / 3, TRADE.coinEdge);
}
