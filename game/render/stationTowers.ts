/** Which of its three towers a central station gets. Pure. */

import { formOf, type Standing } from './structureForms';
import { STATION_TOWERS, type StationTower } from './visuals/polygon/centralStationGeometry';

export const towerOf = (station: Standing, structures: Iterable<Standing>): StationTower => STATION_TOWERS[formOf(station, structures, STATION_TOWERS.length)];
