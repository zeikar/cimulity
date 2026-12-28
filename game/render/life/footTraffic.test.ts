import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../../core/Building';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { structureFootprintSize, type StructureType } from '../../core/StructureMap';
import { createRng } from '../../core/prng';
import { DayClock } from '../dayClock';
import { tileToScreen } from '../IsoTransform';
import { roadAutoTile } from '../roadAutoTile';
import type { TilePoint } from '../roadSurface';
import { NOT_TURNED, Turn } from '../turn';
import { MAX_TERRAIN_LIFT_PX } from '../viewportCulling';
import { CROSSING, hasCrossing, roadShapes } from '../visuals/polygon/roadDrawing';
import { CarTraffic, carOpacity, type View } from './carTraffic';
import { FootTraffic, WALK, pavementsOf, peopleOut, walkerOpacity, type Pavements, type Walker } from './footTraffic';
import { facing } from './walkerShape';

const FRAME = 1 / 60;
const EVERYWHERE: View = { left: -10_000, top: -10_000, right: 10_000, bottom: 10_000, zoom: 1 };
const APPEAL: Record<string, number | null> = { H: 0.4, S: 0.8, K: 0.6, x: null };

/** `#` a road with pavements, `=` one without, `H` homes, `S` shops, `K` a park, `x` an empty or dark building, `.` open land. */
function town(rows: string[]): Pavements {
  const at = (x: number, y: number) => rows[y]?.[x] ?? '.';
  return {
    width: rows[0].length,
    height: rows.length,
    isRoad: (x, y) => '#='.includes(at(x, y)),
    isPaved: (x, y) => at(x, y) === '#',
    appeal: (x, y) => (at(x, y) in APPEAL ? APPEAL[at(x, y)] : 0),
  };
}
const plan = (size: number, cell: (x: number, y: number) => string) =>
  Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => cell(x, y)).join(''));
const BLOCKS = plan(21, (x, y) => (x % 5 === 0 || y % 5 === 0 ? '#' : 'H'));

function live(streets: Pavements, seconds: number, each: (people: readonly Walker[]) => void = () => {}, seed = 1, out = 1): FootTraffic {
  const people = new FootTraffic(seed);
  people.plan(streets);
  for (let t = 0; t < seconds; t += FRAME) {
    people.step(FRAME, EVERYWHERE, NOT_TURNED, out);
    each(people.walkers);
  }
  return people;
}

function isInside(points: readonly TilePoint[], u: number, v: number): boolean {
  let inside = false;
  points.forEach(([x1, y1], i) => {
    const [x0, y0] = points[(i + points.length - 1) % points.length];
    if (y0 > v !== y1 > v && u < x0 + ((x1 - x0) * (v - y0)) / (y1 - y0)) inside = !inside;
  });
  return inside;
}

/** On the pavement, or on the stripes of a crossing that is drawn. */
function isOnFoot({ at, crossing }: Walker, streets: Pavements): boolean {
  const [x, y] = [Math.floor(at.x), Math.floor(at.y)];
  const [u, v] = [at.x - x, at.y - y];
  if (!streets.isRoad(x, y) || !streets.isPaved(x, y)) return false;
  const isRoad = (dx: number, dy: number) => streets.isRoad(x + dx, y + dy);
  const coreAt = (dx: number, dy: number) => ({ x: x + dx, y: y + dy });
  const road = roadAutoTile(isRoad);
  if (!isInside(roadShapes(coreAt, road, true, isRoad)[1].points, u, v)) return true;
  if (!crossing || road.kind !== 'straight') return false;
  return [v, 1 - u, 1 - v, u].some((along, side) => along > CROSSING.from && along < CROSSING.to && hasCrossing(coreAt, side, isRoad));
}

/** Streets, homes, shops, works and parks at random; some buildings are abandoned, some streets have no power. */
function randomCity(seed: number): World {
  const random = createRng(seed);
  const whole = (n: number) => Math.floor(random() * n);
  const world = new World(28, 28, { regenerate: false });
  const map = world.getMap();
  const pave = (x: number, y: number) => map.setTile(x, y, createTile(x, y, TileType.ROAD));
  for (let i = 0; i < 9; i++) {
    const [at, from, length] = [whole(28), whole(14), 6 + whole(16)];
    for (let along = from; along < Math.min(28, from + length); along++) if (i % 2) pave(at, along); else pave(along, at);
  }
  // A diagonal one.
  for (let i = 0; i < 8; i++) { pave(4 + i, 12 + i); pave(5 + i, 12 + i); }
  const isRoad = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD;
  let hasPlant = false;
  for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
    if (isRoad(x, y) || ![[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => isRoad(x + dx, y + dy)) || random() < 0.25) continue;
    const kind = random();
    if (!hasPlant || kind < 0.08) {
      const type = hasPlant ? 'park' : 'power_plant';
      world.getStructureMap().addStructure({ type, anchor: { x, y }, footprint: [{ x, y }] });
      map.setTile(x, y, createTile(x, y, type === 'park' ? TileType.PARK : TileType.POWER_PLANT));
      hasPlant = true;
      continue;
    }
    const type: BuildingType = kind < 0.6 ? 'residential' : kind < 0.8 ? 'commercial' : 'industrial';
    map.setTile(x, y, createTile(x, y, { residential: TileType.ZONE_RESIDENTIAL, commercial: TileType.ZONE_COMMERCIAL, industrial: TileType.ZONE_INDUSTRIAL }[type]));
    map.getBuildings().addBuilding({
      type, anchor: { x, y }, footprint: [{ x, y }], level: 1, density: 0, age: 0, frontage: 'S', structureRect: { x, y, w: 1, h: 1 }, abandoned: random() < 0.15,
    });
  }
  world.markPowerDirty();
  world.recomputePowerIfDirty();
  return world;
}

describe('FootTraffic', () => {
  it('keeps everybody on pavements and crossings of random cities, and away from empty and dark buildings', () => {
    let [seen, astray, alone, beside, crossed] = [0, 0, 0, 0, 0];
    for (let seed = 1; seed <= 20; seed++) {
      const world = randomCity(seed);
      const streets = pavementsOf(world);
      const buildings = world.getMap().getBuildings();
      let frame = 0;
      live(streets, 40, (people) => {
        if (frame++ % 8 !== 0) return;
        for (const walker of people) {
          // Of those in the parks see `parkWalks.test.ts`.
          if (walker.piece.stroll && !walker.piece.stroll.pavement) continue;
          seen++;
          if (!isOnFoot(walker, streets)) astray++;
          if (walker.crossing?.isWalking) {
            crossed++;
            continue;
          }
          const [x, y] = [Math.floor(walker.at.x), Math.floor(walker.at.y)];
          const [u, v] = [walker.at.x - x - 0.5, walker.at.y - y - 0.5];
          const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => streets.appeal(x + dx, y + dy) ?? 0));
          if (!around.some((appeal) => appeal > 0)) alone++;
          // Straight across the pavement from them, and right there.
          for (const [across, dx, dy] of [[u, Math.sign(u), 0], [v, 0, Math.sign(v)]]) {
            if (Math.abs(across) < 0.5 - WALK.to - 0.001) continue;
            const building = buildings.getBuildingAt(x + dx, y + dy);
            if (building && (building.abandoned || !world.getPowerMap().isPowered(x + dx, y + dy))) beside++;
          }
        }
      }, seed);
    }
    expect(seen).toBeGreaterThan(5000);
    expect(crossed).toBeGreaterThan(50);
    expect([astray, alone, beside]).toEqual([0, 0, 0]);
  });

  it('is the same again for the same seed', () => {
    const places = (seed: number) => live(town(BLOCKS), 20, undefined, seed).walkers.map(({ at, look }) => [at, look]);
    expect(places(7)).toEqual(places(7));
    expect(places(7)).not.toEqual(places(8));
  });

  it('moves without jumps, at about the pace of a walk', () => {
    const before = new Map<Walker, { x: number; y: number }>();
    let [farthest, lead] = [0, 0];
    live(town(BLOCKS), 60,(people) => {
      for (const walker of people) {
        const last = before.get(walker);
        if (last) farthest = Math.max(farthest, Math.hypot(walker.at.x - last.x, walker.at.y - last.y));
        before.set(walker, walker.at);
        lead = Math.max(lead, Math.hypot(walker.ledAt.x - walker.at.x, walker.ledAt.y - walker.at.y));
      }
    });
    expect(lead).toBeLessThan(0.1001);
    expect(farthest).toBeGreaterThan(0.2 * FRAME);
    expect(farthest).toBeLessThan(0.4 * FRAME);
  });

  it('fades in who comes and fades out who goes', () => {
    let known: Map<Walker, number> | null = null;
    let [come, gone] = [0, 0];
    live(town(BLOCKS), 90, (people) => {
      const now = new Map(people.map((walker) => [walker, walkerOpacity(walker)]));
      if (known) {
        for (const [walker, opacity] of now) if (!known.has(walker)) { come++; expect(opacity).toBeLessThan(0.05); }
        for (const [walker, opacity] of known) if (!now.has(walker)) { gone++; expect(opacity).toBeLessThan(0.05); }
      }
      known = now;
    });
    expect(come).toBeGreaterThan(20);
    expect(gone).toBeGreaterThan(20);
  });

  it('shows more people beside shops than homes, and stays near its number for minutes', () => {
    const streets = town(['HHHHHHHHHHHHHHHH', '################', '................', 'SSSSSSSSSSSSSSSS', '################']);
    const seen = [0, 0, 0, 0, 0];
    const numbers: number[] = [];
    for (let seed = 1; seed <= 4; seed++) {
      live(streets, 120, (people) => {
        numbers.push(people.length);
        for (const { piece } of people) seen[piece.y]++;
      }, seed);
    }
    expect(seen[4]).toBeGreaterThan(seen[1] * 1.4);
    expect(seen[1]).toBeGreaterThan(0);
    const mean = numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
    expect(numbers.at(-1)!).toBeGreaterThan(mean * 0.5);
    expect(numbers.at(-1)!).toBeLessThan(mean * 1.5);
  });

  it('already shows some people in a village of ten houses', () => {
    const village = town(['HHHHHHHHHH', '##########']);
    for (let seed = 1; seed <= 10; seed++) {
      const { walkers } = live(village, 0.01, undefined, seed);
      expect(walkers.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('has fewer people for each street in a big city, but more in all', () => {
    const big = plan(60, (x, y) => (x % 5 === 0 || y % 5 === 0 ? '#' : 'S'));
    const [few, many] = [live(town(BLOCKS), 0.01).walkers.length, live(town(big), 0.01).walkers.length];
    expect(many).toBeGreaterThan(few * 1.5);
    expect(many).toBeLessThan(900);
  });

  it('turns back before a street without a pavement and before an empty building', () => {
    let most = 0;
    live(town(['HHHHHHxxxx', '######====', 'HHHHHHxxxx']), 60, (people) => { for (const { at } of people) most = Math.max(most, at.x); });
    expect(most).toBeGreaterThan(5.5);
    expect(most).toBeLessThan(6);
    live(town(['HHHHxHHHH', '#########']), 60, (people) => { for (const { at } of people) if (at.y < 1.5) expect(Math.floor(at.x)).not.toBe(4); });
  });

  it('goes round a block and round the end of a street', () => {
    const corners = new Set<string>();
    live(town(['######', '#HHHH#', '#HHHH#', '######']), 200, (people) => {
      for (const { at } of people) if (Math.abs(at.x - 3) > 2 && Math.abs(at.y - 2) > 1) corners.add(`${at.x > 3} ${at.y > 2}`);
    }, 3);
    expect(corners.size).toBe(4);
    let farthest = 0;
    live(town(['HHH.', '####', 'HHH.']), 200, (people) => { for (const { at } of people) farthest = Math.max(farthest, at.x); });
    expect(farthest).toBeGreaterThan(3.83);
  });

  it('stands still while paused, but fills what comes into view and drops what leaves it', () => {
    const people = new FootTraffic();
    people.plan(town(BLOCKS));
    const left = { ...EVERYWHERE, right: 0 };
    people.step(FRAME, left, NOT_TURNED, 1);
    const places = people.walkers.map(({ at }) => at);
    expect(places.length).toBeGreaterThan(5);
    for (let i = 0; i < 60; i++) people.step(0, left, NOT_TURNED, 1);
    expect(people.walkers.map(({ at }) => at)).toEqual(places);
    people.step(0, EVERYWHERE, NOT_TURNED, 1);
    expect(people.walkers.length).toBeGreaterThan(places.length);
    people.step(0, left, NOT_TURNED, 1);
    expect(people.walkers.map(({ at }) => at)).toEqual(places);
  });

  it('fades where it stands when the street is taken or the light goes out, and at once while paused', () => {
    const people = live(town(BLOCKS), 5);
    const dark = town(BLOCKS.map((row) => row.replaceAll('H', 'x')));
    const [before, paused] = [people.walkers.map((walker) => ({ walker, at: walker.at })), live(town(BLOCKS), 5)];
    people.plan(dark);
    people.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    expect(people.walkers.length).toBe(before.length);
    for (let i = 0; i < 20; i++) people.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    for (const { walker, at } of before) if (people.walkers.includes(walker)) expect(walker.at).toEqual(at);
    for (let i = 0; i < 60; i++) people.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    expect(people.walkers).toEqual([]);
    paused.plan(dark);
    paused.step(0, EVERYWHERE, NOT_TURNED, 1);
    expect(paused.walkers).toEqual([]);
  });

  it('lets the rest walk on when something changes elsewhere, and new streets fill without a jump', () => {
    const people = live(town(BLOCKS), 5);
    const before = [...people.walkers];
    people.plan(town([...BLOCKS.slice(0, 20), BLOCKS[20].replaceAll('#', '.')]));
    people.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    const kept = before.filter(({ at, leaving }) => at.y < 19 && leaving === 0);
    expect(kept.length).toBeGreaterThan(20);
    expect(kept.every((walker) => people.walkers.includes(walker))).toBe(true);

    const first = live(town(['HH....', '######']), 1);
    first.plan(town(['HHHHHH', '######']));
    first.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    expect(first.walkers.filter(({ at }) => at.x > 3.5).every((walker) => walkerOpacity(walker) < 0.1)).toBe(true);
  });

  it('waits at a crossing for the cars, which wait for it', () => {
    const rows = plan(21, (x, y) => (x % 4 === 0 || y % 4 === 0 ? '#' : 'S'));
    const streets = town(rows);
    const roads = { width: 21, height: 21, isRoad: streets.isRoad, traffic: (x: number, y: number) => (streets.isRoad(x, y) ? 60 : 0), isAddress: (x: number, y: number) => rows[y]?.[x] === 'S', hasEntrance: () => false, buses: { networks: new Map(), ways: [], byStop: new Map() } };
    const [people, cars] = [new FootTraffic(), new CarTraffic()];
    people.plan(streets);
    let [crossing, waiting, hit, moving, all, atDoors, hitAtDoors] = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60 * 120; i++) {
      cars.step(FRAME, roads, EVERYWHERE, NOT_TURNED, people);
      people.step(FRAME, EVERYWHERE, NOT_TURNED, 1, (x, y, side) => cars.isClear(x, y, side));
      for (const car of cars.cars) {
        all++;
        if (car.speed > 0.05) moving++;
        if (car.arriving || car.departing) atDoors++;
      }
      for (const walker of people.walkers) {
        const { crossing: way, at } = walker;
        if (way?.isWalking) crossing++;
        else if (way) waiting++;
        for (const car of cars.cars) {
          const { front, rear } = car;
          if (Math.abs(at.x - front.x) > 0.5) continue;
          const [dx, dy] = [(front.x - rear.x) / 0.2, (front.y - rear.y) / 0.2];
          const [px, py] = [at.x - (front.x + rear.x) / 2, at.y - (front.y + rear.y) / 2];
          if (carOpacity(car) < 0.5 || walkerOpacity(walker) < 0.5 || Math.abs(px * dx + py * dy) > 0.18 || Math.abs(px * dy - py * dx) > 0.09) continue;
          if (car.arriving || car.departing) hitAtDoors++; else hit++;
        }
      }
    }
    expect(crossing).toBeGreaterThan(2000);
    expect(waiting).toBeGreaterThan(100);
    expect(hit).toBe(0);
    expect(moving / all).toBeGreaterThan(0.75);
    // Somebody can still come round the corner while the car is on its way over the pavement.
    expect(atDoors).toBeGreaterThan(1000);
    expect(hitAtDoors / atDoors).toBeLessThan(0.002);
  });

  it('looks the same way all along a diagonal street, from all four sides', () => {
    const turns = ([0, 1, 2, 3] as const).map((direction) => new Turn(direction, 24, 24));
    const across = plan(24, (x, y) => (x === y || x === y + 1 ? '#' : 'H'));
    for (const rows of [across, across.map((row) => [...row].reverse().join(''))]) {
      const before = new Map<Walker, { dir: Walker['dir']; faces: string }>();
      let [straight, turned] = [0, 0];
      live(town(rows), 20, (people) => {
        for (const walker of people) {
          const { dir } = walker;
          const faces = JSON.stringify(turns.map((turn) => facing(turn.way(dir))));
          const last = before.get(walker);
          before.set(walker, { dir, faces });
          if (!last || dir.x * last.dir.x + dir.y * last.dir.y < 0.9999) continue;
          straight++;
          if (faces !== last.faces) turned++;
        }
      });
      expect(straight).toBeGreaterThan(10_000);
      expect(turned).toBe(0);
    }
  });

  it('finds what is in view from every side', () => {
    const view = { left: -100, right: 100, top: 150, bottom: 300, zoom: 1 };
    for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, 40, 21);
      const people = new FootTraffic();
      people.plan(town(BLOCKS.map((row) => row.slice(0, 20) + row.slice(0, 20))));
      people.step(FRAME, view, turn, 1);
      expect(people.walkers.length).toBeGreaterThan(5);
      for (const { at } of people.walkers) {
        const { x, y } = tileToScreen(turn.point(at));
        expect(Math.abs(x)).toBeLessThan(180);
        expect(y).toBeGreaterThan(80);
        expect(y).toBeLessThan(370 + MAX_TERRAIN_LIFT_PX);
      }
    }
  });

  it('nobody vanishes on the road', () => {
    let ended = 0;
    live(town(BLOCKS), 120, (people) => {
      for (const { crossing, left, leaving } of people) {
        if (!crossing?.isWalking) continue;
        if (left <= 0) ended++;
        expect(leaving).toBe(0);
      }
    });
    expect(ended).toBeGreaterThan(10);
  });
});

describe('pavementsOf', () => {
  it('has most people beside stations and shops, few beside works, and none beside what is dark', () => {
    const world = new World(24, 24, { regenerate: false });
    const map = world.getMap();
    const place = (x: number, type: BuildingType) => map.getBuildings().addBuilding({
      type, anchor: { x, y: 1 }, footprint: [{ x, y: 1 }], level: 1, density: 0, age: 0, frontage: 'S', structureRect: { x, y: 1, w: 1, h: 1 }, abandoned: false,
    });
    const build = (type: StructureType, x: number, y: number) => {
      const { w, h } = structureFootprintSize(type);
      world.getStructureMap().addStructure({ type, anchor: { x, y }, footprint: Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) })) });
    };
    for (let x = 0; x < 20; x++) map.setTile(x, 2, createTile(x, 2, TileType.ROAD));
    place(1, 'commercial');
    place(2, 'residential');
    place(3, 'industrial');
    build('power_plant', 0, 3);
    build('central_station', 5, 3);
    build('school', 10, 3);
    // No road leads there.
    build('school', 10, 15);
    build('park', 1, 15);
    world.markPowerDirty();
    world.recomputePowerIfDirty();
    const { appeal } = pavementsOf(world);
    const [station, shop, home, school, works] = [appeal(5, 3), appeal(1, 1), appeal(2, 1), appeal(10, 3), appeal(3, 1)].map(Number);
    expect(station).toBeGreaterThan(shop);
    expect(shop).toBeGreaterThan(home * 1.3);
    expect(home).toBeGreaterThan(works * 2);
    expect(school).toBeGreaterThan(works);
    expect(works).toBeGreaterThan(0);
    expect(appeal(10, 15)).toBeNull();
    expect(appeal(1, 15)).toBeGreaterThan(works);
    expect(appeal(20, 20)).toBe(0);
  });

  it('knows where a bus stop or an entrance of the subway stands', () => {
    const world = new World(24, 24, { regenerate: false });
    world.getBusStops().set(3, 4, true);
    world.getEntrances().set(5, 4, true);
    const { hasStop } = pavementsOf(world);
    expect([3, 4, 5].map((x) => hasStop?.(x, 4))).toEqual([true, false, true]);
  });
});

describe('peopleOut', () => {
  it('has most people out by day, some in the evening, few at night and fewer in snow', () => {
    expect(peopleOut(12, 0)).toBe(1);
    const [evening, night] = [peopleOut(22, 0), peopleOut(2, 0)];
    expect(evening).toBeGreaterThan(0.3);
    expect(evening).toBeLessThan(0.8);
    expect(night).toBeGreaterThan(0);
    expect(night).toBeLessThan(0.15);
    // Where the clock stands for whoever wants it to be night always.
    const clock = new DayClock();
    clock.choose('night', true);
    expect(peopleOut(clock.hour, 0)).toBeLessThan(0.15);
    expect(peopleOut(24, 0)).toBeCloseTo(peopleOut(0, 0));
    expect(peopleOut(12, 1)).toBeLessThan(peopleOut(12, 0.5));
    expect(live(town(BLOCKS), 60, undefined, 1, night).walkers.length).toBeLessThan(live(town(BLOCKS), 60).walkers.length / 3);
  });
});
