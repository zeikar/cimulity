/**
 * The surface of a road as straight strips in tile space, for the traffic view and for what lies in wet streets. The drawn
 * asphalt has kinks where two tiles meet; its kerbs hide them, but one flat colour shows every one.
 */

import type { RoadDescriptor } from './roadAutoTile';

/** Along the tile's x and y, 0 to 1 from its top corner. */
export type TilePoint = readonly [number, number];

/** Half of the width in tiles. Just covers the asphalt and its kerbs. */
const HALF = 0.315;

/** Where the road crosses each side of the tile, clockwise like the sides themselves. */
const crossing = (low: number, high: number): Record<RoadDescriptor['arms'][number], readonly [TilePoint, TilePoint]> => ({
  N: [[low, 0], [high, 0]],
  E: [[1, low], [1, high]],
  S: [[high, 1], [low, 1]],
  W: [[0, high], [0, low]],
});

/** The corner of the tile that a bend goes round, by its two arms: 0 or 1 along x and y. */
const bendMiddle = (arms: RoadDescriptor['arms']): TilePoint => [arms.includes('E') ? 1 : 0, arms.includes('S') ? 1 : 0];
const BEND_PARTS = 4;

/** Four-sided parts that touch but do not overlap. */
export function roadSurface({ kind, arms }: RoadDescriptor, half = HALF): TilePoint[][] {
  const [low, high] = [0.5 - half, 0.5 + half];
  const sides = crossing(low, high);
  const clampToHub = ([u, v]: TilePoint): TilePoint => [Math.min(high, Math.max(low, u)), Math.min(high, Math.max(low, v))];
  if (kind === 'diagonal') return [arms.flatMap((arm) => sides[arm])];
  if (kind === 'corner') {
    const [cx, cy] = bendMiddle(arms);
    const at = (r: number, i: number): TilePoint => {
      const angle = (Math.PI / 2) * (i / BEND_PARTS);
      // Exact at both ends, or a hair would show between two tiles.
      const [along, across] = i === 0 ? [r, 0] : i === BEND_PARTS ? [0, r] : [r * Math.cos(angle), r * Math.sin(angle)];
      return [Math.abs(cx - along), Math.abs(cy - across)];
    };
    return Array.from({ length: BEND_PARTS }, (_, i) => [at(low, i), at(high, i), at(high, i + 1), at(low, i + 1)]);
  }
  return [
    [[low, low], [high, low], [high, high], [low, high]],
    ...arms.map((arm) => {
      const [a, b] = sides[arm];
      return [a, b, clampToHub(b), clampToHub(a)];
    }),
  ];
}
