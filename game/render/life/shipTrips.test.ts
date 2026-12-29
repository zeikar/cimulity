import { describe, expect, it } from 'vitest';
import { basinOf, harbourWay, isOpenWater, seaLanes } from '../../core/harbour';
import { coast } from '../../core/testCoast';
import { TileType, createTile } from '../../core/Tile';
import type { HarbourType } from '../../core/StructureMap';
import { World } from '../../core/World';
import type { MapKind } from '../../core/mapKinds';
import { footprintCells } from '../../core/zoneGrowth';
import { harbourSites } from '../../tools';
import { BoatTrips, watersOf } from './boatTrips';
import { CRUISE_EVERY, SHIPS, ShipTrips, isAtQuay, legSeconds, shipPlace, shipRoutes, type Ship, type ShipKind, type ShipRoute } from './shipTrips';

/** With a road beside it. */
function harbour(world: World, { x, y }: { x: number; y: number }, type: HarbourType = 'harbour'): void {
  world.getStructureMap().addStructure({ type, anchor: { x, y }, footprint: footprintCells({ x, y, w: 3, h: 3 }), way: harbourWay(world, { x, y }, seaLanes(world))! });
  for (const cell of [{ x: x - 1, y }, { x: x + 3, y }, { x, y: y - 1 }, { x, y: y + 3 }]) {
    if (world.getMap().getTile(cell.x, cell.y) && !world.isWater(cell.x, cell.y)) world.getMap().setTile(cell.x, cell.y, createTile(cell.x, cell.y, TileType.ROAD));
  }
}

/** Every route of some real maps, each with one harbour. */
function realRoutes(): { world: World; route: ShipRoute }[] {
  return (['lakes', 'river', 'coast'] as MapKind[]).flatMap((kind) => [1, 2, 3].flatMap((seed) => {
    const base = new World(64, 64, { regenerate: false });
    base.regenerateTerrain(seed, kind);
    base.setMilestone(3);
    base.setMoney(1e6);
    return harbourSites(base, 'harbour').filter((_, i) => i % 5 === 0).flatMap((site) => {
      const world = new World(64, 64, { regenerate: false });
      world.regenerateTerrain(seed, kind);
      harbour(world, site);
      return shipRoutes(world).map((route) => ({ world, route }));
    });
  }));
}

const REAL = realRoutes();

it('never leads over water that freezes in winter', () => {
  for (const { world, route } of REAL) {
    const { freezes } = watersOf(world);
    expect(route.tiles.some(({ x, y }) => freezes(x, y))).toBe(false);
  }
});

/** Each moment of a whole trip there and back. */
function* wholeTrip(route: ShipRoute, kind: ShipKind = 'container'): Generator<{ ship: Ship; place: NonNullable<ReturnType<typeof shipPlace>> }> {
  for (const state of ['out', 'in'] as const) for (let since = 0; since <= legSeconds(route, state === 'out'); since += 0.25) {
    const ship: Ship = { route, state, since, number: 0, kind, visits: 0 };
    yield { ship, place: shipPlace(ship)! };
  }
}

describe('the trip of a ship', () => {
  it('has routes on real maps', () => {
    expect(REAL.length).toBeGreaterThan(15);
    expect(REAL.some(({ route }) => route.at[route.at.length - 1] > 10)).toBe(true);
  });

  it('never touches land and never leaves the map, with its whole length, on the way and while it turns, also the longest', () => {
    for (const { world, route } of REAL) for (const { ship, place: { x, y, dir } } of wholeTrip(route, 'cruise')) {
      // At its quay it lies over the shore, which is under water there; it turns farther out.
      const basin = route.points[route.points.length - 1];
      if (!route.hasRoom || (basin.x - x) * route.way.x + (basin.y - y) * route.way.y > 1e-6) continue;
      for (const along of [-1, -0.5, 0, 0.5, 1]) for (const beside of [-1, 1]) {
        const [px, py] = [x + dir.x * along * SHIPS.cruise.length - dir.y * beside * SHIPS.cruise.width, y + dir.y * along * SHIPS.cruise.length + dir.x * beside * SHIPS.cruise.width];
        expect(isOpenWater(world, Math.floor(px), Math.floor(py)), `${ship.state} ${ship.since} at ${px}, ${py}`).toBe(true);
      }
    }
  });

  it('is one smooth line: it never jumps, sideways only at the quay, and turns no faster than the eye likes', () => {
    for (const { route } of REAL) {
      let last = { state: '', x: 0, y: 0, angle: 0 };
      for (const { ship: { state }, place: { x, y, dir } } of wholeTrip(route)) {
        expect(Math.hypot(dir.x, dir.y)).toBeCloseTo(1, 6);
        const angle = Math.atan2(dir.y, dir.x);
        if (last.state === state) {
          expect(Math.hypot(x - last.x, y - last.y)).toBeLessThan(0.25);
          expect(Math.abs(Math.atan2(Math.sin(angle - last.angle), Math.cos(angle - last.angle)))).toBeLessThan(0.35);
        }
        last = { state, x, y, angle };
      }
    }
  });

  it.each(Object.keys(SHIPS) as ShipKind[])('begins and ends where it lies moored, just clear of the quay and along it: %s', (kind) => {
    const world = coast(20, 10);
    harbour(world, { x: 8, y: 7 });
    const [route] = shipRoutes(world);
    const moored = shipPlace({ route, state: 'moored', since: 3, kind })!;
    // The quay ends one tile from the land, with the row of the shore.
    expect(moored.y - SHIPS[kind].width).toBeGreaterThan(11);
    expect(moored.y - SHIPS[kind].width).toBeLessThan(11.2);
    expect(moored.x).toBe(9.5);
    expect(Math.abs(moored.dir.x)).toBeCloseTo(1);
    const [left, back] = [shipPlace({ route, state: 'out', since: 0, kind })!, shipPlace({ route, state: 'in', since: 1e3, kind })!];
    for (const { x, y, dir } of [left, back]) {
      expect(x).toBeCloseTo(moored.x);
      expect(y).toBeCloseTo(moored.y);
      expect(dir.x).toBeCloseTo(moored.dir.x);
    }
    expect(shipPlace({ route, state: 'away', since: 3, kind })).toBeNull();
    // Out of sight at the edge of the map.
    expect(shipPlace({ route, state: 'in', since: 0, kind })!.opacity).toBe(0);
    expect(isAtQuay(route, moored)).toBe(true);
    expect(isAtQuay(route, { x: moored.x, y: moored.y + 6 })).toBe(false);
  });

  it('needs no way where the basin is at the edge of the map', () => {
    const world = coast(14, 11);
    harbour(world, { x: 5, y: 8 });
    const [route] = shipRoutes(world);
    expect(route.points).toHaveLength(1);
    for (const { place } of wholeTrip(route)) expect([place.x, place.y, place.dir.x, place.dir.y].every(Number.isFinite)).toBe(true);
  });
});

/** The kinds that come there. */
function kindsOf(route: ShipRoute): Set<ShipKind> {
  const trips = new ShipTrips(), kinds = new Set<ShipKind>();
  trips.plan([route]);
  for (let i = 0; i < 4000; i++) {
    kinds.add(trips.ships[0].kind);
    trips.step(1);
  }
  return kinds;
}

/** How far two ships lie apart along the best of the four axes of their decks; below 0 one runs into the other. */
function gapBetween(ships: readonly { x: number; y: number; dir: { x: number; y: number }; kind: ShipKind }[]): number {
  const corners = ships.map(({ x, y, dir, kind: k }) => [-1, 1].flatMap((a) => [-1, 1].map((b) => ({ x: x + dir.x * a * SHIPS[k].length - dir.y * b * SHIPS[k].width, y: y + dir.y * a * SHIPS[k].length + dir.x * b * SHIPS[k].width }))));
  return Math.max(...ships.flatMap(({ dir }) => [dir, { x: -dir.y, y: dir.x }]).map((axis) => {
    const [a, b] = corners.map((points) => points.map(({ x, y }) => x * axis.x + y * axis.y));
    return Math.max(Math.min(...a) - Math.max(...b), Math.min(...b) - Math.max(...a));
  }));
}

describe('harbours so near to each other that they share the water before them', () => {
  it.each<[string, MapKind, number, { x: number; y: number }[]]>([
    ['at an inner corner', 'lakes', 1, [{ x: 27, y: 54 }, { x: 31, y: 50 }]],
    ['at another one', 'plains', 2, [{ x: 29, y: 4 }, { x: 25, y: 0 }]],
    ['on both sides of a river', 'river', 1, [{ x: 2, y: 25 }, { x: 3, y: 33 }]],
  ])('have no ship that runs into the one at the other quay: %s', (_, kind, seed, sites) => {
    for (const type of ['harbour', 'ferry_terminal'] as const) {
      const world = new World(64, 64, { regenerate: false });
      world.regenerateTerrain(seed, kind);
      for (const site of sites) harbour(world, site, type);
      const routes = shipRoutes(world);
      expect(routes).toHaveLength(2);
      for (const [route, other] of [routes, [...routes].reverse()]) for (const lying of kindsOf(other)) for (const coming of kindsOf(route)) {
        const moored = { ...shipPlace({ route: other, state: 'moored', since: 0, kind: lying })!, kind: lying };
        for (const { ship, place } of wholeTrip(route, coming)) expect(gapBetween([{ ...place, kind: coming }, moored]), `${coming} ${ship.state} ${ship.since}, ${lying} moored`).toBeGreaterThan(0);
      }
    }
  });
});

describe('ShipTrips', () => {
  const two = () => {
    const world = coast(30, 20);
    harbour(world, { x: 4, y: 17 });
    harbour(world, { x: 20, y: 17 });
    return world;
  };

  it('has a ship at every quay of a city that is opened, and later one of them at a time under way', () => {
    const trips = new ShipTrips();
    trips.plan(shipRoutes(two()));
    expect(trips.ships.map(({ state }) => state)).toEqual(['moored', 'moored']);
    expect(new Set(trips.ships.map(({ number }) => number)).size).toBe(2);
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      trips.step(0.25);
      expect(trips.ships.filter(({ state }) => state === 'in' || state === 'out').length).toBeLessThanOrEqual(1);
      trips.ships.forEach(({ state }, n) => seen.add(`${n} ${state}`));
    }
    expect(seen.size).toBe(8);
    // Each that comes in is another one.
    expect(Math.min(...trips.ships.map(({ number }) => number))).toBeGreaterThan(1);
  });

  it('brings containers to a harbour, and to a ferry terminal ferries and now and then a cruise ship, soon the first', () => {
    const world = coast(30, 20);
    harbour(world, { x: 4, y: 17 });
    harbour(world, { x: 20, y: 17 }, 'ferry_terminal');
    const trips = new ShipTrips();
    trips.plan(shipRoutes(world));
    const came: ShipKind[][] = [[], []], last = [-1, -1];
    while (came[1].length < 2 * CRUISE_EVERY + 2) {
      trips.ships.forEach(({ kind, number }, i) => { if (number !== last[i]) { came[i].push(kind); last[i] = number; } });
      trips.step(0.25);
    }
    expect(new Set(came[0])).toEqual(new Set(['container']));
    expect(came[1].flatMap((kind, i) => (kind === 'cruise' ? [i] : []))).toEqual([1, 1 + CRUISE_EVERY, 1 + 2 * CRUISE_EVERY]);
    expect(new Set(came[1])).toEqual(new Set(['ferry', 'cruise']));
  });

  it('goes on with its trip when something else is built, and ends with its harbour', () => {
    const world = two();
    const trips = new ShipTrips();
    trips.plan(shipRoutes(world));
    while (!trips.ships.some(({ state }) => state === 'out')) trips.step(1);
    const before = trips.ships.map((ship) => ship);
    trips.plan(shipRoutes(world));
    expect(trips.ships).toEqual(before);
    trips.plan([]);
    expect(trips.ships).toEqual([]);
    trips.step(1);
  });

  it('goes on when a harbour is built right beside its own, but no cruise ship stays there', () => {
    const world = coast(30, 20);
    harbour(world, { x: 4, y: 17 }, 'ferry_terminal');
    const alone = shipRoutes(world);
    harbour(world, { x: 7, y: 17 });
    const beside = shipRoutes(world);
    expect([alone[0].hasRoom, beside[0].hasRoom]).toEqual([true, false]);
    const trips = new ShipTrips();
    const sail = (kind: ShipKind) => { trips.plan(alone); while (trips.ships[0].kind !== kind || trips.ships[0].state !== 'out') trips.step(1); };
    sail('ferry');
    const { number, since } = trips.ships[0];
    trips.plan(beside);
    expect(trips.ships[0]).toMatchObject({ state: 'out', number, since, route: { hasRoom: false } });
    sail('cruise');
    trips.plan(beside);
    expect(trips.ships[0]).toMatchObject({ kind: 'ferry', state: 'moored' });
  });

  it('keeps the sailing boats off its water', () => {
    const world = coast(40, 20);
    harbour(world, { x: 18, y: 17 });
    const [{ tiles, anchor, way }] = shipRoutes(world);
    expect(tiles).toContainEqual(basinOf(anchor, way));
    const waters = watersOf(world, tiles);
    for (const { x, y } of tiles) expect(waters.isOpen(x, y)).toBe(false);
    const boats = new BoatTrips();
    boats.plan(waters);
    expect(boats.boats.length).toBeGreaterThan(0);
  });
});
