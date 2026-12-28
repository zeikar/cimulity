import { describe, expect, it } from 'vitest';
import type { CommuteFlow } from './laborMarket';
import { createRng } from './prng';
import type { Structure } from './StructureMap';
import { TileLayer } from './TileLayer';
import { entranceId, nearestEntrance, splitSubway, subwayStations, tunnelCells, tunnels } from './subway';

const W = 60;
const H = 30;
type Cell = readonly [number, number];
const at = (x: number, y = 0) => y * W + x;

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
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);
const flow = (from: number, to: number, count = 40): CommuteFlow => ({ originNode: from, destNode: to, count });
const none = tracks();
const riders = (entrances: number[], stations: Structure[], ...flows: CommuteFlow[]) => splitSubway(entrances, stations, none, flows).riders;

describe('nearestEntrance', () => {
  it('measures as the game does, leaves the own tile out and takes the lower cell at equal distance', () => {
    expect(nearestEntrance([], at(10, 10), W)).toBeNull();
    expect(nearestEntrance([at(10, 10)], at(10, 10), W)).toBeNull();
    expect(nearestEntrance([at(3, 5), at(10, 10), at(18, 9)], at(10, 10), W)).toEqual({ entrance: at(3, 5), tiles: 7 });
    expect(nearestEntrance([at(10, 6), at(14, 14)], at(10, 10), W)).toEqual({ entrance: at(10, 6), tiles: 4 });
  });
});

describe('tunnels', () => {
  const length = (entrances: number[]) => tunnels(entrances, W).reduce((sum, { from, to }) => sum + tunnelCells(from, to, W).length - 1, 0);

  it('are none below two entrances, and else the shortest tree', () => {
    expect([tunnels([], W), tunnels([at(4)], W)]).toEqual([[], []]);
    expect(tunnels([at(0), at(10), at(20), at(12, 5)], W)).toEqual([{ from: at(10), to: at(0) }, { from: at(12, 5), to: at(10) }, { from: at(20), to: at(12, 5) }]);
  });

  it('join all entrances, also after any of them goes, and are never longer than what was dug', () => {
    for (const seed of [1, 2, 3]) {
      const rand = createRng(seed);
      const standing: number[] = [];
      let paid = 0;
      for (let i = 0; i < 25; i++) {
        const cell = Math.floor(rand() * W * H);
        if (standing.includes(cell)) continue;
        paid += nearestEntrance(standing, cell, W)?.tiles ?? 0;
        standing.push(cell);
        standing.sort((a, b) => a - b);
        expect(length(standing)).toBeLessThanOrEqual(paid);
      }
      for (const gone of standing) {
        const left = standing.filter((cell) => cell !== gone);
        const met = new Set([left[0]]);
        // Each one begins at an entrance that is new to the tree and ends in it.
        for (const { from, to } of tunnels(left, W)) {
          expect([met.has(from), met.has(to)]).toEqual([false, true]);
          met.add(from);
        }
        expect(met.size).toBe(left.length);
      }
    }
  });

  it.each<[string, Cell]>([
    ['east', [7, 0]], ['west', [-7, 0]], ['south', [0, 7]], ['north', [0, -7]],
    ['south east', [7, 3]], ['south west', [-7, 3]], ['north east', [3, -7]], ['north west', [-3, -7]],
  ])('go %s from end to end, a step at a time and as long as the price says', (_, [dx, dy]) => {
    const [from, to] = [at(20, 15), at(20 + dx, 15 + dy)];
    const cells = tunnelCells(from, to, W);
    expect([cells[0], cells[cells.length - 1]]).toEqual([from, to]);
    expect(cells.length - 1).toBe(nearestEntrance([to], from, W)!.tiles);
    cells.slice(1).forEach((cell, i) => expect(nearestEntrance([cells[i]], cell, W)!.tiles).toBe(1));
  });

  it('go diagonal first and then straight', () => {
    expect(tunnelCells(at(2, 2), at(6, 4), W)).toEqual([at(2, 2), at(3, 3), at(4, 4), at(5, 4), at(6, 4)]);
  });
});

describe('the stations of the subway', () => {
  const ids = (entrances: number[], stations: Structure[], rails = none) => subwayStations(entrances, stations, rails).map(({ id }) => id);

  it('are those within 5 tiles of an entrance', () => {
    const one = [station(1, 10, 10)];
    expect([ids([at(5, 10)], one), ids([at(4, 10)], one), ids([at(16, 16)], one), ids([at(17, 10)], one)]).toEqual([[1], [], [1], []]);
  });

  it('and all that tracks join to one of these', () => {
    const three = [station(1, 10, 10), station(2, 30, 10), station(3, 50, 10)];
    expect(ids([at(8, 10)], three, tracks(...row(10, 12, 29)))).toEqual([1, 2]);
    expect(ids([at(8, 10)], three, tracks(...row(10, 32, 49)))).toEqual([1]);
  });
});

describe('who takes the subway', () => {
  const pair = [at(10), at(30)];

  it('walks 5 tiles to an entrance and no more', () => {
    expect([[5, 35], [4, 35], [5, 36], [35, 5]].map(([from, to]) => riders(pair, [], flow(from, to)))).toEqual([40, 0, 0, 40]);
  });

  it('rides 6 tiles or more, however far apart the entrances are', () => {
    expect(riders([at(10), at(16)], [], flow(10, 16))).toBe(40);
    expect(riders([at(10), at(15)], [], flow(10, 15))).toBe(0);
    expect(riders([at(0), at(59, 29)], [], flow(at(0), at(59, 29)))).toBe(40);
  });

  it('walks 8 tiles to a station', () => {
    const [entrances, stations] = [[at(8, 10)], [station(1, 12, 10)]];
    // The station is no ride away from the entrance: 4 tiles.
    expect(riders(entrances, stations, flow(at(3, 10), at(21, 10)))).toBe(0);
    const two = [at(8, 10), at(30, 10)];
    expect([21, 22].map((x) => riders(two, stations, flow(at(x, 10), at(30, 10))))).toEqual([40, 0]);
  });

  it('is nobody with one entrance beside a lone station', () => {
    const everywhere = Array.from({ length: 30 }, (_, x) => Array.from({ length: 30 }, (_, to) => flow(at(x, 10), at(to, 10), 1))).flat();
    expect(riders([at(8, 10)], [station(1, 12, 10)], ...everywhere)).toBe(0);
    expect(riders([at(6, 10)], [station(1, 12, 10)], ...everywhere)).toBe(0);
  });

  it('rides from an entrance to a station that only a track joins', () => {
    const stations = [station(1, 10, 10), station(2, 30, 10)];
    const commute = flow(at(8, 12), at(36, 10));
    expect(splitSubway([at(8, 10)], stations, tracks(...row(10, 12, 29)), [commute])).toEqual({ drivers: [], riders: 40, byStop: new Map([[entranceId(at(8, 10)), 40], [2, 40]]) });
    expect(splitSubway([at(8, 10)], stations, none, [commute]).riders).toBe(0);
  });

  it('knows an entrance on the first tile from a structure with the id 0', () => {
    const { byStop } = splitSubway([at(0), at(20, 10)], [station(0, 22, 10)], none, [flow(at(0), at(30, 10))]);
    expect([...byStop]).toEqual([[entranceId(0), 40], [0, 40]]);
  });

  it('gives back the very flows when nobody rides', () => {
    const flows = [flow(0, 50)];
    expect(splitSubway(pair, [], none, flows).drivers).toBe(flows);
  });
});
