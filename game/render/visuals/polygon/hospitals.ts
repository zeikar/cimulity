/** Hospitals in three forms. All have white walls with a teal edge, a white cross on teal on the roof and on the walls, and at the street a red canopy with an ambulance. Pure. */

import type { Street } from '@/game/render/streetSides';
import { HOSPITAL } from '../style/buildingColors';
import { FLOWERS, LAWN, LEAF, SOIL, WHITE } from '../style/sharedColors';
import { both, wallPx, type BuildingKit, type Wall } from './buildingKit';
import { around, bins, parkedCar, planFor, shutter, tree, type Plan } from './civicParts';
import { onCircle } from './recipeParts';

const { wall: WALL, roof: ROOF, red: RED, teal: TEAL, sign: SIGN } = HOSPITAL;
/** Of half the square that it stands on: half its length, and half the thickness of its arms. */
const CROSS = { arm: 0.76, thickness: 0.27 } as const;
const WINDOWS = { lit: HOSPITAL.glass, dark: HOSPITAL.glassDark, pitch: 8, fill: 0.74 } as const;

/** A high slab with the helipad on it. */
export function hospitalSlab(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at } = plan;
  const main = rect({ x0: 0.12, y0: 0.12, x1: 1.88, y1: 0.92 });
  const block = k.box(main, 0, 62, WALL, ROOF);
  for (const w of both(block)) {
    for (let floor = 0; floor < 5; floor++) {
      k.windows(w, 4 + floor * 12, 10 + floor * 12, floor, { ...WINDOWS, u1: 0.98 });
    }
  }
  wallCross(k, plan.side(block), 0.5, 44, 12);
  k.rim(main, 62, TEAL, ROOF);
  roofCross(k, at(0.55, 0.52), 62);
  helipad(k, ...at(1.4, 0.52), 62);
  lowWing(k, plan);
}

/** A round tower of wards in the arm of two low wings, one with the helipad. */
export function roundHospital(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at } = plan;
  const leg = rect({ x0: 0.12, y0: 0.14, x1: 0.74, y1: 0.92 });
  const inner = plan.side(k.box(leg, 0, 26, WALL, ROOF));
  k.patch(inner, 0, 1, 23, 26, TEAL);
  k.windows(inner, 14, 20, 13, WINDOWS);
  k.rim(leg, 26, WHITE, ROOF);

  const [x, y] = at(1.34, 0.5);
  k.drum(x, y, 0.42, 0, 74, 6, 9, { wall: WALL, roof: ROOF, glass: HOSPITAL.glass, dark: HOSPITAL.glassDark, lit: HOSPITAL.glass });
  k.roundBody(x, y, [[74, 0.42, TEAL], [79, 0.42, 0]], TEAL);
  // Again, over the snow: like every raised edge it stays teal in winter.
  const edge = onCircle(x, y, 0.42);
  k.poly(Array.from({ length: 20 }, (_, i) => edge(i / 10, 79)), TEAL, true);
  // Nothing on a round roof says which way it is turned, and along the streets it would look like an X.
  k.shining(() => {
    k.disc(x, y, 79, 0.36, SIGN);
    for (const [dx, dy] of [[0.2, 0.065], [0.065, 0.2]]) {
      k.poly([[dx, -dy], [dx, dy], [-dx, dy], [-dx, -dy]].map(([right, down]) => k.point(x + right + down, y - right + down, 79)), WHITE);
    }
  });

  lowWing(k, plan);
  helipad(k, ...at(0.52, 1.33), 26);
}

/** Two gabled wings with dormers beside a higher middle, behind a garden. */
export function oldHospital(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, span, axis, view, isCorner } = plan;
  const { slate } = HOSPITAL;
  const along = axis('x');

  // The way to the door is between them, and the ambulance stands before the shorter one.
  k.flat(rect({ x0: 0.12, y0: 1, x1: 0.86, y1: 1.9 }), 0, LAWN);
  k.flat(rect({ x0: 1.14, y0: 1, x1: 1.88, y1: 1.64 }), 0, LAWN);

  const wing = (x0: number, x1: number, row: number): void => {
    const r = { x0, y0: 0.22, x1, y1: 0.94 };
    const walls = k.gable(rect(r), 0, 30, 12, along, WALL, slate);
    const [front, side] = [plan.front(walls), plan.side(walls)];
    const hasDoor = isCorner && x1 > 1;
    for (const w of [front, side]) k.windows(w, 17, 25, row + 17, WINDOWS);
    for (const w of hasDoor ? [front] : [front, side]) k.windows(w, 4, 12, row + 4, WINDOWS);
    if (hasDoor) entrance(k, plan, side, 0.2, 0.8);
    if (x1 > 1) wallCross(k, side, 0.5, 30, 5.6);
    dormer(k, plan, (x0 + x1) / 2, 0.76);
  };
  wing(0.12, 0.72, 20);
  const middle = { x0: 0.68, y0: 0.14, x1: 1.32, y1: 0.7 };
  for (const w of both(k.box(rect(middle), 0, 52, WALL, ROOF))) k.windows(w, 41, 48, 61, WINDOWS);
  k.rim(rect(middle), 52, TEAL, ROOF);
  roofCross(k, at(1, 0.42), 52, 0.25);
  const head = k.gable(rect({ x0: 0.68, y0: 0.7, x1: 1.32, y1: 1.16 }), 0, 38, 10, axis('y'), WALL, slate);
  wing(1.32, 1.88, 40);
  const front = plan.front(head);
  wallCross(k, front, 0.5, 32, 7.4);
  k.windows(front, 16, 23, 60, { ...WINDOWS, ...span(0.08, 0.92) });
  if (view === 'back') {
    shutter(k, front, 0.3, 0.7, 11);
    bins(k, plan, 0.48, 1.05);
  } else {
    entrance(k, plan, front, 0.18, 0.82);
    parkedCar(k, plan, 1.3, 1.74, WHITE, RED, true);
  }
  const [x, y] = at(0.5, 1.46);
  k.disc(x, y, 0, 0.23, LEAF.shade);
  k.disc(x, y, 1.5, 0.21, LEAF.light);
  k.disc(x, y, 1.5, 0.17, SOIL);
  for (let i = 0; i < 6; i++) k.disc(x + 0.1 * Math.cos((i * Math.PI) / 3), y + 0.1 * Math.sin((i * Math.PI) / 3), 2.5, 0.045, FLOWERS[i % 3]);
  k.disc(x, y, 3, 0.045, FLOWERS[3]);
  k.snowOnPlant(Array.from({ length: 14 }, (_, i) => onCircle(x, y, 0.2)(i / 7, 2.5)), SOIL);
  for (const [tx, ty] of [[0.24, 1.2], [1.42, 1.3], [1.76, 1.3], [0.24, 1.76]] as const) tree(k, at(tx, ty), 5);
}

/** On the front slope of a wing. */
function dormer(k: BuildingKit, { rect, front, axis }: Plan, x: number, y: number): void {
  const w = front(k.gable(rect({ x0: x - 0.1, y0: y - 0.24, x1: x + 0.1, y1: y }), 32, 6, 5, axis('y'), WALL, HOSPITAL.slate));
  k.pane(w, 0.25, 0.75, 1, 5, HOSPITAL.glassDark, false);
}

/** Low, along the street, with the way in. */
function lowWing(k: BuildingKit, plan: Plan): void {
  const { rect, at, span } = plan;
  const low = rect({ x0: 0.12, y0: 0.92, x1: 1.88, y1: 1.74 });
  const walls = k.box(low, 0, 26, WALL, ROOF);
  for (const w of both(walls)) {
    k.patch(w, 0, 1, 23, 26, TEAL);
    k.windows(w, 14, 20, 11, WINDOWS);
  }
  k.rim(low, 26, WHITE, ROOF);
  const [front, side] = [plan.front(walls), plan.side(walls)];
  if (plan.isCorner) entrance(k, plan, side, 0.22, 0.78);
  else k.windows(side, 3, 10, 12, WINDOWS);
  wallCross(k, front, span(0.25, 0.25).u0, 11, 10.5);
  if (plan.view === 'back') {
    k.windows(front, 3, 10, 12, { ...WINDOWS, ...span(0.4, 0.64) });
    shutter(k, front, 0.68, 0.9, 11);
    bins(k, plan, 1.12, 1.84);
    tree(k, at(0.2, 1.86), 4.4);
    for (const x of [0.4, 0.51, 0.62]) k.bush(...at(x, 1.86), 0, 2.8);
    return;
  }
  entrance(k, plan, front, 0.5, 0.98);
  tree(k, at(0.2, 1.88), 4.4);
  for (const x of [0.33, 0.44, 0.55]) k.bush(...at(x, 1.9), 0, 2.8);
  parkedCar(k, plan, 0.68, 1.8, WHITE, RED, true);
  tree(k, at(1.83, 1.85), 4.4);
}

/** Glass doors under a red canopy. */
function entrance(k: BuildingKit, { span }: Plan, w: Wall, from: number, to: number): void {
  const [door, canopy] = [span(from + 0.05, to - 0.05), span(from, to)];
  k.patch(w, door.u0, door.u1, 0, 11, HOSPITAL.door);
  k.patch(w, canopy.u0, canopy.u1, 11, 13, RED);
}

/** White cross on a teal square; `arm` is half the square in px. Never a red cross on white: that is the protected emblem of the Red Cross. */
function wallCross(k: BuildingKit, w: Wall, u: number, z: number, arm: number): void {
  const [half, thickness] = [arm * CROSS.arm, arm * CROSS.thickness];
  k.shining(() => {
    k.patch(w, u - wallPx(w, arm), u + wallPx(w, arm), z - arm, z + arm, SIGN);
    k.patch(w, u - wallPx(w, half), u + wallPx(w, half), z - thickness, z + thickness, WHITE);
    k.patch(w, u - wallPx(w, thickness), u + wallPx(w, thickness), z - half, z + half, WHITE);
  });
}

/** The square shines with the cross at night, or a hospital would be lost among the roofs; `arm` in tiles. */
function roofCross(k: BuildingKit, [x, y]: readonly [number, number], z: number, arm = 0.36): void {
  const [half, thickness] = [arm * CROSS.arm, arm * CROSS.thickness];
  k.shining(() => {
    k.flat(around(x, y, arm, arm), z, SIGN);
    k.flat(around(x, y, half, thickness), z, WHITE);
    k.flat(around(x, y, thickness, half), z, WHITE);
  });
}

function helipad(k: BuildingKit, x: number, y: number, z: number): void {
  const { deck, ring } = HOSPITAL;
  k.disc(x, y, z, 0.34, deck);
  k.disc(x, y, z, 0.28, ring);
  k.disc(x, y, z, 0.24, deck);
  // The letter H.
  k.flat({ x0: x - 0.1, y0: y - 0.12, x1: x - 0.05, y1: y + 0.12 }, z, WHITE);
  k.flat({ x0: x + 0.05, y0: y - 0.12, x1: x + 0.1, y1: y + 0.12 }, z, WHITE);
  k.flat({ x0: x - 0.05, y0: y - 0.02, x1: x + 0.05, y1: y + 0.02 }, z, WHITE);
}
