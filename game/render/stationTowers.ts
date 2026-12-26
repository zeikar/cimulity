/** Which of its three towers a central station gets. Pure. */

import type { Structure } from '../core/StructureMap';
import { STATION_TOWERS, type StationTower } from './visuals/polygon/centralStationGeometry';

type Station = Pick<Structure, 'id' | 'type' | 'anchor'>;

const distance = ({ anchor: a }: Station, { anchor: b }: Station): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/**
 * Follows from the stations built before it, because ids count up and are saved: a new one never changes one that stands. After an
 * older one is pulled down, those built later can change, for nothing but the ones that stand says what was there.
 */
export function towerOf(station: Station, structures: Iterable<Station>): StationTower {
  const older = [...structures].filter(({ type, id }) => type === 'central_station' && id < station.id).sort((a, b) => a.id - b.id);
  const towers = new Map<number, StationTower>();
  const standing: Station[] = [];
  for (const next of [...older, station]) {
    const near = [...standing].sort((a, b) => distance(a, next) - distance(b, next));
    const farAway = (tower: StationTower): number => {
      const i = near.findIndex(({ id }) => towers.get(id) === tower);
      return i < 0 ? near.length : i;
    };
    const byDistance = [...STATION_TOWERS].sort((a, b) => farAway(b) - farAway(a));
    // It has to differ from the nearest, and from all to which it is now the nearest itself. With three towers that is not always possible.
    const rivals = near.filter((one, i) => i === 0 || standing.every((other) => other === one || distance(other, one) > distance(next, one)));
    const taken = new Set(rivals.map(({ id }) => towers.get(id)));
    towers.set(next.id, byDistance.find((tower) => !taken.has(tower)) ?? byDistance[0]);
    standing.push(next);
  }
  return towers.get(station.id)!;
}
