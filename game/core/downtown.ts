/**
 * The reach of a central station and of the Sky Tower. Inside both a city can densify on balanced demand. Round a station
 * roads also keep half their congestion (TrafficMap), and LandValueMap counts it like a park with this radius.
 */

import type { Structure, Structures } from './StructureMap';

/** Chebyshev distance in tiles, measured from the nearest footprint cell. */
export const CENTRAL_STATION_RADIUS = 8;
/** The same for the Sky Tower. */
export const SKY_TOWER_RADIUS = 12;

export function centralStations(structures: Iterable<Structure>): Structure[] {
  return [...structures].filter((s) => s.type === 'central_station');
}

export function centralStationCount(structures: Iterable<Structure>): number {
  return centralStations(structures).length;
}

export function isDowntown(structures: Structures, x: number, y: number): boolean {
  for (const { type, footprint } of structures.iterStructures()) {
    if (type !== 'central_station' && type !== 'sky_tower') continue;
    const radius = type === 'sky_tower' ? SKY_TOWER_RADIUS : CENTRAL_STATION_RADIUS;
    for (const cell of footprint) {
      if (Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) <= radius) return true;
    }
  }
  return false;
}
