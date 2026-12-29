import { describe, expect, it } from 'vitest';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { SEA_LEVEL } from '../../core/Terrain';
import { createRng } from '../../core/prng';
import { FREEZE } from '../frozenLakes';
import { APART, BoatTrips, CLEAR, MAX_BOATS, boatOpacity, boatPlace, watersOf, watersRevision, type Waters } from './boatTrips';

const FRAME = 1 / 60;

/** `~` open water, all else is not. */
const waters = (rows: string[]): Waters => ({ width: rows[0].length, height: rows.length, isOpen: (x, y) => rows[y]?.[x] === '~', freezes: () => false });
const map = (width: number, height: number, isOpen: (x: number, y: number) => boolean) =>
  waters(Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (isOpen(x, y) ? '~' : '.')).join('')));
/** Two lakes with a strip of land between them. */
const TWO_LAKES = map(30, 14, (x, y) => x > 0 && x < 29 && x !== 14 && y > 0 && y < 13);

function launch(on: Waters, seed = 1): BoatTrips {
  const trips = new BoatTrips(seed);
  trips.plan(on);
  return trips;
}

/** From the nearest tile that is not open water. */
function shoreFrom({ x, y }: { x: number; y: number }, { isOpen }: Waters): number {
  let least = 3;
  for (let ty = Math.floor(y) - 2; ty <= y + 2; ty++) for (let tx = Math.floor(x) - 2; tx <= x + 2; tx++) {
    if (!isOpen(tx, ty)) least = Math.min(least, Math.hypot(Math.max(tx - x, 0, x - tx - 1), Math.max(ty - y, 0, y - ty - 1)));
  }
  return least;
}

/** Round every course, and looks at it all the way. */
function expectClear(trips: BoatTrips, on: Waters): void {
  for (let t = 0; t < 200; t += 0.25) {
    trips.step(0.25);
    const places = trips.boats.map((boat) => boatPlace(boat));
    places.forEach((place, i) => {
      expect(shoreFrom(place, on)).toBeGreaterThan(CLEAR - 0.05);
      for (const other of places.slice(i + 1)) expect(Math.hypot(place.x - other.x, place.y - other.y)).toBeGreaterThan(APART - 0.1);
    });
  }
}

describe('BoatTrips', () => {
  it('never touches land, a viaduct or another boat on 20 random maps, and has at most four', () => {
    let boats = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const random = createRng(seed);
      const blobs = Array.from({ length: 6 }, () => ({ x: random() * 40, y: random() * 40, r: 2 + random() * 7 }));
      const track = Math.floor(random() * 40);
      const on = map(40, 40, (x, y) => x !== track && blobs.some((blob) => Math.hypot(x - blob.x, y - blob.y) < blob.r) && random() > 0.004);
      const trips = launch(on, seed);
      expect(trips.boats.length).toBeLessThanOrEqual(MAX_BOATS);
      boats += trips.boats.length;
      expectClear(trips, on);
    }
    expect(boats).toBeGreaterThan(30);
  });

  it('sails on the water of a real map, not over its shores or below its tracks', () => {
    const world = new World(64, 64, { regenerate: false });
    world.reset({ seed: 0x1b2c3d4e });
    const on = watersOf(world);
    expect(launch(on).boats.length).toBeGreaterThan(0);
    expectClear(launch(on), on);
    const cells = Array.from({ length: 64 * 64 }, (_, i) => ({ x: i % 64, y: Math.floor(i / 64) }));
    const open = cells.filter(({ x, y }) => on.isOpen(x, y));
    // Some of the corners of a shore are above the water.
    expect(open.length).toBeLessThan(cells.filter(({ x, y }) => world.isWater(x, y)).length);
    for (const { x, y } of open) expect(world.getTerrain().getVertexHeight(x + 1, y + 1)).toBeLessThanOrEqual(SEA_LEVEL);
    world.getRails().set(open[0].x, open[0].y, true);
    expect(on.isOpen(open[0].x, open[0].y)).toBe(false);

    // A new bridge changes neither the ground nor the tracks, and closes its water all the same.
    const before = watersRevision(world);
    const [{ x, y }] = open.slice(-1);
    world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    expect(on.isOpen(x, y)).toBe(false);
    expect(watersRevision(world)).not.toBe(before);
    world.getMap().setTile(x, y, createTile(x, y, TileType.GRASS));
    expect(watersRevision(world)).toBe(before);
  });

  it('needs a lake with room to turn, and has at most two boats on one', () => {
    const lake = (size: number) => map(size + 2, size + 2, (x, y) => x > 0 && y > 0 && x <= size && y <= size);
    expect(launch(lake(4)).boats).toHaveLength(0);
    expect(launch(lake(5)).boats).toHaveLength(1);
    expect(launch(lake(40)).boats).toHaveLength(2);
    expect(launch(map(10, 10, () => false)).boats).toHaveLength(0);
  });

  it('gives every lake a boat before any gets a second, and the largest first', () => {
    const { boats } = launch(TWO_LAKES);
    expect(boats.slice(0, 2).map((boat) => boatPlace(boat).x < 14.5).sort()).toEqual([false, true]);
    const ponds = map(60, 12, (x, y) => y > 0 && y < 11 && x % 10 !== 0 && (x < 50 || y > 5));
    expect(launch(ponds).boats).toHaveLength(4);
    expect(launch(ponds).boats.every((boat) => boatPlace(boat).x < 50)).toBe(true);
  });

  it('has the same boats for the same map', () => {
    const places = (trips: BoatTrips) => trips.boats.map((boat) => boatPlace(boat));
    expect(places(launch(TWO_LAKES))).toEqual(places(launch(TWO_LAKES)));
    expect(places(launch(TWO_LAKES))).not.toEqual(places(launch(TWO_LAKES, 2)));
  });

  it('sails slowly and turns without a jerk, also where a round ends, and stands still in a paused game', () => {
    const trips = launch(TWO_LAKES);
    for (const boat of trips.boats) {
      let before = boatPlace(boat);
      for (let t = 0; t < 200; t += FRAME) {
        boat.done += 0.22 * FRAME;
        const now = boatPlace(boat);
        expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(0.005);
        expect(Math.hypot(now.dir.x - before.dir.x, now.dir.y - before.dir.y)).toBeLessThan(0.012);
        // It goes where it looks.
        expect(now.dir.x * (now.x - before.x) + now.dir.y * (now.y - before.y)).toBeGreaterThan(0.0035);
        before = now;
      }
    }
    const still = trips.boats.map((boat) => boatPlace(boat));
    trips.step(0);
    expect(trips.boats.map((boat) => boatPlace(boat))).toEqual(still);
  });

  it('keeps the boats whose water is still there, and lets the others fade away', () => {
    const trips = launch(TWO_LAKES);
    const [left, right] = [true, false].map((isLeft) => trips.boats.filter((boat) => boatPlace(boat).x < 14.5 === isLeft));
    const filled: Waters = { ...TWO_LAKES, isOpen: (x, y) => x < 14 && TWO_LAKES.isOpen(x, y) };
    trips.plan(filled);
    trips.step(FRAME);
    expect(left.every((boat) => trips.boats.includes(boat) && boatOpacity(boat, 0) === 1)).toBe(true);
    trips.step(0.6);
    for (const boat of right) expect(boatOpacity(boat, 0)).toBeLessThan(0.5);
    trips.step(1);
    expect(trips.boats).toEqual(left);

    trips.plan(TWO_LAKES);
    expect(trips.boats).toHaveLength(left.length + right.length);
    for (const boat of trips.boats.slice(left.length)) {
      expect(boatOpacity(boat, 0)).toBe(0);
      trips.step(2);
      expect(boatOpacity(boat, 0)).toBe(1);
    }
    // Nothing would ever fade while the game is paused.
    trips.plan(filled);
    trips.step(0);
    expect(trips.boats).toEqual(left);
  });

  it('gives a lake a new boat once the one whose water was taken is gone, if that one was in the way', () => {
    const lake = (from: number) => map(16, 9, (x, y) => x >= from && x < 15 && y > 0 && y < 8);
    const trips = launch(lake(1));
    const [first] = trips.boats;
    trips.plan(lake(7));
    expect(trips.boats).toEqual([first]);
    trips.step(0.5);
    expect(trips.boats).toEqual([first]);
    trips.step(0.6);
    expect(trips.boats).toHaveLength(1);
    expect(trips.boats).not.toContain(first);
    expectClear(trips, lake(7));
  });

  it('has none on a lake that freezes, before the first ice comes and until the last is gone', () => {
    const { boats } = launch({ ...map(60, 30, (x) => x !== 30), freezes: (x) => x < 30 });
    const [inland, open] = [true, false].map((freezes) => boats.filter((boat) => boat.freezes === freezes));
    expect(inland.length).toBeGreaterThan(0);
    expect(open.length).toBeGreaterThan(0);
    expect(inland.every(({ course: { points: [{ x }] } }) => x < 30)).toBe(true);
    for (const boat of inland) {
      expect(boatOpacity(boat, 0)).toBe(1);
      expect(boatOpacity(boat, FREEZE.from / 2)).toBeCloseTo(0.5);
      for (const snow of [FREEZE.from, 0.5, 1]) expect(boatOpacity(boat, snow)).toBe(0);
    }
    for (const boat of open) expect(boatOpacity(boat, FREEZE.from)).toBe(boat.number % 2 === 0 ? 1 : 1 - FREEZE.from);
  });

  it('knows anew which lakes freeze when the land changes', () => {
    const one = map(30, 14, (x) => x > 0 && x < 29);
    const trips = launch({ ...one, freezes: () => true });
    trips.plan(one);
    expect(trips.boats.every(({ freezes }) => !freezes)).toBe(true);
  });

  it('leaves half of the others ashore in winter', () => {
    const { boats } = launch(map(60, 30, (x) => x !== 30));
    expect(boats).toHaveLength(4);
    expect(boats.map((boat) => boatOpacity(boat, 1))).toEqual([1, 0, 1, 0]);
    expect(boats.map((boat) => boatOpacity(boat, 0.5))).toEqual([1, 0.5, 1, 0.5]);
  });
});
