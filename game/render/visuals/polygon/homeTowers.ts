/**
 * Recipes for High homes on two tiles or more: slim towers in a garden. The form gives the masses, the quarter the walls, the
 * balconies and what stands on the roof: a drum on a brick one, a garden on a white one, arches and tiles on an ochre one, a
 * lantern room and pools on a painted one. Balconies all the way up tell all of them from the towers of the offices. Pure.
 */

import { DECK, HOME_PLINTH, HOME_TOWER_WALLS, HOME_TOWER_WINDOWS as WINDOWS } from '../style/buildingColors';
import { CREAM, LAWN, LEAF, LEAF_2, POOL, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { BALCONY_OUT, BALCONY_PAST, balcony, plants, recess } from './balcony';
import { ROUND_SHADE_FROM, both, hash01, inset, mix, wallPx, type Axis, type BuildingKit, type Side, type Wall, type Walls } from './buildingKit';
import type { FracRect, Point } from './massingGeometry';
import { ROUND_WALLS, endSide, gardenDoor, isGardenDoorLit, longAxis, onAxis, onCircle, parapet, rectOnAxis, roundTree, split, type Span } from './recipeParts';
import { FORMS, skyscraperClass } from './zoneLooks';

const STOREY = 12;

type TowerStyle = { top: number; wall: number; roof: number; door: number; form: number; quarter: number; variant: number };

/** [across, along] in tiles by class: slimmer than an office tower, so that a high one hides little. */
const FOOT = [[0.62, 0.86], [0.64, 1.1], [0.98, 0.98], [1.03, 1.03], [1.15, 1.15]] as const;

/** What the towers of a lot stand on, the one behind first. A long lot has room for two. */
export function towerFeet(w: number, h: number, flip: boolean): FracRect[] {
  const axis = longAxis(w, h, flip);
  const [long, short] = [Math.max(w, h), Math.min(w, h)];
  const [across, along] = FOOT[skyscraperClass(w, h)];
  const side = (short - across) * 0.46;
  const starts = long >= 3 ? [0.24, long - along - 0.26] : [(long - along) * 0.46];
  return starts.map((from) => rectOnAxis(axis, [from, from + along], [side, side + across]));
}

/** The corners of a lot two tiles deep belong to the trees, so much along each side. `planTowerLawn` keeps clear of them. */
export const TREE_ROOM = 0.4;

export function homeTowers(k: BuildingKit, w: number, h: number, { flip, ...look }: Omit<TowerStyle, 'wall'> & { flip: boolean }): void {
  const axis = longAxis(w, h, flip);
  const [long, short] = [Math.max(w, h), Math.min(w, h)];
  const [first, second] = towerFeet(w, h, flip);
  const walls = HOME_TOWER_WALLS[look.quarter];
  // Two of one form can stand across the street from each other, so the paint does not go with the form alone.
  const build = (r: FracRect, form: number, top: number) => TOWERS[form](k, r, axis, { ...look, form, top, wall: walls[(form + look.variant) % walls.length] });
  build(first, look.form, look.top);
  if (second) build(second, (look.form + 2) % FORMS, Math.round(look.top * 0.46));
  // In front of the walls, so they cannot lie on the ground like the rest of the garden.
  if (short === 1) {
    roundTree(k, ...onAxis(axis, 0.62, 0.76), 5.2, LEAF_2);
    // On the other side it would be right before the door of the narrow wall.
    roundTree(k, ...onAxis(axis, long - 0.28, 0.24), 6, LEAF);
    return;
  }
  // On a larger lot the corners are for a pool, and the trees stand between the ways to the doors.
  const trees = short === 2 ? [[w - 0.24, 0.24], [0.24, h - 0.24], [w - 0.26, h - 0.24]] : [[w - 0.2, 1.15], [1.15, h - 0.2], [w - 1.15, h - 0.2]];
  for (const [i, [x, y]] of trees.entries()) roundTree(k, x, y, 5.2 + i * 0.4, i === 1 ? LEAF_2 : LEAF);
}

/** What the towers of one quarter have in common, whatever their masses. */
type Taste = {
  /** Px from the roof below it to the top of the crown. */
  rise: number;
  /** Of the balconies. */
  rail: (wall: number) => number;
  /** On one wall, before its floors. */
  ground?: (k: BuildingKit, w: Wall, s: TowerStyle) => void;
  /** Balconies and windows of one floor of one wall. */
  floor: (k: BuildingKit, w: Wall, z: number, floor: number, s: TowerStyle) => void;
  /** Of the balcony round a floor of a round tower: from where to where, as `onCircle` has it. */
  ring: (floor: number) => Span;
  /** On the highest roof. */
  crown: (k: BuildingKit, r: FracRect, z: number, s: TowerStyle, isRound: boolean) => void;
  /** On a lower one. */
  terrace: (k: BuildingKit, r: FracRect, z: number, s: TowerStyle) => void;
};
type Tower = (k: BuildingKit, r: FracRect, axis: Axis, s: TowerStyle) => void;

/** Whole storeys in a height. */
const countOf = (h: number): number => Math.max(1, Math.round(h / STOREY));
const storeyOf = (w: Wall): number => w.h / countOf(w.h);
const widthOf = (w: Wall): number => w.tiles * 32;
const middle = (r: FracRect): [number, number] => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
const narrow = (r: FracRect): number => Math.min(r.x1 - r.x0, r.y1 - r.y0);

/** One mass with its floors, from `z0` to `z1`. `id` tells its windows and plants from those of the others, `hidden` how much of which wall another one covers. */
function body(k: BuildingKit, r: FracRect, z0: number, z1: number, s: TowerStyle, id = 0, hidden?: { side: Side; to: number }): void {
  const { ground, floor } = TASTES[s.quarter];
  const walls = k.box(r, z0, z1 - z0, s.wall, s.roof);
  for (const w of both(walls)) ground?.(k, w, s);
  for (let i = z0 === 0 ? 1 : 0; i < countOf(z1 - z0); i++) for (const w of both(walls)) {
    const z = storeyOf(w) * i;
    if (w.side !== hidden?.side || z0 + z + STOREY > hidden.to) floor(k, w, z, id + i, s);
  }
  if (z0 === 0) groundFloor(k, walls, s);
}

/** A row of small windows, or balcony doors that reach the floor. */
function row(k: BuildingKit, w: Wall, z: number, id: number, u0: number, u1: number, doors = false, frame?: number): void {
  k.windows(w, z + (doors ? 0.5 : 3.6), z + (doors ? 9 : 9.4), id, { ...WINDOWS, u0, u1, fill: doors ? 0.5 : 0.44, pitch: doors ? 9 : 10, frame });
}

function groundFloor(k: BuildingKit, walls: Walls, { door }: TowerStyle): void {
  for (const w of both(walls)) {
    k.patch(w, 0, 1, 0, 2, HOME_PLINTH);
    row(k, w, 0, 0, 0.06, 0.36);
    row(k, w, 0, 1, 0.64, 0.94);
    const half = wallPx(w, 4);
    gardenDoor(k, w, 0.5, 4, 8.5);
    k.atStreet(w.side, () => {
      k.patch(w, 0.5 - half, 0.5 + half, 0, 8.5, door);
      // The porch.
      balcony(k, w, 0.5 - half * 1.7, 0.5 + half * 1.7, 9.2, { color: WHITE });
    });
  }
}

const TOWERS: readonly Tower[] = [
  // One slab.
  (k, r, _axis, s) => {
    const { rise, crown } = TASTES[s.quarter];
    body(k, r, 0, s.top - rise, s);
    crown(k, r, s.top - rise, s, false);
  },
  // Two of different heights on one ground floor.
  (k, r, axis, s) => {
    const { rise, crown, terrace, rail } = TASTES[s.quarter];
    const base = STOREY + 2;
    body(k, r, 0, base, s);
    k.rim(r, base, rail(s.wall), LAWN);
    const [back, front] = [split(r, axis, 0.45)[0], split(r, axis, 0.55)[1]];
    const lower = Math.round(s.top * 0.7);
    body(k, back, base, s.top - rise, s, 100, { side: endSide(axis), to: lower });
    crown(k, back, s.top - rise, s, false);
    body(k, front, base, lower, s, 200);
    terrace(k, front, lower, s);
  },
  // Round, with a balcony round every floor.
  (k, r, _axis, s) => {
    const { rise, ring, rail, crown } = TASTES[s.quarter];
    const [x, y] = middle(r);
    const radius = narrow(r) * 0.5;
    const eave = s.top - rise;
    const count = countOf(eave);
    const storey = eave / count;
    k.roundBody(x, y, [[0, radius, s.wall], [storey, radius, inShade(s.wall, 0.86)], [eave, radius, 0]], s.roof);
    const at = onCircle(x, y, radius);
    const half = 0.12 / radius / 2;
    for (let i = 0; i < count; i++) {
      roundWindows(k, x, y, radius, storey * i, i, radius > 0.4 ? 5 : 3);
      if (i > 0) ringBalcony(k, x, y, radius + BALCONY_OUT * 0.8, storey * i, s.variant * 50 + i, rail(s.wall), ring(i), s.quarter === 1);
      // The first balcony is its porch.
      if (i === 0) for (const [side, turn, light] of ROUND_WALLS) {
        const opening = [at(turn + half, 9), at(turn - half, 9), at(turn - half, 0), at(turn + half, 0)];
        k.poly(opening, inShade(CREAM, light));
        k.glassPoly([at(turn + half * 0.7, 8), at(turn - half * 0.7, 8), at(turn - half * 0.7, 0.8), at(turn + half * 0.7, 0.8)], inShade(WINDOWS.dark, light), light, 1, isGardenDoorLit(k, side));
        k.atStreet(side, () => k.poly(opening, inShade(s.door, light)));
      }
    }
    // The round roof lies in the middle of a lot that may be long.
    crown(k, { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius }, eave, s, true);
  },
  // Steps back twice.
  (k, r, axis, s) => {
    const { rise, crown, terrace } = TASTES[s.quarter];
    let z = 0;
    const parts = [1, 0.74, 0.48];
    parts.forEach((part, i) => {
      const own = part === 1 ? r : split(r, axis, part)[0];
      const to = Math.round((s.top - rise) * [0.5, 0.76, 1][i]);
      body(k, own, z, to, s, i * 100);
      if (i === 2) crown(k, own, to, s, false);
      // Only the part before the next step.
      else terrace(k, split(own, axis, parts[i + 1] / part)[1], to, s);
      z = to;
    });
  },
  // Two wings at a right angle, the one in front lower, and a garden between them on the entrance hall.
  (k, r, axis, s) => {
    const { rise, crown, terrace, rail } = TASTES[s.quarter];
    const base = STOREY * 2 + 2;
    body(k, r, 0, base, s);
    k.rim(r, base, rail(s.wall), LAWN);
    const [back, rest] = split(r, axis, 0.52);
    const [front, garden] = split(rest, axis === 'x' ? 'y' : 'x', 0.56);
    body(k, back, base, s.top - rise, s, 100);
    crown(k, back, s.top - rise, s, false);
    const lower = Math.round(s.top * 0.58);
    body(k, front, base, lower, s, 200);
    terrace(k, front, lower, s);
    k.bush(...middle(garden), base, narrow(garden) * 13);
  },
];

/** A flat roof inside a raised rim, on a square or a round body. */
function deckOn(k: BuildingKit, r: FracRect, z: number, rim: number, floor: number, isRound: boolean): void {
  if (!isRound) return parapet(k, r, z, rim, floor);
  const [x, y] = middle(r);
  const radius = narrow(r) / 2;
  k.round(x, y, [[z - 2, radius * 1.05, rim], [z, radius * 1.05, 0]], rim, 10);
  k.round(x, y, [[z, radius * 0.86, rim], [z, radius * 0.86, 0]], floor, 10);
}

/** A wooden drum on legs. */
function drum(k: BuildingKit, x: number, y: number, z: number, radius: number, lid: number): void {
  const leg = radius * 0.62;
  for (const [dx, dy] of [[-leg, -leg], [leg, -leg], [-leg, leg], [leg, leg]]) k.line([k.point(x + dx, y + dy, z), k.point(x + dx, y + dy, z + 5)], WOOD_DARK, 1.4);
  k.round(x, y, [[z + 4, radius, WOOD], [z + 8, radius, WOOD_DARK], [z + 9, radius, WOOD], [z + 13, radius * 1.14, lid], [z + 18, 0.01, 0]], lid, 7);
}

/** Bushes along the two front edges of a roof. */
function edgeBushes(k: BuildingKit, r: FracRect, z: number, size: number): void {
  for (const [x, y] of [[r.x1 - 0.1, r.y0 + 0.16], [r.x0 + 0.16, r.y1 - 0.1], [r.x1 - 0.1, r.y1 - 0.1]]) k.bush(x, y, z, size);
}

function pool(k: BuildingKit, r: FracRect, z: number): void {
  k.flat(r, z, POOL);
  // Its water lies lower than the rim.
  k.line([k.point(r.x0, r.y1, z), k.point(r.x0, r.y0, z), k.point(r.x1, r.y0, z)], inShade(POOL, 0.6), 1.2);
}

/** An opening with a round top from `a` to `b` on a wall, straight or round, 9.5 px high from `z` up. */
const arch = (at: (t: number, z: number) => Point, a: number, b: number, z: number): Point[] =>
  [at(b, z), ...Array.from({ length: 7 }, (_, i) => at((a + b) / 2 + ((b - a) / 2) * Math.cos((Math.PI * i) / 6), z + 5.5 + 4 * Math.sin((Math.PI * i) / 6))), at(a, z)];

/** Balconies in the middle of a brick wall, over the door, and a window on both sides if there is room. */
const stackOf = (w: Wall): Span => { const half = Math.min(0.32, wallPx(w, 6)); return [0.5 - half, 0.5 + half]; };
/** A loggia at the outer end of an ochre wall. */
const loggiaOf = (w: Wall): Span => { const wide = Math.min(0.88, wallPx(w, 15)); return w.side === 'SW' ? [0.06, 0.06 + wide] : [0.94 - wide, 0.94]; };
/** So much of a painted wall, from the front corner, has a white band on every floor. */
const bandOf = (w: Wall): number => (widthOf(w) < 18 ? 0.6 : 0.5);

const TILE_CREAM = 0xf9deb2;
const brickRail = (wall: number): number => mix(wall, CREAM, 0.42);

const TASTES: readonly Taste[] = [
  // Old brick: cream bands, and a top that steps in under a water drum.
  {
    rise: 27,
    rail: brickRail,
    ground(k, w, s) {
      recess(k, w, ...stackOf(w), 0, s.wall);
      for (let z = storeyOf(w) * 3; z < w.h - 3; z += storeyOf(w) * 3) k.patch(w, 0, 1, z - 1.2, z + 1.2, CREAM);
    },
    floor(k, w, z, floor, { variant, wall }) {
      const [from, to] = stackOf(w);
      row(k, w, z, floor, from + 0.02, to - 0.02, true);
      if (widthOf(w) > 24) for (const [i, u0, u1] of [[1, 0.02, from - 0.02], [2, to + 0.02, 0.98]]) row(k, w, z, floor + i * 400, u0, u1);
      balcony(k, w, from, to, z, { color: brickRail(wall), out: 0.08, seed: variant * 100 + floor * 2 + (w.side === 'SW' ? 0 : 1) });
    },
    ring: () => [0.34, 0.66],
    crown(k, r, z, s, isRound) {
      deckOn(k, r, z, CREAM, DECK.gravel, isRound);
      const [x, y] = middle(r);
      const step = inset(r, narrow(r) * 0.18);
      if (isRound) k.roundBody(x, y, [[z, narrow(step) / 2, s.wall], [z + 9, narrow(step) / 2, 0]], s.wall);
      else for (const w of both(k.box(step, z, 9, s.wall, s.wall))) row(k, w, -1, 900, 0.08, 0.92);
      deckOn(k, step, z + 9, CREAM, DECK.gravel, isRound);
      drum(k, x, y, z + 9, Math.min(0.17, narrow(step) * 0.42), s.roof);
    },
    terrace: (k, r, z) => parapet(k, r, z, CREAM, DECK.gravel),
  },
  // White garden: the balconies change sides from floor to floor, each with its hedge, and a garden on the roof.
  {
    rise: 15,
    rail: () => WHITE,
    floor(k, w, z, floor) {
      const past = BALCONY_PAST / w.tiles;
      const atLeft = (w.side === 'SW') === (floor % 2 === 0);
      row(k, w, z, floor, atLeft ? 0.03 : 0.42, atLeft ? 0.58 : 0.97, true);
      // Round the front corner the two of every other floor meet.
      const [u0, u1] = atLeft ? [-past * (w.side === 'SW' ? 1 : 2), 0.6] : [0.4, 1 + past * (w.side === 'SW' ? 2 : 1)];
      balcony(k, w, u0, u1, z, { color: WHITE, joined: floor % 2 === 1 });
      hedge(k, floor, (u1 - u0) * widthOf(w), (t, height) => w.at(u0 + (u1 - u0) * t, z + height, BALCONY_OUT));
    },
    ring: (floor) => (floor % 2 === 0 ? [0, 0.62] : [0.38, 1]),
    crown(k, r, z, s, isRound) {
      deckOn(k, r, z, WHITE, LAWN, isRound);
      const [x, y] = middle(r);
      const size = narrow(r) * 0.2;
      const hut = { x0: x - size * 1.3, y0: y - size * 1.3, x1: x + size * 0.7, y1: y + size * 0.7 };
      for (const w of both(k.box(hut, z, 8, WHITE, s.roof))) k.windows(w, 1, 6.5, 900, { ...WINDOWS, pitch: 9, fill: 0.6 });
      k.hip(hut, z + 8, 7, s.roof, 0.05);
      edgeBushes(k, isRound ? inset(r, narrow(r) * 0.13) : r, z, 4.4);
    },
    terrace(k, r, z) {
      parapet(k, r, z, WHITE, LAWN);
      edgeBushes(k, r, z, 4);
    },
  },
  // Terracotta: loggias, and a floor of arches under a low roof of tiles.
  {
    rise: 27,
    rail: () => TILE_CREAM,
    ground: (k, w, s) => recess(k, w, ...loggiaOf(w), storeyOf(w), inShade(s.wall, 0.86)),
    floor(k, w, z, floor, { variant }) {
      const [from, to] = loggiaOf(w);
      row(k, w, z, floor, from + 0.02, to - 0.02, true);
      balcony(k, w, from, to, z, { color: TILE_CREAM, out: 0.04, seed: variant * 60 + floor });
      const [u0, u1] = w.side === 'SW' ? [to + 0.06, 0.96] : [0.04, from - 0.06];
      if ((u1 - u0) * widthOf(w) > 6) row(k, w, z, floor + 400, u0, u1);
    },
    ring: () => [0.2, 0.8],
    crown(k, r, z, s, isRound) {
      const [x, y] = middle(r);
      if (isRound) {
        const radius = narrow(r) / 2;
        k.round(x, y, [[z - 1, radius * 1.04, CREAM], [z + 1, radius * 1.04, 0]], CREAM, 10);
        // Narrow at the top: the low roof would not hide the back of a wide one.
        k.roundBody(x, y, [[z, radius, s.wall], [z + 13, radius, s.wall], [z + 14, radius * 0.5, 0]], s.roof);
        const at = onCircle(x, y, radius);
        for (let i = 0; i < 5; i++) k.poly(arch(at, 0.08 + i * 0.18, 0.2 + i * 0.18, z + 1.5), inShade(s.wall, 0.5));
        k.round(x, y, [[z + 13, radius * 1.16, s.roof], [z + 27, 0.02, 0]], s.roof, 10);
        return;
      }
      for (const w of both(k.box(r, z, 13, s.wall, s.roof))) {
        const count = Math.max(1, Math.round(widthOf(w) / 9));
        for (let i = 0; i < count; i++) k.poly(arch(w.at, (i + 0.16) / count, (i + 0.84) / count, 1.5), inShade(s.wall, w.shade * 0.5));
        k.patch(w, 0, 1, -1, 1, CREAM);
      }
      k.hip(r, z + 13, 14, s.roof, 0.08);
    },
    terrace: (k, r, z, s) => k.hip(r, z, 8, s.roof, 0.05),
  },
  // Harbour: white bands round the corner, pools, and a lantern room at the top.
  {
    rise: 21,
    rail: () => WHITE,
    ground: (k, w, s) => recess(k, w, w.side === 'SW' ? 1 - bandOf(w) : 0, w.side === 'SW' ? 1 : bandOf(w), storeyOf(w), s.wall),
    floor(k, w, z, floor, { variant }) {
      const [left, own] = [w.side === 'SW', bandOf(w)];
      row(k, w, z, floor, left ? 1 - own + 0.02 : 0.02, left ? 0.98 : own - 0.02, true);
      const px = wallPx(w, 9);
      // Framed, because the panes would not stand out from a blue wall.
      if (own < 0.6) row(k, w, z, floor + 400, left ? 0.06 : 0.94 - px, left ? 0.06 + px : 0.94, false, WHITE);
      const [u0, u1] = left ? [1 - own, 1 + BALCONY_OUT / w.tiles] : [-BALCONY_OUT / w.tiles, own];
      balcony(k, w, u0, u1, z, { color: WHITE, joined: true, seed: left ? undefined : variant * 40 + floor });
    },
    ring: () => [0, 1],
    crown(k, r, z, s, isRound) {
      deckOn(k, r, z, WHITE, DECK.planks, isRound);
      const [inner, axis] = [inset(r, narrow(r) * 0.18), longAxis(r.x1 - r.x0, r.y1 - r.y0, true)];
      const hasPool = !isRound && narrow(r) > 0.5;
      const [x, y] = middle(hasPool ? split(inner, axis, 0.42)[0] : r);
      if (hasPool) pool(k, split(inner, axis, 0.56)[1], z);
      const radius = Math.min(0.2, narrow(r) * 0.28) * (isRound ? 1.2 : 1);
      k.drum(x, y, radius, z, 12, 1, 5, { wall: WHITE, roof: s.roof, glass: WINDOWS.dark, dark: WINDOWS.dark, lit: WINDOWS.lit, fill: 0.6 });
      k.round(x, y, [[z + 12, radius * 1.2, s.roof], [z + 21, 0.012, 0]], s.roof, 8);
    },
    terrace(k, r, z) {
      parapet(k, r, z, WHITE, DECK.planks);
      pool(k, inset(r, narrow(r) * 0.22), z);
    },
  },
];

/** A clipped hedge of round bushes all along a balcony, `px` long; `at` is a point over the balcony, 0..1 from end to end. */
function hedge(k: BuildingKit, seed: number, px: number, at: (t: number, height: number) => Point): void {
  const bushes = Math.max(2, Math.round(px / 5));
  const n = bushes * 4;
  // Its foot follows the balcony too, because that of a round tower is a curve.
  const leaves = (foot: number, from: number, rise: number): Point[] => [
    ...Array.from({ length: n + 1 }, (_, i) => at(i / n, from + rise * (0.8 + 0.2 * hash01(seed, 94, Math.floor(i / 4))) * Math.sin((Math.PI * (i % 4)) / 4))),
    ...Array.from({ length: n + 1 }, (_, i) => at(1 - i / n, foot)),
  ];
  k.poly(leaves(4.4, 6, 2), LEAF.line);
  const top = leaves(6, 6.4, 1.8);
  k.poly(top, LEAF.light);
  // Without it a hedge in winter is a grey line on a white wall.
  k.snowCap(top, 1);
}

function roundWindows(k: BuildingKit, x: number, y: number, radius: number, z: number, floor: number, count: number): void {
  const at = onCircle(x, y, radius);
  for (let i = 0; i < count; i++) {
    const [from, to] = [0.03 + (0.94 * (i + 0.66)) / count, 0.03 + (0.94 * (i + 0.3)) / count];
    const lamp = hash01(k.seed, 8, i, floor);
    const lit = lamp < WINDOWS.share;
    const light = (from + to) / 2 > ROUND_SHADE_FROM ? LIGHT.left : LIGHT.right;
    const color = inShade(lit ? WINDOWS.lit : WINDOWS.dark, lit ? 0.9 + 0.1 * light : light);
    k.glassPoly([at(from, z + 10), at(to, z + 10), at(to, z + 2), at(from, z + 2)], color, light, hash01(k.seed, 13, i, floor), k.hasLamp(lamp, WINDOWS.share));
  }
}

/** Lower than on straight walls: seen from above, a curved one covers more of the window behind it. */
const RING_RAIL = 5;

/** A band round a part of the front half of a round tower. */
function ringBalcony(k: BuildingKit, x: number, y: number, radius: number, z: number, seed: number, color: number, [right, left]: Span, hasHedge: boolean): void {
  const at = onCircle(x, y, radius);
  const n = 8;
  const arc = (from: number, to: number, height: number): Point[] => Array.from({ length: n + 1 }, (_, i) => at(from + ((to - from) * i) / n, height));
  const band = (from: number, to: number, z0: number, z1: number, paint: number): void => k.poly([...arc(from, to, z1), ...arc(to, from, z0)], paint);
  const fold = Math.max(right, Math.min(left, ROUND_SHADE_FROM));
  if (left > fold) band(left, fold, z, z + RING_RAIL, inShade(color, LIGHT.left));
  band(fold, right, z, z + RING_RAIL, color);
  band(left, right, z - 1, z, inShade(color, 0.5));
  if (hasHedge) hedge(k, seed, (left - right) * radius * 100, (t, height) => at(left - (left - right) * t, z + height - 1.4));
  // On the piece of the curve next to the viewer, which is nearly straight.
  else plants(k, seed, (t) => at(0.72 - 0.44 * t, z + RING_RAIL));
}
