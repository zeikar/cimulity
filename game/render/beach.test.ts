import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../core/Building';
import { createTile, TileType } from '../core/Tile';
import { World } from '../core/World';
import { beachOpacity, beachPlaces, beachesOf, type BeachPlace } from './beach';
import { jettiesOf, landingsOf } from './jetties';

const SIZE = 60;
const beachesIn = (world: World): BeachPlace[] => beachesOf(world, beachPlaces(world));
/** A square lake: the beach is the ring of tiles 9 and 50, open water lies within. `step`: height of the land. */
function lakeWorld(step = 1): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, Math.min(x, y) >= 10 && Math.max(x, y) <= 50 ? 0 : step);
  return world;
}
function build(world: World, x: number, y: number, type: BuildingType = 'residential', abandoned = false): void {
  world.getMap().setTile(x, y, createTile(x, y, `zone_${type}` as TileType));
  world.getMap().getBuildings().addBuilding({ type, footprint: [{ x, y }], anchor: { x, y }, level: 1, density: 0, age: 0, abandoned, frontage: 'S', structureRect: { x, y, w: 1, h: 1 } });
}
/** Homes all round, `back` tiles behind the beach. */
function homesRound(world: World, back = 2, type?: BuildingType, abandoned?: boolean): World {
  for (let i = 10; i < 50; i++) for (const [x, y] of [[i, 9 - back], [i, 50 + back], [9 - back, i], [50 + back, i]]) build(world, x, y, type, abandoned);
  return world;
}
const key = ({ x, y }: { x: number; y: number }) => `${x},${y}`;
const ahead = ({ x, y, way }: Pick<BeachPlace, 'x' | 'y' | 'way'>) => ({ x: x + way.x, y: y + way.y });

describe('beachesOf', () => {
  it('has every kind, and snowmen, on the shores of a lake, each before open water and never two side by side', () => {
    const world = homesRound(lakeWorld());
    const beaches = beachesIn(world);
    expect(new Set(beaches.map(({ way }) => key(way))).size).toBe(4);
    expect(new Set(beaches.map(({ kind }) => kind)).size).toBe(5);
    // Each where there is something in summer too.
    const summer = beaches.filter(({ kind }) => kind !== 'snowman');
    expect(new Set(beaches.map(key)).size).toBe(summer.length);
    for (const place of beaches) {
      expect([place.x, place.y].filter((at) => at === 9 || at === 50)).toHaveLength(1);
      expect(Object.values(world.getTerrain().getTileCornerHeights(ahead(place).x, ahead(place).y))).toEqual([0, 0, 0, 0]);
      expect(beaches.filter((other) => Math.abs(other.x - place.x) + Math.abs(other.y - place.y) === 1)).toEqual([]);
      expect(place.turn).toBeGreaterThanOrEqual(0);
      expect(place.turn).toBeLessThanOrEqual(1);
    }
    expect(summer.length).toBeGreaterThan(160 / 8);
    expect(summer.length).toBeLessThan(160 / 2);
  });

  it('leaves the jetties their places, and the water before them', () => {
    const world = homesRound(lakeWorld());
    const jetties = jettiesOf(world, landingsOf(world));
    const used = new Set(jetties.flatMap((jetty) => [jetty, ahead(jetty)].map(key)));
    expect(jetties.length).toBeGreaterThan(10);
    for (const place of beachesIn(world)) expect([place, ahead(place)].map(key).filter((tile) => used.has(tile))).toEqual([]);
  });

  it('needs somebody living within five tiles', () => {
    const count = (world: World) => beachesIn(world).length;
    expect(count(lakeWorld())).toBe(0);
    expect(count(homesRound(lakeWorld(), 5))).toBe(count(homesRound(lakeWorld())));
    expect(count(homesRound(lakeWorld(), 6))).toBe(0);
    expect(count(homesRound(lakeWorld(), 2, 'commercial'))).toBe(0);
    expect(count(homesRound(lakeWorld(), 2, 'residential', true))).toBe(0);
  });

  it('stays away from what is built, and comes back when that is gone', () => {
    const world = homesRound(lakeWorld());
    const all = beachesIn(world), [first] = all, others = all.filter((place) => key(place) !== key(first));
    const behind = { x: first.x - first.way.x, y: first.y - first.way.y };
    const [map, rails] = [world.getMap(), world.getRails()];
    for (const tile of [first, ahead(first)]) {
      map.setTile(tile.x, tile.y, createTile(tile.x, tile.y, TileType.ROAD));
      expect(beachesIn(world)).toEqual(others);
      map.setTile(tile.x, tile.y, createTile(tile.x, tile.y, TileType.GRASS));
      rails.set(tile.x, tile.y, true);
      expect(beachesIn(world)).toEqual(others);
      rails.set(tile.x, tile.y, false);
    }
    const park = world.getStructureMap().addStructure({ type: 'park', footprint: [behind], anchor: behind })!;
    expect(beachesIn(world)).toEqual(others);
    world.getStructureMap().removeStructure(park.id);
    expect(beachesIn(world)).toEqual(all);
    build(world, behind.x, behind.y);
    expect(beachesIn(world)).toEqual(others);
  });

  it('lies on gentle and on steep shores, but on no cliff and on no beach that leans', () => {
    const rises = (world: World) => new Set(beachesIn(homesRound(world)).map(({ rise }) => rise));
    expect(rises(lakeWorld(1))).toEqual(new Set([1]));
    expect(rises(lakeWorld(2))).toEqual(new Set([2]));
    expect(rises(lakeWorld(3))).toEqual(new Set());
    const leaning = lakeWorld();
    for (let i = 0; i <= SIZE; i += 2) for (const [x, y] of [[i, 9], [i, 51], [9, i], [51, i]]) leaning.getTerrain().unsafeSetVertexHeight(x, y, 2);
    expect(rises(leaning)).toEqual(new Set());
  });

  it('has none on a stream without open water', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, 20, 0);
    for (let x = 0; x < SIZE; x++) build(world, x, 17);
    expect(beachesIn(world)).toEqual([]);
  });
});

describe('beachOpacity', () => {
  const NOON = { hour: 12, summer: 1, winter: 0, rain: 0 };
  const TURNS = [0, 0.3, 0.7, 1];
  const all = (now: Partial<typeof NOON>) => TURNS.map((turn) => beachOpacity({ kind: 'parasol', turn }, { ...NOON, ...now }));

  it('is there on a dry day in summer, from the hour in which a city is opened, and at no other time', () => {
    for (const hour of [8, 12, 17]) expect(all({ hour })).toEqual([1, 1, 1, 1]);
    for (const now of [{ hour: 0 }, { hour: 6.5 }, { hour: 18.6 }, { hour: 23 }, { summer: 0 }, { summer: 0.5 }, { rain: 0.5 }, { rain: 1 }]) expect(all(now)).toEqual([0, 0, 0, 0]);
  });

  it('comes and goes one after the other', () => {
    for (const now of [{ hour: 7.3 }, { hour: 17.9 }, { summer: 0.75 }, { rain: 0.17 }]) expect(new Set(all(now))).toEqual(new Set([0, 1]));
  });

  it('has the snowmen in winter at every hour, and one after the other on the way there', () => {
    const snowmen = (winter: number, now: Partial<typeof NOON> = {}) => TURNS.map((turn) => beachOpacity({ kind: 'snowman', turn }, { ...NOON, summer: 0, ...now, winter }));
    for (const now of [{}, { hour: 0 }, { rain: 1 }]) expect(snowmen(1, now)).toEqual([1, 1, 1, 1]);
    for (const winter of [0, 0.2, 0.5]) expect(snowmen(winter)).toEqual([0, 0, 0, 0]);
    expect(new Set(snowmen(0.75))).toEqual(new Set([0, 1]));
  });
});
