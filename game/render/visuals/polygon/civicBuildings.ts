/** One recipe per placed structure; each has a shape and a roof colour nothing else uses. Pure. */

import type { HarbourType, LandmarkType, StructureType } from '@/game/core/StructureMap';
import type { Street } from '@/game/render/streetSides';
import { BINS, CIVIC_WINDOWS, FIRE, HOSPITAL, POLICE, POWER_PLANT, ROOF_UNIT, SCHOOL, SKYLIGHT, WATER_TOWER } from '../style/buildingColors';
import { PAVEMENT, WATER } from '../style/groundColors';
import { CONCRETE, FLOWERS, LAWN, LEAF, METAL, METAL_DARK, POOL, SOIL, TRUNK, WHITE, WOOD_DARK } from '../style/sharedColors';
import { inShade } from '../style/tone';
import { BuildingKit, both, wallPx, type Side, type Wall, type Walls } from './buildingKit';
import { parkLook, type ParkJoins, type ParkLook } from './decorationPlacement';
import { fracToLocal, massingBoxFaces, type FracRect } from './massingGeometry';
import { fusionPlant, nuclearPlant, solarFarm, windTurbine } from './plantBuildings';

/** Every structure but the central station, the harbours, the airport and the landmarks, which have drawings of their own. */
export type CivicType = Exclude<StructureType, 'central_station' | 'airport' | HarbourType | LandmarkType>;

/** Rect around a middle point. */
const around = (cx: number, cy: number, halfX: number, halfY: number): FracRect => ({
  x0: cx - halfX,
  y0: cy - halfY,
  x1: cx + halfX,
  y1: cy + halfY,
});

/**
 * A building with a long front, drawn for a street on the lower left; for one on the lower right alone, x and y change places. One sees
 * its front, and with a street behind it its back. On a corner its short wall, the side, has a door too.
 */
interface Plan {
  view: 'front' | 'back';
  isCorner: boolean;
  rect: (r: FracRect) => FracRect;
  at: (x: number, y: number) => [number, number];
  front: (walls: Walls) => Wall;
  side: (walls: Walls) => Wall;
  /** Part of a wall. */
  span: (from: number, to: number) => { u0: number; u1: number };
  axis: (along: 'x' | 'y') => 'x' | 'y';
}

function planFor(street: Street): Plan {
  const own = { view: street === 'away' ? 'back' : 'front', isCorner: street === 'SW+SE' } as const;
  if (street !== 'SE') {
    return { ...own, rect: (r) => r, at: (x, y) => [x, y], front: ({ sw }) => sw, side: ({ se }) => se, span: (u0, u1) => ({ u0, u1 }), axis: (along) => along };
  }
  return {
    ...own,
    rect: ({ x0, y0, x1, y1 }) => ({ x0: y0, y0: x0, x1: y1, y1: x1 }),
    at: (x, y) => [y, x],
    front: ({ se }) => se,
    side: ({ sw }) => sw,
    // The end of a wall that is left on one is right on the other.
    span: (from, to) => ({ u0: 1 - to, u1: 1 - from }),
    axis: (along) => (along === 'x' ? 'y' : 'x'),
  };
}

const looksAt = (street: Street, { side }: { side: Side }): boolean => street.includes(side);

/** A roller door for deliveries. */
function shutter(k: BuildingKit, w: Wall, u0: number, u1: number, top: number): void {
  k.patch(w, u0, u1, 0, top, METAL_DARK);
  for (let z = 1; z + 1.6 < top; z += 2.6) k.patch(w, u0 + wallPx(w, 0.8), u1 - wallPx(w, 0.8), z, z + 1.7, FIRE.shutter);
}

/** Dustbins behind a building. */
function bins(k: BuildingKit, { rect }: Plan, x: number, y: number): void {
  for (const [at, color] of [[x, BINS[0]], [x + 0.13, METAL_DARK]] as const) k.prop(rect(around(at, y, 0.05, 0.05)), 0, 5, color, color);
}

/** A little ball tree on the forecourt. Low, so that it hides no sign. */
function tree(k: BuildingKit, [x, y]: readonly [number, number], r = 5): void {
  k.line([fracToLocal(x, y, 0), fracToLocal(x, y, r)], TRUNK, 1.8);
  k.bush(x, y, r * 0.75, r);
}

/** Along the front, as big as the cars on the streets; `load`: a van. */
function parkedCar(k: BuildingKit, { rect, front }: Plan, x: number, y: number, body: number, stripe: number, load = false): void {
  const r = { x0: x, y0: y, x1: x + 0.34, y1: y + 0.17 };
  k.masses.push({ rect: rect(r), top: 4 });
  k.patch(front(k.prop(rect(r), 0.8, 4, body, body)), 0, 1, 1.4, 2.8, stripe);
  const cabin = load ? { ...r, x1: x + 0.25 } : { ...r, x0: x + 0.07, x1: x + 0.25 };
  k.prop(rect(cabin), 4.8, load ? 4.4 : 2.4, load ? body : 0x7390a6, body);
}

// ---- police: blue roof, watch tower with a blue beacon; at the street a gold shield and patrol cars ----

function police(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, span } = plan;
  const tower = k.box({ x0: 0.14, y0: 0.14, x1: 0.62, y1: 0.62 }, 0, 58, POLICE.tower, POLICE.roof);
  for (const w of both(tower)) {
    k.patch(w, 0, 1, 45, 55, POLICE.blue);
    k.pane(w, 0.15, 0.85, 47, 53, 0xd8f0ff);
  }
  k.rim({ x0: 0.14, y0: 0.14, x1: 0.62, y1: 0.62 }, 58, WHITE, POLICE.roof);
  k.shining(() => k.round(0.38, 0.38, [[58, 0.09, POLICE.beacon], [66, 0.08, POLICE.beacon], [69, 0.04, 0]], 0xb5d6ff, 6));

  const hall = k.box(rect({ x0: 0.14, y0: 0.62, x1: 1.86, y1: 1.62 }), 0, 25, POLICE.wall, POLICE.blue);
  const [front, side] = [plan.front(hall), plan.side(hall)];
  const windows = { ...CIVIC_WINDOWS, pitch: 10 };
  for (const w of [front, side]) k.patch(w, 0, 1, 10, 14, POLICE.blue);
  k.windows(side, 16, 22, 1, windows);
  if (plan.isCorner) policeDoor(k, side, 0.5);
  else k.windows(side, 3, 8, 2, windows);
  k.mansard(rect({ x0: 0.1, y0: 0.58, x1: 1.9, y1: 1.66 }), 25, 9, 0.24, POLICE.blue, POLICE.roof);
  if (plan.view === 'back') {
    k.windows(front, 16, 22, 1, windows);
    k.windows(front, 3, 8, 2, { ...windows, ...span(0.02, 0.7) });
    k.patch(front, 0.78, 0.86, 0, 9, POLICE.door);
    bins(k, plan, 1.7, 1.74);
    for (const x of [0.3, 0.42, 0.9, 1.02]) k.bush(...at(x, 1.74), 0, 2.8);
    return;
  }
  // The shield takes one end of the street wall.
  k.windows(front, 16, 22, 1, { ...windows, ...span(0.3, 1) });
  shield(k, front, span(0.13, 0.13).u0);
  policeDoor(k, front, span(0.34, 0.34).u0);
  for (const x of [0.24, 0.36]) k.bush(...at(x, 1.72), 0, 2.8);
  parkedCar(k, plan, 0.92, 1.71, WHITE, POLICE.blue);
  parkedCar(k, plan, 1.36, 1.71, WHITE, POLICE.blue);
  tree(k, at(1.82, 1.78));
}

function policeDoor(k: BuildingKit, w: Wall, u: number): void {
  k.patch(w, u - wallPx(w, 4.2), u + wallPx(w, 4.2), 0, 9.5, POLICE.door);
  k.patch(w, u - wallPx(w, 5.6), u + wallPx(w, 5.6), 9.5, 11, WHITE);
}

function shield(k: BuildingKit, w: Wall, u: number): void {
  const half = wallPx(w, 6);
  k.poly(
    [w.at(u - half, 18), w.at(u, 20), w.at(u + half, 18), w.at(u + half, 10), w.at(u, 4), w.at(u - half, 10)],
    POLICE.badge,
    true,
  );
}

// ---- fire: red walls, hose tower; at the street white garage doors with an engine behind some ----

function fire(k: BuildingKit, street: Street): void {
  const { red, darkRed, roof, stripe } = FIRE;

  const tower = k.box({ x0: 0.14, y0: 0.14, x1: 0.68, y1: 0.68 }, 0, 76, red, darkRed);
  for (const w of both(tower)) {
    k.patch(w, 0, 1, 70, 74, WHITE);
    for (const z of [58, 46, 34]) k.pane(w, 0.3, 0.7, z, z + 8, CIVIC_WINDOWS.lit);
    // Hoses hung up to dry, towards the yard.
    if (street === 'away') for (const u of [0.12, 0.2, 0.8, 0.88]) k.line([w.at(u, 68), w.at(u, 36)], inShade(FIRE.stripe, w.shade), 1.6);
  }
  k.mansard({ x0: 0.1, y0: 0.1, x1: 0.72, y1: 0.72 }, 76, 9, 0.27, darkRed);

  const base = { x0: 0.14, y0: 0.68, x1: 1.86, y1: 1.82 };
  const hall = k.box(base, 0, 32, red, roof);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 28, 32, WHITE);
    k.patch(w, 0, 1, 19, 20.5, stripe);
    if (looksAt(street, w)) garageDoors(k, w, w.side === 'SW' ? 3 : 2);
    else yardWall(k, w);
    k.windows(w, 21.5, 26.5, 1, CIVIC_WINDOWS);
  }
  k.rim(base, 32, WHITE, roof);
  k.box({ x0: 1.2, y0: 0.95, x1: 1.6, y1: 1.3 }, 32, 5, ...ROOF_UNIT);
}

/** Without a street: a small door, a reel of hose, and windows. */
function yardWall(k: BuildingKit, w: Wall): void {
  k.patch(w, wallPx(w, 4), wallPx(w, 11), 0, 11, WHITE);
  const reel = (radius: number, color: number): void => {
    const c = w.at(wallPx(w, 17), 7);
    k.poly(Array.from({ length: 10 }, (_, i) => ({ x: c.x + radius * Math.cos((i * Math.PI) / 5), y: c.y + radius * Math.sin((i * Math.PI) / 5) })), inShade(color, w.shade));
  };
  reel(4, FIRE.stripe);
  reel(1.7, FIRE.bay);
  k.windows(w, 5, 13, 2, { ...CIVIC_WINDOWS, u0: wallPx(w, 23), u1: 0.97 });
}

function garageDoors(k: BuildingKit, w: Wall, count: number): void {
  for (let i = 0; i < count; i++) {
    const u0 = 0.05 + (0.9 * i) / count;
    const u1 = u0 + 0.9 / count - 0.05;
    k.patch(w, u0, u1, 0, 17, WHITE);
    if (i % 2 === 1) {
      // Open, with the front of an engine in it.
      const at = (u: number) => u0 + (u1 - u0) * u;
      k.patch(w, at(0.08), at(0.92), 0, 15.5, FIRE.bay);
      k.patch(w, at(0.18), at(0.82), 1.5, 11.5, FIRE.red);
      k.patch(w, at(0.24), at(0.76), 6.5, 10.5, SKYLIGHT);
      k.patch(w, at(0.18), at(0.82), 1.5, 3.5, WHITE);
      continue;
    }
    for (const z of [4, 8, 12]) k.patch(w, u0 + 0.02, u1 - 0.02, z, z + 1, FIRE.shutter);
    k.pane(w, u0 + 0.03, u1 - 0.03, 13, 16, CIVIC_WINDOWS.lit);
  }
}

// ---- hospital: white block, red crosses on roof and wall, helipad; at the street the way in and an ambulance ----

function hospital(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, span } = plan;
  const { wall, roof, red, teal } = HOSPITAL;
  const windows = { lit: HOSPITAL.glass, dark: HOSPITAL.glassDark, pitch: 8, fill: 0.74 };

  const main = rect({ x0: 0.12, y0: 0.12, x1: 1.88, y1: 0.92 });
  const block = k.box(main, 0, 62, wall, roof);
  for (const w of both(block)) {
    for (let floor = 0; floor < 5; floor++) {
      k.windows(w, 4 + floor * 12, 10 + floor * 12, floor, { ...windows, u1: 0.98 });
    }
  }
  wallCross(k, plan.side(block), 0.5, 44, 9);
  k.rim(main, 62, teal, roof);
  k.flat(rect(around(0.55, 0.52, 0.3, 0.1)), 62, red);
  k.flat(rect(around(0.55, 0.52, 0.1, 0.3)), 62, red);
  helipad(k, ...at(1.4, 0.52), 62);

  const low = rect({ x0: 0.12, y0: 0.92, x1: 1.88, y1: 1.74 });
  const walls = k.box(low, 0, 26, wall, roof);
  for (const w of both(walls)) {
    k.patch(w, 0, 1, 23, 26, teal);
    k.windows(w, 14, 20, 11, windows);
  }
  k.rim(low, 26, WHITE, roof);
  const [front, side] = [plan.front(walls), plan.side(walls)];
  const entrance = (w: Wall, from: number, to: number): void => {
    const [door, canopy] = [span(from + 0.05, to - 0.05), span(from, to)];
    k.patch(w, door.u0, door.u1, 0, 11, HOSPITAL.door);
    k.patch(w, canopy.u0, canopy.u1, 11, 13, red);
  };
  if (plan.isCorner) entrance(side, 0.22, 0.78);
  else k.windows(side, 3, 10, 12, windows);
  if (plan.view === 'back') {
    k.windows(front, 3, 10, 12, { ...windows, ...span(0.02, 0.6) });
    shutter(k, front, 0.68, 0.9, 11);
    bins(k, plan, 1.12, 1.84);
    tree(k, at(0.2, 1.86), 4.4);
    for (const x of [0.4, 0.51, 0.62]) k.bush(...at(x, 1.86), 0, 2.8);
    return;
  }
  entrance(front, 0.5, 0.98);
  wallCross(k, front, span(0.25, 0.25).u0, 11, 8);
  tree(k, at(0.2, 1.88), 4.4);
  for (const x of [0.33, 0.44, 0.55]) k.bush(...at(x, 1.9), 0, 2.8);
  parkedCar(k, plan, 0.68, 1.8, WHITE, HOSPITAL.red, true);
  tree(k, at(1.83, 1.85), 4.4);
}

/** Red cross on a white square; `arm` is half its size in px. */
function wallCross(k: BuildingKit, w: Wall, u: number, z: number, arm: number): void {
  const length = wallPx(w, arm);
  const thickness = wallPx(w, arm / 3);
  k.shining(() => {
    k.patch(w, u - length * 1.35, u + length * 1.35, z - arm * 1.35, z + arm * 1.35, WHITE);
    k.patch(w, u - length, u + length, z - arm / 3, z + arm / 3, HOSPITAL.red);
    k.patch(w, u - thickness, u + thickness, z - arm, z + arm, HOSPITAL.red);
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

// ---- school: yellow walls, teal roof, bell cupola; at the street a lawn and a flag, behind it an orange court ----

function school(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, axis } = plan;
  const { wall, roof } = SCHOOL;
  const windows = { ...CIVIC_WINDOWS, pitch: 9, fill: 0.7 };

  const hall = k.gable(rect({ x0: 0.12, y0: 0.14, x1: 1.88, y1: 0.86 }), 0, 27, 12, axis('x'), wall, roof);
  for (const w of both(hall)) {
    for (const floor of [0, 1]) k.windows(w, 4 + floor * 12, 11 + floor * 12, floor, windows);
  }
  const door = (w: Wall, u: number, half: number): void => k.patch(w, u - wallPx(w, half), u + wallPx(w, half), 0, 12, SCHOOL.door);
  if (plan.isCorner) door(plan.side(hall), 0.5, 4);
  const cupola = k.box(rect({ x0: 0.8, y0: 0.36, x1: 1.12, y1: 0.68 }), 34, 16, WHITE, WHITE);
  for (const w of both(cupola)) k.patch(w, 0.25, 0.75, 4, 13, SCHOOL.bell);
  k.mansard(rect({ x0: 0.76, y0: 0.32, x1: 1.16, y1: 0.72 }), 50, 9, 0.19, roof);

  if (plan.view === 'front') {
    k.flat(rect({ x0: 0.7, y0: 0.88, x1: 1.88, y1: 1.88 }), 0, LAWN);
    // The way to the hall.
    k.flat(rect({ x0: 1.2, y0: 0.86, x1: 1.38, y1: 1.9 }), 0, PAVEMENT.base);
    door(plan.front(hall), plan.span(0.665, 0.665).u0, 4);
    for (const [x, y] of [[0.98, 1.2], [1.62, 1.2], [0.98, 1.66], [1.62, 1.66]] as const) tree(k, at(x, y), 4.2);
  } else {
    court(k);
    for (const x of [0.95, 1.25, 1.55]) tree(k, [x, 0.93], 4.2);
  }
  const wing = k.gable(rect({ x0: 0.12, y0: 0.86, x1: 0.68, y1: 1.86 }), 0, 20, 9, axis('y'), wall, roof);
  k.windows(plan.side(wing), 5, 13, 5, windows);
  if (plan.view === 'back') {
    k.windows(plan.front(wing), 5, 13, 6, windows);
    return;
  }
  door(plan.front(wing), 0.5, 3.4);
  const [x, y] = at(1.78, 0.98);
  const [foot, top] = [fracToLocal(x, y, 0), fracToLocal(x, y, 44)];
  k.line([foot, top], METAL, 1.5);
  k.poly([top, { x: top.x + 8, y: top.y + 7.6 }, { x: top.x, y: top.y + 9 }], SCHOOL.door);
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

// ---- power plant: two cooling towers, hall with a yellow bolt at the street ----

/** Never turned towards the street: its smoke must stay where it is. */
function powerPlant(k: BuildingKit, street: Street): void {
  coolingTower(k, 0.55, 0.55);
  coolingTower(k, 1.45, 0.55);

  const base = { x0: 0.12, y0: 1.08, x1: 1.88, y1: 1.86 };
  const hall = k.box(base, 0, 25, POWER_PLANT.hall, POWER_PLANT.roof);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 21, 25, POWER_PLANT.bolt);
    // The bolt or a door for deliveries takes the left end of the wall.
    const sign = wallPx(w, 24);
    k.windows(w, 5, 15, 1, { lit: CIVIC_WINDOWS.lit, dark: METAL_DARK, pitch: 9, fill: 0.6, u0: sign, u1: 0.98, share: 0.7 });
    if (!looksAt(street, w)) shutter(k, w, wallPx(w, 5), wallPx(w, 19), 15);
  }
  k.rim(base, 25, WHITE, POWER_PLANT.roof);
  k.flat({ x0: 0.28, y0: 1.24, x1: 1.72, y1: 1.5 }, 25, SKYLIGHT, true);
  for (const w of both(hall)) if (looksAt(street, w)) boltSign(k, w);
}

function coolingTower(k: BuildingKit, x: number, y: number): void {
  const { tower, band, mouth } = POWER_PLANT;
  k.chimney(
    x,
    y,
    [
      [0, 0.44, tower],
      [16, 0.37, tower],
      [34, 0.31, tower],
      [50, 0.29, tower],
      [62, 0.31, band],
      [68, 0.33, 0],
    ],
    mouth,
    12,
  );
}

function boltSign(k: BuildingKit, w: Wall): void {
  const px = wallPx(w, 1);
  const u = 12 * px;
  k.patch(w, u - 9 * px, u + 9 * px, 1, 20, POWER_PLANT.sign);
  const bolt = [[2, 19], [-6, 9], [-1, 9], [-3, 2], [6, 12], [1, 12]];
  k.poly(bolt.map(([dx, z]) => w.at(u + dx * px, z)), POWER_PLANT.bolt);
}

// ---- water tower: blue tank with a white band on legs ----

function waterTower(k: BuildingKit): void {
  const P = fracToLocal;
  const { tank, tankDark, top, leg: LEG, slab } = WATER_TOWER;
  /** Legs lean in towards the tank. */
  const leg = (x: number, y: number) =>
    k.line([P(x, y, 0), P(0.5 + (x - 0.5) * 0.7, 0.5 + (y - 0.5) * 0.7, 42)], LEG, 2.5);

  k.disc(0.5, 0.5, 0, 0.34, slab);
  leg(0.24, 0.24);
  leg(0.76, 0.24);
  leg(0.24, 0.76);
  k.round(0.5, 0.5, [[0, 0.07, METAL], [42, 0.07, 0]], LEG, 4);
  k.line([P(0.76, 0.24, 20), P(0.76, 0.76, 20), P(0.24, 0.76, 20)], LEG, 1.5);
  k.line([P(0.76, 0.76, 0), P(0.68, 0.68, 42)], LEG, 2.5);
  k.round(
    0.5,
    0.5,
    [
      [38, 0.16, tankDark],
      [45, 0.34, tank],
      [54, 0.35, WHITE],
      [58, 0.35, tank],
      [66, 0.34, tankDark],
      [77, 0.06, 0],
    ],
    top,
    12,
  );
  // The tank stands on legs, so its shadow is added by hand.
  k.masses.push({ rect: { x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 }, top: 66 });
}

/** The four places that a quarter turn takes to each other, so that the drawing is the same from every side. */
const allRound = (x: number, y: number): readonly (readonly [number, number])[] =>
  ([[x, y], [-y, x], [-x, -y], [y, -x]] as const).map(([dx, dy]) => [0.5 + dx, 0.5 + dy]);

/** `joins`: at the four sides of the picture. */
export interface ParkGround { look: ParkLook; joins: ParkJoins }

/**
 * Ground layer of the park; trees, benches and flower beds stay sprites. A path leads out on every side, and the hedge is open
 * towards other parks, so that parks side by side become one.
 */
function park(k: BuildingKit, { look, joins: [north, east, south, west] }: ParkGround): void {
  const { base: path, joint } = PAVEMENT;
  const half = 0.065;
  k.flat({ x0: 0.5 - half, y0: 0, x1: 0.5 + half, y1: 1 }, 0, path);
  k.flat({ x0: 0, y0: 0.5 - half, x1: 1, y1: 0.5 + half }, 0, path);

  /** Along both sides that meet at the back or in front, up to the next park or to the corner. */
  const hedges = (at: number, alongX: boolean, alongY: boolean) => {
    const [x0, x1, y0, y1] = [west ? 0 : 0.09, east ? 1 : 0.91, north ? 0 : 0.09, south ? 1 : 0.91];
    const pieces = [
      ...(alongX ? [[x0, 0.38], [0.62, x1]].map(([from, to]) => ({ x0: from, y0: at - 0.045, x1: to, y1: at + 0.045 })) : []),
      ...(alongY ? [[y0, 0.38], [0.62, y1]].map(([from, to]) => ({ x0: at - 0.045, y0: from, x1: at + 0.045, y1: to })) : []),
    ];
    for (const r of pieces) {
      // Without lines: they would be a third of so low a thing.
      const { top, left, right } = massingBoxFaces(r, 0, 4);
      k.poly(left, inShade(LEAF.shade, 0.85));
      k.poly(right, LEAF.shade);
      k.poly(top, LEAF.light);
    }
  };
  hedges(0.08, !north, !west);
  if (look !== 'grove') {
    k.disc(0.5, 0.5, 0, 0.3, joint);
    k.disc(0.5, 0.5, 0, 0.27, path);
  }
  if (look === 'fountain') {
    k.round(0.5, 0.5, [[0, 0.17, CONCRETE], [3.5, 0.18, 0]], WHITE, 12);
    k.disc(0.5, 0.5, 3.5, 0.145, POOL);
    k.round(0.5, 0.5, [[3, 0.03, CONCRETE], [9, 0.03, 0]], CONCRETE, 6);
    k.disc(0.5, 0.5, 9, 0.07, WHITE);
    k.disc(0.5, 0.5, 9.8, 0.05, POOL);
    k.disc(0.5, 0.5, 12, 0.025, WHITE);
  } else if (look === 'pond') {
    k.disc(0.5, 0.5, 0, 0.23, SOIL);
    k.disc(0.5, 0.5, -0.8, 0.205, WATER.base);
    for (const [x, y] of allRound(0.12, 0.04)) k.disc(x, y, -0.8, 0.03, LEAF.light);
    k.disc(0.5, 0.5, 0, 0.022, FLOWERS[2]);
  } else if (look === 'pavilion') {
    k.round(0.5, 0.5, [[0, 0.2, CONCRETE], [2.2, 0.2, 0]], WHITE, 10);
    for (const [x, y] of allRound(0.11, 0.11)) k.line([fracToLocal(x, y, 2.2), fracToLocal(x, y, 11)], WOOD_DARK, 1.2);
    k.round(0.5, 0.5, [[10.5, 0.21, FLOWERS[0]], [17, 0.02, 0]], WHITE, 10);
  }
  hedges(0.92, !south, !east);
}

const RECIPES: Record<Exclude<CivicType, 'park'>, (k: BuildingKit, street: Street) => void> = {
  police_station: police,
  fire_station: fire,
  hospital,
  school,
  power_plant: powerPlant,
  wind_turbine: windTurbine,
  solar_farm: solarFarm,
  nuclear_plant: nuclearPlant,
  fusion_plant: fusionPlant,
  water_tower: waterTower,
};

/** `street` has no say in a water tower, a park and the plants that look the same from every side. `ground`: only of a park, a lone one if there is none. */
export function drawCivicBuilding(type: CivicType, seed: number, street: Street, ground: ParkGround = { look: parkLook(seed), joins: [false, false, false, false] }): BuildingKit {
  const k = new BuildingKit('normal', seed);
  if (type === 'park') park(k, ground);
  else RECIPES[type](k, street);
  return k;
}
