/**
 * The surface of a road as straight strips in tile space, for the traffic view. The drawn asphalt has
 * kinks where two tiles meet; its kerbs hide them, but one flat colour shows every one.
 */

import type { RoadDescriptor } from './roadAutoTile';

/** Along the tile's x and y, 0 to 1 from its top corner. */
export type TilePoint = readonly [number, number];

/** Half of the width in tiles. Just covers the asphalt and its kerbs. */
const HALF = 0.315;
const [LOW, HIGH] = [0.5 - HALF, 0.5 + HALF];

/** Where the road crosses each side of the tile, clockwise like the sides themselves. */
const CROSSING: Record<RoadDescriptor['arms'][number], readonly [TilePoint, TilePoint]> = {
  N: [[LOW, 0], [HIGH, 0]],
  E: [[1, LOW], [1, HIGH]],
  S: [[HIGH, 1], [LOW, 1]],
  W: [[0, HIGH], [0, LOW]],
};

const clampToHub = ([u, v]: TilePoint): TilePoint => [Math.min(HIGH, Math.max(LOW, u)), Math.min(HIGH, Math.max(LOW, v))];

/** The corner of the tile that a bend goes round, by its two arms: 0 or 1 along x and y. */
const bendMiddle = (arms: RoadDescriptor['arms']): TilePoint => [arms.includes('E') ? 1 : 0, arms.includes('S') ? 1 : 0];
const BEND_PARTS = 4;

/** Four-sided parts that touch but do not overlap. */
export function roadSurface({ kind, arms }: RoadDescriptor): TilePoint[][] {
  if (kind === 'diagonal') return [arms.flatMap((arm) => CROSSING[arm])];
  if (kind === 'corner') {
    const [cx, cy] = bendMiddle(arms);
    const at = (r: number, i: number): TilePoint => {
      const angle = (Math.PI / 2) * (i / BEND_PARTS);
      // Exact at both ends, or a hair would show between two tiles.
      const [along, across] = i === 0 ? [r, 0] : i === BEND_PARTS ? [0, r] : [r * Math.cos(angle), r * Math.sin(angle)];
      return [Math.abs(cx - along), Math.abs(cy - across)];
    };
    return Array.from({ length: BEND_PARTS }, (_, i) => [at(LOW, i), at(HIGH, i), at(HIGH, i + 1), at(LOW, i + 1)]);
  }
  return [
    [[LOW, LOW], [HIGH, LOW], [HIGH, HIGH], [LOW, HIGH]],
    ...arms.map((arm) => {
      const [a, b] = CROSSING[arm];
      return [a, b, clampToHub(b), clampToHub(a)];
    }),
  ];
}
