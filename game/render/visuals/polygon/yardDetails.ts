/** What lies on the land behind a building: gardens, parking bays, stacked goods. It reaches at most 2 px over the edge of its tile, because it is drawn with the ground, below every building. */

import type { Graphics } from 'pixi.js';
import type { BuildingType } from '@/game/core/Building';
import type { TileCoord } from '@/game/types/coordinates';
import { Turn, type Direction } from '@/game/render/turn';
import { hash01 } from './buildingKit';
import { shadeColor } from './cubePalette';

type Point = { x: number; y: number };

const CAR_COLORS = [0xc0392b, 0x2e6da4, 0xf2f2ee, 0x3d4a52, 0xe0a030];
const CRATE_COLORS = [0xb5793a, 0x4a7c9b, 0xa8503c, 0x7d8a6a];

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
  const face = (points: Point[], color: number) => gfx.poly(points.flatMap((p) => [p.x, p.y])).fill({ color });
  const ground = (u: number, v: number, w: number, d: number, color: number) =>
    face([seen(u, v), seen(u + w, v), seen(u + w, v + d), seen(u, v + d)].map((p) => at(p)), color);

  /** What stands up covers what is behind it, and that is another thing from every side. */
  const standing: { near: number; draw: () => void }[] = [];
  const stand = (u: number, v: number, draw: () => void) => {
    const p = seen(u, v);
    standing.push({ near: p.x + p.y, draw });
  };
  const box = (u: number, v: number, w: number, d: number, high: number, color: number) => {
    const [a, b] = [seen(u, v), seen(u + w, v + d)];
    const [u0, u1, v0, v1] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
    const corner = (cu: number, cv: number, up: number) => at({ x: cu, y: cv }, up);
    face([corner(u0, v1, 0), corner(u1, v1, 0), corner(u1, v1, high), corner(u0, v1, high)], shadeColor(color, 0.6));
    face([corner(u1, v0, 0), corner(u1, v1, 0), corner(u1, v1, high), corner(u1, v0, high)], shadeColor(color, 0.82));
    face([corner(u0, v0, high), corner(u1, v0, high), corner(u1, v1, high), corner(u0, v1, high)], color);
  };
  const crate = (u: number, v: number, w: number, d: number, high: number, color: number) =>
    stand(u + w / 2, v + d / 2, () => box(u, v, w, d, high, color));
  const bush = (u: number, v: number, r: number) => stand(u, v, () => {
    const p = at(seen(u, v));
    gfx.ellipse(p.x + 1, p.y + 1, r * 1.1, r * 0.5).fill({ color: 0x24401c, alpha: 0.45 });
    gfx.circle(p.x, p.y - r * 0.6, r).fill({ color: 0x3f7d33 });
    gfx.circle(p.x - r * 0.25, p.y - r * 0.9, r * 0.62).fill({ color: 0x5fa045 });
  });

  const pick = hash01(x, y, 41);
  const part = hash01(x, y, 42);
  if (type === 'residential') {
    if (pick < 0.45) {
      // A tree and a shrub or two.
      bush(0.3 + 0.3 * part, 0.45, 6.5);
      bush(0.72, 0.3 + 0.4 * part, 3.6);
      if (part > 0.4) bush(0.35, 0.8, 3.2);
    } else if (pick < 0.75) {
      // A vegetable bed.
      ground(0.28, 0.3, 0.44, 0.4, 0x7a5534);
      for (const v of [0.38, 0.5, 0.62]) {
        for (const u of [0.34, 0.45, 0.56, 0.66]) {
          const p = at(seen(u, v), 1);
          gfx.circle(p.x, p.y, 1.5).fill({ color: part > 0.5 ? 0x6fb04a : 0x8fbf4a });
        }
      }
      bush(0.18, 0.75, 3.2);
    } else {
      // A terrace with a table, and a hedge.
      ground(0.4, 0.4, 0.3, 0.3, 0xcdbf9f);
      for (const u of [0.2, 0.36, 0.52, 0.68]) bush(u, 0.16, 3);
      crate(0.5, 0.5, 0.1, 0.1, 3, 0xe9e2d0);
    }
  } else if (type === 'commercial') {
    for (const u of [0.12, 0.37, 0.62, 0.87]) {
      const [a, b] = [at(seen(u, 0.22)), at(seen(u, 0.78))];
      gfx.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1.2, color: 0xf4f4ee, alpha: 0.9 });
    }
    for (const [bay, u] of [0.165, 0.415, 0.665].entries()) {
      const parked = hash01(x * 3 + bay, y, 43) / 0.62;
      if (parked >= 1) continue;
      const color = CAR_COLORS[Math.floor(parked * CAR_COLORS.length)];
      stand(u + 0.08, 0.49, () => {
        box(u, 0.28, 0.16, 0.42, 3, color);
        box(u + 0.02, 0.38, 0.12, 0.22, 5, shadeColor(color, 0.85));
      });
    }
  } else if (pick < 0.55) {
    const color = (n: number) => CRATE_COLORS[Math.floor(hash01(x, y, 44 + n) * CRATE_COLORS.length)];
    crate(0.18, 0.2, 0.58, 0.2, 7, color(0));
    crate(0.18, 0.5, 0.58, 0.2, 7, color(1));
    if (part > 0.5) crate(0.24, 0.78, 0.12, 0.12, 5, 0xb5793a);
  } else {
    // Crates and three barrels.
    crate(0.2, 0.2, 0.22, 0.22, 8, 0xb5793a);
    crate(0.5, 0.22, 0.22, 0.22, 5, 0xc48a48);
    crate(0.24, 0.55, 0.2, 0.2, 5, 0xa86d32);
    for (const [u, v] of [[0.58, 0.58], [0.72, 0.62], [0.62, 0.74]]) {
      stand(u, v, () => {
        const p = at(seen(u, v));
        gfx.rect(p.x - 2.6, p.y - 6, 5.2, 6).fill({ color: 0x9aa4ab });
        gfx.ellipse(p.x, p.y - 6, 2.6, 1.4).fill({ color: 0xc9d1d6 });
      });
    }
  }
  for (const { draw } of standing.sort((a, b) => a.near - b.near)) draw();
}
