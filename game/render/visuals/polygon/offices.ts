/** Recipes for shops, offices and skyscrapers: flat or glass roofs, blue glass, a striped awning at the street. Pure. */

import { both, inset, mix, type Axis, type BuildingKit, type Wall, type Walls } from './buildingKit';
import { shadeColor } from './cubePalette';
import type { FracRect } from './massingGeometry';
import { longAxis, lot, onAxis, parapet, rectOnAxis, split } from './recipeParts';
import { LAWN, WHITE } from '../style/sharedColors';
import { silhouetteTopPx, skyscraperClass, type ZoneLook } from './zoneLooks';

/** By quarter: brick, garden, terracotta (sandstone), harbour (steel). */
const WALLS = [
  [0xb8624a, 0xe6d3b4, 0x8f5545, 0xcf9a72],
  [0xf7f8f7, 0xd6e6ea, 0xeef0e2, 0xc4d5dc],
  [0xefdcb6, 0xf7f0e0, 0xd9c398, 0xe8cfae],
  [0x5a6d80, 0xe3e9ed, 0x8ba0b0, 0xb4c4ce],
];
const ROOFS = [0xc9d2d6, 0xa9c4cf, 0xd9d4c6, 0xb4bcc4];
const SIGNS = [0xe2447c, 0x0fa3a0, 0xf2a516, 0x6f5bd8];
/** Frame of the all-glass tower, by quarter: copper, white, sand, steel. */
const FRAMES = [0xa8583c, 0xf2f6f6, 0xe3c48e, 0x6d8496];
/** [frame, dark pane]: blue, teal, slate, deep blue. */
const GLASSES = [[0x2f86a6, 0x27637f], [0x2b9190, 0x1f6a6e], [0x4a78a8, 0x33557d], [0x3a62b0, 0x274583]] as const;
const LIT = 0x86dcef;
const SKY = 0xc4ecf7;
const UNIT_ROOF = 0xe9eef0;
const CROWN_LIGHT = 0xffe27a;
/** Height of the shop floor under an office. */
const SHOP_FLOOR = 13;

type Facade = 'ribbons' | 'grid' | 'piers' | 'curtain';
/** Which facades a quarter has: brick and sandstone houses have windows in a wall, the other two more glass. */
const FACADES: readonly (readonly Facade[])[] = [
  ['grid', 'piers', 'grid', 'ribbons'],
  ['ribbons', 'curtain', 'ribbons', 'grid'],
  ['grid', 'ribbons', 'piers', 'grid'],
  ['curtain', 'piers', 'ribbons', 'curtain'],
];

type Style = {
  top: number;
  wall: number;
  second: number;
  frame: number;
  sign: number;
  roof: number;
  glass: number;
  darkGlass: number;
  facade: Facade;
  form: number;
  flip: boolean;
  variant: number;
};

export function shops(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant, quarter, form } = look;
  const [glass, darkGlass] = GLASSES[(variant + quarter) % 4];
  const style: Style = {
    top: silhouetteTopPx(look),
    wall: WALLS[quarter][variant % 4],
    second: WALLS[quarter][(variant + 1) % 4],
    frame: FRAMES[quarter],
    sign: SIGNS[(variant >> 2) % 4],
    roof: ROOFS[(variant >> 1) % 4],
    glass,
    darkGlass,
    facade: FACADES[quarter][(variant >> 2) % 4],
    form,
    flip: ((variant >> 1) + form) % 2 === 0,
    variant,
  };
  const base = lot(w, h, 0.12);
  if (density === 2) skyscraper(k, w, h, style);
  else if (level === 1) KIOSKS[form](k, base, style);
  else office(k, base, level, density, style);
}

// ---- level 1: one floor ----

type Kiosk = (k: BuildingKit, base: FracRect, style: Style) => void;

const KIOSKS: readonly Kiosk[] = [
  (k, r, s) => {
    shopFront(k, k.box(r, 0, s.top, s.wall, s.roof), s.top, s);
    parapet(k, r, s.top, WHITE);
    roofSign(k, r, s.top, 8, s);
  },
  // Cafe: half a hall, half a terrace with parasols.
  (k, r, s) => {
    const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip);
    const [hall, terrace] = split(r, axis, 0.56);
    shopFront(k, k.box(hall, 0, s.top, s.wall, s.roof), s.top, s);
    parapet(k, hall, s.top, s.sign, 3);
    k.flat(terrace, 0, 0xd8c7a4);
    for (const t of [0.28, 0.74]) {
      const [x, y] = axis === 'x' ? [(terrace.x0 + terrace.x1) / 2, r.y0 + (r.y1 - r.y0) * t] : [r.x0 + (r.x1 - r.x0) * t, (terrace.y0 + terrace.y1) / 2];
      k.line([k.point(x, y, 0), k.point(x, y, 9)], 0x5b4c40, 1.5);
      k.round(x, y, [[7, 0.13, s.sign], [11.5, 0.012, 0]], s.sign, 6);
    }
  },
  // Round pavilion.
  (k, r, s) => {
    k.flat(r, 0, 0xd5d8d6);
    const radius = Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.44;
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    k.drum(x, y, radius, 0, s.top - 3, 1, 7, { wall: s.wall, roof: s.roof, glass: s.glass, dark: s.darkGlass, lit: 0xffdf94, fill: 0.7 });
    k.round(x, y, [[s.top - 3, radius * 1.16, s.sign], [s.top, radius * 1.16, 0]], WHITE, 10);
    k.round(x, y, [[s.top, 0.09, 0xdfe5e8], [s.top + 5, 0.09, 0]], s.sign, 6);
  },
  // Diner with a rising roof and a sign on a pole.
  (k, r, s) => {
    const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip);
    shopFront(k, k.wedge(r, 0, s.top - 4, s.top + 4, axis, s.wall, shadeColor(s.sign, 0.92)), s.top - 4, s);
    k.line([k.point(r.x1 - 0.06, r.y0 + 0.06, 0), k.point(r.x1 - 0.06, r.y0 + 0.06, s.top + 13)], 0x4a5257, 2);
    k.round(r.x1 - 0.06, r.y0 + 0.06, [[s.top + 8, 0.1, s.sign], [s.top + 15, 0.1, 0]], WHITE, 6);
  },
  // Two shops of different height.
  (k, r, s) => {
    const [a, b] = split(r, longAxis(r.x1 - r.x0, r.y1 - r.y0, s.flip), 0.5);
    shopFront(k, k.box(a, 0, s.top + 3, s.wall, s.roof), s.top - 1, s);
    parapet(k, a, s.top + 3, WHITE);
    const next = { ...s, sign: SIGNS[(s.variant + 1) % 4] };
    shopFront(k, k.box(b, 0, s.top - 3, s.second, s.roof), s.top - 3, next);
    parapet(k, b, s.top - 3, next.sign, 2.5);
  },
];

// ---- levels 2 to 5 and Medium ----

function office(k: BuildingKit, base: FracRect, level: number, density: number, style: Style): void {
  if (density === 0) {
    massing(k, base, 0, level, style);
    return;
  }
  // Medium: any of the forms on a base that fills the lot.
  const baseH = 27;
  const walls = k.box(base, 0, baseH, style.wall, style.roof);
  shopFront(k, walls, SHOP_FLOOR, style);
  floors(k, walls, SHOP_FLOOR, baseH, 1, style);
  parapet(k, base, baseH, style.sign, 2.5);
  const [long, short] = [Math.max(base.x1 - base.x0, base.y1 - base.y0), Math.min(base.x1 - base.x0, base.y1 - base.y0)];
  const room = short < 1.2 ? 0.05 : 0.1;
  massing(k, { x0: base.x0 + room, y0: base.y0 + room, x1: base.x0 + Math.min(2.2, base.x1 - base.x0 - room * (long > 1.2 ? 4 : 1.4)), y1: base.y0 + Math.min(2.2, base.y1 - base.y0 - room * (long > 1.2 ? 4 : 1.4)) }, baseH, 6, style);
}

/** One of the five forms from `z0` to the top. On the ground its lowest floor is a shop. `level` 6 stands for Medium. */
function massing(k: BuildingKit, r: FracRect, z0: number, level: number, s: Style): void {
  const { top, wall, second, roof, form, flip } = s;
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, flip);
  /** A box with its floors. */
  const block = (rect: FracRect, to: number, style: Style, row: number, from = z0): void => {
    const walls = k.box(rect, from, to - from, style.wall, roof);
    const shop = from === 0;
    if (shop) shopFront(k, walls, SHOP_FLOOR, style);
    floors(k, walls, shop ? SHOP_FLOOR : 0, to - from, row, style);
    parapet(k, rect, to, WHITE);
  };
  const sign = level === 5 || level === 2;

  if (form === 0) {
    block(r, top, s, 1);
    roofUnit(k, r, top, s);
    if (sign) roofSign(k, r, top, level === 5 ? 11 : 8, s);
    else if (level === 4) stairHut(k, r, top, s);
  } else if (form === 1) {
    // Steps down towards the street, with a garden on the step.
    const [back] = split(r, axis, 0.56);
    const step = Math.round(z0 + (top - z0) * (level === 2 ? 0.5 : 0.6));
    block(r, step, s, 1);
    k.flat(inset(r, 0.07), step, LAWN);
    block(inset(back, 0.02), top, { ...s, wall: second }, 20, step);
    const [x, y] = [r.x1 - 0.13, r.y1 - 0.13];
    k.bush(x, y, step, 3.6);
    k.bush(...(axis === 'x' ? [x, r.y0 + 0.2] as const : [r.x0 + 0.2, y] as const), step, 3.6);
    if (sign) roofSign(k, inset(back, 0.02), top, level === 5 ? 11 : 8, s);
    else roofUnit(k, inset(back, 0.02), top, { ...s, variant: 1 });
  } else if (form === 2) {
    // A round house on a square ground floor.
    const from = z0 === 0 ? SHOP_FLOOR : z0;
    if (z0 === 0) {
      shopFront(k, k.box(r, 0, SHOP_FLOOR, wall, roof), SHOP_FLOOR, s);
      parapet(k, r, SHOP_FLOOR, WHITE);
    }
    const [w, d] = [r.x1 - r.x0, r.y1 - r.y0];
    const radius = Math.min(w, d) * 0.47;
    if (Math.max(w, d) > 1.4 * Math.min(w, d)) block(rectOnAxis(axis, [axis === 'x' ? r.x0 + 0.05 : r.y0 + 0.05, axis === 'x' ? r.x1 - radius * 1.2 : r.y1 - radius * 1.2], axis === 'x' ? [r.y0 + 0.08, r.y1 - 0.08] : [r.x0 + 0.08, r.x1 - 0.08]), Math.round(from + (top - from) * 0.55), { ...s, wall: second }, 30, from);
    const [x, y] = [r.x1 - radius, r.y1 - radius];
    k.drum(x, y, radius, from, top - from, Math.max(1, Math.round((top - from) / 13.5)), 7, { wall, roof, glass: s.glass, dark: s.darkGlass, lit: LIT, fill: 0.62 });
    k.round(x, y, [[top, radius * 0.45, s.sign], [top + 5, radius * 0.45, 0]], UNIT_ROOF, 8);
    if (level === 5) k.round(x, y, [[top + 5, 0.03, 0xdfe5e8], [top + 17, 0.012, 0]], s.sign, 4);
  } else if (form === 3) {
    // A glass roof that slopes to the street.
    const slope = level === 2 ? 8 : level >= 6 ? 18 : 13;
    const low = top - slope - z0;
    const walls = k.wedge(r, z0, low, top - z0, axis, wall, s.glass);
    if (z0 === 0) shopFront(k, walls, SHOP_FLOOR, s);
    floors(k, walls, z0 === 0 ? SHOP_FLOOR : 0, low, 1, s);
    glassRoof(k, r, z0 + low, top, axis, s);
    if (sign) roofSign(k, { ...r, y1: r.y0 + 0.2, x1: r.x0 + (r.x1 - r.x0) * (axis === 'x' ? 0.5 : 1) }, top - 2, 9, s);
  } else {
    // Two slabs side by side, of different height and facade.
    const [back, front] = split(r, axis, 0.5);
    const gap = Math.round((top - z0) * (level === 2 ? 0.28 : 0.22));
    block(back, top, s, 1);
    block(front, top - gap, { ...s, wall: second, facade: s.facade === 'curtain' ? 'grid' : 'curtain', sign: s.sign }, 40);
    if (sign) roofSign(k, back, top, level === 5 ? 11 : 8, s);
    else roofUnit(k, back, top, s);
    if (level >= 4) k.flat(inset(front, 0.09), top - gap, LAWN);
  }
}

/** Frames on a sloping glass roof. */
function glassRoof(k: BuildingKit, r: FracRect, low: number, high: number, axis: Axis, { glass, darkGlass }: Style): void {
  const [a0, a1, b0, b1] = axis === 'x' ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1];
  const P = (a: number, b: number) => k.point(...onAxis(axis, a0 + (a1 - a0) * a, b0 + (b1 - b0) * b), high + (low - high) * a);
  const rows = Math.max(2, Math.round((a1 - a0) / 0.3));
  const columns = Math.max(2, Math.round((b1 - b0) / 0.26));
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
    const quad = [P((i + 0.12) / rows, (j + 0.1) / columns), P((i + 0.12) / rows, (j + 0.9) / columns), P((i + 0.88) / rows, (j + 0.9) / columns), P((i + 0.88) / rows, (j + 0.1) / columns)];
    // It mirrors the sky, so it is brighter towards the top and calmer than the windows.
    k.glassPoly(quad, mix(i === rows - 1 ? darkGlass : glass, SKY, 0.5 - (0.4 * i) / rows));
  }
}

// ---- High: skyscrapers ----

/** Slim enough to be a tower on any lot; [across, along] in tiles by class. */
const FOOT = [[0.6, 0.86], [0.62, 1.05], [1.12, 1.12], [1.45, 1.45]] as const;

function skyscraper(k: BuildingKit, w: number, h: number, style: Style): void {
  const base = lot(w, h, 0.12);
  const baseH = 27;
  const podium = k.box(base, 0, baseH, style.wall, style.roof);
  shopFront(k, podium, SHOP_FLOOR, style);
  floors(k, podium, SHOP_FLOOR, baseH, 1, style);
  parapet(k, base, baseH, WHITE);

  const axis = longAxis(w, h, style.flip);
  const long = Math.max(w, h);
  const [across, along] = FOOT[skyscraperClass(w, h)];
  const room = Math.min(w, h) - 0.24;
  const side = 0.12 + (room - Math.min(across, room - 0.08)) * 0.4;
  const at = (from: number, length: number) => rectOnAxis(axis, [from, from + length], [side, side + Math.min(across, room - 0.08)]);
  const length = Math.min(along, long - 0.36);
  TOWERS[style.form](k, at(0.18, length), baseH, style.top, axis, style);
  // The long lot has room for a lower neighbour of another form.
  if (long >= 4) TOWERS[(style.form + 2) % 5](k, at(long / 2 + 0.2, Math.min(length, long / 2 - 0.36)), baseH, Math.round(baseH + (style.top - baseH) * 0.52), axis, { ...style, wall: style.second });
}

type Tower = (k: BuildingKit, r: FracRect, z0: number, top: number, axis: Axis, style: Style) => void;

const TOWERS: readonly Tower[] = [
  // Setbacks: stone piers, a stepped crown and a spire.
  (k, r, z0, top, _axis, s) => {
    const stone = { ...s, facade: 'piers' as const };
    const min = Math.min(r.x1 - r.x0, r.y1 - r.y0);
    const crown = top - 14;
    const tiers = [[0, 0.52], [0.09, 0.82], [0.18, 1]] as const;
    let z = z0;
    tiers.forEach(([inwards, part], i) => {
      const to = Math.round(z0 + (crown - z0) * part);
      const rect = inset(r, min * inwards);
      const walls = k.box(rect, z, to - z, s.wall, s.roof);
      floors(k, walls, 0, to - z, 10 + i * 20, stone);
      parapet(k, rect, to, WHITE);
      z = to;
    });
    const cap = inset(r, min * 0.27);
    for (const wall of both(k.box(cap, crown, 7, s.wall, s.roof))) k.pane(wall, 0.12, 0.88, 1.5, 5.5, CROWN_LIGHT);
    k.hip(cap, crown + 7, 7, 0x4f8f86, 0);
    k.round((cap.x0 + cap.x1) / 2, (cap.y0 + cap.y1) / 2, [[top - 1, 0.03, 0xdfe5e8], [top + 20, 0.008, 0]], WHITE, 4);
  },
  // A sheet of glass, cut off at a slant.
  (k, r, z0, top, axis, s) => {
    const slope = Math.min(34, (top - z0) * 0.16);
    const glass = { ...s, facade: 'curtain' as const, glass: s.frame };
    const low = top - slope - z0;
    floors(k, k.wedge(r, z0, low, top - z0, axis, s.frame, s.frame), 0, low, 10, glass);
    glassRoof(k, r, z0 + low, top, axis, s);
    const [x, y] = [r.x0 + 0.06, r.y0 + 0.06];
    k.line([k.point(x, y, top - 2), k.point(x, y, top + 16)], 0xdfe5e8, 1.6);
    k.round(x, y, [[top + 15, 0.03, 0xe03b34], [top + 18, 0.03, 0]], 0xff7a66, 5);
  },
  // Round, with a lit ring and a dome.
  (k, r, z0, top, _axis, s) => {
    const radius = Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.53;
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const eave = top - 16;
    k.drum(x, y, radius, z0, eave - z0, Math.round((eave - z0) / 13), 7, { wall: s.facade === 'curtain' ? s.glass : s.second, roof: s.roof, glass: s.glass, dark: s.darkGlass, lit: LIT, fill: 0.7 });
    k.round(x, y, [[eave, radius * 0.8, k.glass(CROWN_LIGHT)], [eave + 5, radius * 0.8, 0]], s.roof, 10);
    k.round(x, y, [[eave + 5, radius * 0.8, 0x57a39a], [eave + 11, radius * 0.6, 0x57a39a], [top, radius * 0.12, 0]], 0x57a39a, 8);
    k.round(x, y, [[top, 0.025, 0xdfe5e8], [top + 14, 0.008, 0]], WHITE, 4);
  },
  // Narrower with every floor, up to a point.
  (k, r, z0, top, _axis, s) => {
    const min = Math.min(r.x1 - r.x0, r.y1 - r.y0);
    const shoulder = top - 22;
    const d = min * 0.2;
    floors(k, k.taper(r, z0, shoulder - z0, d, s.wall, s.roof), 0, shoulder - z0, 10, { ...s, facade: 'grid' });
    const tip = inset(r, d);
    for (const wall of both(k.walls(tip, shoulder - 5, 5))) k.pane(wall, 0, 1, 0, 4, CROWN_LIGHT);
    k.hip(tip, shoulder, 22, s.glass, 0);
    k.round((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, [[top - 1, 0.02, 0xdfe5e8], [top + 14, 0.006, 0]], WHITE, 4);
  },
  // Two slabs of different height.
  (k, r, z0, top, axis, s) => {
    const [a, b] = split(r, axis, 0.5);
    const gap = 0.045;
    const back = axis === 'x' ? { ...a, x1: a.x1 - gap } : { ...a, y1: a.y1 - gap };
    const front = axis === 'x' ? { ...b, x0: b.x0 + gap } : { ...b, y0: b.y0 + gap };
    const lower = Math.round(top - (top - z0) * 0.24);
    const slab = (rect: FracRect, to: number, style: Style, row: number): void => {
      floors(k, k.box(rect, z0, to - z0, style.facade === 'curtain' ? s.glass : style.wall, UNIT_ROOF), 0, to - z0, row, style);
      parapet(k, rect, to, WHITE);
      const crown = inset(rect, 0.09);
      for (const wall of both(k.box(crown, to, 6, WHITE, 0xf4f7f8))) k.pane(wall, 0.08, 0.92, 1.5, 4.5, CROWN_LIGHT);
    };
    slab(back, top - 6, { ...s, facade: 'curtain' }, 10);
    slab(front, lower, { ...s, facade: 'piers', wall: s.second }, 60);
    const mast = inset(back, 0.12);
    k.round((mast.x0 + mast.x1) / 2, (mast.y0 + mast.y1) / 2, [[top, 0.03, 0xdfe5e8], [top + 18, 0.01, 0]], s.sign, 4);
  },
];

// ---- parts ----

/** Shop windows and a striped awning on both walls, so the road side does not matter. */
function shopFront(k: BuildingKit, walls: Walls, height: number, { sign }: Style): void {
  const windows = { pitch: 14, fill: 0.86, share: 0.8, lit: 0xffdf94, dark: 0xd9b36a, u0: 0.04, u1: 0.96 };
  for (const w of both(walls)) {
    k.windows(w, 1, height - 5, 0, windows);
    k.awning(w, 0.02, 0.98, height - 1, sign, WHITE);
  }
}

/** The floors of both walls between `z0` and `z1`, in the facade of the style. */
function floors(k: BuildingKit, walls: Walls, z0: number, z1: number, firstRow: number, s: Style): void {
  const count = Math.max(1, Math.round((z1 - z0) / (s.facade === 'curtain' ? 12 : 13.5)));
  const storey = (z1 - z0) / count;
  for (const w of both(walls)) {
    if (s.facade === 'curtain') k.patch(w, 0.02, 0.98, z0 + 1, z1 - 1, s.glass);
    for (let i = 0; i < count; i++) FACADE_FLOORS[s.facade](k, w, z0 + storey * i, storey, firstRow + i, s);
  }
}

const FACADE_FLOORS: Record<Facade, (k: BuildingKit, w: Wall, z: number, storey: number, row: number, s: Style) => void> = {
  // A band of glass per floor with window panes in it.
  ribbons(k, w, z, storey, row, { glass, darkGlass }) {
    k.pane(w, 0.05, 0.95, z + 3, z + storey - 2.5, glass, false);
    k.windows(w, z + 3, z + storey - 2.5, row, { pitch: 9, fill: 0.86, share: 0.4, lit: LIT, dark: darkGlass, u0: 0.05, u1: 0.95 });
  },
  // Single windows in a wall, with a ledge below every other row.
  grid(k, w, z, storey, row, { darkGlass }) {
    k.windows(w, z + 2.5, z + storey - 3, row, { pitch: 8, fill: 0.58, share: 0.4, lit: LIT, dark: darkGlass, u0: 0.04, u1: 0.96 });
    if (row % 2) k.patch(w, 0, 1, z, z + 1.4, WHITE);
  },
  // Glass from the bottom to the top between narrow piers.
  piers(k, w, z, storey, row, { darkGlass }) {
    k.windows(w, z + 0.6, z + storey - 0.6, row, { pitch: 9.5, fill: 0.56, share: 0.36, lit: LIT, dark: darkGlass, u0: 0.03, u1: 0.97 });
  },
  curtain(k, w, z, storey, row, { darkGlass }) {
    k.windows(w, z + 1.4, z + storey - 0.6, row, { pitch: 9, fill: 0.84, share: 0.42, lit: LIT, dark: darkGlass, u0: 0.04, u1: 0.96 });
  },
};

/** Roof garden, water drum or air conditioner, by look. */
function roofUnit(k: BuildingKit, r: FracRect, z: number, { variant }: Style): void {
  if (variant % 4 === 3) {
    const garden = inset(r, 0.12);
    k.flat(garden, z, LAWN);
    k.bush(garden.x1 - 0.14, garden.y1 - 0.14, z, 4);
    k.bush(garden.x0 + 0.14, garden.y1 - 0.14, z, 4);
  } else if (variant % 4 === 1) {
    k.round(r.x0 + 0.3, r.y0 + 0.22, [[z, 0.11, 0xdfe5e8], [z + 9, 0.11, 0]], 0xf4f7f8);
  } else {
    k.prop({ x0: r.x0 + 0.1, y0: r.y0 + 0.1, x1: r.x0 + 0.34, y1: r.y0 + 0.36 }, z, 5, 0xaab4ba, 0xdfe5e8);
  }
}

/** Board that stands on the front roof edge. */
function roofSign(k: BuildingKit, r: FracRect, z: number, height: number, { sign }: Style): void {
  const margin = (r.x1 - r.x0) * 0.16;
  const y1 = r.y1 - 0.1;
  const board = k.prop({ x0: r.x0 + margin, y0: y1 - 0.07, x1: r.x1 - margin, y1 }, z, height, sign, WHITE);
  k.patch(board.sw, 0.12, 0.88, height * 0.35, height * 0.65, WHITE);
}

/** Stands in the other back corner than `roofUnit`. */
function stairHut(k: BuildingKit, r: FracRect, z: number, { wall }: Style): void {
  const hut = k.prop({ x0: r.x1 - 0.36, y0: r.y0 + 0.12, x1: r.x1 - 0.12, y1: r.y0 + 0.4 }, z, 9, wall, UNIT_ROOF);
  k.patch(hut.sw, 0.3, 0.75, 0, 7, 0x4a5257);
}
