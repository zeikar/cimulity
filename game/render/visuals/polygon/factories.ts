/** Recipes for factories: halls with metal roofs, loading doors with a yellow edge, and ringed stacks of four kinds from level 3. Pure. */

import { both, wallPx, type Axis, type BuildingKit, type RoundSection, type Wall, type Walls } from './buildingKit';
import { HAZARD, LOADING_DOOR, PLANT_PLINTH, PLANT_ROOFS, PLANT_WALLS, PLANT_WINDOWS, SKYLIGHT, STACKS, TANK, VENT } from '../style/buildingColors';
import { CONCRETE, CRATE, METAL_DARK, WHITE, WOOD } from '../style/sharedColors';
import { PLANT_YARD } from '../style/yardColors';
import type { FracRect } from './massingGeometry';
import { BOTH_SIDES, endSide, longAxis, longSide, lot, onAxis, rectOnAxis, split, type Span } from './recipeParts';
import { silhouetteTopPx, type ZoneLook } from './zoneLooks';

const HALL_WINDOWS = { ...PLANT_WINDOWS, pitch: 8, fill: 0.7 };

type PlantStyle = { wall: number; second: number; metal: number; variant: number; flip: boolean };

export function factory(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant, quarter, form } = look;
  const style: PlantStyle = {
    wall: PLANT_WALLS[quarter][variant % 4],
    second: PLANT_WALLS[quarter][(variant + 1) % 4],
    metal: PLANT_ROOFS[quarter],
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
  if (level >= 3) stacks(k, axis, 0.24, across, stackCount(level, density, long, wide), top, level, density, (variant >> 1) % 4, style.flip);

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
    // One less than there is room for: a street can be on this side too, and its loading door must be seen.
    const count = Math.max(1, Math.min(wanted, Math.floor(crossLength / 0.42) - 1));
    for (let i = 0; i < count; i++) silo(k, ...onAxis(axis, long - 0.3, across[0] + 0.22 + i * 0.42), [22, 32, 42][density] + (i % 2) * 4);
  }
}

// ---- level 1 ----

type Shed = (k: BuildingKit, r: FracRect, axis: Axis, top: number, style: PlantStyle) => void;

const SHEDS: readonly Shed[] = [
  (k, r, axis, top, { wall }) => loadingDoors(k, k.gable(r, 0, top - 5, 5, axis, wall, PLANT_ROOFS[1]), top),
  (k, r, axis, top, { wall, metal }) => {
    // Under the arch there is room for a higher door.
    for (const w of both(k.vault(r, axis, 0, 5, top - 5, wall, metal))) loadingWall(k, w, w.side === endSide(axis) ? 12 : 8);
  },
  // A workshop beside a yard with crates.
  (k, r, axis, top, { wall, second }) => {
    const [hall, yard] = split(r, axis, 0.6);
    loadingDoors(k, k.box(hall, 0, top, wall, PLANT_ROOFS[1]), top);
    k.flat(yard, 0, PLANT_YARD.base);
    const [x, y] = [yard.x1 - 0.12, yard.y1 - 0.14];
    k.prop({ x0: x - 0.16, y0: y - 0.34, x1: x, y1: y - 0.18 }, 0, 6, second, CRATE);
    k.prop({ x0: x - 0.18, y0: y - 0.12, x1: x, y1: y + 0.06 }, 0, 8, WOOD, CRATE);
  },
  (k, r, axis, top, { wall, metal }) => loadingDoors(k, k.wedge(r, 0, top - 6, top + 1, axis, wall, metal), top - 5),
  // A shed and a tank, which stands clear of the door.
  (k, r, axis, top, { wall, metal }) => {
    const [hall, yard] = split(r, axis, 0.62);
    loadingDoors(k, k.gable(hall, 0, top - 6, 6, axis === 'x' ? 'y' : 'x', wall, metal), top - 2);
    const [x, y] = axis === 'x' ? [(yard.x0 + yard.x1) / 2, yard.y0 + 0.16] : [yard.x0 + 0.16, (yard.y0 + yard.y1) / 2];
    k.round(x, y, [[0, 0.14, TANK.body], [6, 0.14, TANK.band], [8, 0.14, TANK.body], [13, 0.14, 0]], TANK.cap);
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
    k.rim(r, top - 11, CONCRETE, metal);
    const mid = (across[0] + across[1]) / 2;
    const half = (across[1] - across[0]) * 0.22;
    const strip = rectOnAxis(axis, [along[0] + 0.04, along[1] - 0.05], [mid - half, mid + half]);
    const walls = k.gable(strip, top - 11, 6, 6, axis, second, metal);
    for (const w of both(walls)) k.windows(w, 1.5, 5, 9, { pitch: 7, fill: 0.8, share: 1, lit: SKYLIGHT, dark: SKYLIGHT });
  },
  // Half a hall, half tanks, and in front of them a loading dock: they would hide the doors of the hall.
  (k, axis, along, across, top, level, density, { wall, second, metal }) => {
    const length = along[1] - along[0];
    const cut = along[0] + length * (level === 2 ? 0.55 : 0.5);
    const rise = 7;
    const hall = rectOnAxis(axis, [along[0], cut], across);
    loadingDoors(k, k.sawtooth(hall, axis, { h: top - rise, teeth: Math.max(1, Math.round((cut - along[0]) / 0.5)), rise, wall, roof: metal, glass: SKYLIGHT }), top - rise, [longSide(axis)]);
    const width = across[1] - across[0];
    const radius = Math.min((along[1] - cut) * 0.44, width * 0.23, 0.34);
    const count = Math.max(1, Math.floor(width / (radius * 2.15)));
    const rows = Math.max(1, Math.floor((along[1] - cut) / (radius * 2.3)));
    for (let j = 0; j < rows; j++) for (let i = 0; i < count; i++) {
      const height = Math.max(11, top - 12) - (i % 2) * 4 + density * 3;
      const [a, b] = [cut + ((along[1] - cut) * (j + 0.5)) / rows + 0.02, across[0] + (width * (i + 0.5)) / count];
      if (j < rows - 1 || i < count - 1) tank(k, ...onAxis(axis, a, b), radius, height);
      else loadingDoors(k, k.box(rectOnAxis(axis, [a - radius * 0.9, along[1]], [b - radius * 0.9, across[1]]), 0, 12, second, metal), 12);
    }
  },
  // Blocks of different height with pipes over them.
  (k, axis, along, across, top, level, _density, { wall, second, metal }) => {
    const [back, front] = split(rectOnAxis(axis, along, across), axis, 0.45);
    const lower = Math.round(top * (level === 2 ? 0.55 : 0.52));
    const high = k.box(back, 0, top, second, metal);
    for (const w of both(high)) for (let vent = lower + 3; vent + 3 < top; vent += 6) k.patch(w, 0.14, 0.86, vent, vent + 2.6, VENT);
    k.rim(back, top, CONCRETE, metal);
    loadingDoors(k, k.box(front, 0, lower, wall, metal), lower);
    k.rim(front, lower, CONCRETE, metal);
    const [fx, fy] = [front.x1 - front.x0, front.y1 - front.y0];
    for (const t of [0.3, 0.62]) {
      const x = axis === 'x' ? front.x0 + fx * 0.55 : front.x0 + fx * t;
      const y = axis === 'x' ? front.y0 + fy * t : front.y0 + fy * 0.55;
      const [bx, by] = axis === 'x' ? [front.x0, y] : [x, front.y0];
      k.line([k.point(bx, by, lower + 8), k.point(x, y, lower + 8), k.point(x, y, lower)], METAL_DARK, 4);
      k.line([k.point(bx, by, lower + 8), k.point(x, y, lower + 8), k.point(x, y, lower)], WHITE, 2.4);
    }
  },
];

/** Few and stout. A full block has twelve one-tile factories: with two stacks each it is a forest of chimneys. */
function stackCount(level: number, density: number, long: number, wide: boolean): number {
  if (level < 5 || long === 1) return 1;
  return density === 2 && wide && long >= 4 ? 3 : 2;
}

/** Kinds of stacks, as in STACKS, and which kind stands beside each: never two red and white ones, or two columns. */
const [BRICK, STEEL, COLUMN] = [1, 2, 3];
const BESIDE = [STEEL, BRICK, STEEL, STEEL] as const;

/** A row of stacks behind the hall, back to front. A single one tells the level: slim with one pair of rings at level 3, then stout with two. */
function stacks(k: BuildingKit, axis: Axis, along: number, [from, to]: Span, count: number, top: number, level: number, density: number, kind: number, flip: boolean): void {
  // Not at the outer ends of a wide lot: a pair stands together.
  const reach = Math.min(to - from - 0.28, count * 0.5);
  const start = from + 0.14 + (flip ? 0 : to - from - 0.28 - reach);
  const radius = density > 0 ? 0.135 : level === 3 ? 0.095 : count === 1 ? 0.13 : 0.11;
  for (let i = 0; i < count; i++) {
    const at = count === 1 ? from + 0.14 + (flip ? to - from - 0.4 : 0.12) : start + (reach * i) / (count - 1);
    const pairs = level === 3 ? 1 : 2;
    // The highest one is not always at the same end.
    if (i !== (flip ? count - 1 : 0)) {
      const own = BESIDE[kind];
      // Of steel it is a low vent, which only just looks over the hall.
      stack(k, ...onAxis(axis, along, at), own === STEEL ? Math.round(top * 0.8) : top - 8, own === STEEL ? radius * 0.7 : radius, own, 1);
    } else if (kind === COLUMN) {
      column(k, ...onAxis(axis, along, at), top - 4, radius * 1.15, pairs);
      // It has no mouth, so a thin pipe beside it smokes: smoke says that there are workers.
      const inwards = at < (from + to) / 2 ? 0.2 : -0.2;
      k.chimney(...onAxis(axis, along, at + inwards), [[0, 0.04, STACKS[STEEL][0]], [top, 0.04, 0]], METAL_DARK, 3);
    } else stack(k, ...onAxis(axis, along, at), top, radius, kind, pairs);
  }
}

/** Rings near the top, which no other use has. */
function rings(top: number, pairs: number, kind: number, radius: (i: number) => number): RoundSection[] {
  const [, dark, light] = STACKS[kind];
  return Array.from({ length: 2 * pairs }, (_, i): RoundSection => [top - (2 * pairs - i) * 6, radius(i), i % 2 ? light : dark]);
}

function stack(k: BuildingKit, x: number, y: number, top: number, r: number, kind: number, pairs: number): void {
  k.chimney(x, y, [[0, r * (kind === BRICK ? 1.12 : 1), STACKS[kind][0]], ...rings(top, pairs, kind, (i) => r * (0.86 - i * 0.015)), [top, r * 0.8, 0]], METAL_DARK, 5);
}

/** A tall tank, round on top. */
function column(k: BuildingKit, x: number, y: number, top: number, r: number, pairs: number): void {
  k.round(x, y, [[0, r, STACKS[COLUMN][0]], ...rings(top, pairs, COLUMN, () => r), [top, r * 0.5, 0]], TANK.cap);
}

function silo(k: BuildingKit, x: number, y: number, height: number): void {
  const r = 0.17;
  k.round(x, y, [[0, r, TANK.body], [height * 0.55, r, TANK.band], [height * 0.68, r, TANK.body], [height, r, TANK.top], [height + 5, r * 0.35, 0]], TANK.cap);
}

function tank(k: BuildingKit, x: number, y: number, r: number, height: number): void {
  k.round(x, y, [[0, r, TANK.body], [height * 0.4, r, TANK.rust], [height * 0.56, r, TANK.body], [height, r, TANK.top], [height + 3, r * 0.4, 0]], TANK.cap, 8);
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
      k.round(x, y, [[z, radius, TANK.top], [z + (top - z) * 0.45, radius, metal], [z + (top - z) * 0.52, radius, TANK.body], [top - 4, radius, TANK.top], [top, radius * 0.5, 0]], TANK.cap, 7);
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
  vents(k, k.box(r, z, height, wall, PLANT_ROOFS[2]), height);
  k.rim(r, z + height, CONCRETE, PLANT_ROOFS[2]);
}

/** Where the badge stands on the hall of each form, in parts of its length and width. */
const ROOF_SPOT = [[0.5, 0.2], [0.5, 0.2], [0.8, 0.5], [0.5, 0.2], [0.36, 0.25]] as const;

/** The middle of a roof can be right in front of a stack; its outer side is not. */
function badgeClearOfStacks(k: BuildingKit, axis: Axis, along: Span, across: Span, a = 0.5, b = 0.2): void {
  k.moveBadge(...onAxis(axis, along[0] + (along[1] - along[0]) * a, across[0] + (across[1] - across[0]) * b));
}

function loadingDoors(k: BuildingKit, walls: Walls, height: number, sides = BOTH_SIDES): void {
  for (const w of both(walls)) loadingWall(k, w, height, sides.includes(w.side));
}

/** Loading doors at the street, and on any other side air vents in their places. A row of windows when the hall is high enough. */
function loadingWall(k: BuildingKit, w: Wall, height: number, hasDoors = true): void {
  k.patch(w, 0, 1, 0, 2, PLANT_PLINTH);
  const count = Math.max(1, Math.floor(w.tiles / 0.8));
  const half = Math.min(0.32, wallPx(w, 5.5));
  if (height > 22) k.windows(w, height - 8, height - 4, 1, HALL_WINDOWS);
  else if (height > 11 && count === 1) for (const from of [0.05, 0.5 + half + 0.05]) k.windows(w, 5, 9, 1, { ...HALL_WINDOWS, u0: from, u1: from + 0.4 - half });
  const doorTop = Math.min(12, height - 3);
  const places = Array.from({ length: count }, (_, i) => (i + 0.5) / count);
  for (const u of places) for (const z of [2.5, 5, 7.5]) if (z + 1.4 < doorTop) k.patch(w, u - half * 0.9, u + half * 0.9, z, z + 1.4, VENT);
  if (hasDoors) k.atStreet(w.side, () => {
    for (const u of places) {
      k.patch(w, u - half, u + half, 0, doorTop, LOADING_DOOR);
      k.patch(w, u - half, u + half, Math.max(3, doorTop - 3), doorTop, HAZARD);
    }
  });
}

