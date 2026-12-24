/**
 * The surface of a road as straight strips in tile space, for the traffic view. The drawn asphalt has
 * kinks where two tiles meet; its kerbs hide them, but one flat colour shows every one.
 */

import type { RoadDescriptor } from './roadAutoTile';

/** Along the tile's x and y, 0 to 1 from its top corner. */
export type TilePoint = readonly [number, number];

/** Half of the width in tiles. Just covers the asphalt and its kerbs. */
const HALF = 0.36;
const [LOW, HIGH] = [0.5 - HALF, 0.5 + HALF];

/** Where the road crosses each side of the tile, clockwise like the sides themselves. */
const CROSSING: Record<RoadDescriptor['arms'][number], readonly [TilePoint, TilePoint]> = {
  N: [[LOW, 0], [HIGH, 0]],
  E: [[1, LOW], [1, HIGH]],
  S: [[HIGH, 1], [LOW, 1]],
  W: [[0, HIGH], [0, LOW]],
};

const clampToHub = ([u, v]: TilePoint): TilePoint => [Math.min(HIGH, Math.max(LOW, u)), Math.min(HIGH, Math.max(LOW, v))];

/** Four-sided parts that touch but do not overlap. */
export function roadSurface({ kind, arms }: RoadDescriptor): TilePoint[][] {
  if (kind === 'diagonal') return [arms.flatMap((arm) => CROSSING[arm])];
  return [
    [[LOW, LOW], [HIGH, LOW], [HIGH, HIGH], [LOW, HIGH]],
    ...arms.map((arm) => {
      const [a, b] = CROSSING[arm];
      return [a, b, clampToHub(b), clampToHub(a)];
    }),
  ];
}
