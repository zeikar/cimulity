import { describe, it, expect } from 'vitest';
import { CENTRAL_STATION_RADIUS, centralStationCount, isDowntown } from './downtown';
import { GameMap } from './Map';
import { StructureMap } from './StructureMap';
import { TileType, createTile } from './Tile';
import { TrafficMap } from './TrafficMap';
import { footprintCells } from './zoneGrowth';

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

  it('reaches 12 tiles from a Sky Tower, which is no station and leaves the traffic alone', () => {
    const size = 40;
    const structures = new StructureMap(size, size);
    const map = new GameMap(size, size);
    for (let x = 0; x < size; x++) map.setTile(x, 19, createTile(x, 19, TileType.ROAD));
    const traffic = () => {
      const flows = new TrafficMap(size, size);
      flows.recompute(map, structures, [{ originNode: 19 * size, destNode: 20 * size - 1, count: 201 }]);
      return flows.getCongestion(21, 19);
    };
    const before = traffic();
    expect(before).toBeGreaterThan(0);
    structures.addStructure({ type: 'sky_tower', anchor: { x: 20, y: 20 }, footprint: footprintCells({ x: 20, y: 20, w: 3, h: 3 }) });
    for (const [x, y] of [[21, 21], [8, 20], [34, 21], [8, 8], [34, 34]]) expect(isDowntown(structures, x, y), `${x}, ${y}`).toBe(true);
    for (const [x, y] of [[7, 20], [35, 21], [21, 7], [21, 35]]) expect(isDowntown(structures, x, y), `${x}, ${y}`).toBe(false);
    expect(centralStationCount(structures.iterStructures())).toBe(0);
    expect(traffic()).toBe(before);
  });

  it('is false without a station or a Sky Tower, whatever else stands there', () => {
    const structures = new StructureMap(10, 10);
    expect(isDowntown(structures, 5, 5)).toBe(false);
    structures.addStructure({ type: 'park', anchor: { x: 5, y: 5 }, footprint: [{ x: 5, y: 5 }] });
    expect(isDowntown(structures, 5, 5)).toBe(false);
  });
});
