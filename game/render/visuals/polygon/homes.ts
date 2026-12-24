/** Recipes for homes: sloped roofs and small windows with warm light, in every form and quarter. Pure. */

import { both, inset, wallPx, type Axis, type BuildingKit, type Wall, type Walls } from './buildingKit';
import { shadeColor } from './cubePalette';
import type { FracRect } from './massingGeometry';
import { longAxis, lot, onAxis, parapet, rectOnAxis, split, type Span } from './recipeParts';
import { LAWN } from '../style/sharedColors';
import { silhouetteTopPx, type ZoneLook } from './zoneLooks';

/** By quarter: brick, garden, terracotta, harbour. */
const HOME_WALLS = [
  [0xb9573c, 0xd58a5f, 0x9a4a3a, 0xe9d2ac],
  [0xf6f1e6, 0xf4bdb4, 0xbfe0d0, 0xf6e09a],
  [0xf6e3bd, 0xf2c9a4, 0xe9edda, 0xf4d98c],
  [0xeef1ec, 0xe3cfae, 0xf3ead6, 0xf2dfa8],
];
const HOME_ROOFS = [
  [0x4d4a55, 0x6b4638, 0x3e4a57, 0x7a3b30],
  [0x5f7088, 0x7b5a6c, 0x4f7f74, 0x8a4f3c],
  [0xc4532f, 0xa8402e, 0x9a5b38, 0xd0703a],
  [0x37536b, 0xa5402f, 0x56616b, 0x5f7466],
];
const HOME_WINDOWS = { lit: 0xffb02e, dark: 0x3d566c };
const HOUSE_WINDOWS = { ...HOME_WINDOWS, share: 0.4 };
const CREAM = 0xfff6e4;
const DOORS = [0x6d3f2a, 0x2f6b57, 0xa8352c, 0x2d4c78];
const STOREY = 12;
const CHIMNEY = [0x8d5a44, 0x4a3a34] as const;

type HomeStyle = { top: number; wall: number; second: number; roof: number; door: number; form: number; flip: boolean; variant: number };

export function homes(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant, quarter, form } = look;
  const style: HomeStyle = {
    top: silhouetteTopPx(look),
    wall: HOME_WALLS[quarter][variant % 4],
    second: HOME_WALLS[quarter][(variant + 1 + (variant >> 3)) % 4],
    roof: HOME_ROOFS[quarter][(variant >> 2) % 4],
    door: DOORS[(variant * 5 + 1) % 4],
    form,
    flip: ((variant >> 1) + form) % 2 === 1,
    variant,
  };
  if (level < 5) house(k, look, style);
  else if (density === 2) homeTowers(k, w, h, style);
  else if (density === 1 && Math.min(w, h) >= 2) courtyardFlats(k, w, h, style);
  else if (density === 0 && form === 0) terrace(k, w, h, style);
  else flats(k, lot(w, h, density === 1 ? 0.1 : 0.13), 0, style, density === 0 ? 4 : 6);
}

// ---- houses, levels 1 to 4 ----

/** Length and width of a house on one tile, by level: a home fills more of its lot with every level. */
const HOUSE = [[0, 0], [0.44, 0.44], [0.54, 0.5], [0.64, 0.58], [0.72, 0.66]] as const;
const FLOORS = [0, 1, 1, 2, 2];

function house(k: BuildingKit, { level, w, h }: ZoneLook, style: HomeStyle): void {
  const axis = longAxis(w, h, style.flip);
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const [l, d] = HOUSE[level];
  const length = Math.min(long - 0.2, long > 1 ? l * long * 0.92 : l);
  const width = short * d;
  // Not all at the same end of the garden.
  const atFront = style.variant % 3 !== 0;
  const start = atFront ? long - 0.14 - length : 0.14;
  const side = (short - width) * [0.5, 0.35, 0.62][(style.variant >> 1) % 3];
  const along: Span = [start, start + length];
  const across: Span = [side, side + width];

  if (!atFront) HOUSE_FORMS[style.form](k, axis, along, across, FLOORS[level], level, style);
  garden(k, axis, atFront ? [0.06, start] : [start + length, long - 0.06], short, style);
  if (atFront) HOUSE_FORMS[style.form](k, axis, along, across, FLOORS[level], level, style);
}

/** What stands on the free end of the lot. */
function garden(k: BuildingKit, axis: Axis, [from, to]: Span, short: number, { variant }: HomeStyle): void {
  const room = to - from;
  if (room < 0.12) return;
  const mid = (from + to) / 2;
  const kind = (variant * 7 + (variant >> 2)) % 5;
  if (kind === 0 && room > 0.3) {
    const pool = rectOnAxis(axis, [mid - 0.13, mid + 0.13], [short * 0.3, short * 0.3 + 0.36]);
    k.flat(inset(pool, -0.04), 0, 0xe8dcc2);
    k.flat(pool, 0, 0x4bb8dc, true);
  } else if (kind === 1 && room > 0.3) {
    for (const across of [0.22, 0.42, 0.62]) {
      k.flat(rectOnAxis(axis, [mid - 0.14, mid + 0.14], [short * across, short * across + 0.09]), 0, 0x7a5434);
      k.line([0, 1].map((t) => { const [x, y] = onAxis(axis, mid - 0.12 + 0.24 * t, short * across + 0.045); return k.point(x, y, 1); }), 0x7fbf4a, 2);
    }
  } else if (kind === 2) {
    k.bush(...onAxis(axis, mid, short * 0.24), 0, Math.min(8, 5 + room * 6), 0x3f8a3e);
    k.bush(...onAxis(axis, mid, short * 0.72), 0, 4.5);
  } else if (kind === 3) {
    for (const across of [0.18, 0.36, 0.54, 0.72]) k.bush(...onAxis(axis, mid, short * across), 0, 3.6, 0x5c9c3a);
  } else {
    k.bush(...onAxis(axis, mid, short * 0.62), 0, 6 + (variant % 3));
  }
}

type HouseForm = (k: BuildingKit, axis: Axis, along: Span, across: Span, floors: number, level: number, style: HomeStyle) => void;

const other = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
const length = ([a, b]: Span): number => b - a;

function chimney(k: BuildingKit, x: number, y: number, top: number): void {
  k.prop({ x0: x - 0.055, y0: y - 0.055, x1: x + 0.055, y1: y + 0.055 }, 0, top, ...CHIMNEY);
}

/** One ridge along the lot; a front gable at level 4. */
const longHouse: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door }) => {
  const rise = [0, 8, 10, 11, 13][level];
  const eave = top - rise;
  const r = rectOnAxis(axis, along, across);
  if (level >= 2) chimney(k, ...onAxis(axis, along[0] + 0.16, across[0] + length(across) * 0.3), top + 3);
  const walls = k.gable(r, 0, eave, rise, axis, wall, roof);
  houseWindows(k, walls, axis, floors, eave / floors, true, door);
  if (level < 4) return;
  const to = along[1] - length(along) * 0.12;
  const from = to - Math.min(0.62, length(along) * 0.45);
  k.frontGable(r, axis, { eave, mainRise: rise, roof, from, to, out: 0.1, rise: 9, wall: second });
  frontGableWindows(k, r, axis, { from, to, out: 0.1 }, [4, 4 + eave / floors], 0, door);
};

/** Two wings at a right angle, the one across the lot higher. */
const crossHouse: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door, flip }) => {
  const rise = [0, 9, 10, 12, 14][level];
  const eave = top - rise;
  const wide = length(along) * 0.52;
  const back = length(across) * 0.16;
  const main = (): void => {
    const own: Span = flip ? [along[1] - wide, along[1]] : [along[0], along[0] + wide];
    const r = rectOnAxis(axis, own, [across[0] - 0.04, across[1] + 0.05]);
    if (level >= 2) chimney(k, ...onAxis(axis, own[0] + wide / 2, across[0] + 0.03), top + 3);
    houseWindows(k, k.gable(r, 0, eave, rise, other(axis), wall, roof), other(axis), floors, eave / floors, true, door);
  };
  const wing = (): void => {
    const own: Span = flip ? [along[0], along[1] - wide + 0.02] : [along[0] + wide - 0.02, along[1]];
    const lower = Math.max(7, eave - (level >= 3 ? 7 : 2));
    const r = rectOnAxis(axis, own, [across[0] + back, across[1] - back * 0.4]);
    const wingFloors = Math.max(1, lower > 16 ? floors : 1);
    houseWindows(k, k.gable(r, 0, lower, rise - 3, axis, level >= 3 ? second : wall, roof), axis, wingFloors, lower / wingFloors, false, door);
  };
  if (flip) { wing(); main(); } else { main(); wing(); }
};

/** Villa under a hipped roof, with a porch, and a lantern at level 4. */
const villa: HouseForm = (k, axis, along, across, floors, level, { top, wall, roof, door }) => {
  const lantern = level === 4 ? 8 : 0;
  const rise = [0, 7, 9, 10, 11][level];
  const eave = top - lantern - rise;
  const r = rectOnAxis(axis, along, across);
  if (level === 2 || level === 3) chimney(k, ...onAxis(axis, along[0] + 0.12, across[0] + 0.1), top + 3);
  const walls = k.box(r, 0, eave, wall, roof);
  houseWindows(k, walls, 'y', floors, eave / floors, true, door);
  houseWindows(k, walls, 'x', floors, eave / floors, false, door);
  k.hip(r, eave, rise, roof, 0.05);
  if (level >= 2) {
    const porch = k.walls(r, 0, eave).sw;
    k.poly([porch.at(0.08, 10), porch.at(0.92, 10), porch.at(0.92, 7, 0.13), porch.at(0.08, 7, 0.13)], CREAM, true);
    for (const u of [0.1, 0.5, 0.9]) k.line([porch.at(u, 7, 0.12), porch.at(u, 0, 0.12)], CREAM, 1.4);
  }
  if (lantern > 0) {
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const cap = { x0: x - 0.1, y0: y - 0.1, x1: x + 0.1, y1: y + 0.1 };
    for (const side of both(k.prop(cap, top - lantern - 3, 6, CREAM, roof))) k.pane(side, 0.2, 0.8, 1.5, 5, 0xffb02e);
    k.hip(cap, top - 5, 5, roof, 0.03);
  }
};

/** Long house with a square tower on its corner. */
const towerHouse: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door, flip }) => {
  const [towerRise, rise] = [[0, 0], [6, 7], [8, 9], [10, 10], [12, 11]][level];
  const ridge = top - [0, 3, 4, 7, 8][level];
  const eave = ridge - rise;
  const r = rectOnAxis(axis, along, across);
  const size = Math.min(0.3, length(along) * 0.46);
  const towerWalls = (at: [number, number]): void => {
    const [x, y] = at;
    const t = { x0: x, y0: y, x1: x + size, y1: y + size };
    const body = top - towerRise;
    for (const side of both(k.box(t, 0, body, second, roof))) {
      for (let z = body - 9; z > 9; z -= 11) k.windows(side, z, z + 6, Math.round(z), { ...HOUSE_WINDOWS, u0: 0.2, u1: 0.8, pitch: 12 });
    }
    k.hip(t, body, towerRise, shadeColor(roof, 0.88), 0.03);
  };
  // At the back end it looks over the roof, at the front end it covers the corner.
  if (!flip) towerWalls(onAxis(axis, along[0] - 0.02, across[0] - 0.04));
  houseWindows(k, k.gable(r, 0, eave, rise, axis, wall, roof), axis, floors, eave / floors, true, door);
  if (flip) towerWalls(onAxis(axis, along[1] - size + 0.03, across[1] - size + 0.06));
};

/** Two narrow houses wall to wall, with their gables to the street. */
const pairOfHouses: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door, flip }) => {
  const middle = (along[0] + along[1]) / 2;
  const rise = [0, 7, 9, 11, 13][level];
  const units: [Span, number, number][] = [
    [[along[0], middle], flip ? top : top - [0, 2, 3, 5, 6][level], wall],
    [[middle, along[1]], flip ? top - [0, 2, 3, 5, 6][level] : top, second],
  ];
  if (level >= 2) chimney(k, ...onAxis(axis, middle, across[0] + 0.05), top + 2);
  units.forEach(([own, ridge, color], i) => {
    const eave = ridge - rise;
    const walls = k.gable(rectOnAxis(axis, own, across), 0, eave, rise, other(axis), color, i ? shadeColor(roof, 0.86) : roof);
    houseWindows(k, walls, other(axis), floors, eave / floors, i === 1, door);
  });
};

const HOUSE_FORMS: readonly HouseForm[] = [longHouse, crossHouse, villa, towerHouse, pairOfHouses];

/** Door and windows on the long wall, windows at the gable end. */
function houseWindows(k: BuildingKit, { sw, se }: Walls, axis: Axis, floors: number, storey: number, onFront: boolean, door: number): void {
  const [front, end] = axis === 'y' ? [se, sw] : [sw, se];
  const high = Math.min(storey - 3, 10);
  for (let floor = 0; floor < floors; floor++) {
    const [z0, z1] = [storey * floor + 3, storey * floor + high];
    k.windows(end, z0, z1, 20 + floor, { ...HOUSE_WINDOWS, pitch: 12 });
    if (!onFront) continue;
    if (floor > 0) {
      k.windows(front, z0, z1, floor + 1, HOUSE_WINDOWS);
      continue;
    }
    const doorEnd = 0.5 + wallPx(front, 5);
    k.windows(front, z0, z1, 0, { ...HOUSE_WINDOWS, u1: 0.45, pitch: 10 });
    k.patch(front, 0.5, doorEnd, 0, Math.min(8, storey - 1), door);
    k.windows(front, z0, z1, 1, { ...HOUSE_WINDOWS, u0: doorEnd + 0.04, pitch: 10 });
  }
}

/** A door and windows on the street side of a front gable; `sills` has one height per floor. */
function frontGableWindows(k: BuildingKit, r: FracRect, axis: Axis, { from, to, out }: { from: number; to: number; out: number }, sills: number[], unit: number, door: number): void {
  const wall = axis === 'y'
    ? k.walls({ ...r, y0: from, y1: to, x1: r.x1 + out }, 0, 0).se
    : k.walls({ ...r, x0: from, x1: to, y1: r.y1 + out }, 0, 0).sw;
  sills.forEach((z, floor) => {
    const row = unit * 7 + floor;
    if (floor === 0) {
      k.patch(wall, 0.16, 0.42, 0, 9, door);
      k.windows(wall, z, z + 6, row, { ...HOUSE_WINDOWS, u0: 0.5, u1: 0.95, pitch: 12 });
    } else {
      k.windows(wall, z, z + 6, row, { ...HOUSE_WINDOWS, u0: 0.08, u1: 0.92, pitch: 9 });
    }
  });
}

// ---- level 5 and denser ----

/** Terrace: each home gets its own gable and wall colour. */
function terrace(k: BuildingKit, w: number, h: number, { top, wall, second, roof, door, flip }: HomeStyle): void {
  const axis = longAxis(w, h, flip);
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const along: Span = [0.1, long - 0.1];
  const across: Span = [short * 0.14, short * 0.86];
  const rise = 13;
  const eave = top - rise;
  const r = rectOnAxis(axis, along, across);
  const walls = k.gable(r, 0, eave, rise, axis, wall, roof);
  houseWindows(k, walls, axis, 3, eave / 3, false, door);
  const units = Math.max(2, Math.round(length(along) / 0.55));
  for (let i = 0; i < units; i++) {
    const from = along[0] + (length(along) * i) / units;
    const to = along[0] + (length(along) * (i + 1)) / units;
    k.frontGable(r, axis, { eave, mainRise: rise, roof, from, to, out: 0.001, rise: 10, wall: i % 2 ? second : wall });
    frontGableWindows(k, r, axis, { from, to, out: 0.001 }, [3, 3 + eave / 3, 3 + (2 * eave) / 3], i, door);
  }
}

/** A block of flats on `r`, from `z0` to the top. `step` is how far its lower parts stay behind, in storeys of 4 px. */
function flats(k: BuildingKit, r: FracRect, z0: number, style: HomeStyle, step: number): void {
  const { top, wall, second, roof, form, flip } = style;
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, flip);
  const storeys = (walls: Walls, h: number, row: number) => homeStoreys(k, walls, row, Math.max(1, Math.round(h / STOREY)), style);
  const firstRow = z0 > 0 ? 3 : 0;
  /** Walls up to `under` below `ridge`. */
  const body = (rect: FracRect, ridge: number, under: number, color: number) =>
    storeys(k.box(rect, z0, ridge - under - z0, color, roof), ridge - under - z0, firstRow);

  if (form === 0) {
    body(r, top, 12, wall);
    k.mansard(r, top - 12, 12, 0.16, roof, shadeColor(roof, 0.8));
  } else if (form === 1) {
    // Two houses, the one in front a few storeys lower.
    const [back, front] = split(r, axis, 0.52);
    const lower = top - step * 4;
    body(back, top, 11, wall);
    k.hip(back, top - 11, 11, roof, 0.03);
    body(front, lower, 10, second);
    k.hip(front, lower - 10, 10, shadeColor(roof, 0.88), 0.03);
  } else if (form === 2) {
    // A round tower with a pointed roof on the corner towards the viewer.
    const main = { ...r, x1: r.x1 - 0.07, y1: r.y1 - 0.07 };
    const shoulder = top - step * 2 - 6;
    body(main, shoulder, 9, wall);
    k.mansard(main, shoulder - 9, 9, 0.13, roof, shadeColor(roof, 0.8));
    const radius = 0.2;
    const [x, y] = [main.x1 - radius * 0.55, main.y1 - radius * 0.55];
    const eave = top - 16;
    k.drum(x, y, radius, z0, eave - z0, Math.max(1, Math.round((eave - z0) / STOREY)), 4, { wall: second, roof, glass: HOME_WINDOWS.dark, dark: HOME_WINDOWS.dark, lit: HOME_WINDOWS.lit, fill: 0.5 });
    k.round(x, y, [[eave, radius * 1.12, roof], [top, 0.012, 0]], roof, 8);
  } else if (form === 3) {
    // A steep gable to the street.
    const rise = 17;
    const across = other(axis);
    const eave = top - rise;
    const walls = k.gable(r, z0, eave - z0, rise, across, wall, roof);
    storeys(walls, eave - z0, firstRow);
    const gableWall = across === 'x' ? walls.se : walls.sw;
    k.windows(gableWall, eave - z0 + 2, eave - z0 + 8, 40, { ...HOME_WINDOWS, u0: 0.34, u1: 0.66, pitch: 9 });
    if (step > 4 || r.x1 - r.x0 !== r.y1 - r.y0) dormers(k, r, eave, rise, across, second, roof);
  } else {
    // A set-back top floor with a garden round it.
    const deck = top - 21;
    body(r, deck, 0, wall);
    parapet(k, r, deck, CREAM);
    k.flat(inset(r, 0.05), deck, LAWN);
    const upper = { x0: r.x0 + 0.05, y0: r.y0 + 0.05, x1: r.x1 - 0.2, y1: r.y1 - 0.2 };
    for (const side of both(k.box(upper, deck, 12, second, roof))) k.windows(side, 3, 9, 50, { ...HOME_WINDOWS, fill: 0.7 });
    k.hip(upper, deck + 12, 9, roof, 0.05);
    k.bush(r.x1 - 0.1, r.y1 - 0.1, deck, 3.4);
    k.bush(r.x1 - 0.1, r.y0 + 0.3, deck, 3.4);
    k.bush(r.x0 + 0.3, r.y1 - 0.1, deck, 3.4);
  }
}

/** Windows in the front slope of a steep roof. */
function dormers(k: BuildingKit, r: FracRect, eave: number, rise: number, axis: Axis, wall: number, roof: number): void {
  const [from, to] = axis === 'y' ? [r.y0, r.y1] : [r.x0, r.x1];
  const count = Math.max(1, Math.round((to - from) / 0.6));
  for (let i = 0; i < count; i++) {
    const mid = from + ((to - from) * (i + 0.5)) / count;
    const size = 0.09;
    const half = (axis === 'y' ? r.x1 - r.x0 : r.y1 - r.y0) / 2;
    const across = (axis === 'y' ? r.x1 : r.y1) - half * 0.35;
    const box = rectOnAxis(axis, [mid - size, mid + size], [across - 0.12, across]);
    for (const side of both(k.prop(box, eave + rise * 0.3, 7, wall, roof))) k.pane(side, 0.2, 0.8, 1.5, 5.5, HOME_WINDOWS.lit);
  }
}

/** An L of two wings round a garden at the front corner. */
function courtyardFlats(k: BuildingKit, w: number, h: number, style: HomeStyle): void {
  const r = lot(w, h, 0.11);
  const depth = 0.88;
  // One form for the high wing; a plain lower wing beside it.
  const wing = { ...style, form: 0, top: style.top - 10, wall: style.second };
  if (style.flip) {
    flats(k, { ...r, y1: r.y0 + depth }, 0, { ...style, form: style.form === 2 ? 0 : style.form }, 6);
    flats(k, { ...r, x1: r.x0 + depth, y0: r.y0 + depth }, 0, wing, 6);
  } else {
    flats(k, { ...r, y1: r.y0 + depth, x0: r.x0 + depth }, 0, wing, 6);
    flats(k, { ...r, x1: r.x0 + depth }, 0, style, 6);
  }
  k.bush(w - 0.45, h - 0.45, 0, 7);
  k.bush(w - 0.8, h - 0.3, 0, 7);
  k.bush(w - 0.3, h - 0.85, 0, 7);
}

/** Towers of flats: on a shared base with a roof garden, or straight on the grass of the lot, which no lawn may cover: shadows lie below everything drawn here. */
function homeTowers(k: BuildingKit, w: number, h: number, style: HomeStyle): void {
  const { top, wall, form, flip } = style;
  const long = Math.max(w, h);
  const axis = longAxis(w, h, flip);
  const onBase = form === 0 || form === 1 || form === 4;
  const base = lot(w, h, 0.09);
  const baseH = onBase ? 3 * STOREY : 0;
  if (onBase) {
    homeStoreys(k, k.box(base, 0, baseH, form === 1 ? style.second : wall, LAWN), 0, 3, style);
    parapet(k, base, baseH, CREAM);
  }
  /** Side of a tower across the lot, and along it. */
  const deep = Math.min(1.45, (Math.min(w, h) - 0.18) * 0.8);
  const count = long >= 3 ? 2 : 1;
  const plot = (long - 0.18) / count;
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const from = 0.09 + plot * i + 0.05;
    const r = rectOnAxis(axis, [from, from + Math.min(1.45, plot * 0.86 - 0.05)], [0.14, 0.14 + deep]);
    // The second tower is a lower one of another form.
    flats(k, r, baseH, main ? style : { ...style, top: Math.round(top * 0.72), form: [3, 0, 4, 1, 2][form], wall: style.second }, 6);
  }
  const z = baseH;
  if (Math.min(w, h) >= 2 || long === 1) {
    k.bush(base.x1 - 0.16, base.y1 - 0.16, z, 4.5);
    k.bush(base.x1 - 0.5, base.y1 - 0.14, z, 4.5);
    k.bush(base.x1 - 0.14, base.y1 - 0.55, z, 4.5);
  }
}

/** Rows of windows; how the wall between them looks depends on the look. The ground floor has the door. */
function homeStoreys(k: BuildingKit, walls: Walls, firstRow: number, count: number, { variant, form, door, second }: HomeStyle): void {
  const kind = (variant + form) % 3;
  const row = (w: Wall, i: number, z: number): void => {
    const at = firstRow + i;
    if (at === 0) {
      k.patch(w, 0, 1, 0, 2, 0xa07a58);
      k.patch(w, 0.42, 0.42 + wallPx(w, 6), 0, 9, door);
      k.windows(w, z + 4, z + 9, 0, { ...HOME_WINDOWS, u1: 0.4 });
      k.windows(w, z + 4, z + 9, 9, { ...HOME_WINDOWS, u0: 0.62 });
      return;
    }
    if (kind === 0) {
      // A balcony along every floor.
      k.windows(w, z + 4, z + 10, at, { ...HOME_WINDOWS, fill: 0.6, share: 0.38 });
      k.patch(w, 0.06, 0.94, z + 1, z + 3.4, CREAM);
    } else if (kind === 1) {
      k.windows(w, z + 3, z + 9.5, at, { ...HOME_WINDOWS, fill: 0.45, pitch: 9, share: 0.38 });
      if (i % 3 === 0) k.patch(w, 0, 1, z, z + 1.4, CREAM);
    } else {
      // Bays: a stack of balconies on one half of the wall.
      k.windows(w, z + 3, z + 9.5, at, { ...HOME_WINDOWS, fill: 0.5, u0: 0, u1: 0.46, share: 0.38 });
      k.patch(w, 0.52, 0.94, z, z + 11, second);
      k.windows(w, z + 4, z + 10.5, at + 60, { ...HOME_WINDOWS, fill: 0.8, u0: 0.54, u1: 0.92, share: 0.38 });
    }
  };
  for (const w of both(walls)) for (let i = 0; i < count; i++) row(w, i, (w.h / count) * i);
}
