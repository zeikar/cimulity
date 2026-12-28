/** Where shops, offices and skyscrapers leave their lot free: a paved court towards the viewer, so that streets have gaps as well as walls. Pure. */

import { isSkyscraper } from '@/game/core/Building';
import { circle, inset, type Axis, type BuildingKit } from './buildingKit';
import { PARASOLS } from '../style/yardColors';
import { CREAM, FLOWERS, LAWN, LEAF, LEAF_2, PARK_COLORS, WOOD_DARK } from '../style/sharedColors';
import type { FracRect } from './massingGeometry';
import { fountain } from './parkDrawing';
import { longAxis, lot, onAxis, rectOnAxis, roundTree, split } from './recipeParts';
import type { ZoneLook } from './zoneLooks';

/** The ground of a shop: its `body`, a lower `wing` beside the court, and the court itself. */
export type Site = { body: FracRect; wing?: FracRect; court?: FracRect };

/** Of the walls from the edge of the lot, and of what stands in a court. */
const MARGIN = 0.12;
const EDGE = 0.06;

const other = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');

type Shop = Omit<ZoneLook, 'condition'>;

const isWinged = ({ form, trade }: Shop): boolean => !trade && (form === 1 || form === 4);
/** Some stay at the street, or it would have no walls. A round house needs all of a small lot. */
const isTight = ({ w, h, form, variant, trade }: Shop): boolean => variant % 4 === 0 || (form === 2 && !trade && w * h === 1);
/** Slim already: it steps back from both sides, or it would be a stick. */
const isSlim = ({ w, h, density }: Shop): boolean => density > 0 && w * h === 1;

/** Does the drawing of a shop depend on the way its street runs? If not, one drawing does for every side. */
export function facesStreet(look: Shop): boolean {
  if (look.type !== 'commercial' || look.level < 2) return false;
  // On a longer lot the tower and its plaza follow the lot.
  return isSkyscraper(look) ? look.w === look.h : !isWinged(look) && !isTight(look) && !isSlim(look);
}

/** The free ground belongs to the form, so that neighbours rarely have the same: along the street, or in the corner next to the viewer. */
export function siteOf(look: Shop): Site {
  const { w, h, form, variant, street } = look;
  const r = lot(w, h, MARGIN);
  const [x1, y1] = [w - EDGE, h - EDGE];
  const flip = ((variant >> 1) + form) % 2 === 0;
  if (!isWinged(look) && isTight(look)) return { body: r };
  if (isSlim(look)) return { body: { ...r, x1: 0.8, y1: 0.8 }, court: { x0: MARGIN, y0: 0.8, x1, y1 } };
  if (isWinged(look)) {
    const axis = longAxis(w, h, flip);
    const [body, front] = split(r, axis, w * h === 1 ? 0.56 : 0.52);
    const [wing, court] = split(front, other(axis), Math.min(w, h) === 1 ? 0.48 : 0.4);
    return { body, wing, court: { ...court, x1, y1 } };
  }
  const axis = other(street ?? longAxis(w, h, flip));
  const depth = axis === 'x' ? w : h;
  const free = depth > 1 ? Math.min(0.95, depth * 0.33) : 0.29;
  const [body, court] = split(r, axis, 1 - free / (depth - 2 * MARGIN));
  return { body, court: { ...court, x1, y1 } };
}

/** Few things at the street, and open paving between them and the building. */
export function furnishCourt(k: BuildingKit, court: FracRect, variant: number): void {
  const axis = longAxis(court.x1 - court.x0, court.y1 - court.y0, variant % 2 === 0);
  const [a0, a1, b0, b1] = axis === 'x' ? [court.x0, court.x1, court.y0, court.y1] : [court.y0, court.y1, court.x0, court.x1];
  const [length, depth] = [a1 - a0, b1 - b0];
  const deep = Math.min(0.26, depth * (depth < 0.2 ? 0.8 : 0.6));
  const long = Math.min(0.5, length * 0.36);
  const at = (a: number, fromStreet: number) => onAxis(axis, a0 + a, b1 - fromStreet);
  const bedAt = (a: number, size: number) => bed(k, rectOnAxis(axis, [a0 + a, a0 + a + size], [b1 - deep, b1]));
  // Round trees and clipped cones by turns, and hardly ever two of one size.
  const plantAt = (a: number, size: number, i: number) => plant(k, bedAt(a, size), variant + i, 5 + ((variant * 5 + i * 3) % 6) / 2);
  const flowersAt = (a: number, size: number) => flowers(k, bedAt(a, size), variant);
  const kind = variant >> 2;

  // The strip before a slim building: bare ground is what reads as room there.
  if (depth < 0.2) {
    if (kind % 2) flowersAt(length - long * 1.2, long * 1.2);
    else plantAt(length - long, long, 0);
    return;
  }
  // A large plaza would be a blank without something in its middle.
  const isLarge = depth > 0.9;
  if (isLarge && kind < 2) grove(k, axis, at(length / 2, (depth + deep) / 2));
  else if (isLarge || (kind === 3 && length >= 1 && depth >= 0.5)) fountain(k, ...at(length / 2, isLarge ? (depth + deep) / 2 : depth / 2), Math.min(2.2, depth * 2.2));

  if (kind === 1) {
    plantAt(0, long * 0.8, 0);
    for (let i = 0, count = Math.max(1, Math.floor(length / 0.45)); i < count; i++) table(k, ...at(long * 0.8 + ((length - long * 0.8) * (i + 0.6)) / count, 0.16), PARASOLS[variant % 3]);
  } else if (kind === 2) {
    flowersAt(0, length * 0.58);
    plantAt(length - long * 0.8, long * 0.8, 0);
  } else if (kind === 3 && length < 1) plantAt(0, long, 0);
  else {
    // On either side of the way to the door, and more along a long street. Never in the middle, before the door or the fountain.
    const last = length > 3 ? 3 : 1;
    for (let i = 0; i <= last; i++) plantAt(((length - long) * i) / last, long, i);
  }
}

const BED = 2.6;

/** Raised grass. It has walls, so nobody misses the shadow of the building on it. */
export function bed(k: BuildingKit, r: FracRect): FracRect {
  k.prop(r, 0, BED, CREAM, CREAM);
  k.flat(inset(r, 0.035), BED, LAWN);
  return r;
}

const middle = (r: FracRect): [number, number] => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];

function plant(k: BuildingKit, r: FracRect, pick: number, size: number): void {
  if (pick % 2) cone(k, ...middle(r), size);
  else tree(k, ...middle(r), size, pick % 3 ? LEAF : LEAF_2);
}

/** With snow as thick as on the trees of the street beside it, blue below. Leaves show under it. */
export function tree(k: BuildingKit, x: number, y: number, r: number, leaf: typeof LEAF | typeof LEAF_2): void {
  roundTree(k, x, y, r, leaf);
  const crown = k.point(x, y, 3.5 + r);
  k.snowCap(circle({ x: crown.x, y: crown.y - r * 0.14 }, r * 0.94, r * 0.84, 10), 0.62);
  k.snowCap(circle({ x: crown.x + r * 0.08, y: crown.y - r * 0.34 }, r * 0.78, r * 0.62, 10), 1);
}

/** Clipped yew. It stays green in autumn. */
function cone(k: BuildingKit, x: number, y: number, size: number): void {
  const { light, shade, dark } = PARK_COLORS.yew;
  const foot = k.point(x, y, 0);
  /** A slice from the tip down, between two parts of its width. */
  const slice = (from: number, to: number, r: number, z0: number, z1: number) => [
    { x: foot.x, y: foot.y - z1 },
    ...Array.from({ length: 5 }, (_, i) => { const t = to + ((from - to) * i) / 4; return { x: foot.x + r * t, y: foot.y - z0 + r * 0.45 * Math.sqrt(1 - t * t) }; }),
  ];
  const height = size * 2.6;
  k.poly(slice(-1, 1, size * 0.82, 2, height + 1.2), dark);
  k.poly(slice(-1, 1, size * 0.68, 2.4, height), shade);
  k.poly(slice(-0.15, 1, size * 0.68, 2.4, height), light);
  k.snowCap(slice(-0.8, 0.9, size * 0.52, height * 0.5, height + 0.8), 1);
}

function flowers(k: BuildingKit, r: FracRect, variant: number): void {
  const axis = longAxis(r.x1 - r.x0, r.y1 - r.y0, false);
  const [a0, a1] = axis === 'x' ? [r.x0, r.x1] : [r.y0, r.y1];
  const [x, y] = middle(r);
  const count = Math.max(3, Math.round((a1 - a0) / 0.14));
  for (let i = 0; i < count; i++) {
    const spot = onAxis(axis, a0 + ((a1 - a0) * (i + 0.5)) / count, axis === 'x' ? y : x);
    k.bush(...spot, BED - 1, 2.6, i % 2 ? undefined : FLOWERS[variant % 3]);
    if (i % 2 === 0) k.snowCap(circle(k.point(...spot, BED + 1.6), 2.2, 1.8, 8), 1);
  }
}

/** Three trees in one large bed. */
function grove(k: BuildingKit, axis: Axis, [x, y]: [number, number]): void {
  const [a, b] = onAxis(axis, x, y);
  bed(k, rectOnAxis(axis, [a - 0.46, a + 0.46], [b - 0.24, b + 0.24]));
  [[-0.27, 0.07, 7.5], [0.02, -0.09, 9], [0.28, 0.08, 6.5]].forEach(([along, across, size], i) => tree(k, ...onAxis(axis, a + along, b + across), size, i === 1 ? LEAF_2 : LEAF));
}

/** Of a cafe, under its parasol. */
export function table(k: BuildingKit, x: number, y: number, color: number): void {
  k.line([k.point(x, y, 0), k.point(x, y, 9)], WOOD_DARK, 1.5);
  k.round(x, y, [[7, 0.13, color], [11.5, 0.012, 0]], color, 6);
}
