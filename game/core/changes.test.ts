import { describe, expect, it } from 'vitest';
import { busNetworks, splitBus } from './buses';
import { changePlaces, placeBeside, railSide } from './changes';
import type { CommuteFlow } from './laborMarket';
import { GameMap } from './Map';
import { createRng } from './prng';
import { splitRiders } from './railway';
import { roadNeighbours } from './roadGraph';
import { StructureMap } from './StructureMap';
import type { Structure } from './StructureMap';
import { entranceId, splitSubway } from './subway';
import { TileType, createTile } from './Tile';
import { TileLayer } from './TileLayer';

const W = 60;
const H = 30;
type Cell = readonly [number, number];
const at = (x: number, y = 0) => y * W + x;
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);

const neighbours = (() => {
  const map = new GameMap(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x % 6 === 0 || y % 6 === 0) map.setTile(x, y, createTile(x, y, TileType.ROAD));
  return roadNeighbours(map, new StructureMap(W, H));
})();

const flow = (from: number, to: number, count = 40): CommuteFlow => ({ originNode: from, destNode: to, count });
const station = (id: number, x: number, y: number): Structure => ({
  id, type: 'central_station', anchor: { x, y },
  footprint: [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }],
});
const tracks = (...cells: Cell[]): TileLayer => {
  const rails = new TileLayer(W, H);
  for (const [x, y] of cells) rails.set(x, y, true);
  return rails;
};

interface City { stops: number[]; entrances?: number[]; stations?: Structure[]; rails?: TileLayer }
const clear: Uint8Array = new Uint8Array(W * H);
const full: Uint8Array = new Uint8Array(W * H).fill(255);
/** Who takes the bus of those who come along: the split of the buses alone. */
const buses = ({ stops, entrances = [], stations = [], rails = tracks() }: City, flows: CommuteFlow[], congestion = clear) =>
  splitBus(busNetworks(stops, neighbours).networks, railSide(entrances, stations, rails), flows, W, congestion);
const count = (flows: readonly CommuteFlow[]) => flows.reduce((sum, flow) => sum + flow.count, 0);

describe('a bus stop beside an entrance', () => {
  // Homes at 0, whose bus goes to 12, and an entrance at 40 near the jobs.
  const city = (beside: number): City => ({ stops: [0, 12], entrances: [beside, 40] });

  it.each([[15, 30], [16, 0], [9, 30], [8, 0]])('joins it over 3 tiles and no more: with the entrance at %i, %i of 40 ride', (beside, count) => {
    expect(buses(city(beside), [flow(0, 40)]).riders).toBe(count);
  });

  it('takes people from the bus to the subway and from the subway to the bus, for one ride each', () => {
    for (const commute of [flow(1, 42), flow(42, 1)]) {
      const { riders, drivers, byStop, changers } = buses(city(12), [commute]);
      expect([riders, drivers]).toEqual([30, [{ ...commute, count: 10 }]]);
      // The bus calls at both stops, and none at an entrance.
      expect([...byStop].sort(([a], [b]) => a - b)).toEqual([[0, 30], [12, 30]]);
      expect(changers).toEqual({
        train: 0, subway: 30, atStop: new Map([[12, 30]]),
        atRail: new Map([[entranceId(12), { train: 0, subway: 30, change: 30 }], [entranceId(40), { train: 0, subway: 30, change: 0 }]]),
      });
    }
  });

  it('is three quarters of them on empty roads and half on full ones, a quarter more than ride a bus all the way', () => {
    expect([clear, full].map((congestion) => buses(city(12), [flow(0, 40)], congestion).riders)).toEqual([30, 20]);
    expect([clear, full].map((congestion) => buses(city(12), [flow(0, 12)], congestion).riders)).toEqual([20, 10]);
    // By the bus stops alone: where they get out of the ground nothing holds them up.
    const jam = clear.slice();
    jam[40] = 255;
    expect(buses(city(12), [flow(0, 40)], jam).riders).toBe(30);
  });

  it('lets nobody change twice', () => {
    const twice: City = { stops: [0, 12, 40, 52], entrances: [12, 40] };
    expect(buses(twice, [flow(0, 52)]).riders).toBe(0);
    expect(buses(twice, [flow(0, 40)]).riders).toBe(30);
    // Two railways with a bus between them.
    const between: City = { stops: [12, 24], stations: [station(1, 0, 1), station(2, 13, 1), station(3, 25, 1), station(4, 44, 1)], rails: tracks(...row(1, 2, 12), ...row(1, 27, 43)) };
    expect(buses(between, [flow(0, 45)]).riders).toBe(0);
  });

  it('asks for 6 tiles on the bus and 6 on rails, like every ride', () => {
    const ride = (stop: number, entrance: number) => buses({ stops: [0, stop], entrances: [stop, entrance] }, [flow(0, entrance)]).riders;
    expect([ride(6, 40), ride(5, 40)]).toEqual([30, 0]);
    expect([ride(12, 18), ride(12, 17)]).toEqual([30, 0]);
  });

  it('takes nobody on a way more than twice as long as the straight one', () => {
    // Out along the street and back below the ground.
    const back = (job: number) => buses({ stops: [0, 12, 24], entrances: [24, job] }, [flow(0, job)]).changers.subway;
    expect([back(16), back(15)]).toEqual([30, 0]);
  });

  it('does nothing beside a lone entrance or a lone station', () => {
    expect(buses({ stops: [0, 12], entrances: [12] }, [flow(0, 12), flow(0, 17)]).riders).toBe(20);
    expect(buses({ stops: [0, 12], stations: [station(1, 12, 1)] }, [flow(0, 20)]).riders).toBe(0);
  });

  it('needs a bus that gets there', () => {
    expect(buses({ stops: [0, 13], entrances: [13, 40] }, [flow(0, 40)]).riders).toBe(0);
    expect(buses({ stops: [0, 6, 13], entrances: [13, 40] }, [flow(0, 40)]).riders).toBe(30);
  });
});

describe('a bus stop beside a station', () => {
  const [west, east] = [station(0, 13, 1), station(12, 40, 1)];
  const joined = tracks(...row(1, 15, 39));

  it('changes to the train once tracks join that one, both ways, and shows it at the two stations', () => {
    // The ids of the stations are those of the cells of two stops, and the railway has the id 0.
    const city: City = { stops: [0, 12], stations: [west, east] };
    for (const commute of [flow(0, 45), flow(45, 0)]) {
      expect(buses(city, [commute]).riders).toBe(0);
      const { riders, byStop, changers } = buses({ ...city, rails: joined }, [commute]);
      expect(riders).toBe(30);
      expect([...byStop].sort(([a], [b]) => a - b)).toEqual([[0, 30], [12, 30]]);
      expect(changers).toEqual({
        train: 30, subway: 0, atStop: new Map([[12, 30]]),
        atRail: new Map([[0, { train: 30, subway: 0, change: 30 }], [12, { train: 30, subway: 0, change: 0 }]]),
      });
    }
  });

  it('changes to the subway where only an entrance makes the station part of it, and counts a ride between two joined stations as one by train', () => {
    // The western station belongs to the subway through the eastern one.
    const city: City = { stops: [0, 12], entrances: [44, 56], stations: [west, east], rails: joined };
    expect(buses(city, [flow(0, 57)]).changers).toMatchObject({ train: 0, subway: 30 });
    expect(buses(city, [flow(0, 36)]).changers).toMatchObject({ train: 30, subway: 0 });
  });

  it('keeps a railway and the subway apart until one joins the other', () => {
    const city: City = { stops: [0, 12], entrances: [30, 56], stations: [west, station(12, 20, 1)], rails: tracks(...row(1, 15, 19)) };
    expect(buses(city, [flow(0, 56)]).riders).toBe(0);
    expect(buses({ ...city, entrances: [24, 56] }, [flow(0, 56)]).riders).toBe(30);
  });
});

describe('where one can change', () => {
  it('is any stop on rails from which another one is 6 or more tiles away, and a bus stop joins the nearest of them', () => {
    const none = tracks();
    expect(changePlaces(railSide([10], [], none))).toEqual([]);
    expect(changePlaces(railSide([10, 15], [], none))).toEqual([]);
    const places = changePlaces(railSide([10, 13, 16], [], none));
    expect(places.map(({ x }) => x)).toEqual([10, 16]);
    expect(placeBeside(places, 12, 0)).toMatchObject({ x: 10 });
    expect(placeBeside(places, 14, 3)).toMatchObject({ x: 16 });
    expect(placeBeside(places, 14, 4)).toBeNull();
  });
});

describe('the whole of it', () => {
  /** What World.recomputeTraffic does with the flows. */
  const split = ({ stops, entrances = [], stations = [], rails = tracks() }: City, flows: CommuteFlow[], congestion: Uint8Array) => {
    const trains = splitRiders(rails, stations, flows);
    const subway = splitSubway(entrances, stations, rails, trains.drivers);
    const bus = buses({ stops, entrances, stations, rails }, [...subway.drivers], congestion);
    return { trains, subway, bus, all: trains.riders + subway.riders + bus.riders };
  };

  it('never loses a rider to one more stop, entrance or track, nor counts one twice', () => {
    let gained = 0, changed = 0;
    for (const seed of [1, 2, 3, 4]) {
      const rand = createRng(seed);
      const pick = (n: number) => Math.floor(rand() * n);
      const street = () => (pick(2) === 0 ? at(pick(W), 6 * pick(5)) : at(6 * pick(10), pick(H)));
      const congestion = Uint8Array.from({ length: W * H }, () => pick(256));
      const flows = Array.from({ length: 250 }, () => flow(street(), street(), 1 + pick(30)));
      const city = { stops: [] as number[], entrances: [] as number[], stations: [station(2, 7, 7), station(5, 31, 7), station(9, 50, 19)], rails: tracks() };
      let before = split(city, flows, congestion);
      for (let i = 0; i < 60; i++) {
        // The first track joins two stations, the second one the third.
        if (i === 25) for (const [x, y] of row(8, 9, 30)) city.rails.set(x, y, true);
        else if (i === 45) for (const [x, y] of [...row(8, 33, 50), ...Array.from({ length: 10 }, (_, j) => [50, 9 + j] as const)]) city.rails.set(x, y, true);
        else {
          const layer = i % 3 === 0 ? city.entrances : city.stops, cell = street();
          if (city.stops.includes(cell) || city.entrances.includes(cell)) continue;
          layer.push(cell);
          layer.sort((a, b) => a - b);
        }
        const now = split(city, flows, congestion);
        const { bus: { changers, riders, drivers, byStop } } = now;
        expect(now.all).toBeGreaterThanOrEqual(before.all);
        expect(now.all + count(drivers)).toBe(count(flows));
        // Never fewer than without a change.
        expect(riders).toBeGreaterThanOrEqual(splitBus(busNetworks(city.stops, neighbours).networks, railSide([], [], tracks()), now.subway.drivers, W, congestion).riders);
        const sum = (of: Iterable<number>) => [...of].reduce((total, n) => total + n, 0);
        expect(sum(changers.atStop.values())).toBe(changers.train + changers.subway);
        expect(sum([...changers.atRail.values()].map(({ change }) => change))).toBe(changers.train + changers.subway);
        expect(sum([...changers.atRail.values()].map(({ train }) => train))).toBe(2 * changers.train);
        // Each rides between two stops.
        expect(sum(byStop.values())).toBe(2 * riders);
        for (const id of byStop.keys()) expect(city.stops).toContain(id);
        if (now.all > before.all) gained++;
        changed += changers.train + changers.subway;
        before = now;
      }
      expect(before.bus.changers.train).toBeGreaterThan(0);
      expect(before.bus.changers.subway).toBeGreaterThan(0);
    }
    expect(gained).toBeGreaterThan(50);
    expect(changed).toBeGreaterThan(0);
  });

  it('is the city of today where no stop stands beside anything on rails', () => {
    const flows = [flow(0, 12), flow(1, 13, 7), flow(0, 40)];
    const beside = buses({ stops: [0, 12], entrances: [16, 40], stations: [station(12, 13, 4)] }, flows);
    expect(beside).toEqual(buses({ stops: [0, 12] }, flows));
    expect(beside.changers.atStop.size).toBe(0);
  });
});
