/**
 * The central station's reach. Inside it a city can densify on balanced demand, roads keep half
 * their congestion (TrafficMap), and LandValueMap counts the station like a park with this radius.
 */

import type { Structure, Structures } from './StructureMap';

/** Chebyshev distance in tiles, measured from the nearest footprint cell. */
export const CENTRAL_STATION_RADIUS = 8;

export function centralStations(structures: Iterable<Structure>): Structure[] {
  return [...structures].filter((s) => s.type === 'central_station');
}

export function centralStationCount(structures: Iterable<Structure>): number {
  return centralStations(structures).length;
}

export function isDowntown(structures: Structures, x: number, y: number): boolean {
  for (const s of structures.iterStructures()) {
    if (s.type !== 'central_station') continue;
    for (const cell of s.footprint) {
      if (Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) <= CENTRAL_STATION_RADIUS) return true;
    }
  }
  return false;
}
