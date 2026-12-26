import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import { StructureMap, type Structure, type StructureType } from '../core/StructureMap';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { towerOf } from './stationTowers';
import { placeOf } from './structureLook';
import { Turn, type Direction } from './turn';

const SIZE = 64;

const add = (map: StructureMap, type: StructureType, x: number, y: number): Structure | null => {
  const size = type === 'park' ? 1 : 2;
  const footprint = Array.from({ length: size * size }, (_, i) => ({ x: x + (i % size), y: y + Math.floor(i / size) }));
  return map.addStructure({ type, footprint, anchor: footprint[0] });
};
const stationsOf = (map: StructureMap) => map.getAllStructures().filter(({ type }) => type === 'central_station');
const towersOf = (map: StructureMap) => new Map(stationsOf(map).map((station) => [station.id, towerOf(station, map.iterStructures())]));
const nearestOf = (station: Structure, stations: readonly Structure[]): Structure => {
  const far = ({ anchor: { x, y } }: Structure) => (x - station.anchor.x) ** 2 + (y - station.anchor.y) ** 2;
  return stations.filter((other) => other !== station).reduce((best, other) => (far(other) < far(best) ? other : best));
};

/** `count` stations at random places, with parks and schools built in between. */
function city(random: () => number, count: number): StructureMap {
  const map = new StructureMap(SIZE, SIZE);
  const at = () => Math.floor(random() * (SIZE - 2));
  while (stationsOf(map).length < count) add(map, random() < 0.4 ? 'central_station' : random() < 0.5 ? 'park' : 'school', at(), at());
  return map;
}

describe('towerOf', () => {
  it('gives the first station the clock tower, the second a dome and the third a pointed roof', () => {
    const map = new StructureMap(SIZE, SIZE);
    for (const [x, y] of [[30, 30], [5, 5], [50, 8]]) {
      add(map, 'park', x + 3, y);
      add(map, 'central_station', x, y);
    }
    expect([...towersOf(map).values()]).toEqual(['clock', 'dome', 'spire']);
  });

  it('never gives a new station the tower of the one nearest to it, and hardly ever leaves two nearest alike', () => {
    const random = createRng(51);
    let alike = 0;
    let all = 0;
    for (let round = 0; round < 400; round++) {
      const map = city(random, 1 + (round % 8));
      while (true) {
        const station = add(map, 'central_station', Math.floor(random() * (SIZE - 2)), Math.floor(random() * (SIZE - 2)));
        if (station === null) continue;
        const stations = stationsOf(map);
        const towers = towersOf(map);
        expect(towers.get(nearestOf(station, stations).id)).not.toBe(towers.get(station.id));
        alike += stations.filter((one) => towers.get(nearestOf(one, stations).id) === towers.get(one.id)).length;
        all += stations.length;
        break;
      }
    }
    // One can come between three with three towers.
    expect(alike / all).toBeLessThan(0.02);
  });

  it('changes no station that stands when another is built, or when the last one goes again', () => {
    const random = createRng(7);
    for (let round = 0; round < 200; round++) {
      const map = city(random, 1 + (round % 8));
      const before = towersOf(map);
      const station = add(map, 'central_station', Math.floor(random() * (SIZE - 2)), Math.floor(random() * (SIZE - 2)));
      if (station === null) continue;
      const after = towersOf(map);
      for (const [id, tower] of before) expect(after.get(id)).toBe(tower);
      map.removeStructure(station.id);
      expect(towersOf(map)).toEqual(before);
    }
  });

  it('changes only stations built later when one is pulled down, and no other building matters', () => {
    const random = createRng(9);
    for (let round = 0; round < 200; round++) {
      const map = city(random, 2 + (round % 7));
      const before = towersOf(map);
      for (const { id, type } of map.getAllStructures()) if (type !== 'central_station') map.removeStructure(id);
      expect(towersOf(map)).toEqual(before);
      const stations = stationsOf(map);
      const gone = stations[Math.floor(random() * stations.length)];
      map.removeStructure(gone.id);
      for (const [id, tower] of towersOf(map)) if (id < gone.id) expect(tower).toBe(before.get(id));
    }
  });

  it('is the same after loading, in any order, and from every side', () => {
    const random = createRng(3);
    for (let round = 0; round < 60; round++) {
      const map = city(random, 1 + (round % 8));
      const world = new World(SIZE, SIZE, { regenerate: false });
      for (const structure of [...map.iterStructures()].reverse()) expect(world.getStructureMap().addExistingStructure(structure)).toBe(true);
      expect(new Map([...towersOf(world.getStructureMap())].sort(([a], [b]) => a - b))).toEqual(towersOf(map));
      for (const direction of [0, 1, 2, 3] as Direction[]) {
        const view = seenFrom(world, new Turn(direction, SIZE, SIZE));
        for (const { id } of stationsOf(map)) expect(placeOf(view, view.getStructureMap().getStructure(id)!).tower).toBe(towersOf(map).get(id));
      }
    }
  });
});
