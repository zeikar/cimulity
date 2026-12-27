import { describe, expect, it } from 'vitest';
import { TileType, createTile } from '../../core/Tile';
import { World } from '../../core/World';
import { footprintCells } from '../../core/zoneGrowth';
import { Flights, flightRoutes, planePlace, secondsOf } from './flights';

const AT = { x: 18, y: 18 };
/** A tile beside each side of the airport on 18..22. */
const ROADS = [[20, 17], [23, 20], [20, 23], [17, 20]] as const;

function field(road: readonly [number, number] | null = ROADS[2]): World {
  const world = new World(40, 40, { regenerate: false });
  world.getStructureMap().addStructure({ type: 'airport', anchor: AT, footprint: footprintCells({ ...AT, w: 5, h: 5 }) });
  if (road) world.getMap().setTile(...road, createTile(...road, TileType.ROAD));
  return world;
}

describe('flightRoutes', () => {
  it('has two stands for an airport that works, and none for one without a road', () => {
    expect(flightRoutes(field())).toHaveLength(2);
    expect(flightRoutes(field(null))).toEqual([]);
  });

  it.each(ROADS.map((road) => [road]))('with the road at %j: one smooth way in and out that stays on the ground of the airport while it is low', (road) => {
    for (const route of flightRoutes(field(road))) {
      for (const state of ['in', 'out'] as const) {
        const total = secondsOf(route[state]), dt = 0.02;
        const places = Array.from({ length: Math.floor(total / dt) + 1 }, (_, i) => planePlace({ route, state, since: i * dt })!);
        for (let i = 1; i < places.length; i++) {
          const [a, b] = [places[i - 1], places[i]];
          expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(0.1);
          expect(Math.abs(b.z - a.z)).toBeLessThan(3);
          expect(a.dir.x * b.dir.x + a.dir.y * b.dir.y, 'turns without a jerk').toBeGreaterThan(0.95);
        }
        for (const { x, y, z, dir } of places) {
          expect(z).toBeGreaterThanOrEqual(0);
          expect(Math.hypot(dir.x, dir.y)).toBeCloseTo(1, 5);
          if (z > 0) continue;
          for (const v of [x - AT.x, y - AT.y]) {
            expect(v).toBeGreaterThan(0.45);
            expect(v).toBeLessThan(4.55);
          }
        }
        // It comes out of nothing and goes there.
        expect(places[state === 'in' ? 0 : places.length - 1].opacity).toBeLessThan(0.05);
      }
      const stand = planePlace({ route, state: 'parked', since: 0 })!;
      const [arrived, leaves] = [planePlace({ route, state: 'in', since: 1e6 })!, planePlace({ route, state: 'out', since: 0 })!];
      for (const place of [arrived, leaves]) {
        expect(Math.hypot(place.x - stand.x, place.y - stand.y)).toBeLessThan(0.02);
        expect(place.dir.x * stand.dir.x + place.dir.y * stand.dir.y).toBeCloseTo(1, 3);
      }
      // Its nose points at the terminal, which looks at the road.
      expect(stand.dir.x * (road[0] - 20) + stand.dir.y * (road[1] - 20)).toBeGreaterThan(2);
    }
  });
});

describe('Flights', () => {
  it('shows a plane at a stand from the start, and never two under way at one airport', () => {
    const flights = new Flights();
    flights.plan(flightRoutes(field()));
    expect(flights.planes.filter((plane) => planePlace(plane) !== null)).toHaveLength(1);
    const seen = new Set<string>(), numbers = new Set<number>();
    for (let i = 0; i < 6000; i++) {
      flights.step(0.1);
      const moving = flights.planes.filter(({ state }) => state === 'in' || state === 'out');
      expect(moving.length).toBeLessThanOrEqual(1);
      for (const { route, state, number } of flights.planes) {
        seen.add(`${route.stand} ${state}`);
        numbers.add(number);
      }
    }
    expect(seen.size).toBe(8);
    expect(numbers.size).toBeGreaterThan(6);
  });

  it('go on when the city changes elsewhere, and start anew where the airport has turned to another road', () => {
    const world = field(), flights = new Flights();
    flights.plan(flightRoutes(world));
    flights.step(5);
    const before = [...flights.planes];
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD));
    flights.plan(flightRoutes(world));
    expect(flights.planes).toEqual(before);
    flights.plan(flightRoutes(field(ROADS[1])));
    expect(flights.planes.map(({ since }) => since)).toEqual([0, 0]);
    flights.plan([]);
    expect(flights.planes).toEqual([]);
  });
});
