/** Recipes for factories: halls with metal roofs, loading doors with a yellow edge, and banded stacks from level 3. Pure. */

import { both, wallPx, type Axis, type BuildingKit, type Walls } from './buildingKit';
import type { FracRect } from './massingGeometry';
import { longAxis, lot, onAxis, rectOnAxis, split, type Span } from './recipeParts';
import { silhouetteTopPx, type ZoneLook } from './zoneLooks';

/** By quarter: brick, garden (concrete), terracotta (ochre), harbour (painted steel). */
const PLANT_WALLS = [
  [0xa9543c, 0xc27a4a, 0x8a4a3a, 0xb98a5a],
  [0xcfc6b0, 0xdba83c, 0xb5ad98, 0xc7b27a],
  [0xdba83c, 0xc9743a, 0xbfa468, 0xd08f3a],
  [0x8f9f7a, 0xd98f3a, 0x7e8f94, 0xc4a24a],
];
const METALS = [0x6f767c, 0x9aa1a4, 0x848c92, 0x74858c];
const SKYLIGHT = 0x9fe0f2;
const STACK_RED = 0xcf3b2c;
const STACK_WHITE = 0xf5f1ea;
const VENT = 0x4a5257;
const HAZARD_YELLOW = 0xf2c230;
const HALL_WINDOWS = { pitch: 8, fill: 0.7, lit: 0xffe2a0, dark: VENT };
const TANK = 0xd9dedf;

type PlantStyle = { wall: number; second: number; metal: number; variant: number; flip: boolean };

export function factory(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant, quarter, form } = look;
  const style: PlantStyle = {
    wall: PLANT_WALLS[quarter][variant % 4],
    second: PLANT_WALLS[quarter][(variant + 1) % 4],
    metal: METALS[quarter],
    variant,
    flip: ((variant >> 2) + form) % 2 === 1,
  };
  const top = silhouetteTopPx(look);
  const axis = longAxis(w, h, style.flip);
  if (level === 1) {
    SHEDS[form](k, lot(w, h, 0.14), axis, top, style);
    return;
  }

  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const wide = short >= 2;
  const across: Span = [0.1, short - 0.1];

  // A strip behind the hall for the stacks, and an apron in front of it for the silos.
  const stackStrip = level >= 3 ? 0.34 : 0;
  const siloApron = level === 5 && long > 1 ? 0.46 : 0;
  if (level >= 3) stacks(k, axis, 0.24, across, stackCount(level, density, long, wide), top, density, (variant >> 1) % 3, style.flip);

  const hallSpan: Span = [0.1 + stackStrip, long - 0.1 - siloApron];
  // Its height stays below the stacks at every level; the forms fill it differently.
  const hallTop = level === 2 ? top : [0, 0, 0, 26, 31, 35][level] + density * 9;
  HALLS[form](k, axis, hallSpan, across, hallTop, level, density, style);
  if (level >= 3) badgeClearOfStacks(k, axis, hallSpan, across, ...ROOF_SPOT[form]);

  // Every dense plant has a process block on the hall, and so has the full-grown one-tile plant.
  if (level === 5 && (density > 0 || long === 1)) {
    const [offset, length] = long === 1 ? [0.02, 0.28] : wide ? [0.1, 0.65] : [0.06, 0.42];
    const blockSpan: Span = [hallSpan[0] + offset, hallSpan[0] + offset + length];
    const blockAcross: Span = wide ? [across[0] + 0.12, across[0] + 0.85] : [across[0] + 0.06, across[1] - 0.06];
    process(k, axis, blockSpan, blockAcross, hallTop - 9, [22, 32, 46][density], form, style);
  }
  if (siloApron > 0) {
    const crossLength = across[1] - across[0];
    const wanted = density === 0 ? 1 : 2 * Math.floor(crossLength / 0.8);
    const count = Math.max(1, Math.min(wanted, Math.floor(crossLength / 0.42)));
    for (let i = 0; i < count; i++) silo(k, ...onAxis(axis, long - 0.3, across[0] + 0.22 + i * 0.42), [22, 32, 42][density] + (i % 2) * 4);
  }
}

// ---- level 1 ----

type Shed = (k: BuildingKit, r: FracRect, axis: Axis, top: number, style: PlantStyle) => void;

const SHEDS: readonly Shed[] = [
  (k, r, axis, top, { wall }) => loadingDoors(k, k.gable(r, 0, top - 5, 5, axis, wall, 0xb3bcc1), top),
  (k, r, axis, top, { wall, metal }) => loadingDoors(k, k.vault(r, axis, 0, 5, top - 5, wall, metal), 8),
  // A workshop beside a yard with crates.
  (k, r, axis, top, { wall, second }) => {
    const [hall, yard] = split(r, axis, 0.6);
    loadingDoors(k, k.box(hall, 0, top, wall, 0xb3bcc1), top);
    k.flat(yard, 0, 0x8d857a);
    const [x, y] = [yard.x1 - 0.12, yard.y1 - 0.14];
    k.prop({ x0: x - 0.16, y0: y - 0.34, x1: x, y1: y - 0.18 }, 0, 6, second, 0xd8b981);
    k.prop({ x0: x - 0.18, y0: y - 0.12, x1: x, y1: y + 0.06 }, 0, 8, 0xb79b72, 0xd8b981);
  },
  (k, r, axis, top, { wall, metal }) => loadingDoors(k, k.wedge(r, 0, top - 6, top + 1, axis, wall, metal), top - 5),
  // A shed and a tank.
  (k, r, axis, top, { wall, metal }) => {
    const [hall, yard] = split(r, axis, 0.62);
    loadingDoors(k, k.gable(hall, 0, top - 6, 6, axis === 'x' ? 'y' : 'x', wall, metal), top - 2);
    k.round((yard.x0 + yard.x1) / 2, (yard.y0 + yard.y1) / 2, [[0, 0.14, TANK], [6, 0.14, 0x5f7f92], [8, 0.14, TANK], [13, 0.14, 0]], 0xeef2f3);
  },
];

// ---- halls, level 2 and up ----

type Hall = (k: BuildingKit, axis: Axis, along: Span, across: Span, top: number, level: number, density: number, style: PlantStyle) => void;

const HALLS: readonly Hall[] = [
  // Teeth.
  (k, axis, along, across, top, level, _density, { wall, metal }) => {
    const rise = level === 2 ? 8 : 9;
    const length = along[1] - along[0];
    const teeth = level === 2 ? Math.max(1, Math.round(length / 0.9)) : Math.max(2, Math.round(length / 0.55));
    const walls = k.sawtooth(rectOnAxis(axis, along, across), axis, { h: top - rise, teeth, rise, wall, roof: metal, glass: SKYLIGHT });
    loadingDoors(k, walls, top - rise);
  },
  // Barrel roofs side by side.
  (k, axis, along, across, top, level, _density, { wall, second, metal }) => {
    const rise = level === 2 ? 8 : 10;
    const bays = Math.max(1, Math.round((along[1] - along[0]) / (level === 2 ? 0.85 : 0.6)));
    const bay = (along[1] - along[0]) / bays;
    for (let i = 0; i < bays; i++) {
      const own: Span = [along[0] + bay * i, along[0] + bay * (i + 1)];
      loadingDoors(k, k.vault(rectOnAxis(axis, own, across), axis === 'x' ? 'y' : 'x', 0, top - rise, rise, i % 2 ? second : wall, metal), top - rise);
    }
  },
  // Flat roof with a raised strip of windows, and a covered conveyor.
  (k, axis, along, across, top, _level, density, { wall, second, metal }) => {
    const r = rectOnAxis(axis, along, across);
    loadingDoors(k, k.box(r, 0, top - 11, wall, metal), top - 11);
    const mid = (across[0] + across[1]) / 2;
    const half = (across[1] - across[0]) * 0.22;
    const strip = rectOnAxis(axis, [along[0] + 0.04, along[1] - 0.05], [mid - half, mid + half]);
    const walls = k.gable(strip, top - 11, 6, 6, axis, second, metal);
    for (const w of both(walls)) k.windows(w, 1.5, 5, 9, { pitch: 7, fill: 0.8, share: 1, lit: SKYLIGHT, dark: SKYLIGHT });
  },
  // Half a hall, half tanks.
  (k, axis, along, across, top, level, density, { wall, metal }) => {
    const length = along[1] - along[0];
    const cut = along[0] + length * (level === 2 ? 0.55 : 0.5);
    const rise = 7;
    const hall = rectOnAxis(axis, [along[0], cut], across);
    loadingDoors(k, k.sawtooth(hall, axis, { h: top - rise, teeth: Math.max(1, Math.round((cut - along[0]) / 0.5)), rise, wall, roof: metal, glass: SKYLIGHT }), top - rise);
    const width = across[1] - across[0];
    const radius = Math.min((along[1] - cut) * 0.44, width * 0.23, 0.34);
    const count = Math.max(1, Math.floor(width / (radius * 2.15)));
    const rows = Math.max(1, Math.floor((along[1] - cut) / (radius * 2.3)));
    for (let j = 0; j < rows; j++) for (let i = 0; i < count; i++) {
      const height = Math.max(11, top - 12) - (i % 2) * 4 + density * 3;
      tank(k, ...onAxis(axis, cut + ((along[1] - cut) * (j + 0.5)) / rows + 0.02, across[0] + (width * (i + 0.5)) / count), radius, height);
    }
  },
  // Blocks of different height with pipes over them.
  (k, axis, along, across, top, level, _density, { wall, second, metal }) => {
    const [back, front] = split(rectOnAxis(axis, along, across), axis, 0.45);
    const lower = Math.round(top * (level === 2 ? 0.55 : 0.52));
    const high = k.box(back, 0, top, second, metal);
    for (const w of both(high)) for (let vent = lower + 3; vent + 3 < top; vent += 6) k.patch(w, 0.14, 0.86, vent, vent + 2.6, VENT);
    loadingDoors(k, k.box(front, 0, lower, wall, metal), lower);
    const [fx, fy] = [front.x1 - front.x0, front.y1 - front.y0];
    for (const t of [0.3, 0.62]) {
      const x = axis === 'x' ? front.x0 + fx * 0.55 : front.x0 + fx * t;
      const y = axis === 'x' ? front.y0 + fy * t : front.y0 + fy * 0.55;
      const [bx, by] = axis === 'x' ? [front.x0, y] : [x, front.y0];
      k.line([k.point(bx, by, lower + 8), k.point(x, y, lower + 8), k.point(x, y, lower)], 0x3a4247, 4);
      k.line([k.point(bx, by, lower + 8), k.point(x, y, lower + 8), k.point(x, y, lower)], 0xcfd6d8, 2.4);
    }
  },
];

function stackCount(level: number, density: number, long: number, wide: boolean): number {
  // A full block has twelve one-tile factories: with two stacks each it is a forest of chimneys.
  let count = level === 3 || long === 1 ? 1 : 2;
  if (density === 2 && wide) count += long >= 4 ? 2 : 1;
  return count;
}

/** A row of stacks behind the hall, back to front. */
function stacks(k: BuildingKit, axis: Axis, along: number, [from, to]: Span, count: number, top: number, density: number, kind: number, flip: boolean): void {
  for (let i = 0; i < count; i++) {
    const offset = count === 1 ? (flip ? to - from - 0.4 : 0.12) : ((to - from - 0.28) * i) / (count - 1);
    const radius = density === 2 ? 0.125 : 0.1;
    // The highest one is not always at the same end.
    stack(k, ...onAxis(axis, along, from + 0.14 + offset), (i % 2 === 1) !== flip ? top - 8 : top, radius, kind);
  }
}

/** Always with bands near its mouth, which no other use has: red and white, brick with white, or steel with red. */
function stack(k: BuildingKit, x: number, y: number, top: number, r: number, kind: number): void {
  const [shaft, dark, light] = [[0xb9b4aa, STACK_RED, STACK_WHITE], [0x9c5140, 0x9c5140, STACK_WHITE], [0xaab3b8, STACK_RED, 0xaab3b8]][kind];
  const band = 6;
  k.chimney(x, y, [
    [0, r * (kind === 1 ? 1.12 : 1), shaft],
    [top - 4 * band, r * 0.86, dark],
    [top - 3 * band, r * 0.84, light],
    [top - 2 * band, r * 0.82, dark],
    [top - band, r * 0.8, light],
    [top, r * 0.8, 0],
  ], 0x2e2a28, 5);
}

function silo(k: BuildingKit, x: number, y: number, height: number): void {
  const r = 0.17;
  k.round(x, y, [[0, r, TANK], [height * 0.55, r, 0x5f7f92], [height * 0.68, r, TANK], [height, r, 0xb8c2c6], [height + 5, r * 0.35, 0]], 0xeef2f3);
}

function tank(k: BuildingKit, x: number, y: number, r: number, height: number): void {
  k.round(x, y, [[0, r, TANK], [height * 0.4, r, 0xc8643a], [height * 0.56, r, TANK], [height, r, 0xc3cbce], [height + 3, r * 0.4, 0]], 0xeef2f3, 8);
}

/** What stands on the hall of a dense plant: a block, a block with a pitched roof, two steps, or steel columns. */
function process(k: BuildingKit, axis: Axis, along: Span, across: Span, z: number, height: number, form: number, { second, metal, wall }: PlantStyle): void {
  const width = across[1] - across[0];
  if (form === 3) {
    const radius = Math.min(0.13, (along[1] - along[0]) * 0.42);
    const mid = (along[0] + along[1]) / 2;
    [0.24, 0.72].forEach((t, i) => {
      const top = z + height + 6 - i * 9;
      const [x, y] = onAxis(axis, mid, across[0] + width * t);
      k.round(x, y, [[z, radius, 0xc3cbce], [z + (top - z) * 0.45, radius, metal], [z + (top - z) * 0.52, radius, 0xd9dedf], [top - 4, radius, 0xb8c2c6], [top, radius * 0.5, 0]], 0xeef2f3, 7);
    });
    return;
  }
  const lower = form === 1 ? Math.round(height * 0.62) : 0;
  const blockAcross: Span = form === 1 ? [across[0], across[0] + width * 0.55] : across;
  if (form === 2) {
    const r = rectOnAxis(axis, along, across);
    vents(k, k.gable(r, z, height - 6, 8, axis === 'x' ? 'y' : 'x', second, metal), height - 6);
  } else {
    processBlock(k, rectOnAxis(axis, along, blockAcross), z, form === 4 ? height + 5 : height, second);
  }
  if (lower > 0) processBlock(k, rectOnAxis(axis, along, [blockAcross[1], across[1]]), z, lower, wall);
  badgeClearOfStacks(k, axis, along, blockAcross, 0.5, 0.25);
}

function vents(k: BuildingKit, walls: Walls, height: number): void {
  for (const w of both(walls)) for (let vent = 13; vent + 3 < height; vent += 7) k.patch(w, 0.12, 0.88, vent, vent + 3, VENT);
}

function processBlock(k: BuildingKit, r: FracRect, z: number, height: number, wall: number): void {
  vents(k, k.box(r, z, height, wall, 0x848c92), height);
}

/** Where the badge stands on the hall of each form, in parts of its length and width. */
const ROOF_SPOT = [[0.5, 0.2], [0.5, 0.2], [0.8, 0.5], [0.5, 0.2], [0.36, 0.25]] as const;

/** The middle of a roof can be right in front of a stack; its outer side is not. */
function badgeClearOfStacks(k: BuildingKit, axis: Axis, along: Span, across: Span, a = 0.5, b = 0.2): void {
  k.moveBadge(...onAxis(axis, along[0] + (along[1] - along[0]) * a, across[0] + (across[1] - across[0]) * b));
}

/** Dark plinth and loading doors on both walls, and a row of windows when the hall is high enough. */
function loadingDoors(k: BuildingKit, walls: Walls, height: number): void {
  for (const w of both(walls)) {
    k.patch(w, 0, 1, 0, 2, 0x5b4c40);
    const count = Math.max(1, Math.floor(w.tiles / 0.8));
    const half = Math.min(0.32, wallPx(w, 5.5));
    const doorTop = Math.min(12, height - 3);
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      k.patch(w, u - half, u + half, 0, doorTop, 0x4c5358);
      k.patch(w, u - half, u + half, Math.max(3, doorTop - 3), doorTop, HAZARD_YELLOW);
    }
    if (height > 22) k.windows(w, height - 8, height - 4, 1, HALL_WINDOWS);
    else if (height > 11 && count === 1) for (const from of [0.05, 0.5 + half + 0.05]) k.windows(w, 5, 9, 1, { ...HALL_WINDOWS, u0: from, u1: from + 0.4 - half });
  }
}

