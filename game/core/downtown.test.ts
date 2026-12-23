import { describe, it, expect } from 'vitest';
import { CENTRAL_STATION_RADIUS, centralStationCount, isDowntown } from './downtown';
import { StructureMap } from './StructureMap';

describe('centralStationCount', () => {
  it('counts central stations and nothing else', () => {
    const structures = new StructureMap(10, 10);
    structures.addStructure({ type: 'park', anchor: { x: 5, y: 5 }, footprint: [{ x: 5, y: 5 }] });
    expect(centralStationCount(structures.iterStructures())).toBe(0);
    for (const x of [0, 2]) structures.addStructure({ type: 'central_station', anchor: { x, y: 0 }, footprint: [{ x, y: 0 }, { x: x + 1, y: 0 }, { x, y: 1 }, { x: x + 1, y: 1 }] });
    expect(centralStationCount(structures.iterStructures())).toBe(2);
  });
});

describe('isDowntown', () => {
  it('reaches 8 tiles from the nearest footprint cell on every side, diagonals included', () => {
    const structures = new StructureMap(40, 40);
    structures.addStructure({
      type: 'central_station',
      anchor: { x: 20, y: 20 },
      footprint: [{ x: 20, y: 20 }, { x: 21, y: 20 }, { x: 20, y: 21 }, { x: 21, y: 21 }],
    });
    expect(CENTRAL_STATION_RADIUS).toBe(8);
    for (const [x, y] of [[20, 20], [12, 20], [29, 20], [20, 12], [20, 29], [12, 12], [29, 29]]) {
      expect(isDowntown(structures, x, y)).toBe(true);
    }
    for (const [x, y] of [[11, 20], [30, 20], [20, 11], [20, 30], [11, 12], [30, 29]]) {
      expect(isDowntown(structures, x, y)).toBe(false);
    }
  });

  it('is false without a station, whatever else stands there', () => {
    const structures = new StructureMap(10, 10);
    expect(isDowntown(structures, 5, 5)).toBe(false);
    structures.addStructure({ type: 'park', anchor: { x: 5, y: 5 }, footprint: [{ x: 5, y: 5 }] });
    expect(isDowntown(structures, 5, 5)).toBe(false);
  });
});
