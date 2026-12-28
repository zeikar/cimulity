import { describe, expect, it } from 'vitest';
import { busNetworks, canCarryStop, splitBus } from './buses';
import type { RailSide } from './changes';
import type { CommuteFlow } from './laborMarket';
import { GameMap } from './Map';
import { roadNeighbours } from './roadGraph';
import { StructureMap } from './StructureMap';
import { TileType, createTile } from './Tile';

const W = 40;
const H = 20;
type Cell = readonly [number, number];
const at = (x: number, y = 0) => y * W + x;
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);

function roads(...cells: Cell[]): Int32Array {
  const map = new GameMap(W, H);
  for (const [x, y] of cells) map.setTile(x, y, createTile(x, y, TileType.ROAD));
  return roadNeighbours(map, new StructureMap(W, H));
}
const street = roads(...row(0, 0, W - 1));

describe('canCarryStop', () => {
  it('is for a road on land', () => {
    const map = new GameMap(4, 4);
    map.setTile(1, 1, createTile(1, 1, TileType.ROAD));
    map.setTile(2, 1, createTile(2, 1, TileType.PARK));
    const can = (x: number, y: number, isWater = false) => canCarryStop(map, () => isWater, x, y);
    expect([can(1, 1), can(1, 1, true), can(0, 0), can(2, 1), can(-1, 1), can(4, 1)]).toEqual([true, false, false, false, false, false]);
  });
});

describe('busNetworks', () => {
  const groups = (stops: number[], neighbours: Int32Array) => Object.fromEntries(busNetworks(stops, neighbours).networks);

  it('joins two stops up to 12 steps along the road, and not at 13', () => {
    expect(busNetworks([at(3), at(15)], street)).toEqual({
      networks: new Map([[3, 3], [15, 3]]),
      ways: [{ from: 3, to: 15, cells: row(0, 3, 15).map(([x]) => x) }],
    });
    expect(busNetworks([at(3), at(16)], street)).toEqual({ networks: new Map([[3, 3], [16, 16]]), ways: [] });
  });

  it('counts along the road, not through the blocks', () => {
    // Up, across and down again: 2 tiles apart, 12 or 14 steps.
    const detour = (y: number) => roads(...row(0, 0, 0).concat(row(y, 0, 2), Array.from({ length: y }, (_, i) => [0, i] as const), Array.from({ length: y }, (_, i) => [2, i] as const)));
    expect(groups([at(0), at(2)], detour(5))).toEqual({ 0: 0, 2: 0 });
    expect(groups([at(0), at(2)], detour(6))).toEqual({ 0: 0, 2: 2 });
    const [way] = busNetworks([at(0), at(2)], detour(5)).ways;
    expect([way.cells.length, way.cells[0], way.cells[12]]).toEqual([13, at(0), at(2)]);
    way.cells.slice(1).forEach((cell, i) => expect([1, W]).toContain(Math.abs(cell - way.cells[i])));
  });

  it('makes one network of a chain, in whatever order the stops come, with a way for each pair in reach', () => {
    for (const stops of [[2, 13, 24], [24, 2, 13], [2, 24, 13]]) {
      expect(groups(stops, street)).toEqual({ 2: 2, 13: 2, 24: 2 });
      expect(busNetworks(stops, street).ways.map(({ from, to }) => [from, to]).sort((a, b) => a[0] - b[0])).toEqual([[2, 13], [13, 24]]);
    }
    expect(busNetworks([2, 8, 14], street).ways.map(({ from, to }) => [from, to])).toEqual([[2, 8], [2, 14], [8, 14]]);
  });

  it('splits where the road is cut', () => {
    expect(groups([2, 8, 14], roads(...row(0, 0, 10), ...row(0, 12, 20)))).toEqual({ 2: 2, 8: 2, 14: 14 });
  });
});

describe('who takes the bus', () => {
  const flow = (from: number, to: number, count = 40): CommuteFlow => ({ originNode: from, destNode: to, count });
  const NO_RAIL: RailSide = { stops: [], networks: new Map(), railways: new Map() };
  const NETWORK = busNetworks([10, 20], street).networks;
  const empty = new Uint8Array(W * H);
  const riders = (flows: CommuteFlow[], congestion = empty, networks = NETWORK) => splitBus(networks, NO_RAIL, flows, W, congestion).riders;

  it.each([[6, 24, 20], [5, 24, 0], [6, 25, 0], [24, 6, 20]])('walks 4 tiles and no more: from %i to %i, %i ride', (from, to, count) => {
    expect(riders([flow(from, to)])).toBe(count);
  });

  it('rides 6 tiles or more', () => {
    expect(riders([flow(10, 16)], empty, busNetworks([10, 16], street).networks)).toBe(20);
    expect(riders([flow(10, 15)], empty, busNetworks([10, 15], street).networks)).toBe(0);
  });

  it('does not go from one network to another', () => {
    expect(riders([flow(10, 24)], empty, busNetworks([10, 24], street).networks)).toBe(0);
    expect(riders([flow(10, 24)], empty, busNetworks([10, 17, 24], street).networks)).toBe(20);
  });

  it('is half of them on an empty road and a quarter on a full one, by the fuller of the two stops', () => {
    const withTraffic = (first: number, second: number) => {
      const congestion = empty.slice();
      congestion[10] = first;
      congestion[15] = 255; // on the way, where no stop is
      congestion[20] = second;
      return riders([flow(10, 20)], congestion);
    };
    expect([withTraffic(0, 0), withTraffic(255, 0), withTraffic(0, 255), withTraffic(255, 255)]).toEqual([20, 10, 10, 10]);
    expect(withTraffic(51, 102)).toBe(16);
  });

  it('rounds the riders of each commute, and leaves the rest and everyone else on the road', () => {
    const counts = [1, 2, 3, 4, 5];
    expect(counts.map((count) => riders([flow(10, 20, count)]))).toEqual([1, 1, 2, 2, 3]);
    expect(counts.map((count) => riders([flow(10, 20, count)], empty.slice().fill(255)))).toEqual([0, 1, 1, 1, 1]);
    const { drivers, byStop } = splitBus(NETWORK, NO_RAIL, [flow(10, 20, 5), flow(0, 20, 7)], W, empty);
    expect(drivers).toEqual([flow(10, 20, 2), flow(0, 20, 7)]);
    expect([...byStop]).toEqual([[10, 3], [20, 3]]);
  });

  it('gives back the very flows when nobody rides', () => {
    const flows = [flow(0, 30)];
    expect(splitBus(NETWORK, NO_RAIL, flows, W, empty).drivers).toBe(flows);
  });
});
