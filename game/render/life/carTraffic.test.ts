import { describe, expect, it } from 'vitest';
import { World } from '../../core/World';
import { ELEVATION_HEIGHT, type Terrain } from '../../core/Terrain';
import { TileType, createTile } from '../../core/Tile';
import { NOT_TURNED } from '../turn';
import { AXLE_DISTANCE, CarTraffic, LANE, MAX_CARS, carOpacity, carPose, carsPerTile, isInFarLane, roadSpeed, streetsOf, type Car, type Streets, type View } from './carTraffic';

const FRAME = 1 / 60;
const EVERYWHERE: View = { left: -10_000, top: -10_000, right: 10_000, bottom: 10_000, zoom: 1 };

/** `#` busy road, `+` quiet road, `=` road without traffic, `B` building, `.` open land. */
function city(rows: string[]): Streets {
  const at = (x: number, y: number) => rows[y]?.[x] ?? '.';
  return {
    width: rows[0].length,
    height: rows.length,
    isRoad: (x, y) => '#+='.includes(at(x, y)),
    traffic: (x, y) => ({ '#': 200, '+': 20 })[at(x, y)] ?? 0,
    isAddress: (x, y) => at(x, y) === 'B',
  };
}

const plan = (size: number, cell: (x: number, y: number) => string) =>
  Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => cell(x, y)).join(''));
/** Blocks of buildings with a road round each, every second one busy. */
const GRID = plan(25, (x, y) => (x % 4 === 0 || y % 4 === 0 ? (y % 8 === 0 ? '#' : '+') : 'B'));

function drive(streets: Streets, seconds: number, each: (cars: readonly Car[]) => void, seed = 1): CarTraffic {
  const traffic = new CarTraffic(seed);
  for (let t = 0; t < seconds; t += FRAME) {
    traffic.step(FRAME, streets, EVERYWHERE, NOT_TURNED);
    each(traffic.cars);
  }
  return traffic;
}

describe('carsPerTile and roadSpeed', () => {
  it('put more and slower cars on busier roads, and none where nobody drives', () => {
    expect(carsPerTile(0)).toBe(0);
    for (const c of [1, 20, 100, 200]) {
      expect(carsPerTile(c + 50)).toBeGreaterThan(carsPerTile(c));
      expect(roadSpeed(c + 50)).toBeLessThan(roadSpeed(c));
    }
    expect(roadSpeed(255)).toBeGreaterThan(0);
  });
});

describe('CarTraffic', () => {
  it('keeps every car on the road, in the right-hand lane', () => {
    const streets = city(GRID);
    let [offRoad, straight, wrongLane] = [0, 0, 0];
    drive(streets, 60, (cars) => {
      for (const { x, y, from, to, front, rear, departing, arriving } of cars) {
        const axles = [front, rear].every((axle) => streets.isRoad(Math.floor(axle.x), Math.floor(axle.y)));
        if (!streets.isRoad(x, y) || (!axles && !departing && !arriving)) offRoad++;
        const [dx, dy] = [front.x - rear.x, front.y - rear.y].map((d) => d / AXLE_DISTANCE);
        if (Math.abs(to - from) !== 2 || Math.max(Math.abs(dx), Math.abs(dy)) < 0.999) continue;
        straight++;
        // To the right of the direction of travel, seen from above with y down.
        const right = (front.x - x - 0.5) * -dy + (front.y - y - 0.5) * dx;
        if (Math.abs(right - LANE) > 0.02) wrongLane++;
        // The far lane has the smaller coordinate across the road.
        if (isInFarLane({ to }) !== ((to % 2 === 0 ? front.x - x : front.y - y) < 0.5)) wrongLane++;
      }
    });
    expect(straight).toBeGreaterThan(10_000);
    expect([offRoad, wrongLane]).toEqual([0, 0]);
  });

  it('moves without jumps and turns without snapping', () => {
    const before = new Map<Car, { x: number; y: number; angle: number }>();
    let [farthest, sharpest] = [0, 0];
    drive(city(GRID), 60, (cars) => {
      for (const car of cars) {
        const { front, rear } = car;
        const angle = Math.atan2(front.y - rear.y, front.x - rear.x);
        const last = before.get(car);
        before.set(car, { ...front, angle });
        if (last === undefined) continue;
        farthest = Math.max(farthest, Math.hypot(front.x - last.x, front.y - last.y));
        sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(angle - last.angle), Math.cos(angle - last.angle))));
      }
    });
    expect(farthest).toBeLessThan(FRAME * 1.05);
    expect(sharpest).toBeLessThan(0.15);
  });

  it('appears and vanishes only at buildings, faded out there', () => {
    let known = new Set<Car>();
    const [born, gone]: [Car[], Car[]] = [[], []];
    const opacity: number[] = [];
    drive(city(GRID), 90, (cars) => {
      const now = new Set(cars);
      const changed = known.size === 0 ? [] : [...now].filter((car) => !known.has(car));
      born.push(...changed);
      const left = [...known].filter((car) => !now.has(car));
      gone.push(...left);
      opacity.push(...[...changed, ...left].map(carOpacity));
      known = now;
    });
    expect(born.length).toBeGreaterThan(20);
    expect(gone.length).toBeGreaterThan(20);
    expect(gone.every((car) => car.arriving)).toBe(true);
    expect(Math.max(...opacity)).toBeLessThan(0.1);
  });

  it('has more cars where the traffic is heavier, and none on roads without any', () => {
    const streets = city(['B', '#', 'B', '+', 'B', '='].map((cell) => cell.repeat(32)));
    const seen = [0, 0, 0, 0, 0, 0];
    drive(streets, 120, (cars) => cars.forEach((car) => seen[car.y]++));
    expect(seen[1]).toBeGreaterThan(seen[3] * 1.5);
    expect(seen[3]).toBeGreaterThan(0);
    expect(seen[5]).toBe(0);
  });

  it('keeps its number near what the traffic asks for, and under the cap', () => {
    const streets = city(GRID);
    let wanted = 0;
    for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) wanted += carsPerTile(streets.traffic(x, y));
    const after = drive(streets, 180, () => {}).cars.length;
    expect(after).toBeGreaterThan(wanted * 0.7);
    expect(after).toBeLessThan(wanted * 1.3);

    const full = city(plan(64, (_, y) => (y % 2 ? 'B' : '#')));
    let most = 0;
    drive(full, 5, (cars) => (most = Math.max(most, cars.length)));
    expect(most).toBeGreaterThan(MAX_CARS * 0.7);
    expect(most).toBeLessThanOrEqual(MAX_CARS);
  });

  // The second city is all junctions, where cars could wait for each other in a ring.
  it.each([['blocks', GRID], ['one big square', plan(8, () => '#')]])('keeps a distance and never locks up: %s', (_, rows) => {
    let [seen, moving, pairs, close, touching] = [0, 0, 0, 0, 0];
    const middle = ({ front, rear }: Car) => ({ x: (front.x + rear.x) / 2, y: (front.y + rear.y) / 2 });
    const visible = (car: Car) => carOpacity(car) === 1;
    drive(city(rows), 180, (cars) => {
      for (const car of cars) {
        seen++;
        if (car.speed > 0.05) moving++;
        for (const other of cars) {
          const [a, b] = [middle(car), middle(other)];
          // Those in opposite lanes pass at twice LANE. Every pair counts twice.
          if (other !== car && visible(car) && visible(other) && Math.hypot(a.x - b.x, a.y - b.y) < 0.2) touching++;
          if (other === car || other.x !== car.x || other.y !== car.y || other.from !== car.from || other.done <= car.done) continue;
          pairs++;
          if (other.done - car.done < 0.4) close++;
        }
      }
    });
    expect(pairs).toBeGreaterThan(50);
    expect(close / pairs).toBeLessThan(0.05);
    expect(touching / seen).toBeLessThan(0.0005);
    expect(moving / seen).toBeGreaterThan(0.8);
  });

  it('stands still while paused, but fills the roads that come into view', () => {
    const streets = city(GRID);
    const traffic = new CarTraffic();
    const left = { ...EVERYWHERE, right: 0 };
    traffic.step(FRAME, streets, left, NOT_TURNED);
    const places = traffic.cars.map(({ front }) => ({ ...front }));
    expect(places.length).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) traffic.step(0, streets, left, NOT_TURNED);
    expect(traffic.cars.map(({ front }) => front)).toEqual(places);
    traffic.step(0, streets, EVERYWHERE, NOT_TURNED);
    expect(traffic.cars.length).toBeGreaterThan(places.length);
    // And drops those that are out of view again.
    traffic.step(0, streets, left, NOT_TURNED);
    expect(traffic.cars.every(({ x, y }) => (x - y) * 32 <= 64)).toBe(true);
  });

  it('comes into view from beyond its edge where no building is', () => {
    const streets = city(['#'.repeat(40)]);
    const middle = { left: 300, right: 700, top: 0, bottom: 600, zoom: 1 };
    const traffic = new CarTraffic();
    let known = new Set<Car>();
    const born: Car[] = [];
    for (let i = 0; i < 60 * 60; i++) {
      traffic.step(FRAME, streets, middle, NOT_TURNED);
      if (known.size > 0) born.push(...traffic.cars.filter((car) => !known.has(car)));
      known = new Set(traffic.cars);
    }
    expect(born.length).toBeGreaterThan(5);
    expect(born.every((car) => !car.departing)).toBe(true);
  });

  it('turns round where the traffic ends', () => {
    const seen = new Set<number>();
    drive(city(['=#######=']), 60, (cars) => cars.forEach(({ x }) => seen.add(x)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('is not hit by the next one when it turns round because people stand before every door of a dead end', () => {
    const streets = city(['BBBBBBB', 'B#####B', 'BBBBBBB']);
    const people = { isCrossed: () => false, isOnPavement: () => true };
    const middle = ({ front, rear }: Car) => ({ x: (front.x + rear.x) / 2, y: (front.y + rear.y) / 2 });
    let [turning, nearest] = [0, Infinity];
    for (let seed = 1; seed <= 10; seed++) {
      const traffic = new CarTraffic(seed);
      for (let t = 0; t < 30; t += FRAME) {
        traffic.step(FRAME, streets, EVERYWHERE, NOT_TURNED, people);
        const seen = traffic.cars.filter((car) => carOpacity(car) === 1);
        if (seen.length > 1) turning += seen.filter(({ from, to }) => from === to).length;
        seen.forEach((car, i) => seen.slice(i + 1).forEach((other) => {
          const [a, b] = [middle(car), middle(other)];
          nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
        }));
      }
    }
    expect(turning).toBeGreaterThan(100);
    // Those in opposite lanes pass at twice LANE.
    expect(nearest).toBeGreaterThan(0.2);
  });

  it('is not shut in at a dead end by a queue on the junction before it', () => {
    // People leave each door free for four seconds in sixteen.
    const streets = city(['BBBBBBBBB', '#########', 'BBBB#BBBB', 'BBBBBBBBB']);
    const gaveUp = new Set<Car>();
    for (let seed = 1; seed <= 10; seed++) {
      const traffic = new CarTraffic(seed);
      for (let t = 0; t < 120; t += FRAME) {
        const isOnPavement = (x: number, y: number, side: number) => (x * 7 + y * 13 + side * 5 + Math.floor(t / 4)) % 4 !== 0;
        traffic.step(FRAME, streets, EVERYWHERE, NOT_TURNED, { isCrossed: () => false, isOnPavement });
        for (const car of traffic.cars) if (car.gaveUp > 0) gaveUp.add(car);
      }
    }
    expect(gaveUp.size).toBe(0);
  });

  it('drives home when its road loses its traffic', () => {
    const traffic = drive(city(['################', '...............B']), 2, () => {});
    expect(traffic.cars.length).toBeGreaterThan(0);
    const quiet = city(['================', '...............B']);
    traffic.step(FRAME, quiet, EVERYWHERE, NOT_TURNED);
    expect(traffic.cars.length).toBeGreaterThan(0);
    let last: readonly Car[] = [];
    for (let i = 0; i < 60 * 60 && traffic.cars.length > 0; i++) {
      last = [...traffic.cars];
      traffic.step(FRAME, quiet, EVERYWHERE, NOT_TURNED);
    }
    expect(traffic.cars).toEqual([]);
    expect(last.every((car) => car.arriving && car.x === 15)).toBe(true);
  });

  it('cuts the corners of a diagonal road, as the road does', () => {
    const streets = city(plan(16, (x, y) => (x === y || x === y + 1 ? '#' : '.')));
    let [diagonal, all] = [0, 0];
    drive(streets, 30, (cars) => {
      for (const { front, rear, x } of cars) {
        if (x < 2 || x > 13) continue;
        all++;
        if (Math.abs(front.x - rear.x - (front.y - rear.y)) < 0.02) diagonal++;
      }
    });
    expect(diagonal / all).toBeGreaterThan(0.95);
  });

  it('fades where it stands on a road that is demolished under it, and before one that is demolished ahead of it', () => {
    const half = city(['########........']);
    let faded = 0;
    let caught = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const traffic = drive(city(['################']), 10, () => {}, seed);
      const standing = traffic.cars.filter(({ x }) => x > 7).map((car) => ({ car, at: { ...car.front } }));
      caught += standing.length;
      traffic.step(FRAME, half, EVERYWHERE, NOT_TURNED);
      // Later ones turn round before the cut.
      const heading = new Set(traffic.cars.filter(({ x, to }) => x === 7 && to === 1));
      for (let i = 0; i < 300; i++) {
        const before = new Map(traffic.cars.map((car) => [car, carOpacity(car)]));
        traffic.step(FRAME, half, EVERYWHERE, NOT_TURNED);
        for (const { car, at } of standing) expect(car.front).toEqual(at);
        expect(traffic.cars.every((car) => car.front.x <= 8 || standing.some((other) => other.car === car))).toBe(true);
        for (const [car, opacity] of before) {
          const now = traffic.cars.includes(car) ? carOpacity(car) : 0;
          if (now === 0 && heading.has(car)) faded++;
          expect(opacity - now).toBeLessThan(0.05);
        }
      }
      expect(traffic.cars.every(({ x }) => x <= 7)).toBe(true);
    }
    expect(faded).toBeGreaterThan(3);
    expect(caught).toBeGreaterThan(3);
  });

  it('is gone at once from a road that is demolished while the game is paused, when nothing fades', () => {
    const traffic = drive(city(['################']), 10, () => {});
    expect(traffic.cars.some(({ x }) => x > 7)).toBe(true);
    traffic.step(0, city(['########........']), EVERYWHERE, NOT_TURNED);
    expect(traffic.cars.some(({ x }) => x > 7)).toBe(false);
    expect(traffic.cars.length).toBeGreaterThan(0);
  });

  it('does not turn into a building or a road that is gone', () => {
    const traffic = drive(city(GRID), 20, () => {});
    const gone = city(GRID.map((row, y) => (y % 8 === 4 ? row.replaceAll('+', '.') : row.replaceAll('B', '.'))));
    // On the tile it is on, a car goes where it was going.
    const tiles = new Map(traffic.cars.map((car) => [car, `${car.x},${car.y}`]));
    let turned = 0;
    for (let i = 0; i < 300; i++) {
      traffic.step(FRAME, gone, EVERYWHERE, NOT_TURNED);
      for (const { x, y, to, ...car } of traffic.cars.filter((c) => tiles.get(c) !== `${c.x},${c.y}`)) {
        turned++;
        expect(car.arriving).toBe(false);
        expect(gone.isRoad(x + [0, 1, 0, -1][to], y + [-1, 0, 1, 0][to])).toBe(true);
      }
    }
    expect(turned).toBeGreaterThan(1000);
  });

  it('turns into the busier road more often', () => {
    // From the south, the busy road leads to the right and the quiet one to the left.
    const streets = city(plan(9, (x, y) => (y === 4 ? (x > 4 ? '#' : '+') : x === 4 && y > 4 ? '#' : '.')));
    const turns = { left: new Set<string>(), right: new Set<string>() };
    const ids = new Map<Car, number>();
    drive(streets, 600, (cars) => {
      for (const car of cars) {
        if (!ids.has(car)) ids.set(car, ids.size);
        if (car.x !== 4 || car.y !== 4 || car.from !== 2 || car.to === 2) continue;
        turns[car.to === 1 ? 'right' : 'left'].add(`${ids.get(car)} ${car.tilesLeft}`);
      }
    });
    expect(turns.left.size).toBeGreaterThan(0);
    expect(turns.right.size).toBeGreaterThan(turns.left.size * 3);
  });

  it('is the same again for the same seed', () => {
    const places = (seed: number) => drive(city(GRID), 20, () => {}, seed).cars.map(({ front }) => front);
    expect(places(7)).toEqual(places(7));
    expect(places(7)).not.toEqual(places(8));
  });
});

describe('carPose', () => {
  /** The ground rises by one level per tile to the east. */
  const ground = { getTileCornerHeights: (x: number) => ({ topH: x, rightH: x + 1, bottomH: x + 1, leftH: x }) } as unknown as Terrain;
  const car = (front: { x: number; y: number }, rear: { x: number; y: number }) => carPose({ x: 3, y: 5, front, rear } as Car, ground);

  it('climbs with the ground', () => {
    const uphill = car({ x: 3.6, y: 5.5 }, { x: 3.4, y: 5.5 });
    expect(uphill.x).toBeCloseTo(3.5);
    expect(uphill.dir.x).toBeCloseTo(1);
    expect([uphill.lift, uphill.pitch, uphill.roll].map((n) => n / ELEVATION_HEIGHT)).toEqual([3.5, 1, 0].map((n) => expect.closeTo(n)));
    expect(car({ x: 3.4, y: 5.5 }, { x: 3.6, y: 5.5 }).pitch / ELEVATION_HEIGHT).toBeCloseTo(-1);
  });

  it('leans across the slope', () => {
    // Southbound, the high ground in the east is on its left.
    const south = car({ x: 3.5, y: 5.6 }, { x: 3.5, y: 5.4 });
    expect([south.lift, south.pitch, south.roll].map((n) => n / ELEVATION_HEIGHT)).toEqual([3.5, 0, -1].map((n) => expect.closeTo(n)));
    expect(car({ x: 3.5, y: 5.4 }, { x: 3.5, y: 5.6 }).roll / ELEVATION_HEIGHT).toBeCloseTo(1);
  });
});

describe('streetsOf', () => {
  it('reads roads, traffic and lived-in buildings', () => {
    const world = new World(8, 8, { regenerate: false });
    const map = world.getMap();
    for (let x = 0; x < 8; x++) map.setTile(x, 2, createTile(x, 2, TileType.ROAD));
    for (const [x, abandoned] of [[1, false], [3, true]] as const) {
      map.setTile(x, 1, createTile(x, 1, TileType.ZONE_RESIDENTIAL));
      map.getBuildings().addBuilding({
        type: 'residential', anchor: { x, y: 1 }, footprint: [{ x, y: 1 }], level: 1, density: 0, age: 0,
        frontage: 'S', structureRect: { x, y: 1, w: 1, h: 1 }, abandoned,
      });
    }
    const streets = streetsOf(world);
    expect([streets.width, streets.height]).toEqual([8, 8]);
    expect([streets.isRoad(0, 2), streets.isRoad(0, 1), streets.isRoad(-1, 2)]).toEqual([true, false, false]);
    expect([streets.isAddress(1, 1), streets.isAddress(3, 1), streets.isAddress(5, 1)]).toEqual([true, false, false]);
    expect(streets.traffic(1, 2)).toBe(world.getTrafficMap().getCongestion(1, 2));
  });
});
