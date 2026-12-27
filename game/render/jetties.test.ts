import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../core/Building';
import { createTile, TileType } from '../core/Tile';
import { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { BOATS, jettiesOf, jettyShapes, landingsOf, type Jetty } from './jetties';
import { CLEAR } from './life/boatTrips';
import { fracToLocal } from './visuals/polygon/massingGeometry';

const SIZE = 40;
const jettiesIn = (world: World): Jetty[] => jettiesOf(world, landingsOf(world));
/** A square lake: the beach is the ring of tiles 9 and 30, open water lies within. */
function lakeWorld(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = 10; y <= 30; y++) for (let x = 10; x <= 30; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
  return world;
}
function build(world: World, x: number, y: number, type: BuildingType = 'residential', abandoned = false): void {
  world.getMap().setTile(x, y, createTile(x, y, `zone_${type}` as TileType));
  world.getMap().getBuildings().addBuilding({ type, footprint: [{ x, y }], anchor: { x, y }, level: 1, density: 0, age: 0, abandoned, frontage: 'S', structureRect: { x, y, w: 1, h: 1 } });
}
/** Homes all round, `back` tiles behind the beach. */
function homesRound(world: World, back = 1, type?: BuildingType, abandoned?: boolean): World {
  for (let i = 10; i < 30; i++) for (const [x, y] of [[i, 9 - back], [i, 30 + back], [9 - back, i], [30 + back, i]]) build(world, x, y, type, abandoned);
  return world;
}

describe('jettiesOf', () => {
  it('has some on every shore, each from the beach straight to open water, and never two side by side', () => {
    const world = homesRound(lakeWorld());
    const jetties = jettiesIn(world);
    expect(new Set(jetties.map(({ way }) => `${way.x},${way.y}`)).size).toBe(4);
    for (const { x, y, way } of jetties) {
      expect([x, y].filter((at) => at === 9 || at === 30)).toHaveLength(1);
      expect(Object.values(world.getTerrain().getTileCornerHeights(x + way.x, y + way.y))).toEqual([0, 0, 0, 0]);
      expect(jetties.filter((other) => Math.abs(other.x - x) + Math.abs(other.y - y) === 1)).toEqual([]);
    }
    expect(jetties.length).toBeLessThan(80 / 2);
  });

  it('needs people within three tiles behind the beach', () => {
    const count = (world: World) => jettiesIn(world).length;
    expect(count(lakeWorld())).toBe(0);
    expect(count(homesRound(lakeWorld(), 3))).toBe(count(homesRound(lakeWorld())));
    expect(count(homesRound(lakeWorld(), 4))).toBe(0);
    expect(count(homesRound(lakeWorld(), 1, 'industrial'))).toBe(0);
    expect(count(homesRound(lakeWorld(), 1, 'residential', true))).toBe(0);
    // Something else that stands between them and the water, but not a street.
    expect(count(homesRound(homesRound(lakeWorld(), 2), 1, 'commercial'))).toBe(0);
    const street = homesRound(lakeWorld(), 2);
    for (let i = 10; i < 30; i++) for (const [x, y] of [[i, 8], [i, 31], [8, i], [31, i]]) street.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    expect(count(street)).toBe(count(homesRound(lakeWorld())));
  });

  it('leaves room for bridges, dams and tracks, and stands on no beach that holds something else', () => {
    const world = homesRound(lakeWorld());
    const all = jettiesIn(world);
    const { x, y, way } = all[0];
    const beside = { x: x - way.y, y: y + way.x };
    const others = all.slice(1);
    for (const tile of [beside, { x: beside.x + way.x, y: beside.y + way.y }]) {
      for (const type of [TileType.ROAD, TileType.HYDRO_DAM]) {
        world.getMap().setTile(tile.x, tile.y, createTile(tile.x, tile.y, type));
        expect(jettiesIn(world)).toEqual(others);
      }
      world.getMap().setTile(tile.x, tile.y, createTile(tile.x, tile.y, TileType.GRASS));
      world.getRails().set(tile.x, tile.y, true);
      expect(jettiesIn(world)).toEqual(others);
      world.getRails().set(tile.x, tile.y, false);
    }
    expect(jettiesIn(world)).toEqual(all);
  });

  it('has one at most on each tile of open water, also in the corners and narrows of a lake', () => {
    const targets = (jetties: readonly Jetty[]) => jetties.map(({ x, y, way }) => `${x + way.x},${y + way.y}`);
    let shared = 0;
    for (let size = 1; size <= 12; size++) for (let from = 8; from < 14; from++) {
      const world = new World(SIZE, SIZE, { regenerate: false });
      for (let y = from; y <= from + size; y++) for (let x = from; x <= from + size; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
      for (let i = from; i < from + size; i++) for (const [x, y] of [[i, from - 2], [i, from + size + 1], [from - 2, i], [from + size + 1, i]]) build(world, x, y);
      const landings = targets(landingsOf(world));
      const all = targets(jettiesIn(world));
      shared += landings.length - new Set(landings).size;
      expect([...new Set(landings)].sort()).toEqual([...all].sort());
    }
    expect(shared).toBeGreaterThan(0);
  });

  it('has none on a stream without open water', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, 20, 0);
    for (let x = 0; x < SIZE; x++) build(world, x, 18);
    expect(jettiesIn(world)).toEqual([]);
  });
});

describe('jettyShapes', () => {
  const WAYS: TileCoord[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];

  it('stays on its two tiles, away from the sailing boats, and shows its boat from every side', () => {
    for (const way of WAYS) for (const boat of BOATS.keys()) {
      const shapes = jettyShapes(way, boat);
      expect(shapes.some(({ color, outline }) => color === BOATS[boat] && outline)).toBe(true);
      // On the ground: how far each point is from the middle of the beach tile, along the way and across it.
      const [zero, along, across] = [fracToLocal(0.5, 0.5, 0), fracToLocal(way.x, way.y, 0), fracToLocal(-way.y, way.x, 0)];
      const ground = shapes.filter(({ alpha, line }) => alpha === 0.2 && line === undefined).flatMap(({ points }) => points).map((p) => {
        const [dx, dy, det] = [p.x - zero.x, p.y - zero.y, along.x * across.y - along.y * across.x];
        return { ahead: (dx * across.y - dy * across.x) / det, beside: (along.x * dy - along.y * dx) / det };
      });
      expect(ground.length).toBeGreaterThan(8);
      for (const { ahead, beside } of ground) {
        expect(ahead).toBeLessThan(0.5 + CLEAR - 0.35);
        expect(Math.abs(beside)).toBeLessThan(0.5);
      }
    }
  });
});
