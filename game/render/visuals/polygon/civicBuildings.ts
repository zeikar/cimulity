/** One recipe per placed structure; each has a shape and a roof colour nothing else uses. Pure. */

import type { HarbourType, LandmarkType, StructureType } from '@/game/core/StructureMap';
import type { Street } from '@/game/render/streetSides';
import { CIVIC_WINDOWS, FIRE, POLICE, POWER_PLANT, ROOF_UNIT, SKYLIGHT } from '../style/buildingColors';
import { CONCRETE, METAL, METAL_DARK, WHITE } from '../style/sharedColors';
import { inShade } from '../style/tone';
import { BuildingKit, both, wallPx, type Wall } from './buildingKit';
import { bins, looksAt, parkedCar, planFor, shutter, tree, type Plan } from './civicParts';
import { PARK_LOOKS } from './decorationPlacement';
import { hospitalSlab, oldHospital, roundHospital } from './hospitals';
import { fracToLocal, massingBoxFaces } from './massingGeometry';
import { park, type ParkGround } from './parkDrawing';
import { fusionPlant, nuclearPlant, solarFarm, windTurbine } from './plantBuildings';
import { parapet } from './recipeParts';
import { belfrySchool, courtyardSchool, modernSchool } from './schools';
import { ballTower, bowlTower, brickTower, tankOnLegs } from './waterTowers';

/** Every structure but the central station, the harbours, the airport and the landmarks, which have drawings of their own. */
export type CivicType = Exclude<StructureType, 'central_station' | 'airport' | HarbourType | LandmarkType>;

// ---- police: blue roof, watch tower with a blue beacon; at the street a gold shield and patrol cars ----

/** A watch tower behind a hall under a blue roof. */
function watchtowerPolice(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, span } = plan;
  const tower = k.box({ x0: 0.14, y0: 0.14, x1: 0.62, y1: 0.62 }, 0, 58, POLICE.tower, POLICE.roof);
  for (const w of both(tower)) {
    k.patch(w, 0, 1, 45, 55, POLICE.blue);
    k.pane(w, 0.15, 0.85, 47, 53, 0xd8f0ff);
  }
  k.rim({ x0: 0.14, y0: 0.14, x1: 0.62, y1: 0.62 }, 58, WHITE, POLICE.roof);
  beacon(k, 0.38, 0.38, 58);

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
  shield(k, front, span(0.13, 0.13).u0, 4);
  policeDoor(k, front, span(0.34, 0.34).u0);
  for (const x of [0.24, 0.36]) k.bush(...at(x, 1.72), 0, 2.8);
  parkedCar(k, plan, 0.92, 1.71, WHITE, POLICE.blue);
  parkedCar(k, plan, 1.36, 1.71, WHITE, POLICE.blue);
  tree(k, at(1.82, 1.78));
}

/** Three floors with a glass band, and a pier with the shield and the beacon on the corner next to the viewer. */
function cornerPolice(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, span } = plan;
  const base = rect({ x0: 0.14, y0: 0.3, x1: 1.86, y1: 1.56 });
  const hall = k.box(base, 0, 36, POLICE.wall, POLICE.roof);
  const [front, side] = [plan.front(hall), plan.side(hall)];
  const windows = { ...CIVIC_WINDOWS, pitch: 10 };
  for (const w of [front, side]) {
    k.patch(w, 0, 1, 12, 23, POLICE.blue);
    k.windows(w, 14, 21, 2, { ...windows, pitch: 8, fill: 0.86 });
    k.windows(w, 26, 32, 3, windows);
  }
  parapet(k, base, 36, POLICE.blue, POLICE.roof);
  k.box(rect({ x0: 0.4, y0: 0.56, x1: 0.84, y1: 0.9 }), 36, 5, ...ROOF_UNIT);
  k.windows(side, 3, 9, 1, windows);
  if (plan.isCorner) policeDoor(k, side, 0.5);
  k.windows(front, 3, 9, 1, { ...windows, ...span(0.02, 0.5) });
  if (plan.view === 'back') shutter(k, front, 0.56, 0.72, 10);
  else policeDoor(k, front, span(0.62, 0.62).u0);
  const pier = rect({ x0: 1.44, y0: 1.2, x1: 1.88, y1: 1.64 });
  const walls = k.box(pier, 0, 50, POLICE.blue, POLICE.roof);
  k.pane(plan.side(walls), 0.34, 0.66, 5, 44, CIVIC_WINDOWS.lit);
  if (plan.view === 'back') k.pane(plan.front(walls), 0.34, 0.66, 5, 44, CIVIC_WINDOWS.lit);
  else shield(k, plan.front(walls), 0.5, 29);
  k.rim(pier, 50, WHITE, POLICE.roof);
  beacon(k, ...at(1.66, 1.42), 50);
  if (plan.view === 'back') {
    bins(k, plan, 0.96, 1.7);
    for (const x of [0.24, 0.36, 0.48]) k.bush(...at(x, 1.7), 0, 2.8);
    return;
  }
  tree(k, at(0.22, 1.76));
  parkedCar(k, plan, 0.4, 1.7, WHITE, POLICE.blue);
  parkedCar(k, plan, 0.84, 1.7, WHITE, POLICE.blue);
}

function beacon(k: BuildingKit, x: number, y: number, z: number): void {
  k.shining(() => k.round(x, y, [[z, 0.09, POLICE.beacon], [z + 8, 0.08, POLICE.beacon], [z + 11, 0.04, 0]], 0xb5d6ff, 6));
}

function policeDoor(k: BuildingKit, w: Wall, u: number): void {
  k.patch(w, u - wallPx(w, 4.2), u + wallPx(w, 4.2), 0, 9.5, POLICE.door);
  k.patch(w, u - wallPx(w, 5.6), u + wallPx(w, 5.6), 9.5, 11, WHITE);
}

/** `z`: of its lower end. */
function shield(k: BuildingKit, w: Wall, u: number, z: number): void {
  const half = wallPx(w, 6);
  k.poly(
    [w.at(u - half, z + 14), w.at(u, z + 16), w.at(u + half, z + 14), w.at(u + half, z + 6), w.at(u, z), w.at(u - half, z + 6)],
    POLICE.badge,
    true,
  );
}

// ---- fire: red walls, hose tower; at the street white garage doors with an engine behind some ----

/** A hose tower behind a flat hall. */
function hoseTowerFire(k: BuildingKit, street: Street): void {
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

/** A wide hall under a barrel roof with white hoops, and an open drill tower with red stairs. */
function vaultFire(k: BuildingKit, street: Street): void {
  const plan = planFor(street);
  const { rect, at, axis } = plan;
  const { red, stripe } = FIRE;
  drillTower(k, plan);
  const hall = k.vault(rect({ x0: 0.14, y0: 0.74, x1: 1.86, y1: 1.62 }), axis('x'), 0, 24, 12, red, red);
  // Not down to the back eave, which the roof hides.
  for (const x of [0.62, 1.38]) k.line(Array.from({ length: 6 }, (_, i) => fracToLocal(...at(x, 1.18 + 0.44 * Math.cos((i * Math.PI) / 6)), 24 + 12 * Math.sin((i * Math.PI) / 6))), WHITE, 3);
  const [front, side] = [plan.front(hall), plan.side(hall)];
  k.patch(side, 0, 1, 21, 22.5, stripe);
  k.windows(side, 12, 18, 1, CIVIC_WINDOWS);
  k.patch(front, 0, 1, 20.5, 22, stripe);
  if (plan.view === 'back') {
    yardWall(k, front);
    return;
  }
  garageDoors(k, front, 3);
  if (plan.isCorner) k.patch(side, 0.4, 0.6, 0, 10, WHITE);
  // On its way out.
  const engine = k.prop(rect({ x0: 0.88, y0: 1.62, x1: 1.12, y1: 1.92 }), 1.5, 9.5, red, red);
  k.patch(plan.front(engine), 0.1, 0.9, 4.5, 8.5, SKYLIGHT);
  for (const w of both(engine)) k.patch(w, 0, 1, 1.4, 3, WHITE);
  for (const x of [0.95, 1.05]) k.line([fracToLocal(...at(x, 1.64), 11), fracToLocal(...at(x, 1.9), 11)], WHITE, 1.2);
}

/** Four posts, floors and stairs that go up between them to and fro. */
function drillTower(k: BuildingKit, { rect, at }: Plan): void {
  const [from, to, top, storey] = [0.2, 0.62, 60, 15];
  const base = { x0: from, y0: from, x1: to, y1: to };
  const post = (x: number, y: number) => k.line([fracToLocal(...at(x, y), 0), fracToLocal(...at(x, y), top)], METAL_DARK, 2);
  // Nets between the posts: with gaps there, the outline would go round each of them, and a click would pass through.
  const { left, right } = massingBoxFaces(base, 0, top);
  for (const points of [left, right]) k.shapes.push({ points, color: METAL_DARK, alpha: 0.16 });
  post(from, from);
  post(to, from);
  post(from, to);
  for (let z = storey; z <= top; z += storey) k.prop(rect(base), z - 2, 2, METAL, CONCRETE);
  k.line(Array.from({ length: top / storey + 1 }, (_, i) => fracToLocal(...at(i % 2 ? to - 0.04 : from + 0.04, to - 0.06), i * storey)), FIRE.red, 3);
  post(to, to);
  k.masses.push({ rect: rect(base), top });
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

type Recipe = (k: BuildingKit, street: Street) => void;

/** What each type can look like. The first is the one on the toolbar, and of a water tower the one of a harbour. */
const RECIPES: Record<Exclude<CivicType, 'park'>, readonly Recipe[]> = {
  police_station: [watchtowerPolice, cornerPolice],
  fire_station: [hoseTowerFire, vaultFire],
  hospital: [hospitalSlab, roundHospital, oldHospital],
  school: [belfrySchool, modernSchool, courtyardSchool],
  power_plant: [powerPlant],
  wind_turbine: [windTurbine],
  solar_farm: [solarFarm],
  nuclear_plant: [nuclearPlant],
  fusion_plant: [fusionPlant],
  water_tower: [tankOnLegs, brickTower, bowlTower, ballTower],
};

/** How many forms a type has; 1 for one with a drawing of its own elsewhere. */
export const formCount = (type: StructureType): number => (RECIPES as Partial<Record<StructureType, readonly Recipe[]>>)[type]?.length ?? 1;

/** `street` has no say in a water tower, a park and the plants that look the same from every side. `ground`: only of a park, a lone one if there is none. */
export function drawCivicBuilding(type: CivicType, seed: number, street: Street, ground: ParkGround = { look: PARK_LOOKS[seed % PARK_LOOKS.length], joins: [false, false, false, false] }, form = 0): BuildingKit {
  const k = new BuildingKit('normal', seed);
  if (type === 'park') park(k, ground);
  else RECIPES[type][form](k, street);
  return k;
}
