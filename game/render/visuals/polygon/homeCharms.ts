/** Small houses with something of their own: about one in eight, by its place. Pure. */

import { both, circle, hash01, inset, wallPx, type Axis, type BuildingKit, type Wall } from './buildingKit';
import { BAKERY, CONSERVATORY, HOME_WINDOWS, ROWING_BOAT, TIMBER } from '../style/buildingColors';
import { CREAM, LEAF, LEAF_2, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import type { Point } from './massingGeometry';
import { HOUSE_DOOR, doorOrWindow, doorPlace, houseWindows, length, other, slabs, wallWindows, type HouseForm } from './homeParts';
import { BOTH_SIDES, endSide, longSide, onAxis, onCircle, parapet, rectOnAxis } from './recipeParts';
import type { Charm } from './zoneLooks';

/** Small upright windows round a tower, one for each of these places on its circle. */
function roundWindows(k: BuildingKit, x: number, y: number, radius: number, z: number, high: number, row: number): void {
  const at = onCircle(x, y, radius);
  for (const [i, turn] of [0.8, 0.5, 0.2].entries()) {
    const lamp = hash01(k.seed, 5, i, row);
    const lit = lamp < HOME_WINDOWS.share;
    const shade = turn > 0.62 ? LIGHT.left : LIGHT.right;
    const half = 0.085;
    const pane = [at(turn + half, z + high), at(turn - half, z + high), at(turn - half, z), at(turn + half, z)];
    k.glassPoly(pane, inShade(lit ? HOME_WINDOWS.lit : HOME_WINDOWS.dark, lit ? 0.9 + 0.1 * shade : shade), shade, hash01(k.seed, 6, i, row), k.hasLamp(lamp, HOME_WINDOWS.share));
  }
}

/** A round tower on the corner towards the viewer, with a pointed roof that stands over that of the house. */
const turret: HouseForm = (k, axis, along, across, floors, level, { top, wall, second, roof, door }) => {
  const radius = 0.165;
  const full = rectOnAxis(axis, along, across);
  const r = { ...full, x1: full.x1 - 0.06, y1: full.y1 - 0.06 };
  const [x, y] = [full.x1 - radius * 0.75, full.y1 - radius * 0.75];
  const rise = level === 4 ? 10 : 8;
  const eave = top - (level === 4 ? 11 : 9) - rise;
  const walls = k.gable(r, 0, eave, rise, axis, wall, roof);
  houseWindows(k, walls, axis, floors, eave / floors, BOTH_SIDES, door, { SW: x - radius, SE: y - radius });
  const body = top - 17;
  k.roundBody(x, y, [[0, radius, second], [body, radius, 0]], second);
  for (let floor = 0; floor < floors; floor++) roundWindows(k, x, y, radius, 4 + (floor * (body - 1)) / floors, 6, floor);
  k.round(x, y, [[body - 1.6, radius * 1.16, CREAM], [body + 0.4, radius * 1.16, roof], [top, 0.012, 0]], roof, 8);
};

/** Beams on a wall between `z0` and `z1`: posts, and a cross-piece in the cells that have no window. */
function beams(k: BuildingKit, w: Wall, z0: number, z1: number, cells: number, braced: (cell: number) => boolean): void {
  const color = inShade(TIMBER.beam, w.shade);
  const line = (a: Point, b: Point, width = 1.5) => k.line([a, b], color, width);
  for (const z of [z0, z1]) line(w.at(0, z), w.at(1, z));
  for (let i = 0; i <= cells; i++) line(w.at(i / cells, z0), w.at(i / cells, z1));
  for (let i = 0; i < cells; i++) if (braced(i)) {
    const [a, b] = i < cells / 2 ? [i, i + 1] : [i + 1, i];
    line(w.at(a / cells, z0), w.at(b / cells, z1), 1.2);
  }
}

/** White plaster and brown beams over a floor of stone, the upper floors a little farther out. */
const timber: HouseForm = (k, axis, along, across, floors, level, { top, wall, roof, door }) => {
  const upper = inset(rectOnAxis(axis, along, across), -0.005);
  const rise = level === 4 ? 14 : 12;
  const eave = top - rise;
  const storey = eave / floors;
  houseWindows(k, k.box(inset(upper, 0.04), 0, storey, wall, roof), axis, 1, storey, BOTH_SIDES, door);
  const walls = k.gable(upper, storey, eave - storey, rise, axis, TIMBER.plaster, roof);
  for (const w of both(walls)) {
    for (let floor = 0; floor < floors - 1; floor++) {
      const z = floor * storey;
      beams(k, w, z, z + storey, 3, (cell) => (cell + floor + (w.side === 'SW' ? 0 : 1)) % 2 === 1);
      for (let cell = 0; cell < 3; cell++) if ((cell + floor + (w.side === 'SW' ? 0 : 1)) % 2 === 0) {
        k.windows(w, z + 2.5, z + storey - 2, 10 * floor + cell, { ...HOME_WINDOWS, u0: cell / 3, u1: (cell + 1) / 3, pitch: 30, fill: 0.56 });
      }
    }
    if (w.side !== endSide(axis)) continue;
    const z = (floors - 1) * storey;
    const color = inShade(TIMBER.beam, w.shade);
    const line = (width: number, out: number, ...points: [number, number][]) => k.line(points.map(([u, up]) => w.at(u, z + up, out)), color, width);
    line(1.4, 0, [0.5, 0], [0.5, rise - 2]);
    line(1.2, 0, [0.24, 0], [0.5, rise * 0.55], [0.76, 0]);
    // Brown along the roof too: before a pale house, cream there would leave the beams standing in the air.
    line(2, 0.03, [0, 0], [0.5, rise], [1, 0]);
  }
};

/** A rowing boat, `long` and `wide` in tiles, that lies at `z` on two blocks. */
function rowingBoat(k: BuildingKit, axis: Axis, middle: [number, number], long: number, wide: number, z: number): void {
  const at = (t: number, side: number, up: number): Point => k.point(...onAxis(axis, middle[0] + (t - 0.5) * long, middle[1] + (side * wide) / 2), z + up);
  /** By the place along it, from 0 to 1: how much of its width it has there, and how high its edge is. */
  const beam = (t: number) => Math.sin(Math.PI * (0.04 + 0.92 * t)) ** 0.7;
  const edge = (t: number) => 8 + 12 * (t - 0.5) ** 2;
  const row = (point: (t: number) => Point): Point[] => Array.from({ length: 11 }, (_, i) => point(i / 10));
  const ring = (part: number, down: number): Point[] => [...row((t) => at(t, beam(t) * part, edge(t) - down)), ...row((t) => at(t, -beam(t) * part, edge(t) - down)).reverse()];
  const shade = axis === 'x' ? LIGHT.left : LIGHT.right;
  for (const t of [0.26, 0.74]) k.prop(rectOnAxis(axis, [middle[0] + (t - 0.5) * long - 0.03, middle[0] + (t - 0.5) * long + 0.03], [middle[1] - wide * 0.4, middle[1] + wide * 0.4]), z, 2, WOOD_DARK, WOOD_DARK);
  const near = row((t) => at(t, beam(t), edge(t)));
  k.poly([...near, ...row((t) => at(0.08 + 0.84 * t, beam(t) * 0.3, 1)).reverse()], inShade(ROWING_BOAT.hull, shade), true);
  k.poly(ring(1, 0), ROWING_BOAT.hull, true);
  k.poly(ring(1, 0), ROWING_BOAT.strake);
  k.topPoly(ring(0.74, 1), inShade(ROWING_BOAT.wood, 0.72), 0.82);
  for (const t of [0.28, 0.5, 0.72]) k.line([at(t, beam(t) * 0.8, edge(t) - 1), at(t, -beam(t) * 0.8, edge(t) - 1)], ROWING_BOAT.seat, 1.8);
}

/** A flat roof with a rowing boat on it. */
const boat: HouseForm = (k, axis, along, across, floors, _level, { top, wall, door }) => {
  const r = rectOnAxis(axis, along, across);
  const deck = top - 11;
  houseWindows(k, k.box(r, 0, deck, wall, WOOD), axis, floors, deck / floors, BOTH_SIDES, door);
  parapet(k, r, deck, CREAM, 0xdcb487);
  rowingBoat(k, axis, [(along[0] + along[1]) / 2, (across[0] + across[1]) / 2 + 0.02], length(along) * 1.06, 0.3, deck);
  k.top = top;
};

/** A room of glass with plants before the end of the house. */
const winterGarden: HouseForm = (k, axis, along, across, floors, level, { top, wall, roof, door }) => {
  const rise = level === 4 ? 12 : 11;
  const eave = top - rise;
  const end = along[0] + length(along) * 0.62;
  const body = rectOnAxis(axis, [along[0], end], across);
  const walls = k.gable(body, 0, eave, rise, other(axis), wall, roof);
  const storey = eave / floors;
  for (const w of both(walls)) wallWindows(k, w, w.side === 'SE' ? 20 : 0, floors, storey, w.side === longSide(axis) ? door : null);
  const glass = rectOnAxis(axis, [end, along[1] + 0.06], [across[0] + 0.05, across[1] + 0.02]);
  const high = 12;
  const panes = k.gable(glass, 0, high, 7, axis, CONSERVATORY.pane, CONSERVATORY.roof);
  for (const w of both(panes)) {
    const count = Math.round(w.tiles * 32 / 5);
    for (let i = 0; i < count; i++) {
      const [a, b] = [i / count, (i + 1) / count];
      const gap = wallPx(w, 0.5);
      k.glassPoly([w.at(a + gap, high - 1.4), w.at(b - gap, high - 1.4), w.at(b - gap, 0.8), w.at(a + gap, 0.8)], inShade(CONSERVATORY.pane, w.shade), w.shade, 1, k.hasLamp(0));
      const c = w.at((a + b) / 2, 3.2 + 2.5 * hash01(k.seed, 8, i));
      k.poly(circle(c, 2.1, 2.4, 8), inShade(CONSERVATORY.plant, w.shade));
    }
    for (let i = 0; i <= count; i++) k.line([w.at(i / count, 0), w.at(i / count, high)], inShade(WHITE, w.shade), 1);
    k.line([w.at(0, high * 0.6), w.at(1, high * 0.6)], inShade(WHITE, w.shade), 1);
    if (w.side !== endSide(axis)) continue;
    const place = doorPlace(w, 0.5, wallPx(w, HOUSE_DOOR))!;
    slabs(k, w, place);
    doorOrWindow(k, w, place, HOUSE_DOOR, 8, 60, door);
  }
};

/** Leaves over both walls up to the roof and into the gable, lower the farther from the corner between them, where they come from. */
const ivy: HouseForm = (k, axis, along, across, floors, level, { top, wall, roof, door }) => {
  const rise = level === 4 ? 12 : 11;
  const eave = top - rise;
  const walls = k.gable(rectOnAxis(axis, along, across), 0, eave, rise, axis, wall, roof);
  for (const w of both(walls)) {
    const isSW = w.side === 'SW';
    const roll = (i: number, salt: number) => hash01(k.seed, salt, i, isSW ? 1 : 2);
    const inGable = (u: number) => (w.side === endSide(axis) ? rise * 0.4 * Math.max(0, 1 - Math.abs(u - 0.5) * 2.6) : 0);
    const height = (u: number) => eave - 1.5 + inGable(u) - 8 * (isSW ? 1 - u : u) ** 2;
    const crest = Array.from({ length: 13 }, (_, i) => w.at(i / 12, height(i / 12) - (i % 2 ? 0 : 1.2 * roll(i, 9))));
    k.poly([...crest, w.at(1, 0), w.at(0, 0)], inShade(LEAF.shade, w.shade));
    k.line(crest, inShade(LEAF.line, w.shade));
    // Tufts in the light, and in one of each three the shade between them.
    for (let i = 0; i < 27; i++) {
      const u = 0.07 + 0.86 * roll(i, 10);
      k.poly(circle(w.at(u, 2 + (height(u) - 5) * roll(i, 11)), 2, 1.6, 7), inShade([LEAF_2.shade, LEAF_2.light, LEAF.light][i % 3], w.shade));
    }
  }
  houseWindows(k, walls, axis, floors, eave / floors, BOTH_SIDES, door, {}, { frame: WHITE, fill: 0.46 });
};

/** One string of dough on a round sign, laid in a loop with its ends crossed; `size` px from the middle to the side. */
function pretzel(k: BuildingKit, c: Point, size: number): void {
  // From one end over the crossing, round the far side, and the other half the same way back.
  const half: [number, number][] = [[-0.5, 0.62], [-0.18, 0.4], [0.12, 0.05], [0.3, -0.42], [0.62, -0.7], [0.92, -0.5], [0.98, -0.05], [0.72, 0.42], [0.36, 0.7], [0, 0.8]];
  const at = ([x, y]: readonly [number, number]): Point => ({ x: c.x + x * size, y: c.y + y * size });
  const dough = [...half, ...half.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])].map(at);
  k.poly(circle(c, size * 1.5, size * 1.42, 16), WHITE, true);
  k.line(dough, BAKERY.crust, 1.7);
}

/** A shop window with bread under an awning at the street, and a pretzel on the corner. */
const bakery: HouseForm = (k, axis, along, across, floors, level, { top, wall, roof, door }) => {
  const r = rectOnAxis(axis, along, across);
  const rise = level === 4 ? 11 : 10;
  const eave = top - rise;
  const storey = eave / floors;
  const walls = k.box(r, 0, eave, wall, roof);
  houseWindows(k, walls, 'y', floors, storey, BOTH_SIDES, door);
  for (const w of both(walls)) k.atStreet(w.side, () => {
    const half = wallPx(w, HOUSE_DOOR);
    const place = doorPlace(w, 0.5, half)!;
    for (const [u0, u1] of [[0.06, place - half - 0.04], [place + half + 0.04, 0.94]]) {
      k.patch(w, u0 - 0.02, u1 + 0.02, 1.5, 8.5, WHITE);
      k.pane(w, u0, u1, 2.5, 8, HOME_WINDOWS.lit);
    }
    k.awning(w, 0.02, 0.98, 12.5, BAKERY.stripe, CREAM);
  });
  k.hip(r, eave, rise, roof, 0.05);
  k.shining(() => pretzel(k, k.point(r.x1, r.y1, storey + 11), 5));
};

export const CHARMS: Record<Charm, HouseForm> = { turret, timber, boat, winterGarden, ivy, bakery };
