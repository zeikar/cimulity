/**
 * Recipes for High homes on two tiles or more: slim towers in a garden. Warm walls, balconies with plants all the way up and a
 * coloured roof tell them from the glass towers of the offices. Pure.
 */

import { HOME_PLINTH, HOME_TOWER_WINDOWS as WINDOWS } from '../style/buildingColors';
import { CREAM, LAWN, LEAF, LEAF_2, WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { BALCONY_OUT, BALCONY_PAST, balcony, balconyColor, cornerBalcony, plants, recess } from './balcony';
import { ROUND_SHADE_FROM, both, hash01, inset, wallPx, type Axis, type BuildingKit, type Wall, type Walls } from './buildingKit';
import type { FracRect, Point } from './massingGeometry';
import { ROUND_WALLS, gardenDoor, isGardenDoorLit, longAxis, onAxis, onCircle, parapet, rectOnAxis, roundTree, split } from './recipeParts';
import { FORMS, skyscraperClass } from './zoneLooks';

const STOREY = 12;

export type TowerStyle = { top: number; wall: number; second: number; roof: number; door: number; form: number; flip: boolean; variant: number };

/** [across, along] in tiles by class: slimmer than an office tower, so that a high one hides little. */
const FOOT = [[0.62, 0.86], [0.64, 1.1], [0.98, 0.98], [1.03, 1.03]] as const;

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

export function homeTowers(k: BuildingKit, w: number, h: number, style: TowerStyle): void {
  const axis = longAxis(w, h, style.flip);
  const [long, short] = [Math.max(w, h), Math.min(w, h)];
  const [first, second] = towerFeet(w, h, style.flip);
  TOWERS[style.form](k, first, axis, style);
  if (second) TOWERS[(style.form + 2) % FORMS](k, second, axis, { ...style, top: Math.round(style.top * 0.46), wall: style.second });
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

type Tower = (k: BuildingKit, r: FracRect, axis: Axis, style: TowerStyle) => void;
/** What is on one floor of one wall, `z` px above its foot. */
type Floor = (w: Wall, z: number, floor: number) => void;

/** Whole storeys in a height. */
const countOf = (h: number): number => Math.max(1, Math.round(h / STOREY));
const storeyOf = (w: Wall): number => w.h / countOf(w.h);

/** Draws every floor of both walls, the lower ones first. */
function eachFloor(walls: Walls, draw: Floor, from = 0): void {
  const count = countOf(walls.sw.h);
  for (let i = from; i < count; i++) for (const w of both(walls)) draw(w, storeyOf(w) * i, i);
}

/**
 * A row of small windows, or balcony doors that reach the floor. Most of a tower is bare wall, and every wall has a strip without
 * any opening: from afar it must read as one block with a ribbed edge, not as a chequerboard.
 */
function row(k: BuildingKit, w: Wall, z: number, id: number, u0: number, u1: number, doors = false): void {
  k.windows(w, z + (doors ? 0.5 : 4), z + (doors ? 9 : 9.5), id, { ...WINDOWS, u0, u1, fill: doors ? 0.5 : 0.4, pitch: doors ? 9 : 10 });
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

/** A small top storey under a roof of its own, in the middle of a flat one. */
function penthouse(k: BuildingKit, r: FracRect, z: number, { top, wall, roof }: TowerStyle): void {
  const upper = inset(r, Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.17);
  const rise = 9;
  const height = top - rise - z;
  for (const w of both(k.box(upper, z, height, wall, roof))) k.windows(w, 2, height - 2, 70, { ...WINDOWS, fill: 0.5, pitch: 9 });
  k.hip(upper, top - rise, rise, roof, 0.05);
}

function roofGarden(k: BuildingKit, r: FracRect, z: number, rim: number): void {
  parapet(k, r, z, rim, LAWN);
  for (const [x, y] of [[r.x1 - 0.1, r.y1 - 0.1], [r.x1 - 0.1, r.y0 + 0.16], [r.x0 + 0.16, r.y1 - 0.1]]) k.bush(x, y, z, 3.2);
}

const TOWERS: readonly Tower[] = [
  // Balconies round both outer corners, one small window beside the corner towards the viewer.
  (k, r, _axis, s) => {
    const deck = s.top - 20;
    const walls = k.box(r, 0, deck, s.wall, s.roof);
    const { sw, se } = walls;
    const color = balconyColor(s.wall);
    const length = Math.min(0.34, sw.tiles * 0.4, se.tiles * 0.4);
    for (const w of both(walls)) {
      const [own, past] = [length / w.tiles, BALCONY_PAST / w.tiles];
      // It reaches past the wall as they do, so that nothing shows between two of them.
      recess(k, w, w.side === 'SW' ? -past : 1 - own, w.side === 'SW' ? own : 1 + past, storeyOf(w), s.wall);
    }
    eachFloor(walls, (w, z, floor) => {
      const [own, past, px] = [length / w.tiles, BALCONY_PAST / w.tiles, wallPx(w, 9)];
      const left = w.side === 'SW';
      row(k, w, z, floor, left ? 0.03 : 1 - own, left ? own : 0.97, true);
      row(k, w, z, floor + 200, left ? 0.92 - px : 0.08, left ? 0.92 : 0.08 + px);
      balcony(k, w, left ? -past : 1 - own, left ? own : 1 + past, z, { color, seed: s.variant * 100 + floor * 2 + (left ? 0 : 1) });
    }, 1);
    groundFloor(k, walls, s);
    roofGarden(k, r, deck, color);
    penthouse(k, r, deck, s);
  },
  // Two towers side by side, each with one stack of balconies on its narrow wall.
  (k, r, axis, s) => {
    const [back, front] = split(r, axis, 0.52);
    const gap = 0.05;
    const color = balconyColor(s.wall);
    const part = (own: FracRect, top: number, id: number): void => {
      const walls = k.box(own, 0, top - 12, s.wall, s.roof);
      const narrow = walls.sw.tiles > walls.se.tiles ? walls.se : walls.sw;
      const [from, to] = narrow.side === 'SW' ? [0.34, 0.94] : [0.06, 0.66];
      recess(k, narrow, from, to, storeyOf(narrow), s.wall);
      eachFloor(walls, (w, z, floor) => {
        if (w === narrow) {
          row(k, w, z, floor + id, from + 0.04, to - 0.04, true);
          balcony(k, w, from, to, z, { color, seed: s.variant * 60 + id + floor });
        } else {
          row(k, w, z, floor + id + 40, 0.1, 0.1 + wallPx(w, 9));
          row(k, w, z, floor + id + 80, 0.9 - wallPx(w, 9), 0.9);
        }
      }, 1);
      groundFloor(k, walls, s);
      k.hip(own, top - 12, 12, id ? inShade(s.roof, 0.88) : s.roof, 0.05);
    };
    part(back, s.top, 0);
    part(axis === 'x' ? { ...front, x0: front.x0 + gap } : { ...front, y0: front.y0 + gap }, Math.round(s.top * 0.78), 300);
  },
  // A round tower with a balcony round every floor.
  (k, r, _axis, s) => {
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const radius = Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.5;
    const eave = s.top - 16;
    const count = countOf(eave);
    const storey = eave / count;
    k.roundBody(x, y, [[0, radius, s.wall], [storey, radius, inShade(s.wall, 0.86)], [eave, radius, 0]], s.roof);
    const at = onCircle(x, y, radius);
    const half = 0.12 / radius / 2;
    for (let i = 0; i < count; i++) {
      roundWindows(k, x, y, radius, storey * i, i, radius > 0.4 ? 5 : 3);
      if (i > 0) ringBalcony(k, x, y, radius + BALCONY_OUT * 0.8, storey * i, s.variant * 50 + i, balconyColor(s.wall));
      // The first balcony is its porch.
      if (i === 0) for (const [side, turn, light] of ROUND_WALLS) {
        const opening = [at(turn + half, 9), at(turn - half, 9), at(turn - half, 0), at(turn + half, 0)];
        k.poly(opening, inShade(CREAM, light));
        k.glassPoly([at(turn + half * 0.7, 8), at(turn - half * 0.7, 8), at(turn - half * 0.7, 0.8), at(turn + half * 0.7, 0.8)], inShade(WINDOWS.dark, light), light, 1, isGardenDoorLit(k, side));
        k.atStreet(side, () => k.poly(opening, inShade(s.door, light)));
      }
    }
    k.round(x, y, [[eave, radius * 1.08, s.roof], [eave + 11, radius * 0.4, 0]], s.roof, 10);
    k.roundBody(x, y, [[eave + 11, radius * 0.34, s.wall], [s.top - 1, radius * 0.34, 0]], CREAM);
  },
  // Steps back twice, with a garden on every step.
  (k, r, axis, s) => {
    const cuts = [1, 0.74, 0.48];
    const tops = [0.52, 0.78, 1];
    const color = balconyColor(s.wall);
    let z = 0;
    cuts.forEach((part, i) => {
      const last = i === cuts.length - 1;
      const own = part === 1 ? r : split(r, axis, part)[0];
      const to = Math.round((s.top - 11) * tops[i]);
      const walls = k.box(own, z, to - z, s.wall, s.roof);
      const [from, until] = axis === 'x' ? [0.04, 0.62] : [0.38, 0.96];
      const facing = axis === 'x' ? walls.se : walls.sw;
      recess(k, facing, from, until, i === 0 ? storeyOf(facing) : 0, s.wall);
      eachFloor(walls, (w, at, floor) => {
        const id = floor + i * 40;
        if (w === facing) {
          row(k, w, at, id, from + 0.03, until - 0.03, true);
          balcony(k, w, from, until, at, { color, seed: s.variant * 80 + id });
        } else {
          // At the end that every step has. The wall of the last one is shorter than two windows.
          const px = Math.min(wallPx(w, 20), 0.9);
          row(k, w, at, id + 200, w.side === 'SW' ? 0.05 : 0.95 - px, w.side === 'SW' ? 0.05 + px : 0.95);
        }
      }, i === 0 ? 1 : 0);
      if (i === 0) groundFloor(k, walls, s);
      if (last) k.hip(own, to, 11, s.roof, 0.05);
      else roofGarden(k, own, to, color);
      z = to;
    });
  },
  // A slab with balconies round the corner towards the viewer, and small windows at the outer ends.
  (k, r, _axis, s) => {
    const deck = s.top - 14;
    const walls = k.box(r, 0, deck, s.wall, s.roof);
    const color = balconyColor(s.wall);
    const length = Math.min(0.4, walls.sw.tiles * 0.44, walls.se.tiles * 0.44);
    for (const w of both(walls)) recess(k, w, w.side === 'SW' ? 1 - length / w.tiles : 0, w.side === 'SW' ? 1 : length / w.tiles, storeyOf(w), s.wall);
    eachFloor(walls, (w, z, floor) => {
      const [left, own, px] = [w.side === 'SW', length / w.tiles, wallPx(w, 9)];
      row(k, w, z, floor, left ? 1 - own + 0.02 : 0.02, left ? 0.98 : own - 0.02, true);
      row(k, w, z, floor + 200, left ? 0.08 : 0.92 - px, left ? 0.08 + px : 0.92);
      if (!left) cornerBalcony(k, walls, length, z, { color, seed: s.variant * 40 + floor });
    }, 1);
    groundFloor(k, walls, s);
    k.mansard(inset(r, -0.04), deck, 11, 0.2, s.roof, inShade(s.roof, 0.86));
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    k.prop({ x0: x - 0.13, y0: y - 0.13, x1: x + 0.13, y1: y + 0.13 }, deck + 11, 5, s.wall, CREAM);
  },
];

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

/** A band round the front half of a round tower. */
function ringBalcony(k: BuildingKit, x: number, y: number, radius: number, z: number, seed: number, color: number): void {
  const at = onCircle(x, y, radius);
  const n = 8;
  const arc = (from: number, to: number, height: number): Point[] => Array.from({ length: n + 1 }, (_, i) => at(from + ((to - from) * i) / n, height));
  const band = (from: number, to: number, z0: number, z1: number, paint: number): void => k.poly([...arc(from, to, z1), ...arc(to, from, z0)], paint);
  band(1, ROUND_SHADE_FROM, z, z + RING_RAIL, inShade(color, LIGHT.left));
  band(ROUND_SHADE_FROM, 0, z, z + RING_RAIL, color);
  band(1, 0, z - 1, z, inShade(color, 0.5));
  // On the piece of the curve next to the viewer, which is nearly straight.
  plants(k, seed, (t) => at(0.72 - 0.44 * t, z + RING_RAIL));
}
