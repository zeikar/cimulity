/** What lies on the land behind a building: gardens, parking bays, stacked goods. It reaches at most 2 px over the edge of its tile, because it is drawn with the ground, below every building. */

import type { Graphics } from 'pixi.js';
import type { BuildingType } from '@/game/core/Building';
import type { TileCoord } from '@/game/types/coordinates';
import { Turn, type Direction } from '@/game/render/turn';
import { CAR_COLORS, CAR_GLASS, CRATE, FLOWERS, LEAF, LEAF_2, LEAF_LINE_ALPHA, SOIL, WHITE, WOOD, WOOD_DARK } from '../style/sharedColors';
import { LIGHT, SHADOW_ALPHA, SHADOW_COLOR, inShade, ink } from '../style/tone';
import { CONTAINERS, PARASOLS, PARKING, TERRACE, YARD_MARK } from '../style/yardColors';
import { hash01 } from './buildingKit';

type Point = { x: number; y: number };

/** Outlines of things this small. */
const LINE = { width: 0.8, alpha: 0.7 } as const;

const corners = (n: number) => Array.from({ length: n }, (_, i) => (i * 2 * Math.PI) / n).map((a) => [Math.cos(a), Math.sin(a)] as const);
const [SMALL, LARGE] = [corners(6), corners(12)];

/** Pixi's own circles have up to 72 corners at this size, and a city has thousands. */
function oval(gfx: Graphics, x: number, y: number, rx: number, ry: number): Graphics {
  return gfx.poly((Math.max(rx, ry) < 2 ? SMALL : LARGE).flatMap(([cos, sin]) => [x + rx * cos, y + ry * sin]));
}

/** Places on a tile, 0 to 1 each way, seen from the four sides. */
const ON_TILE = ([0, 1, 2, 3] as const).map((direction) => new Turn(direction, 1, 1));

/** `corners`: the diamond of the tile on the screen. `cell`: the tile in core, so that a yard is the same one from every side. */
export function drawYardDetails(
  gfx: Graphics, { top, right, left }: { top: Point; right: Point; left: Point }, type: BuildingType, { x, y }: TileCoord, direction: Direction,
): void {
  const seen = (u: number, v: number) => ON_TILE[direction].point({ x: u, y: v });
  const at = ({ x: u, y: v }: Point, up = 0): Point => ({
    x: top.x + (right.x - top.x) * u + (left.x - top.x) * v,
    y: top.y + (right.y - top.y) * u + (left.y - top.y) * v - up,
  });
  const face = (points: Point[], color: number, alpha = 1) => gfx.poly(points.flatMap((p) => [p.x, p.y])).fill({ color, alpha });
  const outlined = (points: Point[], color: number, line = ink(color)) => face(points, color).stroke({ ...LINE, color: line });
  const corners = (u: number, v: number, w: number, d: number) => [seen(u, v), seen(u + w, v), seen(u + w, v + d), seen(u, v + d)].map((p) => at(p));

  /** What stands up covers what is behind it, and that is another thing from every side. */
  const standing: { near: number; draw: () => void }[] = [];
  const stand = (u: number, v: number, draw: () => void) => {
    const p = seen(u, v);
    standing.push({ near: p.x + p.y, draw });
  };
  const box = (u: number, v: number, w: number, d: number, from: number, to: number, wall: number, roof = wall) => {
    const [a, b] = [seen(u, v), seen(u + w, v + d)];
    const [u0, u1, v0, v1] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
    const corner = (cu: number, cv: number, up: number) => at({ x: cu, y: cv }, up);
    const line = ink(roof);
    if (from < 2) {
      const [far, near, front] = [corner(u1, v0, 0), corner(u1, v1, 0), corner(u0, v1, 0)];
      const reach = to * 0.22;
      const moved = (p: Point) => ({ x: p.x + reach, y: p.y + reach / 2 });
      face([far, moved(far), moved(near), moved(front), front, near], SHADOW_COLOR, SHADOW_ALPHA);
    }
    const [west, south, east] = [corner(u0, v1, from), corner(u1, v1, from), corner(u1, v0, from)];
    const [westTop, middle, eastTop, back] = [corner(u0, v1, to), corner(u1, v1, to), corner(u1, v0, to), corner(u0, v0, to)];
    face([west, south, middle, westTop], inShade(wall, LIGHT.left));
    face([south, east, eastTop, middle], inShade(wall, LIGHT.right));
    face([back, eastTop, middle, westTop], roof);
    gfx.poly([west, south, east, eastTop, back, westTop].flatMap((p) => [p.x, p.y]))
      .moveTo(westTop.x, westTop.y).lineTo(middle.x, middle.y).lineTo(eastTop.x, eastTop.y).moveTo(middle.x, middle.y).lineTo(south.x, south.y)
      .stroke({ ...LINE, color: line });
  };
  const crate = (u: number, v: number, w: number, d: number, high: number, color: number) =>
    stand(u + w / 2, v + d / 2, () => box(u, v, w, d, 0, high, color));
  const dot = (p: Point, r: number, color: number, alpha = 1) => oval(gfx, p.x, p.y, r, r).fill({ color, alpha });
  /** `r` with its outline. */
  const bush = (u: number, v: number, r: number, leaf: typeof LEAF | typeof LEAF_2, flower?: number) => stand(u, v, () => {
    const p = at(seen(u, v));
    const [mid, inner] = [{ x: p.x, y: p.y - r * 0.6 }, r - 0.7];
    oval(gfx, p.x + 1, p.y + 1, r * 1.1, r * 0.5).fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA });
    dot(mid, r, leaf.line, LEAF_LINE_ALPHA);
    dot(mid, inner, leaf.shade);
    dot({ x: mid.x + r * 0.04, y: mid.y - r * 0.16 }, inner * 0.82, leaf.light);
    dot({ x: mid.x - r * 0.24, y: mid.y - r * 0.4 }, r * 0.24, leaf.glow);
    if (flower !== undefined) for (const [dx, dy] of [[-0.5, 0.1], [0.45, -0.1], [0.05, 0.4], [0.2, -0.6]]) dot({ x: mid.x + dx * r, y: mid.y + dy * r }, 0.9, flower);
  });

  const pick = hash01(x, y, 41);
  const part = hash01(x, y, 42);
  if (type === 'residential') {
    const [leaf, other] = part > 0.5 ? [LEAF, LEAF_2] : [LEAF_2, LEAF];
    const flower = FLOWERS[Math.floor(hash01(x, y, 45) * FLOWERS.length)];
    if (pick < 0.45) {
      // A tree and a shrub or two.
      bush(0.3 + 0.3 * part, 0.45, 6.5, leaf);
      bush(0.72, 0.3 + 0.4 * part, 3.6, other, flower);
      if (part > 0.4) bush(0.35, 0.8, 3.2, other);
    } else if (pick < 0.75) {
      // A vegetable bed.
      outlined(corners(0.26, 0.28, 0.48, 0.44), WOOD);
      face(corners(0.29, 0.31, 0.42, 0.38), SOIL);
      for (const [row, v] of [0.38, 0.5, 0.62].entries()) {
        const plant = row === 1 ? other : leaf;
        // One fill for all of a row, as every fill takes memory and time.
        const plants = (up: number, r: number, color: number) => {
          for (const u of [0.35, 0.45, 0.55, 0.65]) {
            const p = at(seen(u, v), up);
            oval(gfx, p.x, p.y, r, r);
          }
          gfx.fill({ color });
        };
        plants(1, 1.8, plant.shade);
        plants(1.4, 1.3, plant.light);
        if (row === 1) plants(1.8, 0.8, flower);
      }
      bush(0.18, 0.75, 3.2, other);
    } else {
      // A terrace with a parasol, and a hedge.
      outlined(corners(0.38, 0.38, 0.34, 0.34), TERRACE.base, TERRACE.joint);
      for (const u of [0.2, 0.32, 0.44, 0.56, 0.68]) bush(u, 0.16, 3, leaf);
      const color = PARASOLS[Math.floor(part * PARASOLS.length)];
      stand(0.55, 0.55, () => {
        const p = at(seen(0.55, 0.55));
        oval(gfx, p.x + 1, p.y + 1, 5, 2.4).fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA });
        gfx.moveTo(p.x, p.y).lineTo(p.x, p.y - 7).stroke({ width: 1, color: WOOD_DARK });
        const rim = Array.from({ length: 8 }, (_, i) => (i + 0.5) * (Math.PI / 4)).map((a) => ({ x: p.x + 6 * Math.cos(a), y: p.y - 7 + 2.8 * Math.sin(a) }));
        const tip = { x: p.x, y: p.y - 11 };
        outlined([rim[7], rim[0], rim[1], rim[2], rim[3], rim[4], tip], color);
        for (const i of [0, 2]) face([rim[i], rim[i + 1], tip], WHITE);
      });
    }
  } else if (type === 'commercial') {
    // As wide as the tile, so that the bays of a wide lot are one car park.
    face(corners(0, 0.17, 1, 0.66), PARKING.base);
    for (const u of [0.12, 0.37, 0.62, 0.87]) {
      const [a, b] = [at(seen(u, 0.22)), at(seen(u, 0.78))];
      gfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    gfx.stroke({ width: 1.2, color: PARKING.line });
    for (const [bay, u] of [0.165, 0.415, 0.665].entries()) {
      const parked = hash01(x * 3 + bay, y, 43) / 0.62;
      if (parked >= 1) continue;
      const color = CAR_COLORS[Math.floor(parked * CAR_COLORS.length)];
      // As big as those on the roads.
      stand(u + 0.08, 0.5, () => {
        box(u, 0.33, 0.16, 0.34, 0.8, 4, color);
        box(u + 0.014, 0.39, 0.132, 0.18, 4, 6.5, CAR_GLASS, color);
      });
    }
  } else if (pick < 0.55) {
    // Two containers in a marked place.
    gfx.poly(corners(0.12, 0.13, 0.7, 0.62).flatMap((p) => [p.x, p.y])).stroke({ width: 1.2, color: YARD_MARK });
    const color = (n: number) => CONTAINERS[Math.floor(hash01(x, y, 44 + n) * CONTAINERS.length)];
    crate(0.18, 0.2, 0.58, 0.2, 7, color(0));
    crate(0.18, 0.5, 0.58, 0.2, 7, color(1));
    if (part > 0.5) crate(0.24, 0.78, 0.12, 0.12, 5, CRATE);
  } else {
    // Crates and three barrels.
    crate(0.2, 0.2, 0.22, 0.22, 7, CRATE);
    crate(0.5, 0.22, 0.22, 0.22, 5, WOOD);
    crate(0.24, 0.55, 0.2, 0.2, 5, CRATE);
    const barrel = CONTAINERS[Math.floor(part * CONTAINERS.length)];
    for (const [u, v] of [[0.58, 0.58], [0.72, 0.62], [0.62, 0.74]]) {
      stand(u, v, () => {
        const p = at(seen(u, v));
        oval(gfx, p.x + 1, p.y + 0.4, 3, 1.5).fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA });
        gfx.rect(p.x - 2.6, p.y - 6, 5.2, 6).fill({ color: barrel }).stroke({ ...LINE, color: ink(barrel) });
        gfx.rect(p.x - 2.6, p.y - 6, 1.8, 6).fill({ color: inShade(barrel, LIGHT.left) });
        oval(gfx, p.x, p.y - 6, 2.6, 1.4).fill({ color: inShade(barrel, LIGHT.slopeSW) }).stroke({ ...LINE, color: ink(barrel) });
      });
    }
  }
  for (const { draw } of standing.sort((a, b) => a.near - b.near)) draw();
}
