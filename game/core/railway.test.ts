import { describe, expect, it } from 'vitest';
import type { CommuteFlow } from './laborMarket';
import { canCarryTrack, railLines, railNetworks, ridersIfJoined, splitRiders, tracksBeside, wouldBranch } from './railway';
import type { Structure } from './StructureMap';
import { TileType } from './Tile';
import { TileLayer } from './TileLayer';

const W = 60;
const H = 30;
type Cell = readonly [number, number];
const at = (x: number, y: number) => y * W + x;

/** A central station with its top left corner at x, y. */
const station = (id: number, x: number, y: number): Structure => ({
  id, type: 'central_station', anchor: { x, y },
  footprint: [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }],
});
function tracks(...cells: Cell[]): TileLayer {
  const rails = new TileLayer(W, H);
  for (const [x, y] of cells) rails.set(x, y, true);
  return rails;
}
/** The tiles of a row, both ends included. */
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);

const networks = (rails: TileLayer, stations: Structure[]) => railNetworks(railLines(rails, stations));
/** The ids of every network, each in order. */
function groups(rails: TileLayer, stations: Structure[]): number[][] {
  const byNetwork = new Map<number, number[]>();
  for (const [id, network] of networks(rails, stations)) byNetwork.set(network, [...(byNetwork.get(network) ?? []), id].sort((a, b) => a - b));
  return [...byNetwork.values()].sort((a, b) => a[0] - b[0]);
}

describe('TileLayer', () => {
  it('knows its tracks, their number and their cells in ascending order', () => {
    const rails = tracks([5, 2], [4, 1], [3, 2]);
    expect([rails.has(4, 1), rails.has(4, 2), rails.count(), rails.cells()]).toEqual([true, false, 3, [at(4, 1), at(3, 2), at(5, 2)]]);
    rails.set(4, 1, false);
    expect([rails.has(4, 1), rails.count()]).toEqual([false, 2]);
    rails.clear();
    expect([rails.count(), rails.cells()]).toEqual([0, []]);
  });

  it('has none outside the map, also where a row would run into the next one', () => {
    const rails = tracks([W - 1, 0], [0, 1]);
    for (const [x, y] of [[-1, 1], [W, 0], [0, -1], [0, H]]) expect(rails.has(x, y)).toBe(false);
    expect(tracksBeside(rails, 0, 1)).toEqual([]);
    expect(railLines(rails, []).map(({ tiles }) => tiles)).toEqual([[at(W - 1, 0)], [at(0, 1)]]);
  });

  it('raises its revision with every change, and only then', () => {
    const rails = tracks();
    const seen = [rails.revision];
    rails.set(1, 1, true);
    seen.push(rails.revision);
    rails.set(1, 1, true);
    seen.push(rails.revision);
    rails.set(1, 1, false);
    seen.push(rails.revision);
    rails.clear();
    seen.push(rails.revision);
    expect(seen[1]).toBeGreaterThan(seen[0]);
    expect(seen[2]).toBe(seen[1]);
    expect(seen[3]).toBeGreaterThan(seen[2]);
    expect(seen[4]).toBeGreaterThan(seen[3]);
  });
});

describe('where a track may be', () => {
  it('stands on roads and open ground only', () => {
    expect(Object.values(TileType).filter(canCarryTrack).sort()).toEqual([TileType.DIRT, TileType.GRASS, TileType.ROAD].sort());
  });

  it('branches with a third track beside the new one or beside a neighbour', () => {
    const rails = tracks(...row(5, 10, 14));
    expect(wouldBranch(rails, 15, 5)).toBe(false);
    expect(wouldBranch(rails, 10, 4)).toBe(false);
    expect(wouldBranch(rails, 12, 4)).toBe(true);
    expect(wouldBranch(tracks([9, 5], [11, 5], [10, 4]), 10, 5)).toBe(true);
    expect(wouldBranch(tracks([9, 5], [11, 5]), 10, 5)).toBe(false);
  });
});

describe('railLines', () => {
  it('follows a chain from end to end, round its bends', () => {
    const [line, ...rest] = railLines(tracks([7, 6], [5, 5], [6, 5], [7, 5], [7, 7]), []);
    expect(rest).toEqual([]);
    expect(line).toEqual({ tiles: [at(5, 5), at(6, 5), at(7, 5), at(7, 6), at(7, 7)], ring: false, stops: [] });
  });

  it('goes once round a ring', () => {
    const ring: Cell[] = [...row(5, 5, 7), [5, 6], [7, 6], ...row(7, 5, 7)];
    const [line, ...rest] = railLines(tracks(...ring), []);
    expect(rest).toEqual([]);
    expect(line.ring).toBe(true);
    expect([...line.tiles].sort((a, b) => a - b)).toEqual(ring.map(([x, y]) => at(x, y)).sort((a, b) => a - b));
    line.tiles.forEach((tile, i) => {
      const step = Math.abs(tile - line.tiles[(i + 1) % line.tiles.length]);
      expect([1, W]).toContain(step);
    });
  });

  it('stops once at every station beside it, at the first tile that touches it, passing or ending', () => {
    // The line passes along both tiles of 1 and ends at 2; 3 only touches a corner.
    const stations = [station(3, 13, 6), station(1, 5, 6), station(2, 13, 4)];
    const [{ tiles, stops }] = railLines(tracks(...row(5, 2, 12)), stations);
    expect(tiles[0]).toBe(at(2, 5));
    expect(stops.map(({ station: { id }, at: tile }) => [id, tile])).toEqual([[1, 3], [2, 10]]);
  });

  it('has two stops on one tile between two stations', () => {
    const [{ tiles, stops }] = railLines(tracks([7, 5]), [station(1, 5, 5), station(2, 8, 5)]);
    expect(tiles).toHaveLength(1);
    expect(stops.map(({ at: tile }) => tile)).toEqual([0, 0]);
  });
});

describe('railNetworks', () => {
  const [a, b, c, d] = [station(1, 5, 5), station(2, 15, 5), station(3, 25, 5), station(4, 35, 5)];

  it('joins the two ends of a line, and leaves out a station that no other one is joined to', () => {
    expect(groups(tracks(...row(5, 7, 14)), [a, b, c])).toEqual([[1, 2]]);
    expect(groups(tracks(...row(5, 7, 13)), [a, b, c])).toEqual([]);
    expect(groups(tracks(), [a, b, c])).toEqual([]);
  });

  it('joins every station that a line passes', () => {
    expect(groups(tracks(...row(4, 5, 26)), [a, b, c, d])).toEqual([[1, 2, 3]]);
  });

  it('joins the stations round a ring', () => {
    const ring = tracks(...row(7, 5, 16), ...row(10, 5, 16), [5, 8], [5, 9], [16, 8], [16, 9]);
    expect(groups(ring, [a, b, c])).toEqual([[1, 2]]);
  });

  it('joins two lines that share a station, in any order, and keeps others apart', () => {
    const [ab, bc, cd] = [row(5, 7, 14), row(5, 17, 24), row(5, 27, 34)];
    expect(groups(tracks(...ab, ...bc), [a, b, c, d])).toEqual([[1, 2, 3]]);
    expect(groups(tracks(...ab, ...cd), [a, b, c, d])).toEqual([[1, 2], [3, 4]]);
    // 1-2 and 3-4 stand before the line between them comes.
    const late = row(4, 16, 25).map(([x]) => [x, 4] as const);
    expect(groups(tracks(...ab, ...cd, ...late), [a, b, c, d])).toEqual([[1, 2, 3, 4]]);
    expect(groups(tracks(...ab, ...bc, ...cd), [d, c, b, a])).toEqual([[1, 2, 3, 4]]);
  });

  it('joins two stations by one tile, and not by standing side by side', () => {
    expect(groups(tracks([7, 5]), [a, station(9, 8, 5)])).toEqual([[1, 9]]);
    expect(groups(tracks(), [a, station(9, 7, 5)])).toEqual([]);
    // A track beside one of them does not reach the other.
    expect(groups(tracks([4, 5]), [a, station(9, 7, 5)])).toEqual([]);
  });

  it('counts a station placed beside a standing track', () => {
    const rails = tracks(...row(5, 7, 14));
    expect(groups(rails, [a])).toEqual([]);
    expect(groups(rails, [a, b])).toEqual([[1, 2]]);
    expect(groups(rails, [a, b, station(9, 10, 6)])).toEqual([[1, 2, 9]]);
  });
});

describe('who takes the train', () => {
  // The stations lie 20 apart, far enough that nobody is in reach of both.
  const [a, b] = [station(1, 10, 10), station(2, 30, 10)];
  const line = tracks(...row(10, 12, 29));
  const flow = (from: Cell, to: Cell, count = 5): CommuteFlow => ({ originNode: at(...from), destNode: at(...to), count });
  const riders = (rails: TileLayer, stations: Structure[], ...flows: CommuteFlow[]) => splitRiders(rails, stations, flows).riders;

  it.each<[string, Cell, Cell, boolean]>([
    ['8 left of the first', [2, 10], [30, 9], true],
    ['9 left of the first', [1, 10], [30, 9], false],
    ['8 below the first, from its lower edge', [10, 19], [30, 9], true],
    ['9 below the first', [10, 20], [30, 9], false],
    ['8 off on both axes', [2, 2], [30, 9], true],
    ['job 8 right of the second', [10, 9], [39, 10], true],
    ['job 9 right of the second', [10, 9], [40, 10], false],
    ['the other way round', [39, 10], [2, 10], true],
  ])('%s: home %j, job %j rides: %s', (_, home, job, rides) => {
    const all = [flow(home, job)];
    const { drivers, riders: count } = splitRiders(line, [a, b], all);
    expect([drivers.length, count]).toEqual(rides ? [0, 5] : [1, 0]);
  });

  it('is nobody without a track, and the flows stay the same array', () => {
    const all = [flow([10, 9], [30, 9])];
    const { drivers, riders: count, byStop } = splitRiders(tracks(), [a, b], all);
    expect(drivers).toBe(all);
    expect([count, byStop.size]).toEqual([0, 0]);
  });

  it('is nobody whose home and job are nearer to the same one of the two', () => {
    const near = [station(1, 10, 10), station(2, 14, 10)];
    const rails = tracks([12, 10], [13, 10]);
    expect(riders(rails, near, flow([9, 10], [11, 9]))).toBe(0);
    expect(riders(rails, near, flow([9, 10], [15, 9]))).toBe(5);
  });

  it('takes the lower id for the nearer one at equal distance', () => {
    // Column 13 is 2 from both stations.
    const near = [station(1, 10, 10), station(2, 15, 10)];
    const rails = tracks(...row(10, 12, 14));
    // Home in the middle counts for 1, so a job at 2 rides and a job at 1 does not; and the same for the job.
    expect(riders(rails, near, flow([13, 5], [17, 10]))).toBe(5);
    expect(riders(rails, near, flow([13, 5], [9, 10]))).toBe(0);
    expect(riders(rails, near, flow([17, 10], [13, 5]))).toBe(5);
    expect(riders(rails, near, flow([9, 10], [13, 5]))).toBe(0);
    // With the ids the other way round, so are the answers.
    const swapped = [station(2, 10, 10), station(1, 15, 10)];
    expect(riders(rails, swapped, flow([13, 5], [17, 10]))).toBe(0);
    expect(riders(rails, swapped, flow([13, 5], [9, 10]))).toBe(5);
  });

  it('loses nobody to a third joined station nearest to both home and job', () => {
    const near = [station(1, 10, 10), station(2, 20, 10)];
    const commute = flow([14, 9], [17, 9]);
    const rails = tracks(...row(10, 12, 19));
    expect(riders(rails, near, commute)).toBe(5);
    const three = [...near, station(3, 15, 11)];
    expect(networks(rails, three).size).toBe(3);
    expect(riders(rails, three, commute)).toBe(5);
  });

  it('ignores an unjoined station, however near', () => {
    expect(riders(line, [a, b, station(0, 10, 7)], flow([10, 9], [30, 9]))).toBe(5);
  });

  it('does not ride from one network to another', () => {
    const [c, d] = [station(3, 10, 20), station(4, 30, 20)];
    const both = tracks(...row(10, 12, 29), ...row(21, 12, 29));
    const down = flow([10, 5], [10, 26]);
    expect(groups(both, [a, b, c, d])).toEqual([[1, 2], [3, 4]]);
    expect(riders(both, [a, b, c, d], down)).toBe(0);
    expect(riders(both, [a, b, c, d], flow([10, 5], [30, 5]), flow([10, 26], [30, 26]))).toBe(10);
    for (const y of row(0, 12, 19).map(([x]) => x)) both.set(9, y, true);
    both.set(9, 11, true);
    both.set(9, 20, true);
    expect(riders(both, [a, b, c, d], down)).toBe(5);
  });

  it('splits the flows whole: drivers and riders are all of them', () => {
    const all = Array.from({ length: 200 }, (_, i) => flow([(i * 7) % W, (i * 5) % H], [(i * 13 + 3) % W, (i * 11 + 2) % H], 1 + (i % 9)));
    const { drivers, riders: count, byStop } = splitRiders(line, [a, b], all);
    const sum = (flows: readonly CommuteFlow[]) => flows.reduce((n, f) => n + f.count, 0);
    expect(count).toBeGreaterThan(0);
    expect(drivers.length).toBeGreaterThan(0);
    expect(drivers.every((f) => all.includes(f))).toBe(true);
    expect(sum(drivers) + count).toBe(sum(all));
    expect([byStop.get(1), byStop.get(2)]).toEqual([count, count]);
  });

  it('counts a rider at the serving pair with the shortest ways, on a tie at the lowest ids', () => {
    const at4 = (...stations: Structure[]) => [...splitRiders(tracks(...row(12, 5, 40)), stations, [flow([10, 13], [32, 13])]).byStop].sort((x, y) => x[0] - y[0]);
    // Home 1 from station 1 and 3 from station 5, job 1 from station 2.
    expect(at4(station(1, 11, 13), station(5, 13, 13), station(2, 30, 13))).toEqual([[1, 5], [2, 5]]);
    // Stations 3 and 4 both 2 from the home, 6 and 7 both 1 from the job.
    expect(at4(station(4, 12, 13), station(3, 7, 13), station(7, 33, 13), station(6, 30, 13))).toEqual([[3, 5], [6, 5]]);
  });

  it('forecasts the riders if every station were joined', () => {
    const commute = flow([10, 9], [30, 9]);
    expect(ridersIfJoined([a], [commute], W)).toBe(0);
    expect(ridersIfJoined([a, b], [commute], W)).toBe(5);
    expect(ridersIfJoined([a, b], [commute], W)).toBe(riders(line, [a, b], commute));
  });
});
