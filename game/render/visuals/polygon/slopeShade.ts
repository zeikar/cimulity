/** Soft light on hills: the brightness of a tile flows into that of the tiles round it, so no fold has a knife edge. Pure. */

import type { TilePoint } from '../../roadSurface';
import { decoHash } from './decorationPlacement';
import { planDiamondShading } from './diamondShading';
import type { VertexHeight } from './shoreLine';

/** Of the four corners of a tile: top, right, bottom, left. */
export type CornerShade = readonly [number, number, number, number];

/** Part of its own light that a tile keeps at its corners: just enough to tell which tile is the slope. More is a knife edge between two tiles. */
const OWN = 0.12;
/** From so many steps along a side on it keeps none, for between two such slopes even that is a fold. */
const STEEP = 2;
/** From the top corner of the tile, in the order of `CornerShade`. */
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

function ownShade(height: VertexHeight, x: number, y: number): CornerShade {
  const [topH, rightH, bottomH, leftH] = CORNERS.map(([dx, dy]) => height(x + dx, y + dy));
  if (topH === rightH && rightH === bottomH && bottomH === leftH) return [1, 1, 1, 1];
  const { diagonal, brightnessWest: w, brightnessEast: e, brightnessNorth: n, brightnessSouth: s } = planDiamondShading({ topH, rightH, bottomH, leftH });
  return diagonal === 'tb' ? [(w + e) / 2, e, (w + e) / 2, w] : [n, (n + s) / 2, s, (n + s) / 2];
}

/** Null where all is flat. */
export function cornerShade(height: VertexHeight): CornerShade | null {
  const first = height(0, 0);
  let flat = true;
  for (let y = -1; y <= 2 && flat; y++) for (let x = -1; x <= 2; x++) if (height(x, y) !== first) flat = false;
  if (flat) return null;
  const tiles = [-1, 0, 1].map((y) => [-1, 0, 1].map((x) => ownShade(height, x, y)));
  const own = tiles[1][1];
  const heights = CORNERS.map(([dx, dy]) => height(dx, dy));
  const kept = heights.some((from, i) => Math.abs(from - heights[(i + 1) % 4]) >= STEEP) ? 0 : OWN;
  const shade = CORNERS.map(([cx, cy], i) => {
    // The four tiles that meet there; it is another corner of each.
    let sum = 0;
    CORNERS.forEach(([dx, dy], corner) => { sum += tiles[1 + cy - dy][1 + cx - dx][corner]; });
    return own[i] * kept + (sum / 4) * (1 - kept);
  });
  return shade as unknown as CornerShade;
}

/** Out of 100 tiles of a slope, how many have a group of tufts. */
const TUFTED = 46;

/** Where small tufts of grass stand on a slope: two or three together at its upper edge, and long stretches without. They say `not flat` without any dark colour. All in core, tile and heights, because a slope has the same tufts from every side. */
export function slopeTufts(x: number, y: number, height: VertexHeight): TilePoint[] {
  const heights = CORNERS.map(([dx, dy]) => height(dx, dy));
  const low = Math.min(...heights);
  if (Math.max(...heights) === low || decoHash(x, y, 53) % 100 >= TUFTED) return [];
  let edge = 0;
  for (let i = 1; i < 4; i++) if (heights[i] + heights[(i + 1) % 4] > heights[edge] + heights[(edge + 1) % 4]) edge = i;
  const [a, b] = [CORNERS[edge], CORNERS[(edge + 1) % 4]];
  const [da, db] = [heights[edge] > low, heights[(edge + 1) % 4] > low];
  const chance = (i: number, salt: number) => (decoHash(x, y, i, salt) % 100) / 99;
  // The middle of the group.
  const middle = da && db ? 0.25 + 0.5 * chance(0, 54) : da ? 0.3 : 0.7;
  return Array.from({ length: 2 + (decoHash(x, y, 55) % 2) }, (_, i): TilePoint => {
    const along = middle + (i - 0.7) * 0.13 + (chance(i, 51) - 0.5) * 0.08;
    // One after the other to the front, so not in a row.
    const inwards = 0.1 + [0.02, 0.17, 0.06][i] + chance(i, 52) * 0.08;
    const at = (axis: 0 | 1) => (a[axis] + (b[axis] - a[axis]) * along) * (1 - inwards) + 0.5 * inwards;
    return [at(0), at(1)];
  });
}

/** So many times as much as by day the shade of grass slopes covers, with the street lamps at `street`: a dark light leaves less between a hill and level ground. In ten steps, because each paints the strip of shade again. */
export const deeperShade = (street: number): number => 1 + 0.036 * Math.round(10 * street);
