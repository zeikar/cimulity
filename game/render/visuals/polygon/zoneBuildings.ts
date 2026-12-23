/** Recipes for zone buildings: (type, level, density, size, variant, condition) -> kit. Pure. */

import type { BuildingType } from '@/game/core/Building';
import { DENSITY_CAPACITY_UNITS } from '@/game/core/buildingCapacity';
import { BuildingKit, both, hash01, inset, wallPx, type Axis, type Condition, type Walls } from './buildingKit';
import { shadeColor } from './cubePalette';
import type { FracRect } from './massingGeometry';

export const LOOK_VARIANTS = 16;

/** Top of the main silhouette in px at density 0, level 1..5. Index 0 unused. */
export const LEVEL_TOP_PX: Readonly<Record<BuildingType, readonly number[]>> = {
  residential: [0, 19, 26, 35, 43, 52],
  commercial: [0, 15, 27, 41, 54, 68],
  industrial: [0, 15, 24, 42, 52, 62], // stack top from level 3
};

/** Density multiplies height exactly as it multiplies residents and jobs: x1.4, x2.0. */
export function silhouetteTopPx(type: BuildingType, level: number, density: 0 | 1 | 2): number {
  const base = LEVEL_TOP_PX[type][Math.min(5, level)];
  return Math.round((base * DENSITY_CAPACITY_UNITS[density]) / DENSITY_CAPACITY_UNITS[0]);
}

export function lookVariant(id: number): number {
  return Math.floor(hash01(id, 77) * LOOK_VARIANTS);
}

export type ZoneLook = {
  type: BuildingType;
  level: number;
  density: 0 | 1 | 2;
  w: number;
  h: number;
  variant: number;
  condition: Condition;
};

const LAWN = 0x69b04a;

export function drawZoneBuilding(look: ZoneLook): BuildingKit {
  const k = new BuildingKit(look.condition, look.variant);
  if (look.level <= 0) return k;
  if (look.type === 'residential') homes(k, look);
  else if (look.type === 'commercial') shops(k, look);
  else factory(k, look);
  if (look.condition === 'derelict') weeds(k, look);
  return k;
}

function weeds(k: BuildingKit, { w, h, variant }: ZoneLook): void {
  for (let i = 0; i < 2 + w; i++) {
    k.bush(w * (0.1 + 0.85 * hash01(variant, i, 5)), h * 0.97, 0, 3.4, 0x9c9a3a);
  }
}

const lot = (w: number, h: number, margin: number): FracRect => ({
  x0: margin,
  y0: margin,
  x1: w - margin,
  y1: h - margin,
});

type Span = readonly [number, number];

/** Point and rect given along and across an axis, so one recipe serves w x h and h x w lots. */
const onAxis = (axis: Axis, along: number, across: number): [number, number] =>
  axis === 'x' ? [along, across] : [across, along];
const rectOnAxis = (axis: Axis, along: Span, across: Span): FracRect => {
  const [[x0, x1], [y0, y1]] = axis === 'x' ? [along, across] : [across, along];
  return { x0, y0, x1, y1 };
};

type Plot = { x: number; y: number; w: number; h: number; main: boolean };

/** High density has one tower per 2 tiles of a 4-tile side; the front corner of 4x4 stays open. */
function towerPlots(base: FracRect, w: number, h: number): Plot[] {
  const nx = w >= 4 ? 2 : 1;
  const ny = h >= 4 ? 2 : 1;
  const plotW = (base.x1 - base.x0) / nx;
  const plotH = (base.y1 - base.y0) / ny;
  const plots: Plot[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (i === 1 && j === 1) continue;
      plots.push({ x: base.x0 + plotW * i, y: base.y0 + plotH * j, w: plotW, h: plotH, main: i + j === 0 });
    }
  }
  return plots;
}

/** Coloured line along the two visible top edges. */
function parapet(k: BuildingKit, r: FracRect, z: number, color: number, width = 2): void {
  const { sw, se } = k.walls(r, 0, z);
  k.line([sw.at(0, z), sw.at(1, z), se.at(1, z)], color, width);
}

// ---- homes: warm walls, terracotta on top at every size ----

const HOME_WALLS = [0xf6e3bd, 0xf2c9a4, 0xe9edda, 0xf4d98c];
const ROOF_TILES = [0xc4532f, 0xa8402e, 0x9a5b38, 0xd0703a];
const HOME_WINDOWS = { lit: 0xffb02e, dark: 0x3d566c };
const HOUSE_WINDOWS = { ...HOME_WINDOWS, share: 0.4 };
const CREAM = 0xfff6e4;
const DOOR = 0x6d3f2a;
const STOREY = 12;

type HomeStyle = { top: number; wall: number; roof: number };

function homes(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant } = look;
  const style: HomeStyle = {
    top: silhouetteTopPx('residential', level, density),
    wall: HOME_WALLS[variant % 4],
    roof: ROOF_TILES[(variant >> 2) % 4],
  };
  if (density === 0) house(k, look, style);
  else if (density === 2) homeTowers(k, w, h, style);
  else if (Math.min(w, h) >= 2) courtyardFlats(k, w, h, style);
  else flats(k, lot(w, h, 0.11), style);
}

function house(k: BuildingKit, look: ZoneLook, { top, wall, roof }: HomeStyle): void {
  const { level, w, h, variant } = look;
  const axis: Axis = w > h ? 'x' : 'y';
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  // A home fills more of its lot with every level.
  const lotShare = long > 1.5 ? long / 2 : 0.45 + level * 0.02;
  const length = Math.min(long - 0.2, [0, 0.62, 0.8, 1.05, 1.4, 1.8][level] * lotShare);
  const width = short * [0, 0.5, 0.56, 0.62, 0.66, 0.72][level];
  const start = level === 5 ? (long - length) / 2 : long - 0.14 - length;
  const side = (short - width) / 2;
  const r = rectOnAxis(axis, [start, start + length], [side, side + width]);
  const rise = [0, 9, 11, 12, 13, 13][level];
  const eave = top - rise;

  if (start > 0.5) k.bush(...onAxis(axis, start * 0.45, short * 0.62), 0, 6 + (variant % 3));
  if (level >= 2 && level < 5) {
    const [x, y] = onAxis(axis, start + 0.2, side + width * 0.3);
    k.prop({ x0: x - 0.06, y0: y - 0.06, x1: x + 0.06, y1: y + 0.06 }, 0, top + 3, 0x8d5a44, 0x4a3a34);
  }

  const walls = k.gable(r, 0, eave, rise, axis, wall, roof);
  const floors = [0, 1, 1, 2, 2, 3][level];
  const storey = eave / floors;
  houseWindows(k, walls, axis, floors, storey, level < 5);

  const gable = { eave, mainRise: rise, roof };
  if (level === 4) {
    const to = start + length - length * 0.12;
    const from = to - Math.min(0.62, length * 0.45);
    k.frontGable(r, axis, { ...gable, from, to, out: 0.1, rise: 9, wall: HOME_WALLS[(variant + 1) % 4] });
    frontGableWindows(k, r, axis, { from, to, out: 0.1 }, [4, 4 + storey], 0);
  }
  if (level === 5) {
    // Terrace: each home gets its own gable and wall colour.
    const units = Math.max(2, Math.round(length / 0.6));
    const out = 0.001;
    for (let i = 0; i < units; i++) {
      const from = start + (length * i) / units;
      const to = start + (length * (i + 1)) / units;
      k.frontGable(r, axis, { ...gable, from, to, out, rise: 10, wall: HOME_WALLS[(variant + i) % 4] });
      frontGableWindows(k, r, axis, { from, to, out }, [3, 3 + storey, 3 + 2 * storey], i);
    }
  }
}

function houseWindows(
  k: BuildingKit,
  { sw, se }: Walls,
  axis: Axis,
  floors: number,
  storey: number,
  onFront: boolean,
): void {
  const [front, end] = axis === 'y' ? [se, sw] : [sw, se];
  for (let floor = 0; floor < floors; floor++) {
    const z0 = storey * floor + 3;
    const z1 = storey * floor + storey - 3;
    k.windows(end, z0, z1, 20 + floor, { ...HOUSE_WINDOWS, pitch: 12 });
    if (!onFront) continue;
    if (floor > 0) {
      k.windows(front, z0, z1, floor + 1, HOUSE_WINDOWS);
      continue;
    }
    const doorEnd = 0.5 + wallPx(front, 5);
    k.windows(front, z0, z1, 0, { ...HOUSE_WINDOWS, u1: 0.45, pitch: 10 });
    k.patch(front, 0.5, doorEnd, 0, Math.min(8, storey - 1), DOOR);
    k.windows(front, z0, z1, 1, { ...HOUSE_WINDOWS, u0: doorEnd + 0.04, pitch: 10 });
  }
}

/** A door and windows on the street side of a front gable; `sills` has one height per floor. */
function frontGableWindows(
  k: BuildingKit,
  r: FracRect,
  axis: Axis,
  { from, to, out }: { from: number; to: number; out: number },
  sills: number[],
  unit: number,
): void {
  const wall = axis === 'y'
    ? k.walls({ ...r, y0: from, y1: to, x1: r.x1 + out }, 0, 0).se
    : k.walls({ ...r, x0: from, x1: to, y1: r.y1 + out }, 0, 0).sw;
  sills.forEach((z, floor) => {
    const row = unit * 7 + floor;
    if (floor === 0) {
      k.patch(wall, 0.16, 0.42, 0, 9, DOOR);
      k.windows(wall, z, z + 6, row, { ...HOUSE_WINDOWS, u0: 0.5, u1: 0.95, pitch: 12 });
    } else {
      k.windows(wall, z, z + 6, row, { ...HOUSE_WINDOWS, u0: 0.08, u1: 0.92, pitch: 9 });
    }
  });
}

/** Flats under a mansard roof. */
function flats(k: BuildingKit, r: FracRect, { top, wall, roof }: HomeStyle): void {
  const cap = 12;
  const body = top - cap;
  homeStoreys(k, k.box(r, 0, body, wall, roof), 0, Math.round(body / STOREY));
  k.mansard(r, body, cap, 0.16, roof, shadeColor(roof, 0.8));
}

/** An L of two wings round a garden at the front corner. */
function courtyardFlats(k: BuildingKit, w: number, h: number, style: HomeStyle): void {
  const r = lot(w, h, 0.11);
  const depth = 0.88;
  k.flat(lot(w, h, 0.1), 0, LAWN);
  flats(k, { ...r, y1: r.y0 + depth }, style);
  flats(k, { ...r, x1: r.x0 + depth, y0: r.y0 + depth }, style);
  k.bush(w - 0.45, h - 0.45, 0, 7);
  k.bush(w - 0.8, h - 0.3, 0, 7);
  k.bush(w - 0.3, h - 0.85, 0, 7);
}

/** Stepped towers over a shared three-storey base with a roof garden. */
function homeTowers(k: BuildingKit, w: number, h: number, { top, wall, roof }: HomeStyle): void {
  const base = lot(w, h, 0.09);
  const baseH = 3 * STOREY;
  homeStoreys(k, k.box(base, 0, baseH, wall, LAWN), 0, 3);
  parapet(k, base, baseH, CREAM);

  for (const plot of towerPlots(base, w, h)) {
    const cap = 9;
    const body = (plot.main ? top : top - STOREY * 2) - cap - baseH;
    const x0 = plot.x + 0.1;
    const y0 = plot.y + 0.1;
    const r = { x0, y0, x1: x0 + Math.min(1.75, plot.w * 0.72), y1: y0 + Math.min(1.75, plot.h * 0.72) };
    homeStoreys(k, k.box(r, baseH, body, wall, roof), 3, Math.round(body / STOREY));
    k.mansard(r, baseH + body, cap, 0.13, roof, shadeColor(roof, 0.8));
  }

  k.bush(base.x1 - 0.16, base.y1 - 0.16, baseH, 4.5);
  k.bush(base.x1 - 0.5, base.y1 - 0.14, baseH, 4.5);
  k.bush(base.x1 - 0.14, base.y1 - 0.55, baseH, 4.5);
}

/** Rows of windows with a balcony below each; the ground floor has the door instead. */
function homeStoreys(k: BuildingKit, walls: Walls, firstRow: number, count: number): void {
  for (const w of both(walls)) {
    for (let i = 0; i < count; i++) {
      const z = (w.h / count) * i;
      const row = firstRow + i;
      if (row === 0) {
        k.patch(w, 0, 1, 0, 2, 0xa07a58);
        k.patch(w, 0.42, 0.42 + wallPx(w, 6), 0, 9, DOOR);
        k.windows(w, z + 4, z + 9, 0, { ...HOME_WINDOWS, u1: 0.4 });
        k.windows(w, z + 4, z + 9, 9, { ...HOME_WINDOWS, u0: 0.62 });
        continue;
      }
      k.windows(w, z + 4, z + 10, row, { ...HOME_WINDOWS, fill: 0.6, share: 0.38 });
      k.patch(w, 0.06, 0.94, z + 1, z + 3.4, CREAM);
    }
  }
}

// ---- shops and offices: pale stone, blue ribbons, awning at the street ----

const STONE = [0xf4f6f5, 0xc9d9e4, 0xecdfc4, 0xb9c4cc];
const SIGNS = [0xe2447c, 0x0fa3a0, 0xf2a516, 0x6f5bd8];
const SHOP_ROOFS = [0xc9d2d6, 0xa9c4cf, 0xd9d4c6, 0xb4bcc4];
/** [frame, dark pane]: blue, teal, slate. */
const GLASSES = [[0x2f86a6, 0x27637f], [0x2b9190, 0x1f6a6e], [0x4a78a8, 0x33557d]] as const;
const GLASS_LIT = 0x86dcef;
const WHITE = 0xffffff;
const UNIT_ROOF = 0xe9eef0;
/** Height of the shop floor under an office. */
const SHOP_FLOOR = 13;

type ShopStyle = {
  top: number;
  wall: number;
  sign: number;
  roof: number;
  glass: number;
  darkGlass: number;
  variant: number;
};

function shops(k: BuildingKit, { level, density, w, h, variant }: ZoneLook): void {
  const [glass, darkGlass] = GLASSES[variant % 3];
  const style: ShopStyle = {
    top: silhouetteTopPx('commercial', level, density),
    wall: STONE[variant % 4],
    sign: SIGNS[(variant >> 2) % 4],
    roof: SHOP_ROOFS[(variant >> 1) % 4],
    glass,
    darkGlass,
    variant,
  };
  if (density === 0) shopOrOffice(k, lot(w, h, 0.12), level, style);
  else if (density === 1) setBackOffice(k, w, h, style);
  else officeTowers(k, w, h, style);
}

function shopOrOffice(k: BuildingKit, base: FracRect, level: number, style: ShopStyle): void {
  const { top, wall, roof } = style;
  const penthouse = level === 5 ? 9 : 0;
  const body = top - penthouse;
  const walls = k.box(base, 0, body, wall, roof);
  if (level === 1) {
    shopFront(k, walls, body, style);
    parapet(k, base, body, WHITE);
    roofSign(k, base, body, 8, style);
    return;
  }

  shopFront(k, walls, SHOP_FLOOR, style);
  ribbons(k, walls, SHOP_FLOOR, level - 1, (body - SHOP_FLOOR) / (level - 1), 1, style);
  parapet(k, base, body, WHITE);
  if (level === 5) {
    const r = inset(base, 0.2);
    ribbons(k, k.box(r, body, penthouse, wall, UNIT_ROOF), 0, 1, penthouse, 30, style);
    roofSign(k, r, top, 12, style);
    return;
  }
  roofUnit(k, base, body, style);
  if (level === 2) roofSign(k, base, body, 8, style);
  if (level === 4) stairHut(k, base, body, style);
}

/** Medium: a full base and a set-back block with a coloured edge. */
function setBackOffice(k: BuildingKit, w: number, h: number, style: ShopStyle): void {
  const { top, wall, sign, roof } = style;
  const base = lot(w, h, 0.12);
  const baseH = 40;
  const walls = k.box(base, 0, baseH, wall, roof);
  shopFront(k, walls, SHOP_FLOOR, style);
  ribbons(k, walls, SHOP_FLOOR, 2, 13.5, 1, style);
  parapet(k, base, baseH, WHITE);

  const block = Math.min(w, h) < 2 ? inset(base, 0.1) : {
    x0: base.x0 + 0.08,
    y0: base.y0 + 0.08,
    x1: base.x0 + Math.min(2.2, (base.x1 - base.x0) * 0.74),
    y1: base.y0 + Math.min(2.2, (base.y1 - base.y0) * 0.74),
  };
  ribbons(k, k.box(block, baseH, top - baseH, wall, roof), 0, 4, (top - baseH) / 4, 4, style);
  parapet(k, block, top, sign, 3);
  roofUnit(k, block, top, style);
}

/** High: a podium with slim glass towers; each has a lit crown, the main one a mast. */
function officeTowers(k: BuildingKit, w: number, h: number, style: ShopStyle): void {
  const { top, wall, sign, roof, glass, darkGlass } = style;
  const base = lot(w, h, 0.12);
  const baseH = 27;
  const podium = k.box(base, 0, baseH, wall, roof);
  shopFront(k, podium, SHOP_FLOOR, style);
  ribbons(k, podium, SHOP_FLOOR, 1, 14, 1, style);
  parapet(k, base, baseH, WHITE);

  for (const plot of towerPlots(base, w, h)) {
    const towerTop = plot.main ? top : Math.round(top * 0.72);
    const towerW = Math.min(1.3, plot.w * 0.64);
    const towerH = Math.min(1.3, plot.h * 0.64);
    const x0 = plot.x + (plot.w - towerW) * 0.35;
    const y0 = plot.y + (plot.h - towerH) * 0.35;
    const r = { x0, y0, x1: x0 + towerW, y1: y0 + towerH };
    const floors = Math.round((towerTop - baseH) / 11);
    for (const wall of both(k.box(r, baseH, towerTop - baseH, glass, UNIT_ROOF))) {
      const storey = wall.h / floors;
      for (let floor = 0; floor < floors; floor++) {
        const windows = { pitch: 8, fill: 0.8, share: 0.42, lit: GLASS_LIT, dark: darkGlass };
        k.windows(wall, storey * floor + 2, storey * (floor + 1) - 0.5, 10 + floor, windows);
      }
    }

    const crown = inset(r, 0.13);
    for (const wall of both(k.box(crown, towerTop, 8, WHITE, 0xf4f7f8))) k.pane(wall, 0.06, 0.94, 2, 6, 0xffe27a);
    if (plot.main) {
      const mast = [[top + 8, 0.035, 0xdfe5e8], [top + 26, 0.012, 0]] as const;
      k.round((crown.x0 + crown.x1) / 2, (crown.y0 + crown.y1) / 2, mast, sign, 4);
    }
  }
}

/** Shop windows and a striped awning on both walls, so the road side does not matter. */
function shopFront(k: BuildingKit, walls: Walls, height: number, { sign }: ShopStyle): void {
  const windows = { pitch: 14, fill: 0.86, share: 0.8, lit: 0xffdf94, dark: 0xd9b36a, u0: 0.04, u1: 0.96 };
  for (const w of both(walls)) {
    k.windows(w, 1, height - 5, 0, windows);
    k.awning(w, 0.02, 0.98, height - 1, sign, WHITE);
  }
}

/** Office floors: a band of glass per floor with window panes in it. */
function ribbons(
  k: BuildingKit,
  walls: Walls,
  z0: number,
  floors: number,
  storey: number,
  firstRow: number,
  { glass, darkGlass }: ShopStyle,
): void {
  const windows = { pitch: 9, fill: 0.86, share: 0.4, lit: GLASS_LIT, dark: darkGlass, u0: 0.05, u1: 0.95 };
  for (const w of both(walls)) {
    for (let i = 0; i < floors; i++) {
      const z = z0 + storey * i;
      k.pane(w, 0.05, 0.95, z + 3, z + storey - 2.5, glass, false);
      k.windows(w, z + 3, z + storey - 2.5, firstRow + i, windows);
    }
  }
}

/** Roof garden, water drum or air conditioner, by look. */
function roofUnit(k: BuildingKit, r: FracRect, z: number, { variant }: ShopStyle): void {
  if (variant % 4 === 3) {
    const garden = inset(r, 0.12);
    k.flat(garden, z, LAWN);
    k.bush(garden.x1 - 0.14, garden.y1 - 0.14, z, 4);
    k.bush(garden.x0 + 0.14, garden.y1 - 0.14, z, 4);
  } else if (variant % 4 === 1) {
    k.round(r.x0 + 0.3, r.y0 + 0.3, [[z, 0.11, 0xdfe5e8], [z + 9, 0.11, 0]], 0xf4f7f8);
  } else {
    const unit = { x0: r.x0 + 0.14, y0: r.y0 + 0.14, x1: r.x0 + 0.4, y1: r.y0 + 0.4 };
    k.prop(unit, z, 5, 0xaab4ba, 0xdfe5e8);
  }
}

/** Board that stands on the front roof edge. */
function roofSign(k: BuildingKit, r: FracRect, z: number, height: number, { sign }: ShopStyle): void {
  const margin = (r.x1 - r.x0) * 0.16;
  const y1 = r.y1 - 0.1;
  const board = k.prop({ x0: r.x0 + margin, y0: y1 - 0.07, x1: r.x1 - margin, y1 }, z, height, sign, WHITE);
  k.patch(board.sw, 0.12, 0.88, height * 0.35, height * 0.65, WHITE);
}

/** Stands in the other back corner than `roofUnit`. */
function stairHut(k: BuildingKit, r: FracRect, z: number, { wall }: ShopStyle): void {
  const hut = k.prop({ x0: r.x1 - 0.36, y0: r.y0 + 0.12, x1: r.x1 - 0.12, y1: r.y0 + 0.4 }, z, 9, wall, UNIT_ROOF);
  k.patch(hut.sw, 0.3, 0.75, 0, 7, 0x4a5257);
}

// ---- factories: ochre sheds, sawtooth roofs, banded stacks ----

const PLANT_WALLS = [0xdba83c, 0xc9743a, 0xbfa468, 0xd08f3a];
const METAL = 0x848c92;
const SKYLIGHT = 0x9fe0f2;
const STACK_RED = 0xcf3b2c;
const STACK_WHITE = 0xf5f1ea;
const VENT = 0x4a5257;
const HAZARD_YELLOW = 0xf2c230;

function factory(k: BuildingKit, { level, density, w, h, variant }: ZoneLook): void {
  const wall = PLANT_WALLS[variant % 4];
  const top = silhouetteTopPx('industrial', level, density);
  const axis: Axis = w >= h ? 'x' : 'y';
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  if (level === 1) {
    loadingDoors(k, k.gable(lot(w, h, 0.14), 0, 10, 5, axis, wall, 0xb3bcc1), 14);
    return;
  }

  const wide = short >= 2;
  const start = 0.1;
  const end = long - 0.1;
  const across: Span = [0.1, short - 0.1];
  const crossLength = across[1] - across[0];

  // A strip behind the hall for the stacks, and an apron in front of it for the silos.
  const stackStrip = level >= 3 ? 0.34 : 0;
  const siloApron = level === 5 && long > 1 ? 0.46 : 0;
  if (level >= 3) stacks(k, axis, start + 0.14, across, stackCount(level, density, long, wide), top, density);

  const rise = level === 2 ? 8 : 9;
  const hallH = level === 2 ? top - rise : [0, 0, 0, 17, 21, 25][level] + density * 9;
  const hallSpan: Span = [start + stackStrip, end - siloApron];
  const hallLength = hallSpan[1] - hallSpan[0];
  const teeth = level === 2 ? Math.max(1, Math.round(hallLength / 0.9)) : Math.max(2, Math.round(hallLength / 0.55));
  const roofColors = { wall, roof: METAL, glass: SKYLIGHT };
  const hall = k.sawtooth(rectOnAxis(axis, hallSpan, across), axis, { h: hallH, teeth, rise, ...roofColors });
  loadingDoors(k, hall, hallH);
  if (level >= 3) badgeClearOfStacks(k, axis, hallSpan, across);

  // Every dense plant has a process block on the hall, and so has the full-grown one-tile plant.
  if (level === 5 && (density > 0 || long === 1)) {
    const [offset, length] = long === 1 ? [0.02, 0.28] : wide ? [0.1, 0.65] : [0.06, 0.42];
    const blockSpan: Span = [hallSpan[0] + offset, hallSpan[0] + offset + length];
    const blockAcross: Span = wide
      ? [across[0] + 0.12, across[0] + 0.85]
      : [across[0] + 0.06, across[0] + (crossLength - 0.06)];
    const blockColor = PLANT_WALLS[(variant + 1) % 4];
    processBlock(k, rectOnAxis(axis, blockSpan, blockAcross), hallH, [20, 30, 44][density], blockColor);
    badgeClearOfStacks(k, axis, blockSpan, blockAcross);
  }
  if (siloApron > 0) {
    const wanted = density === 0 ? 1 : 2 * Math.floor(crossLength / 0.8);
    const count = Math.max(1, Math.min(wanted, Math.floor(crossLength / 0.42)));
    for (let i = 0; i < count; i++) {
      silo(k, ...onAxis(axis, end - 0.2, across[0] + 0.22 + i * 0.42), [22, 32, 42][density]);
    }
  }
}

function stackCount(level: number, density: number, long: number, wide: boolean): number {
  let count = level === 3 ? 1 : 2;
  if (density === 2 && wide) count += long >= 4 ? 2 : 1;
  return count;
}

/** A row of stacks behind the hall, back to front. */
function stacks(
  k: BuildingKit,
  axis: Axis,
  along: number,
  [from, to]: Span,
  count: number,
  top: number,
  density: number,
): void {
  for (let i = 0; i < count; i++) {
    const offset = count === 1 ? 0.12 : ((to - from - 0.28) * i) / (count - 1);
    const radius = density === 2 ? 0.125 : 0.1;
    stack(k, ...onAxis(axis, along, from + 0.14 + offset), i % 2 ? top - 8 : top, radius);
  }
}

function stack(k: BuildingKit, x: number, y: number, top: number, r: number): void {
  const band = 6;
  k.chimney(
    x,
    y,
    [
      [0, r, 0xb9b4aa],
      [top - 4 * band, r * 0.86, STACK_RED],
      [top - 3 * band, r * 0.84, STACK_WHITE],
      [top - 2 * band, r * 0.82, STACK_RED],
      [top - band, r * 0.8, STACK_WHITE],
      [top, r * 0.8, 0],
    ],
    0x2e2a28,
    5,
  );
}

function silo(k: BuildingKit, x: number, y: number, height: number): void {
  const r = 0.17;
  k.round(
    x,
    y,
    [
      [0, r, 0xd9dedf],
      [height * 0.55, r, 0x5f7f92],
      [height * 0.68, r, 0xd9dedf],
      [height, r, 0xb8c2c6],
      [height + 5, r * 0.35, 0],
    ],
    0xeef2f3,
  );
}

function processBlock(k: BuildingKit, r: FracRect, z: number, height: number, wall: number): void {
  for (const w of both(k.box(r, z, height, wall, METAL))) {
    for (let vent = 11; vent + 3 < height; vent += 7) k.patch(w, 0.12, 0.88, vent, vent + 3, VENT);
  }
}

/** The middle of a roof can be right in front of a stack; its outer side is not. */
function badgeClearOfStacks(k: BuildingKit, axis: Axis, along: Span, across: Span): void {
  k.moveBadge(...onAxis(axis, (along[0] + along[1]) / 2, across[0] + (across[1] - across[0]) * 0.2));
}

/** Dark plinth and loading doors on both walls, and a row of windows when the hall is high enough. */
function loadingDoors(k: BuildingKit, walls: Walls, height: number): void {
  for (const w of both(walls)) {
    k.patch(w, 0, 1, 0, 2, 0x5b4c40);
    const count = Math.max(1, Math.floor(w.tiles / 0.8));
    const half = wallPx(w, 5.5);
    const doorTop = Math.min(12, height - 3);
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      k.patch(w, u - half, u + half, 0, doorTop, 0x4c5358);
      k.patch(w, u - half, u + half, Math.min(9, height - 5), doorTop, HAZARD_YELLOW);
    }
    if (height > 22) {
      k.windows(w, height - 8, height - 4, 1, { pitch: 8, fill: 0.7, lit: 0xffe2a0, dark: VENT });
    }
  }
}
