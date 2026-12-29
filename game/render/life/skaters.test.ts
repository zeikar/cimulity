import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../../core/Building';
import { TileType, createTile } from '../../core/Tile';
import { World } from '../../core/World';
import { jettiesOf, landingsOf } from '../jetties';
import { parkPlans } from '../visuals/polygon/parkPlan';
import { PARK_TILE, iceOf, isSkating, parkRinksOf, rinksOf, skaterOpacity, skatersOn, type Rink } from './skaters';

const SIZE = 60;
const NOON = { hour: 12, snow: 1 };
const rinksIn = (world: World): Rink[] => rinksOf(world, iceOf(world));
/** A square lake: all of tiles 10 to 49 is water. `toEdge`: a river joins it to the edge of the map. */
function lakeWorld(toEdge = false): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) {
    const isWet = (Math.min(x, y) >= 10 && Math.max(x, y) <= 50) || (toEdge && x < 10 && y > 28 && y < 32);
    world.getTerrain().unsafeSetVertexHeight(x, y, isWet ? 0 : 1);
  }
  return world;
}
function build(world: World, x: number, y: number, type: BuildingType = 'residential', abandoned = false): void {
  world.getMap().setTile(x, y, createTile(x, y, `zone_${type}` as TileType));
  world.getMap().getBuildings().addBuilding({ type, footprint: [{ x, y }], anchor: { x, y }, level: 1, density: 0, age: 0, abandoned, frontage: 'S', structureRect: { x, y, w: 1, h: 1 } });
}
function homesRound(world: World, type?: BuildingType, abandoned?: boolean): World {
  for (let i = 10; i < 50; i++) for (const [x, y] of [[i, 7], [i, 52], [7, i], [52, i]]) build(world, x, y, type, abandoned);
  return world;
}
/** Everybody's places all the way round. */
const places = (rink: Rink) => Array.from({ length: 60 }, (_, i) => skatersOn(rink, i * 0.7, NOON).map(({ at }) => at));

describe('rinksOf', () => {
  it('has two to four on each round, on the ice of a lake near homes, away from its shore and from each other', () => {
    const rinks = rinksIn(homesRound(lakeWorld()));
    expect(rinks.length).toBeGreaterThan(5);
    for (const rink of rinks) {
      expect(rink.skaters).toBeGreaterThanOrEqual(2);
      expect(rink.skaters).toBeLessThanOrEqual(4);
      for (const now of places(rink)) now.forEach((at, i) => {
        expect(Math.min(at.x, at.y)).toBeGreaterThan(10);
        expect(Math.max(at.x, at.y)).toBeLessThan(50);
        expect(Math.hypot(at.dir.x, at.dir.y)).toBeCloseTo(1);
        for (const other of now.slice(i + 1)) expect(Math.hypot(at.x - other.x, at.y - other.y)).toBeGreaterThan(1);
      });
    }
  });

  it('needs somebody living near', () => {
    expect(rinksIn(lakeWorld())).toEqual([]);
    expect(rinksIn(homesRound(lakeWorld(), 'industrial'))).toEqual([]);
    expect(rinksIn(homesRound(lakeWorld(), 'residential', true))).toEqual([]);
    const world = lakeWorld();
    for (let x = 26; x < 35; x++) build(world, x, 8);
    const near = rinksIn(world);
    expect(near.length).toBeGreaterThan(0);
    for (const { course } of near) expect(Math.min(...course.points.map(({ x, y }) => Math.hypot(Math.max(0, 26 - x, x - 35), y - 8)))).toBeLessThan(9);
  });

  it('leaves water alone that does not freeze', () => {
    expect(iceOf(lakeWorld(true)).places).toEqual([]);
    expect(rinksIn(homesRound(lakeWorld(true)))).toEqual([]);
  });

  it('goes round jetties, tracks and bridges', () => {
    const world = homesRound(lakeWorld());
    const free = rinksIn(world);
    const jetties = jettiesOf(world, landingsOf(world));
    expect(jetties.length).toBeGreaterThan(10);
    // Of the planks: on the tile of the beach and a little out on the water.
    for (const { course } of free) for (const { x, y } of course.points) for (const jetty of jetties) {
      expect(Math.hypot(x - jetty.x - 0.5 - jetty.way.x * 0.7, y - jetty.y - 0.5 - jetty.way.y * 0.7)).toBeGreaterThan(0.4);
    }
    const [first] = free;
    const built = first.course.points.filter((_, i) => i % 24 === 0).map(({ x, y }) => ({ x: Math.floor(x), y: Math.floor(y) }));
    world.getRails().set(built[0].x, built[0].y, true);
    for (const { x, y } of built.slice(1)) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    const now = rinksIn(world);
    expect(now).not.toEqual(free);
    const tiles = new Set(now.flatMap(({ course }) => course.points.map(({ x, y }) => `${Math.floor(x)},${Math.floor(y)}`)));
    for (const { x, y } of built) expect(tiles.has(`${x},${y}`)).toBe(false);
  });

  it('is the same every time', () => {
    expect(rinksIn(homesRound(lakeWorld()))).toEqual(rinksIn(homesRound(lakeWorld())));
  });
});

describe('parkRinksOf', () => {
  const tiles = (size: number) => Array.from({ length: size * size }, (_, i) => ({ id: i + 1, x: 20 + (i % size), y: 20 + Math.floor(i / size) }));
  const plansOf = (size: number) => parkPlans(tiles(size), () => 1);

  it('has one with two on every great lake, and none on other lakes', () => {
    const great = [...plansOf(7).values()].filter(({ look, part }) => look === 'lake' && part?.size === 3);
    expect(great.length).toBeGreaterThan(0);
    expect(great.length % 9).toBe(0);
    const rinks = parkRinksOf(plansOf(7));
    expect(rinks).toHaveLength(great.length / 9);
    expect(rinks[0].skaters).toBe(2);
    expect({ x: rinks[0].x, y: rinks[0].y }).toEqual({ x: Math.min(...great.map(({ x }) => x)), y: Math.min(...great.map(({ y }) => y)) });
    expect(parkRinksOf(plansOf(2))).toEqual([]);
  });

  it('stays on one tile, between the shore and the island', () => {
    const [rink] = parkRinksOf(plansOf(7));
    for (const now of places(rink)) {
      for (const { x, y } of now) {
        expect({ x: Math.floor(x), y: Math.floor(y) }).toEqual(PARK_TILE);
        const far = Math.hypot(x - 1.5, y - 1.5);
        expect(far).toBeGreaterThan(0.6);
        expect(far).toBeLessThan(1.12);
      }
      expect(Math.hypot(now[0].x - now[1].x, now[0].y - now[1].y)).toBeGreaterThan(0.3);
    }
  });
});

describe('skaterOpacity', () => {
  const all = (now: Partial<typeof NOON>) => [0, 1, 2, 3].map((i) => skaterOpacity(i, { ...NOON, ...now }));

  it('has them by day, one after the other', () => {
    expect(all({})).toEqual([1, 1, 1, 1]);
    for (const hour of [0, 6.9, 19.5, 23]) expect(all({ hour })).toEqual([0, 0, 0, 0]);
    expect(all({ hour: 7.4 })).toEqual([1, 1, 0, 0]);
    expect(all({ hour: 18.7 })).toEqual([0, 0, 1, 1]);
  });

  it('has them only while all of the ice holds', () => {
    for (const snow of [0, 0.5, 0.9]) {
      expect(all({ snow })).toEqual([0, 0, 0, 0]);
      expect(isSkating(snow)).toBe(false);
    }
    expect(isSkating(1)).toBe(true);
  });
});
