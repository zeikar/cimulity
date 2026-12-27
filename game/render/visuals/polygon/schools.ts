/** Schools in three forms. All have yellow walls, teal roofs, a flag at the street, and a place to play. Pure. */

import type { Street } from '@/game/render/streetSides';
import { CIVIC_WINDOWS, SCHOOL } from '../style/buildingColors';
import { PAVEMENT } from '../style/groundColors';
import { LAWN, METAL, WHITE } from '../style/sharedColors';
import { both, wallPx, type BuildingKit, type Wall } from './buildingKit';
import { bins, planFor, tree, type Plan } from './civicParts';
import { fracToLocal, type Point } from './massingGeometry';
import { parapet } from './recipeParts';

const { wall: WALL, roof: ROOF } = SCHOOL;
const WINDOWS = { ...CIVIC_WINDOWS, pitch: 9, fill: 0.7 };

const door = (k: BuildingKit, w: Wall, u: number, half: number): void => k.patch(w, u - wallPx(w, half), u + wallPx(w, half), 0, 12, SCHOOL.door);

function flag(k: BuildingKit, { at }: Plan, x: number, y: number): void {
  const [foot, top] = [fracToLocal(...at(x, y), 0), fracToLocal(...at(x, y), 44)];
  k.line([foot, top], METAL, 1.5);
  k.poly([top, { x: top.x + 8, y: top.y + 7.6 }, { x: top.x, y: top.y + 9 }], SCHOOL.door);
}

/** Two gabled wings and a bell cupola; at the street a lawn, behind it an orange court. */
export function belfrySchool(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, axis } = plan;
  const hall = k.gable(rect({ x0: 0.12, y0: 0.14, x1: 1.88, y1: 0.86 }), 0, 27, 12, axis('x'), WALL, ROOF);
  for (const w of both(hall)) {
    for (const floor of [0, 1]) k.windows(w, 4 + floor * 12, 11 + floor * 12, floor, WINDOWS);
  }
  if (plan.isCorner) door(k, plan.side(hall), 0.5, 4);
  const cupola = k.box(rect({ x0: 0.8, y0: 0.36, x1: 1.12, y1: 0.68 }), 34, 16, WHITE, WHITE);
  for (const w of both(cupola)) k.patch(w, 0.25, 0.75, 4, 13, SCHOOL.bell);
  k.mansard(rect({ x0: 0.76, y0: 0.32, x1: 1.16, y1: 0.72 }), 50, 9, 0.19, ROOF);

  if (plan.view === 'front') {
    k.flat(rect({ x0: 0.7, y0: 0.88, x1: 1.88, y1: 1.88 }), 0, LAWN);
    // The way to the hall.
    k.flat(rect({ x0: 1.2, y0: 0.86, x1: 1.38, y1: 1.9 }), 0, PAVEMENT.base);
    door(k, plan.front(hall), plan.span(0.665, 0.665).u0, 4);
    for (const [x, y] of [[0.98, 1.2], [1.62, 1.2], [0.98, 1.66], [1.62, 1.66]] as const) tree(k, at(x, y), 4.2);
  } else {
    court(k);
    for (const x of [0.95, 1.25, 1.55]) tree(k, [x, 0.93], 4.2);
  }
  const wing = k.gable(rect({ x0: 0.12, y0: 0.86, x1: 0.68, y1: 1.86 }), 0, 20, 9, axis('y'), WALL, ROOF);
  k.windows(plan.side(wing), 5, 13, 5, WINDOWS);
  if (plan.view === 'back') {
    k.windows(plan.front(wing), 5, 13, 6, WINDOWS);
    return;
  }
  door(k, plan.front(wing), 0.5, 3.4);
  flag(k, plan, 1.78, 0.98);
}

/** Only seen from behind, where the front is on the far side. */
function court(k: BuildingKit): void {
  const P = fracToLocal;
  k.flat({ x0: 0.72, y0: 0.95, x1: 1.88, y1: 1.88 }, 0, SCHOOL.court, true);
  k.line([P(0.82, 1.42, 0), P(1.78, 1.42, 0)], WHITE, 1.4);
  k.disc(1.3, 1.42, 0, 0.17, WHITE);
  k.disc(1.3, 1.42, 0, 0.13, SCHOOL.court);
  k.line([P(0.8, 1.03, 0), P(1.8, 1.03, 0), P(1.8, 1.8, 0), P(0.8, 1.8, 0), P(0.8, 1.03, 0)], WHITE, 1.2);
}

/** Flat blocks with coloured panels, a gym under a barrel roof, and a running track. */
export function modernSchool(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, axis } = plan;
  const { panels } = SCHOOL;
  const floors = (w: Wall, count: number, row: number): void => {
    const n = Math.max(2, Math.round((w.tiles * 32) / 9));
    for (let floor = 0; floor < count; floor++) {
      const z = 1.5 + floor * 12;
      for (let i = 0; i < n; i++) k.patch(w, (i + 0.15) / n, (i + 0.85) / n, z, z + 3, panels[(i + floor + row) % panels.length]);
      k.windows(w, z + 3, z + 9, row + floor, WINDOWS);
    }
  };
  const high = rect({ x0: 0.12, y0: 0.12, x1: 1.16, y1: 0.76 });
  const main = k.box(high, 0, 28, WALL, ROOF);
  for (const w of both(main)) floors(w, 2, 0);
  parapet(k, high, 28, WHITE, ROOF);
  const gym = k.vault(rect({ x0: 1.16, y0: 0.12, x1: 1.88, y1: 0.76 }), axis('x'), 0, 15, 9, WALL, ROOF);
  k.windows(plan.front(gym), 5, 11, 7, WINDOWS);
  k.windows(plan.side(gym), 5, 11, 8, WINDOWS);
  if (plan.isCorner) door(k, plan.side(gym), 0.5, 4);

  track(k, plan);
  const wing = rect({ x0: 0.12, y0: 0.76, x1: 0.64, y1: 1.86 });
  const low = k.box(wing, 0, 16, WALL, ROOF);
  floors(plan.side(low), 1, 1);
  parapet(k, wing, 16, WHITE, ROOF);
  const front = plan.front(low);
  if (plan.view === 'back') {
    floors(front, 1, 2);
    bins(k, plan, 0.78, 0.86);
    return;
  }
  door(k, front, 0.5, 4);
  k.patch(front, 0.15, 0.85, 12, 14, panels[0]);
  flag(k, plan, 0.76, 1.84);
}

/** Red lanes round a lawn. */
function track(k: BuildingKit, { at }: Plan): void {
  const [x, y, straight] = [1.27, 1.36, 0.13];
  const oval = (radius: number): Point[] => Array.from({ length: 24 }, (_, i) => {
    const angle = ((i + 0.5) * Math.PI) / 12;
    return fracToLocal(...at(x + Math.sign(Math.cos(angle)) * straight + radius * Math.cos(angle), y + radius * Math.sin(angle)), 0);
  });
  k.poly(oval(0.45), SCHOOL.track, true);
  for (const radius of [0.4, 0.33]) k.line([...oval(radius), oval(radius)[0]], WHITE, 1);
  k.poly(oval(0.25), LAWN);
}

/** Low wings round a yard, and a slim tower. */
export function courtyardSchool(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, axis } = plan;
  k.flat(rect({ x0: 0.5, y0: 0.6, x1: 1.5, y1: 1.88 }), 0, PAVEMENT.base);
  const hall = k.gable(rect({ x0: 0.12, y0: 0.12, x1: 1.88, y1: 0.66 }), 0, 24, 10, axis('x'), WALL, ROOF);
  for (const w of both(hall)) for (const floor of [0, 1]) k.windows(w, 3 + floor * 11, 9.5 + floor * 11, floor, WINDOWS);
  for (let i = 0; i < 5; i++) k.flat(rect({ x0: 0.8, y0: 0.9 + i * 0.13, x1: 0.92, y1: 1.02 + i * 0.13 }), 0, SCHOOL.panels[i % 3]);
  tree(k, at(1.05, 1.2), 7);
  const left = k.gable(rect({ x0: 0.12, y0: 0.66, x1: 0.6, y1: 1.5 }), 0, 14, 8, axis('y'), WALL, ROOF);
  k.windows(plan.side(left), 4, 10, 5, WINDOWS);
  const square = rect({ x0: 0.16, y0: 1.5, x1: 0.5, y1: 1.84 });
  const tower = k.box(square, 0, 46, WALL, WHITE);
  for (const w of both(tower)) {
    for (let i = 0; i < 4; i++) k.patch(w, 0.25, 0.75, 33 + i * 2.6, 34.6 + i * 2.6, SCHOOL.bell);
    k.windows(w, 18, 26, 9, { ...WINDOWS, u0: 0.2, u1: 0.8 });
  }
  k.hip(square, 46, 16, ROOF);
  const right = k.gable(rect({ x0: 1.4, y0: 0.66, x1: 1.88, y1: 1.5 }), 0, 14, 8, axis('y'), WALL, ROOF);
  k.windows(plan.side(right), 4, 10, 6, WINDOWS);
  if (plan.view === 'back') {
    k.windows(plan.front(tower), 4, 10, 10, { ...WINDOWS, u0: 0.2, u1: 0.8 });
    k.windows(plan.front(right), 4, 10, 7, WINDOWS);
    return;
  }
  door(k, plan.front(tower), 0.5, 3.4);
  door(k, plan.front(right), 0.5, 3.4);
  if (plan.isCorner) door(k, plan.side(right), 0.5, 3.4);
  flag(k, plan, 1.3, 1.8);
}
