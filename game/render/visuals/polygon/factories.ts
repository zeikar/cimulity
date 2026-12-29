/** Recipes for factories: halls with metal roofs and loading doors with a yellow edge, ringed stacks of four kinds from level 3, and one of five trades from level 4. Pure. */

import { both, inset, wallPx, type Axis, type BuildingKit, type RoundSection, type Side, type Wall, type Walls } from './buildingKit';
import { ASSEMBLY_WALL, HALL_ROOFS, HAZARD, KETTLE, LOADING_DOOR, LOG, PLANT_PLINTH, PLANT_ROOFS, PLANT_WALLS, PLANT_WINDOWS, SKYLIGHT, SOLAR, STACKS, TANK, VENT, WHEAT } from '../style/buildingColors';
import { CONCRETE, CRATE, METAL_DARK, WHITE, WOOD } from '../style/sharedColors';
import { LIGHT, inShade, ink } from '../style/tone';
import { PLANT_YARD } from '../style/yardColors';
import type { FracRect, Point } from './massingGeometry';
import { BOTH_SIDES, endSide, longAxis, longSide, lot, onAxis, onCircle, rectOnAxis, split, type Span } from './recipeParts';
import { FACTORY_LEVEL, silhouetteTopPx, type ZoneLook } from './zoneLooks';

const HALL_WINDOWS = { ...PLANT_WINDOWS, pitch: 8, fill: 0.7 };

type PlantStyle = { wall: number; second: number; metal: number; variant: number; flip: boolean };

export function factory(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant, quarter, form } = look;
  const style: PlantStyle = {
    wall: PLANT_WALLS[quarter][variant % 4],
    second: PLANT_WALLS[quarter][(variant + 1) % 4],
    metal: level === 1 ? PLANT_ROOFS[quarter] : HALL_ROOFS[form],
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

  // A strip behind the hall for the stacks.
  const stackStrip = level >= 3 ? 0.34 : 0;
  if (level >= 3) stacks(k, axis, 0.24, across, stackCount(level, density, long, wide), top, level, density, (variant >> 1) % 4, style.flip);
  const along: Span = [0.1 + stackStrip, long - 0.1];
  // Its height stays below the stacks at every level; the forms fill it differently.
  const hallTop = level === 2 ? top : [0, 0, 0, 26, 31, 35][level] + density * 9;
  if (level < FACTORY_LEVEL) {
    HALLS[form](k, axis, along, across, hallTop, level, style);
    if (level === 3) badgeClearOfStacks(k, axis, along, across, ...ROOF_SPOT[form]);
    return;
  }
  TRADES[form](k, axis, along, across, hallTop, level === 5, density, style);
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

type Hall = (k: BuildingKit, axis: Axis, along: Span, across: Span, top: number, level: number, style: PlantStyle) => void;

const HALLS: readonly Hall[] = [
  // Teeth.
  (k, axis, along, across, top, level, { wall, metal }) => {
    const rise = level === 2 ? 8 : 9;
    const length = along[1] - along[0];
    const teeth = level === 2 ? Math.max(1, Math.round(length / 0.9)) : Math.max(2, Math.round(length / 0.55));
    const walls = k.sawtooth(rectOnAxis(axis, along, across), axis, { h: top - rise, teeth, rise, wall, roof: metal, glass: SKYLIGHT });
    loadingDoors(k, walls, top - rise);
  },
  (k, axis, along, across, top, level, style) => barrels(k, axis, along, across, top, level === 2 ? [8, 0.85] : [10, 0.6], style, BOTH_SIDES),
  // Flat roof with a raised strip of windows, and a covered conveyor.
  (k, axis, along, across, top, _level, { wall, second, metal }) => {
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
  (k, axis, along, across, top, level, { wall, second, metal }) => {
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
      const height = Math.max(11, top - 12) - (i % 2) * 4;
      const [a, b] = [cut + ((along[1] - cut) * (j + 0.5)) / rows + 0.02, across[0] + (width * (i + 0.5)) / count];
      if (j < rows - 1 || i < count - 1) tank(k, ...onAxis(axis, a, b), radius, height);
      else loadingDoors(k, k.box(rectOnAxis(axis, [a - radius * 0.9, along[1]], [b - radius * 0.9, across[1]]), 0, 12, second, metal), 12);
    }
  },
  // Blocks of different height with pipes over them.
  (k, axis, along, across, top, level, { wall, second, metal }) => {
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

/** Barrel roofs side by side. `frontDoors`: the sides with loading doors of the last one, whose end wall can be hidden. */
function barrels(k: BuildingKit, axis: Axis, along: Span, across: Span, top: number, [rise, width]: Span, { wall, second, metal }: PlantStyle, frontDoors: readonly Side[]): void {
  const bays = Math.max(1, Math.round((along[1] - along[0]) / width));
  const bay = (along[1] - along[0]) / bays;
  for (let i = 0; i < bays; i++) {
    const own: Span = [along[0] + bay * i, along[0] + bay * (i + 1)];
    loadingDoors(k, k.vault(rectOnAxis(axis, own, across), crossAxis(axis), 0, top - rise, rise, i % 2 ? second : wall, metal), top - rise, i < bays - 1 ? [longSide(axis)] : frontDoors);
  }
}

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

function tank(k: BuildingKit, x: number, y: number, r: number, height: number): void {
  k.round(x, y, [[0, r, TANK.body], [height * 0.4, r, TANK.rust], [height * 0.56, r, TANK.body], [height, r, TANK.top], [height + 3, r * 0.4, 0]], TANK.cap, 8);
}

// ---- trades, level 4 and up: a hall, and one big thing that tells what is made there ----

/** Of what stands before a hall on more than one tile. */
const APRON = 0.46;

type Trade = (k: BuildingKit, axis: Axis, along: Span, across: Span, top: number, isGrown: boolean, density: number, style: PlantStyle) => void;

/** In the order of FACTORIES, which names them in tile info. */
const TRADES: readonly Trade[] = [
  // Machine works: a gear on the wall, and a yellow gantry crane over the apron.
  (k, axis, along, across, top, isGrown, density, style) => {
    const roomy = isRoomy(along);
    const hall: Span = [along[0], along[1] - (roomy ? APRON : 0)];
    // On a block only the wall at its end is as wide as the gear.
    if (density > 0) gear(k, block(k, axis, hall, across, top - 9, density, style), endSide(axis));
    if (roomy) HALLS[0](k, axis, besideBlock(hall, density), across, top, 5, style);
    if (density === 0) {
      const r = rectOnAxis(axis, hall, across);
      // On one tile the teeth run along the wide side, or their roofs would not be seen.
      if (!roomy) loadingDoors(k, k.sawtooth(r, crossAxis(axis), { h: top - 7, teeth: 2, rise: 7, wall: style.wall, roof: style.metal, glass: SKYLIGHT }), top - 7);
      badgeClearOfStacks(k, axis, hall, across, ...ROOF_SPOT[0]);
      gear(k, k.walls(r, 0, top - 7), (roomy ? longSide : endSide)(axis));
    }
    if (roomy) crane(k, axis, along[1] - 0.14, across, isGrown);
  },
  // Brewery: copper kettles on a low brewhouse before the barrel roofs.
  (k, axis, along, across, top, isGrown, density, style) => {
    const roomy = isRoomy(along);
    const cut = roomy ? along[1] - 0.5 : along[0];
    const low = top - 13;
    const house = rectOnAxis(axis, [cut, along[1]], across);
    if (roomy) {
      if (density > 0) block(k, axis, [along[0], cut], across, top - 9, density, style);
      barrels(k, axis, besideBlock([along[0], cut], density), across, top, [10, 0.6], style, [longSide(axis)]);
      if (density === 0) badgeClearOfStacks(k, axis, [along[0], cut], across, ...ROOF_SPOT[1]);
    }
    if (!roomy && density > 0) block(k, axis, along, across, low, density, style);
    else {
      loadingDoors(k, k.box(house, 0, low, style.wall, style.metal), low);
      k.rim(house, low, CONCRETE, style.metal);
      // The one corner that no kettle covers.
      if (!roomy) badgeClearOfStacks(k, axis, along, across, 0.95, 0.04);
    }
    const width = across[1] - across[0];
    const count = Math.round(width / 0.45) - (isGrown ? 0 : 1);
    for (let i = 0; i < count; i++) kettle(k, ...onAxis(axis, (cut + along[1]) / 2, across[0] + (width * (i + 0.5)) / count), low, top + 8);
  },
  // Sawmill, of timber in every quarter: a pile of logs, and a yellow chute from the roof.
  (k, axis, along, across, top, isGrown, density, style) => {
    const timber = { ...style, wall: WOOD, second: WOOD };
    const roomy = isRoomy(along);
    const hall: Span = [along[0], along[1] - (roomy ? APRON : 0)];
    const hallAcross: Span = [across[0], roomy ? across[1] : across[0] + 0.42];
    if (density > 0) block(k, axis, hall, hallAcross, top - 11, density, timber);
    if (roomy || density === 0) HALLS[2](k, axis, besideBlock(hall, density), hallAcross, top, 5, timber);
    if (density === 0) badgeClearOfStacks(k, axis, hall, hallAcross, ...ROOF_SPOT[2]);
    if (!roomy) {
      logs(k, axis, [along[0] + 0.05, along[1]], hallAcross[1] + 0.02, isGrown ? 3 : 2);
      return;
    }
    // On a wide lot it leaves one loading door free.
    logs(k, crossAxis(axis), [across[0] + 0.05, Math.min(across[1], across[0] + 1.1)], hall[1] + 0.03, isGrown ? 3 : 2);
    chute(k, axis, hall[1], along[1], across[0] + 0.2, top - 12);
  },
  // Grain mill: a row of cream silos under one bridge, and a low hall before it.
  (k, axis, along, across, top, isGrown, density, { wall, metal }) => {
    const width = across[1] - across[0];
    const count = Math.round(width / (isRoomy(along) ? 0.4 : 0.27));
    const radius = width / count / 2;
    const middle = along[0] + radius;
    const high = top + (isGrown ? 8 : 0) + density * 14;
    for (let i = 0; i < count; i++) k.round(...onAxis(axis, middle, across[0] + radius * (2 * i + 1)), [[0, radius, TANK.body], [high, radius, 0]], TANK.cap);
    wheat(k, onCircle(...onAxis(axis, middle, across[1] - radius), radius)(0.45, high - 17));
    const low = Math.round(top * 0.45);
    k.box(rectOnAxis(axis, [middle - 0.08, middle + 0.08], [across[0] + 0.05, across[1] - 0.05]), high, 6, WHITE, metal);
    k.moveBadge(...onAxis(axis, middle, across[0] + 0.1));
    // One gable over a deep hall would be a large bare roof.
    const depth = along[1] - along[0] - radius * 2;
    const gables = Math.max(1, Math.round(depth / 0.75));
    for (let i = 0; i < gables; i++) {
      const own: Span = [along[1] - (depth * (gables - i)) / gables, along[1] - (depth * (gables - i - 1)) / gables];
      loadingDoors(k, k.gable(rectOnAxis(axis, own, across), 0, low, 7, crossAxis(axis), wall, metal), low, i < gables - 1 ? [longSide(axis)] : BOTH_SIDES);
    }
  },
  // Assembly hall: long, pale and flat with one stripe, and solar panels on half of the roof, then on all of it. A dense one has a higher hall behind it: with more stripes it would be an office.
  (k, axis, along, across, top, isGrown, density, { second, metal }) => {
    const hall = (r: FracRect, height: number, doors: readonly Side[]) => {
      const walls = k.box(r, 0, height, ASSEMBLY_WALL, metal);
      for (const w of both(walls)) k.patch(w, 0, 1, height - 15, height - 10, second);
      loadingDoors(k, walls, height, doors);
      k.rim(r, height, WHITE, metal);
      solarPanels(k, r, height, isGrown ? 1 : 0.5);
    };
    if (density === 0) {
      hall(rectOnAxis(axis, along, across), top - 6, BOTH_SIDES);
      badgeClearOfStacks(k, axis, along, across);
      return;
    }
    // One tile is wider than it is long.
    const step = isRoomy(along) ? axis : crossAxis(axis);
    const [back, front] = split(rectOnAxis(axis, along, across), step, 0.5);
    hall(back, top - 6 + density * 14, [longSide(step)]);
    if (step === axis) badgeClearOfStacks(k, axis, [along[0], (along[0] + along[1]) / 2], across);
    // As high as at low density.
    hall(front, top - 6 - density * 9, BOTH_SIDES);
  },
];

const isRoomy = ([from, to]: Span): boolean => to - from > 1;
const crossAxis = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');

/** Logs along `axis`, `count` of them side by side from `from` on, and one less in each row above. */
function logs(k: BuildingKit, axis: Axis, [back, front]: Span, from: number, count: number): void {
  const r = 2.3;
  const at = (along: number, across: number, z: number) => k.point(...onAxis(axis, along, across), z);
  for (let row = 0; row < count; row++) for (let i = 0; i < count - row; i++) {
    const [across, z] = [from + ((2 * i + row + 1) * r) / 32, r + row * r * 1.75];
    const body = [at(back, across, z), at(front, across, z)];
    k.line(body, ink(LOG.bark), 2 * r + 1.4);
    k.line(body, LOG.bark, 2 * r);
    k.poly(Array.from({ length: 10 }, (_, j) => at(front, across + (Math.cos(j * Math.PI / 5) * r) / 32, z + Math.sin(j * Math.PI / 5) * r)), LOG.end, true);
  }
}

/** A slanted trough from the roof of a hall down to its apron. */
function chute(k: BuildingKit, axis: Axis, from: number, to: number, across: number, z: number): void {
  const P = (along: number, side: number, up: number) => k.point(...onAxis(axis, along, across + side), up);
  const half = 0.07;
  k.solid([
    [[P(from, half, z), P(to, half, 2), P(to, half, 0), P(from, half, z - 3)], inShade(HAZARD, axis === 'x' ? LIGHT.left : LIGHT.right)],
    [[P(from, -half, z), P(to, -half, 2), P(to, half, 2), P(from, half, z)], HAZARD],
  ]);
}

/** An ear of wheat, painted on a silo. */
function wheat(k: BuildingKit, foot: Point): void {
  k.line([foot, { x: foot.x, y: foot.y - 10 }], WHEAT, 1.2);
  for (const side of [-1, 1]) for (const up of [4, 7.5, 11]) {
    const [cx, cy] = [foot.x + side * 1.9, foot.y - up];
    k.poly([{ x: cx - side * 1.6, y: cy + 1.6 }, { x: cx + side * 1.2, y: cy + 0.4 }, { x: cx + side * 0.9, y: cy - 2.4 }, { x: cx - side * 1, y: cy - 0.8 }], WHEAT);
  }
}

/** A toothed wheel on a plate, on the upper edge of a wall. */
function gear(k: BuildingKit, walls: Walls, side: Side): void {
  const w = side === 'SW' ? walls.sw : walls.se;
  const r = 7;
  const z = w.h - r + 0.5;
  const ring = (radius: (i: number) => number, n: number) => Array.from({ length: n }, (_, i) => {
    const angle = (i / n) * 2 * Math.PI;
    return w.at(0.5 + wallPx(w, Math.cos(angle) * radius(i)), z + Math.sin(angle) * radius(i));
  });
  k.poly(ring(() => r + 1.5, 20), inShade(METAL_DARK, w.shade), true);
  k.poly(ring((i) => (i % 4 < 2 ? r : r * 0.74), 40), inShade(HAZARD, w.shade));
  k.poly(ring(() => r * 0.32, 12), inShade(METAL_DARK, w.shade));
}

function crane(k: BuildingKit, axis: Axis, along: number, across: Span, isBusy: boolean): void {
  // High enough to leave the loading door behind it in sight.
  const height = 26;
  const post = (at: number) => k.prop(rectOnAxis(axis, [along - 0.04, along + 0.04], [at, at + 0.08]), 0, height, HAZARD, HAZARD);
  post(across[0]);
  if (isBusy) {
    const middle = (across[0] + across[1]) / 2;
    k.prop(rectOnAxis(axis, [along - 0.12, along + 0.12], [middle - 0.12, middle + 0.12]), 0, 7, WOOD, CRATE);
    k.line([k.point(...onAxis(axis, along, middle), 7), k.point(...onAxis(axis, along, middle), height)], METAL_DARK, 1.2);
  }
  post(across[1] - 0.08);
  k.prop(rectOnAxis(axis, [along - 0.06, along + 0.06], across), height, 4, HAZARD, HAZARD);
}

function kettle(k: BuildingKit, x: number, y: number, z: number, top: number): void {
  const r = 0.18;
  const lid = top - 9;
  k.round(x, y, [[z, r, KETTLE.body], [lid - 2, r, KETTLE.band], [lid, r, KETTLE.lid], [lid + 5, r * 0.8, KETTLE.lid], [top, r * 0.25, 0]], KETTLE.band, 8);
}

function solarPanels(k: BuildingKit, r: FracRect, z: number, share: number): void {
  const field = inset(r, 0.12);
  const [w, d] = [field.x1 - field.x0, field.y1 - field.y0];
  const [nx, ny] = [w, d].map((length) => Math.min(5, Math.max(1, Math.round(length / 0.28))));
  // Whole rows, across the longer side.
  const [columns, rows] = nx > ny ? [Math.ceil(nx * share), ny] : [nx, Math.ceil(ny * share)];
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const [x, y] = [field.x0 + (w / nx) * i, field.y0 + (d / ny) * j];
    k.flat({ x0: x + 0.03, y0: y + 0.03, x1: x + w / nx - 0.03, y1: y + d / ny - 0.03 }, z + 1, SOLAR.cell, true);
  }
}

/** Of the length of a dense plant: the part under its block. */
const BLOCK = 0.44;
const besideBlock = ([from, to]: Span, density: number): Span => [density > 0 ? from + BLOCK : from, to];

/** The back of a dense plant: a flat part `deck` high, and on it one plain block. The hall before it hides its foot, so it comes first. Returns the walls of the block. */
function block(k: BuildingKit, axis: Axis, along: Span, across: Span, deck: number, density: number, { wall, second, metal }: PlantStyle): Walls {
  const height = [0, 32, 46][density];
  const alongBlock: Span = [along[0], Math.min(along[1], along[0] + BLOCK)];
  const base = rectOnAxis(axis, alongBlock, across);
  loadingDoors(k, k.box(base, 0, deck, wall, metal), deck, along[1] - along[0] > 2 * BLOCK ? [longSide(axis)] : BOTH_SIDES);
  k.rim(base, deck, CONCRETE, metal);
  const acrossBlock: Span = [across[0] + 0.04, Math.min(across[1] - 0.04, across[0] + 1)];
  const r = rectOnAxis(axis, [alongBlock[0] + 0.03, alongBlock[1] - 0.03], acrossBlock);
  const walls = k.box(r, deck, height, second, metal);
  for (const w of both(walls)) for (let z = height - 9; z > 20; z -= 13) k.windows(w, z, z + 4, z, HALL_WINDOWS);
  k.rim(r, deck + height, CONCRETE, metal);
  badgeClearOfStacks(k, axis, alongBlock, acrossBlock);
  return walls;
}

/** Where the badge stands on the hall of each form, in parts of its length and width. */
const ROOF_SPOT = [[0.5, 0.2], [0.5, 0.2], [0.8, 0.5], [0.5, 0.2], [0.36, 0.25]] as const;

/** The middle of a roof can be right in front of a stack; its outer side is not. */
function badgeClearOfStacks(k: BuildingKit, axis: Axis, along: Span, across: Span, a = 0.5, b = 0.2): void {
  k.moveBadge(...onAxis(axis, along[0] + (along[1] - along[0]) * a, across[0] + (across[1] - across[0]) * b));
}

function loadingDoors(k: BuildingKit, walls: Walls, height: number, sides: readonly Side[] = BOTH_SIDES): void {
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

