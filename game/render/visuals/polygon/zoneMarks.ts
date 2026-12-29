/** What is painted on an empty zone: a line round the area, and on every tile a faint sign of its use, which does not need colour. Pure. */

import type { TileCoord } from '@/game/types/coordinates';
import type { TilePoint } from '../../roadSurface';

export type ZoneTileType = 'zone_residential' | 'zone_commercial' | 'zone_industrial';

/** Of the line, in tiles: about 2 px. */
const LINE = 0.07;
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

const block = (u0: number, v0: number, u1: number, v1: number): TilePoint[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
/** From the edge at `side` -1 or 1 inwards; the whole tile for 0. */
const span = (side: number): [number, number] => (side < 0 ? [0, LINE] : side > 0 ? [1 - LINE, 1] : [0, 1]);
const strip = (dx: number, dy: number): TilePoint[] => {
  const [[u0, u1], [v0, v1]] = [span(dx), span(dy)];
  return block(u0, v0, u1, v1);
};

/** The parts of the line on this tile. `isSame`: the tile at that offset belongs to the area. */
export function zoneBorder(isSame: (dx: number, dy: number) => boolean): TilePoint[][] {
  return [
    ...SIDES.filter(([dx, dy]) => !isSame(dx, dy)),
    // Where the area turns inwards the lines of the two next tiles would leave a gap.
    ...CORNERS.filter(([dx, dy]) => !isSame(dx, dy) && isSame(dx, 0) && isSame(0, dy)),
  ].map(([dx, dy]) => strip(dx, dy));
}

/** In px round the middle of the tile, upright on the screen: a house, an awning, a factory with a sawtooth roof. */
export const ZONE_SIGNS: Record<ZoneTileType, readonly (readonly (readonly [number, number])[])[]> = {
  zone_residential: [
    [[0, -7.6], [10.4, 0.6], [8.4, 2.8], [0, -3.8], [-8.4, 2.8], [-10.4, 0.6]],
    [[0, -2], [5.8, 2.6], [5.8, 6.4], [1.7, 6.4], [1.7, 2.8], [-1.7, 2.8], [-1.7, 6.4], [-5.8, 6.4], [-5.8, 2.6]],
  ],
  zone_commercial: [
    [[-10.4, -5.8], [10.4, -5.8], [10.4, -3.1], [-10.4, -3.1]],
    ...[-10.4, -2.1, 6.2].map((x) => [[x, -3.1], [x + 4.2, -3.1], [x + 4.2, 3.2], [x + 2.1, 5], [x, 3.2]] as const),
  ],
  zone_industrial: [[[-10.4, 5], [-10.4, -5.4], [-3.6, -0.8], [-3.6, -5.4], [3.4, -0.8], [3.4, -5.4], [10.4, -0.8], [10.4, 5]]],
};

/**
 * Does the mark for uneven ground lie on this tile? On every second one, because rows of them are busy, but each uneven tile has it
 * or lies beside one that does. `isSteep`: the tile at that offset belongs to the area and is too uneven to build on. `place`: see `Turn.place`.
 */
export function hasSlopeMark(isSteep: (dx: number, dy: number) => boolean, place: TileCoord): boolean {
  return isSteep(0, 0) && ((place.x + place.y) % 2 === 0 || !SIDES.some(([dx, dy]) => isSteep(dx, dy)));
}

/** A brown ramp on a cream plate, flat on the ground in the front corner of the tile. */
export const SLOPE_MARK: readonly { points: readonly TilePoint[]; color: number }[] = (() => {
  /** Px to the right and up on the screen from the middle of the plate, as places on a level tile. */
  const [mu, mv] = [0.79, 0.79];
  const at = (x: number, up: number): TilePoint => [mu + x / 64 - up / 32, mv - x / 64 - up / 32];
  const plate = (r: number): TilePoint[] => [[mu - r, mv - r], [mu + r, mv - r], [mu + r, mv + r], [mu - r, mv + r]];
  return [
    { points: plate(0.185), color: 0x7a5238 },
    { points: plate(0.155), color: 0xfdf6e4 },
    { points: [at(-5.4, -1.9), at(5.4, -1.9), at(5.4, 2.6)], color: 0x7a5238 },
  ];
})();
