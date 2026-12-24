/** One recipe per placed structure; each has a shape and a roof colour nothing else uses. Pure. */

import type { StructureType } from '@/game/core/StructureMap';
import { PAVEMENT, WATER } from '../style/groundColors';
import { CONCRETE, FLOWERS, LEAF, POOL, SOIL, WHITE as WARM_WHITE, WOOD_DARK } from '../style/sharedColors';
import { inShade } from '../style/tone';
import { BuildingKit, both, wallPx, type Wall } from './buildingKit';
import { parkLook, type ParkJoins, type ParkLook } from './decorationPlacement';
import { fracToLocal, massingBoxFaces, type FracRect } from './massingGeometry';

/** Every structure but the central station, which keeps its own drawing. */
export type CivicType = Exclude<StructureType, 'central_station'>;

const WHITE = 0xf7f8f6;
const WARM_WINDOWS = { lit: 0xffe3a0, dark: 0x4a6880 };

/** Rect around a middle point. */
const around = (cx: number, cy: number, halfX: number, halfY: number): FracRect => ({
  x0: cx - halfX,
  y0: cy - halfY,
  x1: cx + halfX,
  y1: cy + halfY,
});

// ---- police: navy roof, watch tower with a blue beacon, gold shield, patrol cars ----

function police(k: BuildingKit): void {
  const NAVY = 0x24427c;
  const PALE = 0xe4ecf4;

  const tower = k.box({ x0: 0.14, y0: 0.14, x1: 0.62, y1: 0.62 }, 0, 58, 0xdbe6f2, NAVY);
  for (const w of both(tower)) {
    k.patch(w, 0, 1, 46, 54, 0x2f6fd0);
    k.pane(w, 0.15, 0.85, 47.5, 52.5, 0xd8f0ff);
  }
  k.round(0.38, 0.38, [[58, 0.09, 0x2f7bff], [66, 0.08, 0x2f7bff], [69, 0.04, 0]], 0x9cc6ff, 5);

  const hall = k.box({ x0: 0.14, y0: 0.62, x1: 1.86, y1: 1.62 }, 0, 25, PALE, NAVY);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 10, 14, NAVY);
    // The shield takes the left end of the street wall.
    k.windows(w, 16, 22, 1, { ...WARM_WINDOWS, pitch: 10, u0: w.side === 'SW' ? 0.3 : 0 });
  }
  k.mansard({ x0: 0.1, y0: 0.58, x1: 1.9, y1: 1.66 }, 25, 9, 0.24, NAVY, 0x35599c);
  k.patch(hall.se, 0.36, 0.64, 0, 9.5, 0x1d2c4a);
  k.patch(hall.se, 0.3, 0.7, 9.5, 11, WHITE);
  shield(k, hall.sw);
  patrolCar(k, 0.85);
  patrolCar(k, 1.36);
}

function shield(k: BuildingKit, w: Wall): void {
  const u = 0.17;
  const half = wallPx(w, 6);
  k.poly(
    [w.at(u - half, 18), w.at(u, 20), w.at(u + half, 18), w.at(u + half, 10), w.at(u, 4), w.at(u - half, 10)],
    0xf4c542,
    true,
  );
}

function patrolCar(k: BuildingKit, x: number): void {
  k.box({ x0: x, y0: 1.7, x1: x + 0.34, y1: 1.88 }, 0, 4, WHITE, WHITE);
  k.flat({ x0: x + 0.1, y0: 1.72, x1: x + 0.24, y1: 1.86 }, 5, 0x9fc4ec);
}

// ---- fire: red walls, white garage doors, hose tower ----

function fire(k: BuildingKit): void {
  const RED = 0xd8342a;

  const tower = k.box({ x0: 0.14, y0: 0.14, x1: 0.68, y1: 0.68 }, 0, 76, RED, 0x9c231d);
  for (const w of both(tower)) {
    k.patch(w, 0, 1, 70, 74, WHITE);
    for (const z of [58, 46, 34]) k.pane(w, 0.3, 0.7, z, z + 8, WARM_WINDOWS.lit);
  }
  k.mansard({ x0: 0.1, y0: 0.1, x1: 0.72, y1: 0.72 }, 76, 9, 0.27, 0x9c231d);

  const hall = k.box({ x0: 0.14, y0: 0.68, x1: 1.86, y1: 1.82 }, 0, 32, RED, 0xb9b2a8);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 28, 32, WHITE);
    k.patch(w, 0, 1, 19, 20.5, 0xf7c93d);
    garageDoors(k, w, w.side === 'SW' ? 3 : 2);
    k.windows(w, 21.5, 26.5, 1, WARM_WINDOWS);
  }
  k.box({ x0: 1.2, y0: 0.95, x1: 1.6, y1: 1.3 }, 32, 5, 0xd9d4cc, 0xf0ece4);
}

function garageDoors(k: BuildingKit, w: Wall, count: number): void {
  for (let i = 0; i < count; i++) {
    const u0 = 0.05 + (0.9 * i) / count;
    const u1 = u0 + 0.9 / count - 0.05;
    k.patch(w, u0, u1, 0, 17, WHITE);
    for (const z of [4, 8, 12]) k.patch(w, u0 + 0.02, u1 - 0.02, z, z + 1, 0x9aa4aa);
    k.pane(w, u0 + 0.03, u1 - 0.03, 13, 16, 0xffd070);
  }
}

// ---- hospital: white block, red crosses on roof and walls, helipad ----

const CROSS_RED = 0xe0312f;

function hospital(k: BuildingKit): void {
  const ROOF = 0xe3eaec;
  const windows = { lit: 0xd8f6ff, dark: 0x6b9fb0, pitch: 8, fill: 0.74 };

  const block = k.box({ x0: 0.12, y0: 0.12, x1: 1.88, y1: 0.92 }, 0, 62, WHITE, ROOF);
  for (const w of both(block)) {
    for (let floor = 0; floor < 5; floor++) {
      k.windows(w, 4 + floor * 12, 10 + floor * 12, floor, { ...windows, u1: 0.98 });
    }
  }
  wallCross(k, block.se, 0.5, 44, 9);
  k.flat(around(0.55, 0.52, 0.3, 0.1), 62, CROSS_RED);
  k.flat(around(0.55, 0.52, 0.1, 0.3), 62, CROSS_RED);
  helipad(k, 1.4, 0.52, 62);

  const entrance = k.box({ x0: 0.12, y0: 0.92, x1: 1.88, y1: 1.74 }, 0, 26, WHITE, ROOF);
  for (const w of both(entrance)) {
    k.patch(w, 0, 1, 23, 26, 0x43b3b5);
    k.windows(w, 14, 20, 11, windows);
  }
  k.patch(entrance.sw, 0.55, 0.93, 0, 11, 0x2c6f78);
  k.patch(entrance.sw, 0.5, 0.98, 11, 13, CROSS_RED);
  wallCross(k, entrance.sw, 0.25, 11, 8);
  k.windows(entrance.se, 3, 10, 12, windows);
}

/** Red cross on a white square; `arm` is half its size in px. */
function wallCross(k: BuildingKit, w: Wall, u: number, z: number, arm: number): void {
  const length = wallPx(w, arm);
  const thickness = wallPx(w, arm / 3);
  k.patch(w, u - length * 1.35, u + length * 1.35, z - arm * 1.35, z + arm * 1.35, WHITE);
  k.patch(w, u - length, u + length, z - arm / 3, z + arm / 3, CROSS_RED);
  k.patch(w, u - thickness, u + thickness, z - arm, z + arm, CROSS_RED);
}

function helipad(k: BuildingKit, x: number, y: number, z: number): void {
  const DECK = 0x5c6a70;
  k.disc(x, y, z, 0.34, DECK);
  k.disc(x, y, z, 0.28, 0xf2d24a);
  k.disc(x, y, z, 0.24, DECK);
  // The letter H.
  k.flat({ x0: x - 0.1, y0: y - 0.12, x1: x - 0.05, y1: y + 0.12 }, z, WHITE);
  k.flat({ x0: x + 0.05, y0: y - 0.12, x1: x + 0.1, y1: y + 0.12 }, z, WHITE);
  k.flat({ x0: x - 0.05, y0: y - 0.02, x1: x + 0.05, y1: y + 0.02 }, z, WHITE);
}

// ---- school: yellow walls, teal roof, bell cupola, orange court, flag ----

function school(k: BuildingKit): void {
  const WALL = 0xf3c548;
  const ROOF = 0x2b8a94;
  const windows = { lit: 0xfff1c4, dark: WARM_WINDOWS.dark, pitch: 9, fill: 0.7 };

  const hall = k.gable({ x0: 0.12, y0: 0.14, x1: 1.88, y1: 0.86 }, 0, 27, 12, 'x', WALL, ROOF);
  for (const w of both(hall)) {
    for (const floor of [0, 1]) k.windows(w, 4 + floor * 12, 11 + floor * 12, floor, windows);
  }
  const cupola = k.box({ x0: 0.8, y0: 0.36, x1: 1.12, y1: 0.68 }, 34, 16, WHITE, WHITE);
  for (const w of both(cupola)) k.patch(w, 0.25, 0.75, 4, 13, 0x7a5a1e);
  k.mansard({ x0: 0.76, y0: 0.32, x1: 1.16, y1: 0.72 }, 50, 9, 0.19, ROOF);

  court(k);
  const wing = k.gable({ x0: 0.12, y0: 0.86, x1: 0.68, y1: 1.86 }, 0, 20, 9, 'y', WALL, ROOF);
  k.windows(wing.se, 5, 13, 5, windows);
  k.patch(wing.sw, 0.32, 0.68, 0, 12, 0xb4402c);
  flag(k);
}

function court(k: BuildingKit): void {
  const P = fracToLocal;
  const ORANGE = 0xd9713c;
  k.flat({ x0: 0.72, y0: 0.95, x1: 1.88, y1: 1.88 }, 0, ORANGE, true);
  k.line([P(0.82, 1.42, 0), P(1.78, 1.42, 0)], WHITE, 1.4);
  k.disc(1.3, 1.42, 0, 0.17, WHITE);
  k.disc(1.3, 1.42, 0, 0.13, ORANGE);
  k.line([P(0.8, 1.03, 0), P(1.8, 1.03, 0), P(1.8, 1.8, 0), P(0.8, 1.8, 0), P(0.8, 1.03, 0)], WHITE, 1.2);
}

function flag(k: BuildingKit): void {
  const P = fracToLocal;
  k.line([P(1.78, 0.98, 0), P(1.78, 0.98, 44)], 0xe8ecee, 1.5);
  k.poly([P(1.78, 0.98, 44), P(2.05, 1.0, 41), P(1.78, 0.98, 35)], 0xe0433a);
}

// ---- power plant: two cooling towers, hall with a yellow bolt ----

function powerPlant(k: BuildingKit): void {
  coolingTower(k, 0.55, 0.55);
  coolingTower(k, 1.45, 0.55);

  const hall = k.box({ x0: 0.12, y0: 1.08, x1: 1.88, y1: 1.86 }, 0, 25, 0x8f9aa3, 0x6d777f);
  k.flat({ x0: 0.24, y0: 1.2, x1: 1.76, y1: 1.45 }, 25, 0x9fe0f2);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 21, 25, 0xf2c230);
    // The bolt takes the left end of the street wall.
    const u0 = w.side === 'SW' ? 0.42 : 0.05;
    k.windows(w, 5, 15, 1, { lit: 0xffe2a0, dark: 0x44505a, pitch: 9, fill: 0.6, u0, share: 0.7 });
  }
  boltSign(k, hall.sw);
}

function coolingTower(k: BuildingKit, x: number, y: number): void {
  const CONCRETE = 0xe3ded4;
  k.chimney(
    x,
    y,
    [
      [0, 0.44, CONCRETE],
      [16, 0.37, CONCRETE],
      [34, 0.31, CONCRETE],
      [50, 0.29, CONCRETE],
      [62, 0.31, 0xcf3b2c],
      [68, 0.33, 0],
    ],
    0x5a5650,
    9,
  );
}

function boltSign(k: BuildingKit, w: Wall): void {
  const u = 0.2;
  const px = wallPx(w, 1);
  k.patch(w, u - 9 * px, u + 9 * px, 1, 20, 0x2b3238);
  const bolt = [[2, 19], [-6, 9], [-1, 9], [-3, 2], [6, 12], [1, 12]];
  k.poly(bolt.map(([dx, z]) => w.at(u + dx * px, z)), 0xffd93b);
}

// ---- water tower: blue tank with a white band on legs ----

function waterTower(k: BuildingKit): void {
  const P = fracToLocal;
  const LEG = 0x7c8890;
  /** Legs lean in towards the tank. */
  const leg = (x: number, y: number) =>
    k.line([P(x, y, 0), P(0.5 + (x - 0.5) * 0.7, 0.5 + (y - 0.5) * 0.7, 42)], LEG, 2.5);

  k.disc(0.5, 0.5, 0, 0.34, 0xb9b9b0);
  leg(0.24, 0.24);
  leg(0.76, 0.24);
  leg(0.24, 0.76);
  k.round(0.5, 0.5, [[0, 0.07, 0xa9b4bb], [42, 0.07, 0]], LEG, 4);
  k.line([P(0.76, 0.24, 20), P(0.76, 0.76, 20), P(0.24, 0.76, 20)], LEG, 1.5);
  k.line([P(0.76, 0.76, 0), P(0.68, 0.68, 42)], LEG, 2.5);
  k.round(
    0.5,
    0.5,
    [
      [38, 0.16, 0x2f86d6],
      [45, 0.34, 0x3b9bea],
      [54, 0.35, WHITE],
      [58, 0.35, 0x3b9bea],
      [66, 0.34, 0x2f86d6],
      [77, 0.06, 0],
    ],
    0xdff1ff,
    9,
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
    k.round(0.5, 0.5, [[0, 0.17, CONCRETE], [3.5, 0.18, 0]], WARM_WHITE, 12);
    k.disc(0.5, 0.5, 3.5, 0.145, POOL);
    k.round(0.5, 0.5, [[3, 0.03, CONCRETE], [9, 0.03, 0]], CONCRETE, 6);
    k.disc(0.5, 0.5, 9, 0.07, WARM_WHITE);
    k.disc(0.5, 0.5, 9.8, 0.05, POOL);
    k.disc(0.5, 0.5, 12, 0.025, WARM_WHITE);
  } else if (look === 'pond') {
    k.disc(0.5, 0.5, 0, 0.23, SOIL);
    k.disc(0.5, 0.5, -0.8, 0.205, WATER.base);
    for (const [x, y] of allRound(0.12, 0.04)) k.disc(x, y, -0.8, 0.03, LEAF.light);
    k.disc(0.5, 0.5, 0, 0.022, FLOWERS[2]);
  } else if (look === 'pavilion') {
    k.round(0.5, 0.5, [[0, 0.2, CONCRETE], [2.2, 0.2, 0]], WARM_WHITE, 10);
    for (const [x, y] of allRound(0.11, 0.11)) k.line([fracToLocal(x, y, 2.2), fracToLocal(x, y, 11)], WOOD_DARK, 1.2);
    k.round(0.5, 0.5, [[10.5, 0.21, FLOWERS[0]], [17, 0.02, 0]], WARM_WHITE, 10);
  }
  hedges(0.92, !south, !east);
}

const RECIPES: Record<Exclude<CivicType, 'park'>, (k: BuildingKit) => void> = {
  police_station: police,
  fire_station: fire,
  hospital,
  school,
  power_plant: powerPlant,
  water_tower: waterTower,
};

/** `ground`: only of a park, a lone one if there is none. */
export function drawCivicBuilding(type: CivicType, seed: number, ground: ParkGround = { look: parkLook(seed), joins: [false, false, false, false] }): BuildingKit {
  const k = new BuildingKit('normal', seed);
  if (type === 'park') park(k, ground);
  else RECIPES[type](k);
  return k;
}
