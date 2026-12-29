/**
 * The pictures on the tool buttons: small models of what a tool puts on the map, on one map tile. Pure.
 * They are drawn with the kit of the real buildings, in the same colours and light, but with few and large
 * details: at 32 px a real one is mostly windows.
 */

import { Tool } from '@/game/tools';
import { BuildingKit, both } from '@/game/render/visuals/polygon/buildingKit';
import type { Shape, Wall } from '@/game/render/visuals/polygon/buildingKit';
import { fracToLocal } from '@/game/render/visuals/polygon/massingGeometry';
import { bladeShapes } from '@/game/render/visuals/polygon/plantBuildings';
import type { FracRect, Point } from '@/game/render/visuals/polygon/massingGeometry';
import { TILE_COLORS } from '@/game/render/visuals/palette';
import {
  AIRPORT, BUS_STOP, CIVIC_WINDOWS, FERRY, FIRE, FUSION, HARBOUR, HAZARD, HOME_CHIMNEY, HOME_DOORS, HOME_ROOFS, HOME_WALLS, HOME_WINDOWS, HOSPITAL, LANDMARK, LOADING_DOOR,
  NUCLEAR, OFFICE_GLASSES, PLANT_ROOFS, PLANT_WALLS, POLICE, POWER_PLANT, RAIL, ROOF_UNIT, SCHOOL, SHOP_ROOFS, SHOP_WINDOWS, SIGNS, SKYLIGHT, SOLAR, STACKS,
  STATION, SUBWAY, VENT, WATER_TOWER, WIND,
} from '@/game/render/visuals/style/buildingColors';
import { EARTH, PAVEMENT, ROAD, WATER } from '@/game/render/visuals/style/groundColors';
import { CAR_GLASS, CONCRETE, LAWN, LEAF, POOL, TRUNK, WHITE } from '@/game/render/visuals/style/sharedColors';
import { DARK_INK, LIGHT, inShade } from '@/game/render/visuals/style/tone';

/** Square that holds every miniature, in kit px: a tile is 64 wide and 32 high, with its back corner at 0, 0. */
export const MINIATURE_VIEW = { x: -34, y: -35, size: 68 } as const;

const PAVING = PAVEMENT.base;
/** Warm walls and a terracotta roof: the home, whatever quarter it will stand in. */
const HOME = { wall: HOME_WALLS[2][0], roof: HOME_ROOFS[2][0] };

const rect = (x0: number, y0: number, x1: number, y1: number): FracRect => ({ x0, y0, x1, y1 });
const TILE = rect(0, 0, 1, 1);

const at = (x: number, y: number): Point => ({ x, y });

const circle = (r: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [r * Math.cos((i * 2 * Math.PI) / n), r * Math.sin((i * 2 * Math.PI) / n)]);

function ground(k: BuildingKit, color: number): void {
  k.flat(TILE, 0, color);
}

/** Sign on a wall from points in px around its middle at (u, z). */
function sign(k: BuildingKit, w: Wall, u: number, z: number, points: readonly (readonly [number, number])[], color: number): void {
  k.poly(points.map(([dx, dz]) => w.at(u + dx / (w.tiles * 32), z + dz)), color);
}

/** The white cross on teal of a hospital; `half` is half the square in px. */
function cross(k: BuildingKit, w: Wall, u: number, z: number, half: number): void {
  const arm = half * 0.76;
  const t = arm * 0.38;
  sign(k, w, u, z, [[-half, half], [half, half], [half, -half], [-half, -half]], HOSPITAL.sign);
  sign(k, w, u, z, [[-t, arm], [t, arm], [t, t], [arm, t], [arm, -t], [t, -t], [t, -arm], [-t, -arm], [-t, -t], [-arm, -t], [-arm, t], [-t, t]], WHITE);
}

/** Mark over the tile with a dark edge, so it shows on grass and on a green button. */
function mark(k: BuildingKit, color: number, ...lines: Point[][]): void {
  for (const line of lines) k.line(line, DARK_INK, 8);
  for (const line of lines) k.line(line, color, 4.5);
}

/** Round tree with its lowest leaves `z` px above the ground; without a trunk it is a bush. */
function tree(k: BuildingKit, x: number, y: number, z: number, r: number): void {
  if (z > 0) k.line([fracToLocal(x, y, 0), fracToLocal(x, y, z + 3)], TRUNK, 3);
  const middle = fracToLocal(x, y, z + r * 0.8);
  k.poly(circle(r + 1.2, 14).map(([dx, dy]) => at(middle.x + dx, middle.y + dy)), LEAF.line);
  k.bush(x, y, z, r);
}

/** A block of ground of the given height; the tile's lower corner stays at the bottom of the picture. */
function block(k: BuildingKit, h: number): void {
  k.box(TILE, 0, h, EARTH.light, TILE_COLORS.grass);
}

const RECIPES: Record<Tool, (k: BuildingKit) => void> = {
  [Tool.SELECT](k) {
    const arrow = [at(-14, -27), at(-14, 17), at(-3, 7), at(4, 23), at(12, 19), at(5, 4), at(20, 4)];
    k.line([...arrow, arrow[0], arrow[1]], DARK_INK, 7);
    k.poly(arrow, WHITE);
  },
  [Tool.ROAD](k) {
    ground(k, PAVING);
    k.flat(rect(0, 0.19, 1, 0.81), 0, ROAD.kerb);
    k.flat(rect(0, 0.23, 1, 0.77), 0, ROAD.asphalt);
    for (const x of [0.08, 0.41, 0.74]) k.flat(rect(x, 0.46, x + 0.18, 0.54), 0, ROAD.mark);
  },
  [Tool.RAIL](k) {
    ground(k, TILE_COLORS.grass);
    for (const x of [0.14, 0.7]) k.box(rect(x, 0.42, x + 0.16, 0.58), 0, 18, RAIL.concrete, RAIL.concrete);
    k.box(rect(0, 0.24, 1, 0.76), 18, 6, RAIL.concrete, RAIL.bed);
    for (let x = 0.06; x < 0.95; x += 0.17) k.flat(rect(x, 0.29, x + 0.07, 0.71), 24, RAIL.sleeper);
    for (const y of [0.4, 0.6]) k.line([fracToLocal(0, y, 24), fracToLocal(1, y, 24)], RAIL.rail, 2.2);
  },
  [Tool.BUS_STOP](k) {
    const P = fracToLocal, { sign: yellow, roof, glass, post } = BUS_STOP;
    ground(k, PAVING);
    k.flat(rect(0, 0.7, 1, 1), 0, ROAD.asphalt);
    k.poly([P(0.08, 0.2, 0), P(0.68, 0.2, 0), P(0.68, 0.2, 26), P(0.08, 0.2, 26)], glass, true);
    k.prop(rect(0.16, 0.28, 0.6, 0.4), 4, 3, post, post);
    for (const x of [0.1, 0.66]) k.line([P(x, 0.54, 0), P(x, 0.54, 26)], post, 3);
    k.box(rect(0.04, 0.14, 0.72, 0.6), 25, 5, roof, roof);
    k.line([P(0.9, 0.58, 0), P(0.9, 0.58, 40)], post, 3);
    const middle = P(0.9, 0.58, 40);
    for (const [r, color] of [[9, DARK_INK], [7.8, yellow]] as const) k.poly(circle(r, 16).map(([dx, dy]) => at(middle.x + dx, middle.y + dy)), color);
  },
  [Tool.SUBWAY](k) {
    const P = fracToLocal, { line, step, parapet, stair, flight, roof, post } = SUBWAY;
    ground(k, PAVING);
    const [x0, x1, y0, y1] = [0.1, 0.94, 0.44, 0.88];
    // The roof rises towards the mouth, at the right.
    const top = (x: number, y: number, up = 0) => P(x, y, 15 + (x === x1 ? 6 : 0) + up);
    k.poly([P(x0, y1, 0), P(x1, y1, 0), top(x1, y1), top(x0, y1)], stair);
    k.poly([P(x0, y1, 5), P(x1, y1, 5), P(x1, y1, 16)], flight);
    k.poly([P(x0, y1, 0), P(x1, y1, 0), P(x1, y1, 5), P(x0, y1, 5)], parapet);
    k.poly([P(x1, y1, 0), P(x1, y0, 0), top(x1, y0), top(x1, y1)], stair);
    for (const z of [0, 5, 10]) k.poly([P(x1, y1, z), P(x1, y0, z), P(x1, y0, z + 2.5), P(x1, y1, z + 2.5)], step);
    for (const [x, y] of [[x0, y1], [x1, y1], [x1, y0]]) k.line([P(x, y, 0), top(x, y)], post, 2.5);
    k.poly([top(x0, y0, 3), top(x1, y0, 3), top(x1, y1, 3), top(x0, y1, 3)], roof, true);
    k.poly([top(x0, y1, 3), top(x1, y1, 3), top(x1, y1), top(x0, y1)], line);
    k.poly([top(x1, y1, 3), top(x1, y0, 3), top(x1, y0), top(x1, y1)], inShade(line, LIGHT.right));
    k.line([P(0.18, 0.18, 0), P(0.18, 0.18, 12)], DARK_INK, 4);
    const { x, y } = P(0.18, 0.18, 21);
    const flat = (points: readonly (readonly [number, number])[], color: number) => k.poly(points.map(([dx, dy]) => at(x + dx, y + dy)), color);
    const square = (half: number) => [[-half, -half], [half, -half], [half, half], [-half, half]] as const;
    flat(square(15), DARK_INK);
    flat(square(13), line);
    flat([[-9, 8], [-9, 3], [-3, 3], [-3, -2.5], [3, -2.5], [3, -8], [9, -8], [9, 8]], step);
  },
  [Tool.ZONE_RESIDENTIAL](k) {
    ground(k, TILE_COLORS.zone_residential);
    k.prop(rect(0.3, 0.2, 0.42, 0.32), 0, 40, ...HOME_CHIMNEY);
    const { sw, se } = k.gable(rect(0.15, 0.17, 0.85, 0.87), 0, 18, 16, 'y', HOME.wall, HOME.roof);
    k.patch(sw, 0.28, 0.72, 5, 14, HOME_WINDOWS.dark);
    k.patch(se, 0.55, 0.85, 0, 12, HOME_DOORS[0]);
    k.patch(se, 0.14, 0.4, 5, 12, HOME_WINDOWS.dark);
  },
  [Tool.ZONE_COMMERCIAL](k) {
    ground(k, TILE_COLORS.zone_commercial);
    const shop = rect(0.14, 0.14, 0.86, 0.86);
    const walls = k.box(shop, 0, 36, WHITE, SHOP_ROOFS[0]);
    for (const w of both(walls)) {
      k.patch(w, 0.1, 0.9, 0, 8, SHOP_WINDOWS.lit);
      for (const z of [17, 28]) k.pane(w, 0.08, 0.92, z, z + 7, OFFICE_GLASSES[2][1], false);
      k.awning(w, 0, 1, 14, SIGNS[0], WHITE);
    }
    k.rim(shop, 36, WHITE, SHOP_ROOFS[0]);
    k.prop(rect(0.34, 0.3, 0.6, 0.56), 36, 5, ...ROOF_UNIT);
  },
  [Tool.ZONE_INDUSTRIAL](k) {
    ground(k, TILE_COLORS.zone_industrial);
    const [, RED, PALE] = STACKS[0];
    k.round(0.2, 0.32, [[0, 0.1, STACKS[0][0]], [15, 0.1, RED], [21, 0.1, PALE], [27, 0.1, RED], [33, 0.1, PALE], [39, 0.1, 0]], VENT, 5);
    const hall = k.sawtooth(rect(0.32, 0.12, 0.94, 0.88), 'x', { h: 15, teeth: 2, rise: 12, wall: PLANT_WALLS[0][0], roof: PLANT_ROOFS[0], glass: SKYLIGHT });
    for (const [w, u0, u1] of [[hall.se, 0.28, 0.72], [hall.sw, 0.25, 0.75]] as const) {
      k.patch(w, u0 - 0.05, u1 + 0.05, 0, 12, HAZARD);
      k.patch(w, u0, u1, 0, 10, LOADING_DOOR);
    }
  },
  [Tool.POWER_PLANT](k) {
    const { shaft, ring, mouth, brick, slate, sign: panel, bolt, coal } = POWER_PLANT;
    ground(k, PAVING);
    for (const x of [0.2, 0.62]) {
      k.round(x, 0.2, [[0, 0.1, shaft], [21, 0.085, ring], [27, 0.08, WHITE], [33, 0.075, ring], [39, 0.07, 0]], mouth, 6);
    }
    const hall = k.gable(rect(0.04, 0.4, 0.7, 0.95), 0, 16, 7, 'x', brick, slate);
    k.patch(hall.sw, 0, 1, 0, 16, panel);
    sign(k, hall.sw, 0.5, 8, [[3, 8], [-7, -1], [-1, -1], [-3, -8], [7, 1], [1, 1]], bolt);
    k.pane(hall.se, 0.28, 0.72, 3, 15, CIVIC_WINDOWS.lit);
    k.round(0.8, 0.66, [[0, 0.19, coal], [7, 0.13, coal], [12, 0, 0]], coal, 6);
  },
  [Tool.WIND_TURBINE](k) {
    ground(k, TILE_COLORS.grass);
    k.round(0.5, 0.5, [[0, 0.09, WIND.mast], [27, 0.05, 0]], WIND.mast, 4);
    const { x, y } = fracToLocal(0.5, 0.5, 28);
    for (const { points, color, outline } of bladeShapes(21, 3)) k.poly(points.map((p) => at(x + p.x, y + p.y)), color, outline);
  },
  [Tool.SOLAR_FARM](k) {
    ground(k, SOLAR.gravel);
    for (const y0 of [0.08, 0.54]) {
      const P = (x: number, end: number) => fracToLocal(x, y0 + 0.38 * end, 18 - 14 * end);
      k.poly([fracToLocal(0.94, y0, 0), P(0.94, 0), P(0.94, 1), fracToLocal(0.94, y0 + 0.38, 0)], SOLAR.post);
      k.poly([P(0.06, 0), P(0.94, 0), P(0.94, 1), P(0.06, 1)], SOLAR.cell, true);
      for (const x of [0.28, 0.5, 0.72]) k.line([P(x, 0), P(x, 1)], SOLAR.line, 1.4);
      k.line([P(0.06, 0.5), P(0.94, 0.5)], SOLAR.line, 1.4);
    }
  },
  [Tool.NUCLEAR_PLANT](k) {
    ground(k, PAVING);
    const { tower, mouth } = NUCLEAR;
    k.round(0.32, 0.32, [[0, 0.27, tower], [17, 0.2, tower], [28, 0.18, tower], [34, 0.2, NUCLEAR.stripe], [40, 0.21, 0]], mouth, 8);
    k.round(0.68, 0.68, [[0, 0.26, NUCLEAR.wall], [9, 0.26, NUCLEAR.stripe], [13, 0.26, NUCLEAR.dome], [20, 0.22, NUCLEAR.dome], [26, 0.12, NUCLEAR.dome], [28, 0.03, 0]], WHITE, 9);
  },
  [Tool.FUSION_PLANT](k) {
    ground(k, PAVING);
    k.round(0.5, 0.5, [[0, 0.46, FUSION.hall], [10, 0.46, 0]], FUSION.roof, 12);
    k.disc(0.5, 0.5, 10, 0.4, FUSION.glow);
    k.round(0.5, 0.5, [[10, 0.36, FUSION.ringDark], [21, 0.35, 0]], FUSION.ring, 12);
    for (let i = 0; i < 8; i++) {
      const [x, y] = [Math.cos(((i + 0.5) * Math.PI) / 4), Math.sin(((i + 0.5) * Math.PI) / 4)];
      k.line([fracToLocal(0.5 + 0.34 * x, 0.5 + 0.34 * y, 21), fracToLocal(0.5 + 0.18 * x, 0.5 + 0.18 * y, 21)], FUSION.coil, 3);
    }
    k.round(0.5, 0.5, [[21, 0.17, FUSION.glow], [28, 0.14, FUSION.core], [33, 0.05, 0]], WHITE, 8);
  },
  [Tool.WATER_TOWER](k) {
    const { leg, tank, tankDark, top } = WATER_TOWER;
    ground(k, PAVING);
    for (const [x, y] of [[0.24, 0.24], [0.76, 0.24], [0.24, 0.76]]) k.line([fracToLocal(x, y, 0), fracToLocal(0.5 + (x - 0.5) * 0.7, 0.5 + (y - 0.5) * 0.7, 24)], leg, 3);
    k.line([fracToLocal(0.76, 0.76, 0), fracToLocal(0.66, 0.66, 24)], leg, 3);
    k.round(0.5, 0.5, [[17, 0.18, tankDark], [24, 0.37, tank], [31, 0.38, WHITE], [36, 0.38, tank], [41, 0.35, tankDark], [49, 0.06, 0]], top, 9);
  },
  [Tool.POLICE_STATION](k) {
    const { wall, tower: towerWall, blue, roof, door, beacon, badge } = POLICE;
    ground(k, PAVING);
    const tower = k.box(rect(0.1, 0.06, 0.4, 0.36), 0, 33, towerWall, roof);
    for (const w of both(tower)) k.patch(w, 0, 1, 24, 31, blue);
    k.round(0.25, 0.21, [[33, 0.09, beacon], [40, 0.07, 0]], roof, 5);
    const hall = k.box(rect(0.06, 0.36, 0.94, 0.94), 0, 19, wall, blue);
    k.mansard(rect(0.03, 0.33, 0.97, 0.97), 19, 8, 0.18, blue, roof);
    k.patch(hall.se, 0.3, 0.7, 0, 11, door);
    sign(k, hall.sw, 0.5, 9, [[-7, 7], [0, 9], [7, 7], [7, -1], [0, -9], [-7, -1]], door);
    sign(k, hall.sw, 0.5, 9, [[-5, 5.5], [0, 7], [5, 5.5], [5, -0.5], [0, -6.5], [-5, -0.5]], badge);
  },
  [Tool.FIRE_STATION](k) {
    const { red, darkRed, roof, shutter } = FIRE;
    ground(k, PAVING);
    const tower = k.box(rect(0.1, 0.06, 0.42, 0.38), 0, 33, red, darkRed);
    for (const w of both(tower)) k.patch(w, 0.28, 0.72, 23, 31, CIVIC_WINDOWS.lit);
    k.mansard(rect(0.07, 0.03, 0.45, 0.41), 33, 6, 0.17, darkRed);
    const hall = k.box(rect(0.06, 0.38, 0.94, 0.94), 0, 21, red, roof);
    for (const w of both(hall)) {
      k.patch(w, 0, 1, 17, 21, WHITE);
      for (const [u0, u1] of w.side === 'SW' ? [[0.08, 0.46], [0.54, 0.92]] : [[0.16, 0.84]]) {
        k.patch(w, u0, u1, 0, 13, WHITE);
        k.patch(w, u0, u1, 5.5, 7.5, shutter);
      }
    }
  },
  [Tool.HOSPITAL](k) {
    const { wall, roof, teal, door, glassDark } = HOSPITAL;
    ground(k, PAVING);
    const block = k.box(rect(0.06, 0.06, 0.94, 0.5), 0, 36, wall, roof);
    for (const z of [4, 12, 20, 28]) k.patch(block.se, 0.12, 0.88, z, z + 4, glassDark);
    cross(k, block.sw, 0.5, 25, 10.5);
    const entrance = k.box(rect(0.06, 0.5, 0.94, 0.94), 0, 14, wall, roof);
    for (const w of both(entrance)) k.patch(w, 0, 1, 10, 14, teal);
    k.patch(entrance.sw, 0.3, 0.7, 0, 8, door);
  },
  [Tool.SCHOOL](k) {
    const { wall, roof, bell, door, court } = SCHOOL;
    ground(k, court);
    const hall = k.gable(rect(0.06, 0.08, 0.94, 0.58), 0, 18, 11, 'x', wall, roof);
    for (const u of [0.42, 0.62, 0.82]) k.patch(hall.sw, u, u + 0.12, 6, 14, CIVIC_WINDOWS.dark);
    k.patch(hall.se, 0.32, 0.68, 5, 15, CIVIC_WINDOWS.dark);
    const cupola = k.box(rect(0.4, 0.22, 0.62, 0.44), 24, 13, WHITE, WHITE);
    for (const w of both(cupola)) k.patch(w, 0.25, 0.75, 4, 11, bell);
    k.mansard(rect(0.36, 0.18, 0.66, 0.48), 37, 8, 0.14, roof);
    const wing = k.gable(rect(0.06, 0.58, 0.44, 0.96), 0, 13, 8, 'y', wall, roof);
    k.patch(wing.sw, 0.3, 0.7, 0, 9, door);
  },
  [Tool.PARK](k) {
    ground(k, TILE_COLORS.grass);
    k.flat(rect(0.42, 0, 0.6, 1), 0, PAVING);
    k.flat(rect(0, 0.42, 1, 0.6), 0, PAVING);
    k.disc(0.51, 0.51, 0, 0.26, PAVING);
    tree(k, 0.2, 0.2, 13, 12);
    tree(k, 0.82, 0.24, 0, 6);
    k.round(0.51, 0.51, [[0, 0.17, CONCRETE], [4, 0.18, 0]], WHITE, 8);
    k.disc(0.51, 0.51, 4, 0.13, POOL);
    tree(k, 0.2, 0.84, 9, 8.5);
  },
  [Tool.CENTRAL_STATION](k) {
    const { wall, roof, trim, clock, hand, glassDark } = STATION;
    ground(k, PAVING);
    const tower = k.box(rect(0.08, 0.04, 0.4, 0.36), 0, 32, wall, roof);
    for (const w of both(tower)) {
      sign(k, w, 0.5, 25, circle(4.4, 10), clock);
      k.line([w.at(0.5, 28), w.at(0.5, 25), w.at(0.72, 25)], hand, 1.4);
    }
    k.mansard(rect(0.05, 0.01, 0.43, 0.39), 32, 9, 0.185, roof);
    const hall = k.gable(rect(0.05, 0.38, 0.95, 0.95), 0, 16, 13, 'x', wall, roof);
    for (const u of [0.12, 0.42, 0.72]) k.patch(hall.sw, u, u + 0.16, 3, 12, glassDark);
    sign(k, hall.se, 0.5, 0, [[-5.5, 0], [-5.5, 12], [-3, 16], [0, 17.5], [3, 16], [5.5, 12], [5.5, 0]], trim);
    sign(k, hall.se, 0.5, 0, [[-3.5, 0], [-3.5, 11], [0, 15], [3.5, 11], [3.5, 0]], glassDark);
  },
  [Tool.HARBOUR](k) {
    const { crane, craneDark, containers, fender } = HARBOUR;
    ground(k, WATER.base);
    k.box(rect(0, 0, 1, 0.5), 0, 6, CONCRETE, HARBOUR.yard);
    k.prop(rect(0.62, 0.06, 0.94, 0.3), 6, 9, containers[1], containers[1]);
    k.prop(rect(0.62, 0.06, 0.94, 0.3), 15, 9, containers[0], containers[0]);
    const P = fracToLocal;
    for (const [x, color] of [[0.16, craneDark], [0.4, crane]] as const) k.line([P(x, 0.4, 6), P(x, 0.4, 34)], color, 4);
    k.prop(rect(0.22, 0.04, 0.34, 0.94), 32, 6, crane, crane);
    k.line([P(0.28, 0.8, 32), P(0.28, 0.8, 24)], fender, 1.6);
    k.poly([P(0.02, 0.6, 7), P(0.8, 0.6, 7), P(0.98, 0.76, 7), P(0.8, 0.92, 7), P(0.02, 0.92, 7)], WHITE);
    k.poly([P(0.02, 0.92, 7), P(0.8, 0.92, 7), P(0.76, 0.92, 0), P(0.06, 0.92, 0)], containers[0]);
    k.poly([P(0.8, 0.92, 7), P(0.98, 0.76, 7), P(0.9, 0.76, 0), P(0.76, 0.92, 0)], containers[5]);
    k.prop(rect(0.36, 0.66, 0.7, 0.86), 7, 7, containers[2], containers[2]);
    k.prop(rect(0.08, 0.66, 0.26, 0.86), 7, 13, WHITE, WHITE);
  },
  [Tool.FERRY_TERMINAL](k) {
    const P = fracToLocal, { band, light, lamp, roof } = FERRY;
    ground(k, WATER.base);
    k.box(rect(0, 0, 1, 0.42), 0, 6, CONCRETE, FERRY.yard);
    k.vault(rect(0.34, 0.05, 0.98, 0.34), 'x', 6, 9, 9, WHITE, roof);
    k.round(0.16, 0.2, [[6, 0.1, light], [14, 0.09, band], [22, 0.08, light], [28, 0.08, lamp], [33, 0.08, 0]], band, 4);
    k.poly([P(0.02, 0.56, 9), P(0.78, 0.56, 9), P(0.98, 0.74, 9), P(0.78, 0.92, 9), P(0.02, 0.92, 9)], WHITE);
    k.poly([P(0.02, 0.92, 9), P(0.78, 0.92, 9), P(0.74, 0.92, 0), P(0.06, 0.92, 0)], WHITE);
    k.poly([P(0.78, 0.92, 9), P(0.98, 0.74, 9), P(0.9, 0.74, 0), P(0.74, 0.92, 0)], CONCRETE);
    const cabin = k.prop(rect(0.1, 0.62, 0.7, 0.88), 9, 10, WHITE, WHITE);
    k.patch(cabin.sw, 0.06, 0.94, 3, 7, CAR_GLASS);
    k.patch(cabin.se, 0.1, 0.9, 3, 7, CAR_GLASS);
    k.prop(rect(0.22, 0.68, 0.4, 0.82), 19, 9, band, band);
  },
  [Tool.AIRPORT](k) {
    const P = fracToLocal, { runway, mark, liveries: [tail] } = AIRPORT;
    ground(k, LAWN);
    k.flat(rect(0, 0.3, 1, 0.92), 0, runway);
    for (const x of [0.06, 0.42, 0.78]) k.flat(rect(x, 0.58, x + 0.18, 0.64), 0, mark);
    k.poly([P(0.42, 0.5, 21), P(0.6, 0.5, 21), P(0.36, 0.06, 23), P(0.24, 0.06, 23)], CONCRETE);
    k.poly([P(0.04, 0.5, 20), P(0.0, 0.5, 41), P(0.12, 0.5, 41), P(0.26, 0.5, 24)], tail);
    k.poly([P(0.02, 0.5, 19), P(0.06, 0.5, 26), P(0.86, 0.5, 26), P(1, 0.5, 20), P(0.9, 0.5, 14), P(0.16, 0.5, 14)], WHITE);
    k.poly([P(0.22, 0.5, 18.5), P(0.22, 0.5, 22.5), P(0.78, 0.5, 22.5), P(0.78, 0.5, 18.5)], CAR_GLASS);
    k.poly([P(0.84, 0.5, 21), P(0.84, 0.5, 24.5), P(0.9, 0.5, 24.5), P(0.96, 0.5, 21)], DARK_INK);
    k.poly([P(0.4, 0.5, 17), P(0.6, 0.5, 17), P(0.36, 0.98, 15), P(0.22, 0.98, 15)], WHITE);
  },
  [Tool.BOTANICAL_GARDEN](k) {
    const { glass, glassDark, gold } = LANDMARK;
    ground(k, TILE_COLORS.grass);
    const DOME = [0, 0.32, 0.62, 0.86, 1].map((up) => [13 + 24 * Math.sin((up * Math.PI) / 2), Math.max(0.05, 0.4 * Math.cos((up * Math.PI) / 2))] as const);
    k.round(0.5, 0.5, [[0, 0.41, WHITE], [3, 0.4, glassDark], [11, 0.4, WHITE], [13, 0.4, 0]], WHITE, 10);
    k.round(0.5, 0.5, DOME.map(([z, r]) => [z, r, glass] as const), glass, 10);
    const middle = fracToLocal(0.5, 0.5, 0);
    for (const side of [-0.92, -0.42, 0.08, 0.58]) k.line(DOME.map(([z, r]) => at(middle.x + side * r * 45, middle.y - z + Math.sqrt(1 - side * side) * r * 22)), WHITE, 2);
    k.round(0.5, 0.5, [[36, 0.1, WHITE], [42, 0.1, gold], [47, 0.02, 0]], gold, 6);
    for (const [x, y] of [[0.12, 0.9], [0.9, 0.12]]) k.bush(x, y, 0, 5);
    k.poly([at(-5, 29), at(-5, 20), at(-3, 16.5), at(0, 15), at(3, 16.5), at(5, 20), at(5, 29)], WHITE, true);
    k.poly([at(-2.6, 28.5), at(-2.6, 20.5), at(0, 18), at(2.6, 20.5), at(2.6, 28.5)], glassDark);
  },
  [Tool.SKY_TOWER](k) {
    const { glass, glassDark, red } = LANDMARK;
    ground(k, PAVING);
    k.round(0.5, 0.5, [[0, 0.27, glassDark], [4, 0.27, glass], [8, 0.1, 0]], WHITE, 9);
    k.round(0.5, 0.5, [[6, 0.1, WHITE], [29, 0.07, 0]], WHITE, 6);
    k.round(0.5, 0.5, [[26, 0.09, red], [29, 0.22, glassDark], [34, 0.25, red], [38, 0.25, 0]], WHITE, 9);
    k.round(0.5, 0.5, [[38, 0.08, WHITE], [41, 0.05, red], [48, 0.025, 0]], red, 5);
  },
  [Tool.TERRAIN_UP](k) {
    block(k, 14);
    mark(k, WHITE, [at(0, 3), at(0, -29)], [at(-10, -19), at(0, -29), at(10, -19)]);
  },
  [Tool.TERRAIN_DOWN](k) {
    ground(k, TILE_COLORS.grass);
    k.flat(rect(0.16, 0.16, 0.84, 0.84), 0, EARTH.lowest.dark);
    k.flat(rect(0.3, 0.3, 0.84, 0.84), 0, TILE_COLORS.dirt);
    mark(k, WHITE, [at(0, -29), at(0, 9)], [at(-10, -1), at(0, 9), at(10, -1)]);
  },
  [Tool.TERRAIN_LEVEL](k) {
    block(k, 6);
    mark(k, WHITE, [at(-16, -13), at(16, -13)], [at(-16, -21), at(-16, -5)], [at(16, -21), at(16, -5)]);
  },
  [Tool.BULLDOZE](k) {
    ground(k, TILE_COLORS.dirt);
    k.prop(rect(0.1, 0.5, 0.3, 0.75), 0, 5, CONCRETE, WHITE);
    k.prop(rect(0.65, 0.2, 0.9, 0.4), 0, 6, HOME.wall, HOME.roof);
    mark(k, SIGNS[0], [at(-15, -25), at(15, 5)], [at(15, -25), at(-15, 5)]);
  },
};

export function toolMiniature(tool: Tool): readonly Shape[] {
  const k = new BuildingKit('normal', 0);
  RECIPES[tool](k);
  // The buttons paint every shape, and have no season.
  return k.shapes.filter(({ snow }) => snow === undefined);
}
