/** The ground of a park. Pure. */

import { PAVEMENT, WATER } from '../style/groundColors';
import { CONCRETE, FLOWERS, LEAF, POOL, SOIL, WHITE, WOOD_DARK } from '../style/sharedColors';
import { inShade } from '../style/tone';
import type { BuildingKit } from './buildingKit';
import type { ParkJoins, ParkLook } from './decorationPlacement';
import { fracToLocal, massingBoxFaces } from './massingGeometry';

/** The four places that a quarter turn takes to each other, so that the drawing is the same from every side. */
const allRound = (x: number, y: number): readonly (readonly [number, number])[] =>
  ([[x, y], [-y, x], [-x, -y], [y, -x]] as const).map(([dx, dy]) => [0.5 + dx, 0.5 + dy]);

/** `joins`: at the four sides of the picture. */
export interface ParkGround { look: ParkLook; joins: ParkJoins }

/**
 * Ground layer of the park; trees, benches and flower beds stay sprites. A path leads out on every side, and the hedge is open
 * towards other parks, so that parks side by side become one.
 */
export function park(k: BuildingKit, { look, joins: [north, east, south, west] }: ParkGround): void {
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
