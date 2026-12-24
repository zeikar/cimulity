/**
 * The pictures on the tool buttons: small models of what a tool puts on the map, on one map tile. Pure.
 * They are drawn with the kit of the real buildings, in the same colours and light, but with few and large
 * details: at 32 px a real one is mostly windows.
 */

import { Tool } from '@/game/tools';
import { BuildingKit, both } from '@/game/render/visuals/polygon/buildingKit';
import type { Shape, Wall } from '@/game/render/visuals/polygon/buildingKit';
import { fracToLocal } from '@/game/render/visuals/polygon/massingGeometry';
import type { FracRect, Point } from '@/game/render/visuals/polygon/massingGeometry';
import { TILE_COLORS } from '@/game/render/visuals/palette';

/** Square that holds every miniature, in kit px: a tile is 64 wide and 32 high, with its back corner at 0, 0. */
export const MINIATURE_VIEW = { x: -34, y: -35, size: 68 } as const;

const WHITE = 0xf7f8f6;
const DARK = 0x1d1b1a;
const PAVING = 0x9a9a92;

const rect = (x0: number, y0: number, x1: number, y1: number): FracRect => ({ x0, y0, x1, y1 });
const TILE = rect(0, 0, 1, 1);

const at = (x: number, y: number): Point => ({ x, y });

function ground(k: BuildingKit, color: number): void {
  k.flat(TILE, 0, color);
}

/** Sign on a wall from points in px around its middle at (u, z). */
function sign(k: BuildingKit, w: Wall, u: number, z: number, points: readonly (readonly [number, number])[], color: number): void {
  k.poly(points.map(([dx, dz]) => w.at(u + dx / (w.tiles * 32), z + dz)), color);
}

function cross(k: BuildingKit, w: Wall, u: number, z: number, arm: number): void {
  const t = arm * 0.38;
  sign(k, w, u, z, [[-t, arm], [t, arm], [t, t], [arm, t], [arm, -t], [t, -t], [t, -arm], [-t, -arm], [-t, -t], [-arm, -t], [-arm, t], [-t, t]], 0xe0312f);
}

/** Mark over the tile with a dark edge, so it shows on grass and on a green button. */
function mark(k: BuildingKit, color: number, ...lines: Point[][]): void {
  for (const line of lines) k.line(line, DARK, 8);
  for (const line of lines) k.line(line, color, 4.5);
}

function pine(k: BuildingKit, x: number, y: number, h: number): void {
  const foot = fracToLocal(x, y, 0);
  const half = h * 0.36;
  k.line([foot, at(foot.x, foot.y - h * 0.3)], 0x7a5230, 3);
  for (const [z, w] of [[0.15, 1], [0.45, 0.75]]) {
    const base = foot.y - h * z;
    const tip = at(foot.x, foot.y - h * (z + 0.55));
    k.poly([tip, at(foot.x - half * w, base), at(foot.x, base + 3)], 0x1d5a33);
    k.poly([tip, at(foot.x + half * w, base), at(foot.x, base + 3)], 0x2f8a49);
  }
}

/** A block of ground of the given height; the tile's lower corner stays at the bottom of the picture. */
function block(k: BuildingKit, h: number): void {
  k.box(TILE, 0, h, 0x9a7a50, TILE_COLORS.grass);
}

const RECIPES: Record<Tool, (k: BuildingKit) => void> = {
  [Tool.SELECT](k) {
    k.poly([at(-14, -27), at(-14, 17), at(-3, 7), at(4, 23), at(12, 19), at(5, 4), at(20, 4)], WHITE, true);
  },
  [Tool.ROAD](k) {
    ground(k, 0xb9b9b4);
    k.flat(rect(0, 0.14, 1, 0.86), 0, 0x5e5e5e);
    for (const x of [0.08, 0.41, 0.74]) k.flat(rect(x, 0.46, x + 0.18, 0.54), 0, WHITE);
  },
  [Tool.RAIL](k) {
    ground(k, TILE_COLORS.grass);
    const CONCRETE = 0xc9c5ba;
    for (const x of [0.14, 0.7]) k.box(rect(x, 0.42, x + 0.16, 0.58), 0, 18, CONCRETE, CONCRETE);
    k.box(rect(0, 0.24, 1, 0.76), 18, 6, CONCRETE, 0x8d8578);
    for (let x = 0.06; x < 0.95; x += 0.17) k.flat(rect(x, 0.29, x + 0.07, 0.71), 24, 0x5a4a3c);
    for (const y of [0.4, 0.6]) k.line([fracToLocal(0, y, 24), fracToLocal(1, y, 24)], WHITE, 2.2);
  },
  [Tool.ZONE_RESIDENTIAL](k) {
    ground(k, TILE_COLORS.zone_residential);
    k.prop(rect(0.3, 0.2, 0.42, 0.32), 0, 40, 0x8d5a44, 0x4a3a34);
    const { sw, se } = k.gable(rect(0.15, 0.17, 0.85, 0.87), 0, 18, 16, 'y', 0xf6e3bd, 0xc4532f);
    k.patch(sw, 0.28, 0.72, 5, 14, 0xffb02e);
    k.patch(se, 0.55, 0.85, 0, 12, 0x6d3f2a);
    k.patch(se, 0.14, 0.4, 5, 12, 0x3d566c);
  },
  [Tool.ZONE_COMMERCIAL](k) {
    ground(k, TILE_COLORS.zone_commercial);
    const shop = rect(0.14, 0.14, 0.86, 0.86);
    const walls = k.box(shop, 0, 36, 0xf4f6f5, 0xc9d2d6);
    for (const w of both(walls)) {
      k.patch(w, 0.1, 0.9, 0, 8, 0xffdf94);
      for (const z of [17, 28]) k.patch(w, 0.08, 0.92, z, z + 7, w.side === 'SW' ? 0x2f86a6 : 0x5fc4e0);
      k.awning(w, 0, 1, 14, 0xe2447c, 0xffffff);
    }
    k.prop(rect(0.3, 0.26, 0.56, 0.52), 36, 6, 0xaab4ba, 0xdfe5e8);
  },
  [Tool.ZONE_INDUSTRIAL](k) {
    ground(k, TILE_COLORS.zone_industrial);
    const [RED, PALE] = [0xcf3b2c, 0xf5f1ea];
    k.round(0.2, 0.32, [[0, 0.1, 0xb9b4aa], [15, 0.1, RED], [21, 0.1, PALE], [27, 0.1, RED], [33, 0.1, PALE], [39, 0.1, 0]], 0x2e2a28, 5);
    const hall = k.sawtooth(rect(0.32, 0.12, 0.94, 0.88), 'x', { h: 15, teeth: 2, rise: 12, wall: 0xdba83c, roof: 0x848c92, glass: 0x9fe0f2 });
    k.patch(hall.se, 0.28, 0.72, 0, 10, 0x4c5358);
    k.patch(hall.sw, 0.25, 0.75, 0, 10, 0x4c5358);
  },
  [Tool.POWER_PLANT](k) {
    ground(k, PAVING);
    for (const x of [0.28, 0.76]) {
      k.round(x, 0.28, [[0, 0.23, 0xe3ded4], [16, 0.17, 0xe3ded4], [27, 0.15, 0xe3ded4], [33, 0.17, 0xcf3b2c], [39, 0.18, 0]], 0x5a5650, 8);
    }
    const hall = k.box(rect(0.04, 0.55, 0.96, 0.95), 0, 17, 0x8f9aa3, 0x6d777f);
    k.patch(hall.sw, 0, 1, 0, 17, 0x2b3238);
    k.patch(hall.se, 0, 1, 13, 17, 0xf2c230);
    sign(k, hall.sw, 0.5, 8.5, [[3, 8], [-7, -1], [-1, -1], [-3, -8], [7, 1], [1, 1]], 0xffd93b);
  },
  [Tool.WATER_TOWER](k) {
    ground(k, PAVING);
    const LEG = 0xc3cdd3;
    for (const [x, y] of [[0.24, 0.24], [0.76, 0.24], [0.24, 0.76]]) k.line([fracToLocal(x, y, 0), fracToLocal(0.5 + (x - 0.5) * 0.7, 0.5 + (y - 0.5) * 0.7, 24)], LEG, 3);
    k.line([fracToLocal(0.76, 0.76, 0), fracToLocal(0.66, 0.66, 24)], LEG, 3);
    k.round(0.5, 0.5, [[17, 0.18, 0x2f86d6], [24, 0.37, 0x3b9bea], [31, 0.38, WHITE], [36, 0.38, 0x3b9bea], [41, 0.35, 0x2f86d6], [49, 0.06, 0]], 0xdff1ff, 9);
  },
  [Tool.POLICE_STATION](k) {
    ground(k, PAVING);
    const NAVY = 0x24427c;
    const tower = k.box(rect(0.1, 0.06, 0.4, 0.36), 0, 33, 0xdbe6f2, NAVY);
    for (const w of both(tower)) k.patch(w, 0, 1, 25, 31, 0x2f6fd0);
    k.round(0.25, 0.21, [[33, 0.09, 0x2f7bff], [40, 0.07, 0]], 0x9cc6ff, 5);
    const hall = k.box(rect(0.06, 0.36, 0.94, 0.94), 0, 19, 0xe4ecf4, NAVY);
    k.mansard(rect(0.03, 0.33, 0.97, 0.97), 19, 8, 0.18, NAVY, 0x35599c);
    k.patch(hall.se, 0.3, 0.7, 0, 11, 0x1d2c4a);
    sign(k, hall.sw, 0.5, 9, [[-7, 7], [0, 9], [7, 7], [7, -1], [0, -9], [-7, -1]], NAVY);
    sign(k, hall.sw, 0.5, 9, [[-5, 5.5], [0, 7], [5, 5.5], [5, -0.5], [0, -6.5], [-5, -0.5]], 0xf4c542);
  },
  [Tool.FIRE_STATION](k) {
    ground(k, PAVING);
    const RED = 0xd8342a;
    const tower = k.box(rect(0.1, 0.06, 0.42, 0.38), 0, 33, RED, 0x9c231d);
    for (const w of both(tower)) k.patch(w, 0.28, 0.72, 23, 31, 0xffe3a0);
    k.mansard(rect(0.07, 0.03, 0.45, 0.41), 33, 6, 0.17, 0x9c231d);
    const hall = k.box(rect(0.06, 0.38, 0.94, 0.94), 0, 21, RED, 0xb9b2a8);
    for (const w of both(hall)) {
      k.patch(w, 0, 1, 17, 21, WHITE);
      for (const [u0, u1] of w.side === 'SW' ? [[0.08, 0.46], [0.54, 0.92]] : [[0.16, 0.84]]) {
        k.patch(w, u0, u1, 0, 13, WHITE);
        k.patch(w, u0, u1, 6, 7.5, 0x9aa4aa);
      }
    }
  },
  [Tool.HOSPITAL](k) {
    ground(k, PAVING);
    const block = k.box(rect(0.06, 0.06, 0.94, 0.5), 0, 36, WHITE, 0xe3eaec);
    for (const z of [4, 12, 20, 28]) k.patch(block.se, 0.12, 0.88, z, z + 4, 0x6b9fb0);
    k.patch(block.sw, 0, 1, 0, 36, 0xffffff);
    cross(k, block.sw, 0.5, 25, 9.5);
    const entrance = k.box(rect(0.06, 0.5, 0.94, 0.94), 0, 14, WHITE, 0xe3eaec);
    for (const w of both(entrance)) k.patch(w, 0, 1, 10, 14, 0x43b3b5);
    k.patch(entrance.sw, 0.3, 0.7, 0, 8, 0x2c6f78);
  },
  [Tool.SCHOOL](k) {
    ground(k, 0xd9713c);
    const [WALL, ROOF] = [0xf3c548, 0x2b8a94];
    const hall = k.gable(rect(0.06, 0.08, 0.94, 0.58), 0, 18, 11, 'x', WALL, ROOF);
    for (const u of [0.42, 0.62, 0.82]) k.patch(hall.sw, u, u + 0.12, 6, 14, 0xfff1c4);
    k.patch(hall.se, 0.32, 0.68, 5, 15, 0x4a6880);
    const cupola = k.box(rect(0.4, 0.22, 0.62, 0.44), 24, 13, WHITE, WHITE);
    for (const w of both(cupola)) k.patch(w, 0.25, 0.75, 4, 11, 0x7a5a1e);
    k.mansard(rect(0.36, 0.18, 0.66, 0.48), 37, 8, 0.14, ROOF);
    const wing = k.gable(rect(0.06, 0.58, 0.44, 0.96), 0, 13, 8, 'y', WALL, ROOF);
    k.patch(wing.sw, 0.3, 0.7, 0, 9, 0xb4402c);
  },
  [Tool.PARK](k) {
    const PATH = 0xe9d9ae;
    ground(k, 0x4fa63f);
    k.flat(rect(0.42, 0, 0.6, 1), 0, PATH);
    k.flat(rect(0, 0.42, 1, 0.6), 0, PATH);
    k.disc(0.51, 0.51, 0, 0.24, PATH);
    pine(k, 0.22, 0.22, 41);
    k.bush(0.82, 0.24, 0, 9);
    pine(k, 0.24, 0.84, 30);
    k.bush(0.8, 0.8, 0, 6);
  },
  [Tool.CENTRAL_STATION](k) {
    ground(k, PAVING);
    const [BRICK, ROOF, CREAM] = [0xb5654a, 0x3f6f5f, 0xf4ecd8];
    const tower = k.box(rect(0.08, 0.04, 0.4, 0.36), 0, 32, BRICK, ROOF);
    for (const w of both(tower)) {
      const clock = Array.from({ length: 10 }, (_, i) => [4.4 * Math.cos((i * Math.PI) / 5), 4.4 * Math.sin((i * Math.PI) / 5)] as const);
      sign(k, w, 0.5, 25, clock, CREAM);
      k.line([w.at(0.5, 28), w.at(0.5, 25), w.at(0.72, 25)], DARK, 1.4);
    }
    k.mansard(rect(0.05, 0.01, 0.43, 0.39), 32, 9, 0.185, ROOF);
    const hall = k.gable(rect(0.05, 0.38, 0.95, 0.95), 0, 16, 13, 'x', BRICK, ROOF);
    for (const u of [0.12, 0.42, 0.72]) k.patch(hall.sw, u, u + 0.16, 3, 12, 0xf2b95c);
    sign(k, hall.se, 0.5, 0, [[-5.5, 0], [-5.5, 12], [-3, 16], [0, 17.5], [3, 16], [5.5, 12], [5.5, 0]], CREAM);
    sign(k, hall.se, 0.5, 0, [[-3.5, 0], [-3.5, 11], [0, 15], [3.5, 11], [3.5, 0]], 0x24323a);
  },
  [Tool.TERRAIN_UP](k) {
    block(k, 14);
    mark(k, WHITE, [at(0, 3), at(0, -29)], [at(-10, -19), at(0, -29), at(10, -19)]);
  },
  [Tool.TERRAIN_DOWN](k) {
    ground(k, TILE_COLORS.grass);
    k.flat(rect(0.16, 0.16, 0.84, 0.84), 0, 0x5d4930);
    k.flat(rect(0.3, 0.3, 0.84, 0.84), 0, TILE_COLORS.dirt);
    mark(k, WHITE, [at(0, -29), at(0, 9)], [at(-10, -1), at(0, 9), at(10, -1)]);
  },
  [Tool.TERRAIN_LEVEL](k) {
    block(k, 6);
    mark(k, WHITE, [at(-20, -13), at(20, -13)], [at(-20, -21), at(-20, -5)], [at(20, -21), at(20, -5)]);
  },
  [Tool.BULLDOZE](k) {
    ground(k, TILE_COLORS.dirt);
    k.prop(rect(0.1, 0.5, 0.3, 0.75), 0, 5, 0x9a9a92, 0xb5b5ad);
    k.prop(rect(0.65, 0.2, 0.9, 0.4), 0, 6, 0x9a9a92, 0xb5b5ad);
    mark(k, 0xff6b5e, [at(-15, -25), at(15, 5)], [at(15, -25), at(-15, 5)]);
  },
};

export function toolMiniature(tool: Tool): readonly Shape[] {
  const k = new BuildingKit('normal', 0);
  RECIPES[tool](k);
  return k.shapes;
}
