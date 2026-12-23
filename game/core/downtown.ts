/**
 * The central station's reach. Inside it a city can densify on balanced demand, and
 * LandValueMap counts the station like a park with this radius.
 */

import type { StructureMap } from './StructureMap';

/** Chebyshev distance in tiles, measured from the nearest footprint cell. */
export const CENTRAL_STATION_RADIUS = 8;

export function isDowntown(structures: StructureMap, x: number, y: number): boolean {
  for (const s of structures.iterStructures()) {
    if (s.type !== 'central_station') continue;
    for (const cell of s.footprint) {
      if (Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) <= CENTRAL_STATION_RADIUS) return true;
    }
  }
  return false;
}
