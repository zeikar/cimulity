/** Recipes for homes: sloped roofs and small windows with warm light, in every form and quarter. Pure. */

import { both, inset, wallPx, type Axis, type BuildingKit, type Side, type Wall, type Walls, type WindowStyle } from './buildingKit';
import { HOME_CHIMNEY, HOME_DOORS, HOME_PAINT, HOME_PLINTH, HOME_ROOFS, HOME_SLATE, HOME_TOWER_WINDOWS, HOME_WALLS, HOME_WINDOWS } from '../style/buildingColors';
import { CREAM, FLOWERS, LAWN, LEAF, LEAF_2, POOL, SOIL, WHITE } from '../style/sharedColors';
import { inShade } from '../style/tone';
import { TERRACE } from '../style/yardColors';
import { screenToTileRaw } from '@/game/render/IsoTransform';
import type { FracRect } from './massingGeometry';
import { BOTH_SIDES, endSide, gardenDoor, longAxis, longSide, lot, onAxis, parapet, rectOnAxis, roundTree, split, type Span } from './recipeParts';
import { balcony, balconyColor, recess } from './balcony';
import { homeTowers } from './homeTowers';
import { WAY } from './roadDrawing';
import { isHomeTower, silhouetteTopPx, type ZoneLook } from './zoneLooks';

const STOREY = 12;

/** Houses that only one quarter has: painted and narrow at the harbour, in rows or as a pair of the usual form, with dormers in the garden quarter. */
type Special = 'painted' | 'paintedPair' | 'mansard';
type Place = Pick<ZoneLook, 'type' | 'level' | 'density' | 'quarter' | 'form'>;
const specialOf = ({ type, level, density, quarter, form }: Place): Special | undefined => {
  if (type !== 'residential' || level < 4 || density === 2) return undefined;
  if (quarter === 3 && form < 2) return 'painted';
  if (quarter === 3 && level === 4 && form === 4) return 'paintedPair';
  return quarter === 1 && MANSARD[form] ? 'mansard' : undefined;
};
/** By form, the rise of a roof with dormers. */
const MANSARD: Readonly<Partial<Record<number, number>>> = { 0: 12, 3: 16 };
/** These turn their gables to the street. */
export const isPainted = (look: Place): boolean => ['painted', 'paintedPair'].includes(specialOf(look) ?? '');

type HomeStyle = { top: number; wall: number; second: number; roof: number; door: number; form: number; flip: boolean; variant: number; dense: boolean; special?: Special; street?: Axis };

/** Which way a home on a square lot lies. */
export const isHomeFlipped = ({ variant, form }: Pick<ZoneLook, 'variant' | 'form'>): boolean => ((variant >> 1) + form) % 2 === 1;

export function homes(k: BuildingKit, look: ZoneLook): void {
  const { level, density, w, h, variant, quarter, form } = look;
  const special = specialOf(look);
  const style: HomeStyle = {
    top: silhouetteTopPx(look),
    wall: HOME_WALLS[quarter][variant % 4],
    second: HOME_WALLS[quarter][(variant + 1 + (variant >> 3)) % 4],
    roof: special === 'mansard' && form === 0 ? HOME_SLATE : HOME_ROOFS[quarter][(variant >> 2) % 4],
    door: HOME_DOORS[(variant * 5 + 1) % 4],
    form,
    flip: isHomeFlipped(look),
    variant,
    dense: density > 0,
    special,
    street: look.street,
  };
  if (level < 5) house(k, look, style);
  else if (isHomeTower(look)) homeTowers(k, w, h, { ...style, quarter });
  else if (density === 2) smallTower(k, style);
  else if (density === 1 && Math.min(w, h) >= 2) courtyardFlats(k, w, h, style);
  else if (density === 0 && form === 0 && !special) terrace(k, w, h, style);
  else flats(k, lot(w, h, density === 1 ? 0.1 : 0.13), 0, style, density === 0 ? 4 : 6);
}

// ---- houses, levels 1 to 4 ----

/** Length and width of a house on one tile, by level: a home fills more of its lot with every level. */
const HOUSE = [[0, 0], [0.44, 0.44], [0.54, 0.5], [0.64, 0.58], [0.72, 0.66]] as const;
/** Rows of windows tell the level: one, one with a chimney, two, three; level 5 has four. */
const FLOORS = [0, 1, 1, 2, 3];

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

  const draw = alongStreet(style.special === 'painted' ? paintedHouses : style.special === 'mansard' ? mansardHouse : HOUSE_FORMS[style.form]);
  if (!atFront) draw(k, axis, along, across, FLOORS[level], level, style);
  garden(k, axis, atFront ? [0.06, start] : [start + length, long - 0.06], short, !atFront, style);
  if (atFront) draw(k, axis, along, across, FLOORS[level], level, style);
}

/** What stands on the free end of the lot. `before` the house trees and bushes keep to the sides: in the middle they would hide the door. */
function garden(k: BuildingKit, axis: Axis, [from, to]: Span, short: number, before: boolean, { variant }: HomeStyle): void {
  const room = to - from;
  if (room < 0.12) return;
  const mid = (from + to) / 2;
  const kind = (variant * 7 + (variant >> 2)) % 5;
  if (kind === 0 && room > 0.3) {
    const pool = rectOnAxis(axis, [mid - 0.13, mid + 0.13], [short * 0.3, short * 0.3 + 0.36]);
    k.flat(inset(pool, -0.045), 0, WHITE, true);
    k.flat(pool, 0, POOL);
  } else if (kind === 1 && room > 0.3) {
    k.flat(rectOnAxis(axis, [mid - 0.15, mid + 0.15], [short * 0.24, short * 0.24 + 0.44]), 0, SOIL, true);
    for (const row of [0.08, 0.22, 0.36]) {
      k.line([0, 1].map((t) => { const [x, y] = onAxis(axis, mid - 0.11 + 0.22 * t, short * 0.24 + row); return k.point(x, y, 1); }), row === 0.22 ? LEAF_2.light : LEAF.light, 2.4);
    }
  } else if (kind === 2) {
    roundTree(k, ...onAxis(axis, mid, short * 0.24), Math.min(5.5, 4 + room * 4), LEAF_2);
    k.bush(...onAxis(axis, mid, short * 0.74), 0, 3.6);
  } else if (kind === 3) {
    for (const [i, across] of (before ? [0.24, 0.72] :[0.24, 0.4, 0.56, 0.72]).entries()) {
      k.bush(...onAxis(axis, mid, short * across), 0, 3);
      const { x, y } = k.point(...onAxis(axis, mid, short * across), 3.4);
      k.poly([{ x: x - 1.5, y }, { x, y: y - 1.2 }, { x: x + 1.5, y }, { x, y: y + 1.2 }], FLOWERS[(variant + i) % 4]);
    }
  } else {
    roundTree(k, ...onAxis(axis, mid, short * (before ? 0.24 : 0.64)), 5 + (variant % 3) * 0.5, LEAF);
  }
}

type HouseForm = (k: BuildingKit, axis: Axis, along: Span, across: Span, floors: number, level: number, style: HomeStyle) => void;

const other = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
const length = ([a, b]: Span): number => b - a;

function chimney(k: BuildingKit, x: number, y: number, top: number): void {
  k.prop({ x0: x - 0.055, y0: y - 0.055, x1: x + 0.055, y1: y + 0.055 }, 0, top, ...HOME_CHIMNEY);
}

/** The same houses in a row along the street, also where that runs across the lot. */
const alongStreet = (draw: HouseForm): HouseForm => (k, axis, along, across, floors, level, style) =>
  (style.street ?? axis) === axis ? draw(k, axis, along, across, floors, level, style) : draw(k, other(axis), across, along, floors, level, style);

/** One ridge along the lot; a front gable at level 4. */
const longHouse: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door }) => {
  const rise = [0, 8, 10, 11, 12][level];
  const eave = top - rise;
  const r = rectOnAxis(axis, along, across);
  if (level === 2 || level === 3) chimney(k, ...onAxis(axis, along[0] + 0.16, across[0] + length(across) * 0.3), top + 3);
  const walls = k.gable(r, 0, eave, rise, axis, wall, roof);
  const to = along[1] - length(along) * 0.12;
  const from = to - Math.min(0.62, length(along) * 0.45);
  const out = 0.1;
  const gable = level < 4 ? null : gableWall(k, r, axis, { from, to, out });
  const hasDoor = gable !== null && gableDoor(gable) !== null;
  houseWindows(k, walls, axis, floors, eave / floors, hasDoor ? [endSide(axis)] : BOTH_SIDES, door, gable ? { [longSide(axis)]: from - out } : {});
  if (!gable) return;
  k.frontGable(r, axis, { eave, mainRise: rise, roof, from, to, out, rise: 9, wall: second });
  frontGableWindows(k, gable, [0, 1, 2].map((floor) => 3 + (floor * eave) / floors), 0, door);
};

/** Two wings at a right angle, the one across the lot higher. */
const crossHouse: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door, flip }) => {
  const rise = [0, 9, 10, 12, 12][level];
  const eave = top - rise;
  const wide = length(along) * 0.52;
  const back = length(across) * 0.16;
  const own: Span = flip ? [along[1] - wide, along[1]] : [along[0], along[0] + wide];
  const r = rectOnAxis(axis, own, [across[0] - 0.04, across[1] + 0.05]);
  // One door at the long side: in the wing if the hedge would hide it here.
  const front = both(k.walls(r, 0, 0)).find(({ side }) => side === longSide(axis))!;
  const atMain = doorPlace(front, 0.5, wallPx(front, HOUSE_DOOR)) !== null;
  const long = [longSide(axis)];
  const end = [endSide(axis)];
  const main = (): void => {
    if (level === 2 || level === 3) chimney(k, ...onAxis(axis, own[0] + wide / 2, across[0] + 0.03), top + 3);
    houseWindows(k, k.gable(r, 0, eave, rise, other(axis), wall, roof), other(axis), floors, eave / floors, [...(flip ? end : []), ...(atMain ? long : [])], door);
  };
  const wing = (): void => {
    const beside: Span = flip ? [along[0], along[1] - wide + 0.02] : [along[0] + wide - 0.02, along[1]];
    // One storey lower where the house has two or more.
    const lower = level >= 3 ? eave - eave / floors + 2 : Math.max(7, eave - 2);
    const lowRect = rectOnAxis(axis, beside, [across[0] + back, across[1] - back * 0.4]);
    const wingFloors = Math.max(1, floors - 1);
    houseWindows(k, k.gable(lowRect, 0, lower, rise - 3, axis, level >= 3 ? second : wall, roof), axis, wingFloors, lower / wingFloors, [...(flip ? [] : end), ...(atMain ? [] : long)], door, flip ? { [longSide(axis)]: beside[1] - 0.07 } : {});
  };
  if (flip) { wing(); main(); } else { main(); wing(); }
};

/** Villa under a hipped roof, with a porch, and a balcony above it at level 4. */
const villa: HouseForm = (k, axis, along, across, floors, level, { top, wall, roof, door }) => {
  const rise = [0, 7, 9, 10, 11][level];
  const eave = top - rise;
  const r = rectOnAxis(axis, along, across);
  if (level === 2 || level === 3) chimney(k, ...onAxis(axis, along[0] + 0.12, across[0] + 0.1), top + 3);
  const walls = k.box(r, 0, eave, wall, roof);
  houseWindows(k, walls, 'y', floors, eave / floors, BOTH_SIDES, door);
  k.hip(r, eave, rise, roof, 0.05);
  // One porch, also on a corner, and the balcony on the other wall.
  for (const [streets, porch, side] of [[['SW', 'SW+SE'], walls.sw, walls.se], [['SE'], walls.se, walls.sw], [['away'], null, walls.se]] as const) k.atStreet(streets, () => {
    if (level >= 2 && porch) {
      k.poly([porch.at(0.08, 10), porch.at(0.92, 10), porch.at(0.92, 7, 0.13), porch.at(0.08, 7, 0.13)], CREAM, true);
      for (const u of [0.1, 0.5, 0.9]) k.line([porch.at(u, 7, 0.12), porch.at(u, 0, 0.12)], CREAM, 1.4);
    }
    if (level === 4) balcony(k, side, 0.3, 0.7, eave / floors + 0.5, { color: CREAM, out: 0.08 });
  });
};

/** Long house with a square tower on its corner. */
const towerHouse: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door, flip }) => {
  const [towerRise, rise] = [[0, 0], [6, 7], [8, 9], [10, 10], [11, 9]][level];
  const ridge = top - [0, 3, 4, 7, 5][level];
  const eave = ridge - rise;
  const r = rectOnAxis(axis, along, across);
  const size = Math.min(0.3, length(along) * 0.46);
  // At the back end it looks over the roof, at the front end it covers the corner.
  const [x, y] = flip ? onAxis(axis, along[1] - size + 0.03, across[1] - size + 0.06) : onAxis(axis, along[0] - 0.02, across[0] - 0.04);
  const t = { x0: x, y0: y, x1: x + size, y1: y + size };
  // The door is in the tower if that is where the hedge is open.
  const inTower = flip ? both(k.walls(t, 0, 0)).filter((w) => doorPlace(w, 0.5, 0.25) !== null).map(({ side }) => side) : [];
  const drawTower = (): void => {
    const body = top - towerRise;
    for (const side of both(k.box(t, 0, body, second, roof))) {
      for (let z = body - 9; z > 9; z -= 11) k.windows(side, z, z + 6, Math.round(z), { ...HOME_WINDOWS, u0: 0.2, u1: 0.8, pitch: 12 });
      const place = inTower.includes(side.side) ? doorPlace(side, 0.5, 0.25) : null;
      if (place === null) continue;
      slabs(k, side, place);
      doorOrWindow(k, side, place, 0.25 * side.tiles * 32, 8, 0, door);
    }
    k.hip(t, body, towerRise, inShade(roof, 0.88), 0.03);
  };
  if (!flip) drawTower();
  // The tower stands out from the walls and hides a little more of them than its width.
  houseWindows(k, k.gable(r, 0, eave, rise, axis, wall, roof), axis, floors, eave / floors, BOTH_SIDES.filter((side) => !inTower.includes(side)), door, flip ? { SW: x - 0.06, SE: y - 0.06 } : {});
  if (flip) drawTower();
};

/**
 * Wall and roof of the `i`th house of a row, never those of the one before. In two orders, one the reverse of the other: rows
 * side by side would look copied.
 */
const paintOf = (variant: number, i: number) => HOME_PAINT[(variant + (variant & 8 ? 3 : 2) * i) % HOME_PAINT.length];
const PAINTED_WINDOWS = { frame: WHITE, fill: 0.46 };

/** Two narrow houses wall to wall, with their gables to the street. */
const pairOfHouses: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door, flip, special, variant }) => {
  const painted = special === 'paintedPair';
  const paint = painted ? [paintOf(variant, 0), paintOf(variant, 1)] : [{ wall, roof }, { wall: second, roof: inShade(roof, 0.86) }];
  const middle = (along[0] + along[1]) / 2;
  const rise = [0, 7, 9, 11, 11][level];
  const lower = top - [0, 2, 3, 5, 4][level];
  const units: [Span, number][] = [
    [[along[0], middle], flip ? top : lower],
    [[middle, along[1]], flip ? lower : top],
  ];
  if (level === 2 || level === 3) chimney(k, ...onAxis(axis, middle, across[0] + 0.05), top + 2);
  units.forEach(([own, ridge], i) => {
    const eave = ridge - rise;
    const walls = k.gable(rectOnAxis(axis, own, across), 0, eave, rise, other(axis), paint[i].wall, paint[i].roof);
    houseWindows(k, walls, other(axis), floors, eave / floors, i === 1 ? BOTH_SIDES : [longSide(axis)], door, {}, painted ? PAINTED_WINDOWS : {});
  });
};

/** A row of narrow houses wall to wall, each in a colour and with a height of its own, with white gables to the street. */
const paintedHouses: HouseForm = (k, axis, along, across, floors, _level, style) => {
  const { top, door, variant, form, dense } = style;
  const count = Math.max(2, Math.round(length(along) / 0.6));
  const wide = length(along) / count;
  for (let i = 0; i < count; i++) {
    const own: Span = [along[0] + wide * i, along[0] + wide * (i + 1)];
    const { wall, roof } = paintOf(variant, i);
    const rise = 8 + 6 * wide;
    // One is as high as the state says.
    const lower = i === variant % count ? 0 : [0, 4, 1, 5, 2][(variant + i) % 5];
    const eave = top - 1 - rise - lower;
    const walls = k.gable(rectOnAxis(axis, own, across), 0, eave, rise, other(axis), wall, roof);
    const [front, side] = axis === 'x' ? [walls.sw, walls.se] : [walls.se, walls.sw];
    const storeys = dense ? Math.round(eave / STOREY) : floors;
    for (const w of i === count - 1 ? [front, side] : [front]) wallWindows(k, w, w === side ? 20 : 7 * i, storeys, eave / storeys, door, undefined, PAINTED_WINDOWS, !dense);
    gableFront(k, front, eave, rise, wall, GABLES[form]);
    k.windows(front, eave + 1.5, eave + 7, 40 + i, { ...HOME_WINDOWS, u0: 0.3, u1: 0.7, pitch: 30, fill: 4.4 / (wide * 32 * 0.4), frame: WHITE });
  }
};

/** Left halves of the gables of narrow houses, as parts of the wall and of the rise of the roof, which they must cover: a stair and a bell. */
const GABLES = [
  [[0, 0.4], [0.17, 0.4], [0.17, 0.74], [0.34, 0.74], [0.34, 1.06]],
  [[0, 0.3], [0.1, 0.42], [0.2, 0.78], [0.3, 0.98], [0.4, 1.1]],
] as const;

/** The front of a narrow house, a little before and above its roof, with a white edge. */
function gableFront(k: BuildingKit, w: Wall, eave: number, rise: number, wall: number, gable: (typeof GABLES)[number]): void {
  const front = (rim: number, out: number) => {
    const half = [[0, 0] as const, ...gable].map(([u, part], i): [number, number] => [u + wallPx(w, rim), i ? eave + rise * part - rim : eave - 2]);
    return [...half, ...half.map(([u, z]): [number, number] => [1 - u, z]).reverse()].map(([u, z]) => w.at(u, z, out));
  };
  k.poly(front(0, 0), WHITE, true);
  k.poly(front(0, 0.045), inShade(WHITE, w.shade));
  k.poly(front(1.7, 0.045), inShade(wall, w.shade));
}

/** A plain house: the roof is the thing to see. */
const mansardHouse: HouseForm = (k, axis, along, across, floors, _level, { top, wall, roof, door, form }) => {
  const r = rectOnAxis(axis, along, across);
  const rise = MANSARD[form] ?? 0;
  const eave = top - rise;
  houseWindows(k, k.box(r, 0, eave, wall, roof), axis, floors, eave / floors, BOTH_SIDES, door);
  mansardRoof(k, r, eave, rise, roof);
};

/** A steep roof with a flat top, and white dormers on both slopes in sight. */
function mansardRoof(k: BuildingKit, r: FracRect, z: number, rise: number, roof: number): void {
  const slope = 0.15;
  k.mansard(inset(r, -0.03), z, rise, slope + 0.03, roof, inShade(roof, 0.86));
  for (const w of both(k.walls(r, z, 0))) {
    const count = Math.max(1, Math.round(w.tiles / 0.6));
    for (let i = 0; i < count; i++) {
      const mid = w.along((i + 0.5) / count);
      const [axis, front] = w.side === 'SW' ? ['x', r.y1] as const : ['y', r.x1] as const;
      const box = k.prop(rectOnAxis(axis, [mid - 0.085, mid + 0.085], [front - 0.17, front - 0.03]), z + 2.5, 7, WHITE, inShade(roof, 0.8));
      k.windows(axis === 'x' ? box.sw : box.se, 1.2, 5.8, 60 + i, { ...HOME_WINDOWS, pitch: 30, fill: 0.6 });
    }
  }
}

const HOUSE_FORMS: readonly HouseForm[] = [longHouse, crossHouse, villa, towerHouse, pairOfHouses];

/** Half the width of the door of a house, in px. */
const HOUSE_DOOR = 2.5;
/** A hedge may cover so much of a door, in tiles: 1 px. */
const SLIP = 1 / 32;

/**
 * The place nearest to `u` for a door, `half` its width as a part of the wall, where the hedge along the street is open: in the
 * middle of every tile. Null if there is none between `from` and `to`, in tiles: the rest of the wall is hidden.
 */
function doorPlace(w: Wall, u: number, half: number, from = -Infinity, to = Infinity): number | null {
  const [first, last] = [w.along(0), w.along(1)].sort((a, b) => a - b);
  const reach = half * w.tiles;
  const places: number[] = [];
  for (let tile = Math.floor(first); tile < last; tile++) {
    const low = Math.max(first, from, tile + WAY[0] - SLIP) + reach;
    const high = Math.min(last, to, tile + WAY[1] + SLIP) - reach;
    if (low <= high) places.push(Math.min(high, Math.max(low, w.along(u))));
  }
  if (places.length === 0) return null;
  const best = places.reduce((a, b) => (Math.abs(b - w.along(u)) < Math.abs(a - w.along(u)) ? b : a));
  return (best - w.along(0)) / (w.along(1) - w.along(0));
}

/** Windows on both walls of a house with its ridge along `axis`, and doors on these `sides` of it. `hidden`: from there on, in tiles, something stands before the wall. */
function houseWindows(k: BuildingKit, walls: Walls, axis: Axis, floors: number, storey: number, sides: readonly Side[], door: number, hidden: Partial<Record<Side, number>> = {}, look: Partial<WindowStyle> = {}): void {
  for (const w of both(walls)) wallWindows(k, w, w.side === endSide(axis) ? 20 : 0, floors, storey, sides.includes(w.side) ? door : null, hidden[w.side], look);
}

/** Windows beside a door, unless there is no room for one. */
function windowsBeside(k: BuildingKit, w: Wall, z0: number, z1: number, row: number, u0: number, u1: number, style: Partial<WindowStyle>): void {
  if (u1 - u0 >= wallPx(w, 3)) k.windows(w, z0, z1, row, { ...HOME_WINDOWS, ...style, u0, u1 });
}

/** At a street a door, and on any other side one of glass to the garden. A small window if the wall never has a door. `half` its width and its height are in px. */
function doorOrWindow(k: BuildingKit, w: Wall, u: number, half: number, top: number, row: number, door: number | null): void {
  const px = wallPx(w, half);
  if (door === null) {
    k.windows(w, 3, top - 0.5, row + 50, { ...HOME_WINDOWS, u0: u - px, u1: u + px, pitch: 2 * half, fill: 0.8 });
    return;
  }
  gardenDoor(k, w, u, half, top);
  k.atStreet(w.side, () => k.patch(w, u - px, u + px, 0, top, door));
}

/** Light on slabs in the shadow of their house, which lies below them. */
const SHADOWED = 0.88;

/**
 * Slabs before a door, as far as the edge of its tile: a terrace towards the garden, or the way to the street. The garden itself
 * cannot go on with them: it stays at its place when the city is turned, and the doors of the house do not.
 */
function slabs(k: BuildingKit, w: Wall, u: number): void {
  const { x, y } = screenToTileRaw(w.at(u, 0).x, w.at(u, 0).y);
  const across = w.side === 'SW' ? y : x;
  const out = Math.ceil(across) - across;
  const half = wallPx(w, 4.5);
  const [from, to] = [Math.max(0, u - half), Math.min(1, u + half)];
  k.poly([w.at(from, 0, 0.02), w.at(to, 0, 0.02), w.at(to, 0, out), w.at(from, 0, out)], inShade(TERRACE.base, w.side === 'SW' ? 1 : SHADOWED));
}

/** `look`: of its windows. */
function wallWindows(k: BuildingKit, w: Wall, firstRow: number, floors: number, storey: number, door: number | null, hidden?: number, look: Partial<WindowStyle> = {}, hasSlabs = true): void {
  const high = Math.min(storey - 3, 10);
  const half = wallPx(w, HOUSE_DOOR);
  const place = door === null ? null : doorPlace(w, 0.5, half, undefined, hidden);
  const at = place ?? 0.5;
  windowsBeside(k, w, 3, high, firstRow, 0, at - 0.05 - half, { pitch: 10, ...look });
  windowsBeside(k, w, 3, high, firstRow + 1, at + 0.05 + half, 1, { pitch: 10, ...look });
  if (place !== null && hasSlabs) slabs(k, w, place);
  doorOrWindow(k, w, at, HOUSE_DOOR, Math.min(8, storey - 1), firstRow, place === null ? null : door);
  for (let floor = 1; floor < floors; floor++) k.windows(w, storey * floor + 3, storey * floor + high, firstRow + floor + 1, { ...HOME_WINDOWS, ...look });
}

/** The wall of a front gable. */
const gableWall = (k: BuildingKit, r: FracRect, axis: Axis, { from, to, out }: { from: number; to: number; out: number }): Wall => (axis === 'y'
  ? k.walls({ ...r, y0: from, y1: to, x1: r.x1 + out }, 0, 0).se
  : k.walls({ ...r, x0: from, x1: to, y1: r.y1 + out }, 0, 0).sw);

/** Half the width of the door in a front gable, as a part of its wall. */
const GABLE_DOOR = 0.13;
const gableDoor = (wall: Wall): number | null => doorPlace(wall, 0.29, GABLE_DOOR);

/** Windows in a front gable, and a door at a street; `sills` has one height per floor. */
function frontGableWindows(k: BuildingKit, wall: Wall, sills: number[], unit: number, door: number): void {
  const place = gableDoor(wall);
  const at = place ?? 0.29;
  sills.forEach((z, floor) => {
    const row = unit * 7 + floor;
    if (floor > 0) {
      k.windows(wall, z, z + 6, row, { ...HOME_WINDOWS, u0: 0.08, u1: 0.92, pitch: 9 });
    } else {
      if (place !== null) slabs(k, wall, place);
      doorOrWindow(k, wall, at, GABLE_DOOR * wall.tiles * 32, 9, row, place === null ? null : door);
      const [u0, u1] = at <= 0.5 ? [at + 0.21, 0.95] : [0.05, at - 0.21];
      windowsBeside(k, wall, z, z + 6, row, u0, u1, { pitch: 12 });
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
  const storey = eave / 4;
  // The gables cover the long wall.
  wallWindows(k, axis === 'x' ? walls.se : walls.sw, 20, 4, storey, door);
  // Two on every tile, with their doors side by side where the hedge is open.
  const units = 2 * long;
  for (let i = 0; i < units; i++) {
    const from = along[0] + (length(along) * i) / units;
    const to = along[0] + (length(along) * (i + 1)) / units;
    k.frontGable(r, axis, { eave, mainRise: rise, roof, from, to, out: 0.001, rise: 10, wall: i % 2 ? second : wall });
    frontGableWindows(k, gableWall(k, r, axis, { from, to, out: 0.001 }), [0, 1, 2, 3].map((floor) => 3 + floor * storey), i, door);
  }
}

/** A block of flats on `r`, from `z0` to the top. `step` is how far its lower parts stay behind, in storeys of 4 px. */
function flats(k: BuildingKit, r: FracRect, z0: number, style: HomeStyle, step: number): void {
  const { top, wall, second, roof, form, flip } = style;
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, flip);
  const storeys = (walls: Walls, h: number, row: number, color = wall) => homeStoreys(k, walls, row, Math.max(1, Math.round(h / STOREY)), { ...style, wall: color });
  const firstRow = z0 > 0 ? 3 : 0;
  /** Walls up to `under` below `ridge`. */
  const body = (rect: FracRect, ridge: number, under: number, color: number) =>
    storeys(k.box(rect, z0, ridge - under - z0, color, roof), ridge - under - z0, firstRow, color);

  if (style.special === 'painted') {
    const [x, y]: Span[] = [[r.x0, r.x1], [r.y0, r.y1]];
    alongStreet(paintedHouses)(k, axis, axis === 'x' ? x : y, axis === 'x' ? y : x, 4, 5, style);
  } else if (style.special === 'mansard') {
    const rise = MANSARD[form] ?? 0;
    body(r, top, rise, wall);
    mansardRoof(k, r, top - rise, rise, roof);
  } else if (form === 0) {
    body(r, top, 12, wall);
    k.mansard(r, top - 12, 12, 0.16, roof, inShade(roof, 0.8));
  } else if (form === 1) {
    // Two houses, the one in front a few storeys lower.
    const [back, front] = split(r, axis, 0.52);
    const lower = top - step * 4;
    body(back, top, 11, wall);
    k.hip(back, top - 11, 11, roof, 0.03);
    body(front, lower, 10, second);
    k.hip(front, lower - 10, 10, inShade(roof, 0.88), 0.03);
  } else if (form === 2) {
    // A round tower with a pointed roof on the corner towards the viewer.
    const main = { ...r, x1: r.x1 - 0.07, y1: r.y1 - 0.07 };
    const shoulder = top - step * 2 - 6;
    body(main, shoulder, 9, wall);
    k.mansard(main, shoulder - 9, 9, 0.13, roof, inShade(roof, 0.8));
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
    parapet(k, r, deck, CREAM, LAWN);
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

/** An L of two wings round a garden at the front corner. Painted gables look at the garden, not at the street: from there a house as deep as a wing is a bare grid of windows. */
function courtyardFlats(k: BuildingKit, w: number, h: number, look: HomeStyle): void {
  const style = { ...look, street: undefined };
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

/** High homes on one tile, where no tower with a garden fits: on a base with a roof garden, or straight on the grass of the lot, which no lawn may cover: shadows lie below everything drawn here. */
function smallTower(k: BuildingKit, style: HomeStyle): void {
  const { wall, form } = style;
  const onBase = form === 0 || form === 1 || form === 4;
  const base = lot(1, 1, 0.09);
  const baseH = onBase ? 3 * STOREY : 0;
  if (onBase) {
    const color = form === 1 ? style.second : wall;
    homeStoreys(k, k.box(base, 0, baseH, color, LAWN), 0, 3, { ...style, wall: color });
    parapet(k, base, baseH, CREAM, LAWN);
  }
  flats(k, { x0: 0.14, y0: 0.14, x1: 0.8, y1: 0.8 }, baseH, style, 6);
  k.bush(base.x1 - 0.16, base.y1 - 0.16, baseH, 4.5);
  // On the ground they would hide the doors.
  if (!onBase) return;
  k.bush(base.x1 - 0.5, base.y1 - 0.14, baseH, 4.5);
  k.bush(base.x1 - 0.14, base.y1 - 0.55, baseH, 4.5);
}

/** So much of both walls the round tower on the corner of a block hides, in tiles. */
const CORNER_TOWER = 0.283;

/** Rows of windows; how the wall between them looks depends on the look. The ground floor has the doors. Only dense homes have balconies that stand out. */
function homeStoreys(k: BuildingKit, walls: Walls, firstRow: number, count: number, { variant, form, door, wall, second, dense }: HomeStyle): void {
  const kind = dense ? 'balconies' : (variant + form) % 3 === 1 ? 'bays' : 'plain';
  const color = balconyColor(wall);
  /** One stack of balconies, at the corner or away from it: a wall without bare parts turns to a chequerboard from afar. */
  const atCorner = (variant + form) % 3 !== 1;
  const column = (w: Wall): Span => {
    const wide = Math.min(0.5, wallPx(w, 24));
    return (w.side === 'SW') === atCorner ? [0.95 - wide, 0.95] : [0.05, 0.05 + wide];
  };
  const groundFloor = (w: Wall, z: number): void => {
    // A staircase for every tile, where the hedge along the street is open.
    const stairs = Math.max(1, Math.round(w.tiles));
    const hidden = form === 2 ? Math.max(w.along(0), w.along(1)) - CORNER_TOWER : Infinity;
    const half = form === 2 ? 2.5 : 3;
    for (let n = 0; n < stairs; n++) {
      const place = doorPlace(w, (n + 0.5) / stairs, wallPx(w, half), undefined, hidden);
      const at = place ?? (n + 0.5) / stairs;
      windowsBeside(k, w, z + 4, z + 9, 100 + n, n / stairs, at - 0.1 / stairs, {});
      windowsBeside(k, w, z + 4, z + 9, 110 + n, at + 0.1 / stairs, (n + 1) / stairs, {});
      // Shadows lie below all that is drawn here, and those of dense homes are large.
      if (place !== null && !dense) slabs(k, w, place);
      doorOrWindow(k, w, at, half, 9, 120 + n, place === null ? null : door);
    }
  };
  const row = (w: Wall, i: number, z: number): void => {
    const at = firstRow + i;
    if (at === 0) {
      k.patch(w, 0, 1, 0, 2, HOME_PLINTH);
      groundFloor(w, z);
      return;
    }
    if (kind === 'balconies') {
      const [from, to] = column(w);
      k.windows(w, z + 1, z + 9, at, { ...HOME_TOWER_WINDOWS, fill: 0.55, pitch: 9, u0: from + 0.02, u1: to - 0.02 });
      balcony(k, w, from, to, z, { color, out: 0.08, seed: variant * 30 + at });
      // The rest of a longer wall has small windows, with bare wall between them and the balconies.
      const rest = 0.95 - (to - from) - 0.3;
      if (rest > 0.1) k.windows(w, z + 3.5, z + 9.5, at + 60, { ...HOME_TOWER_WINDOWS, fill: 0.42, pitch: 11, u0: from > 0.05 ? 0.05 : 0.95 - rest, u1: from > 0.05 ? 0.05 + rest : 0.95 });
    } else if (kind === 'plain') {
      k.windows(w, z + 3, z + 9.5, at, { ...HOME_WINDOWS, fill: 0.42, pitch: 10 });
      if (i % 3 === 0) k.patch(w, 0, 1, z, z + 1.4, CREAM);
    } else {
      // Bays on one half of the wall.
      k.windows(w, z + 3, z + 9.5, at, { ...HOME_WINDOWS, fill: 0.45, u0: 0, u1: 0.46 });
      k.patch(w, 0.52, 0.94, z, z + 11, second);
      k.windows(w, z + 4, z + 10.5, at + 60, { ...HOME_WINDOWS, fill: 0.7, u0: 0.54, u1: 0.92 });
    }
  };
  for (const w of both(walls)) {
    if (dense) recess(k, w, ...column(w), firstRow === 0 ? w.h / count : 0, wall);
    for (let i = 0; i < count; i++) row(w, i, (w.h / count) * i);
  }
}
