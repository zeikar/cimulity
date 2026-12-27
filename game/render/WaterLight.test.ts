import { Container, type Mesh } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../core/Building';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { screenToTileRaw } from './IsoTransform';
import { Turn } from './turn';
import { LAMPLIGHTS } from './visuals/style/daylight';
import { WaterLight, trailPicture, trailsOf } from './WaterLight';

const SIZE = 24;
/** Tiles of a square lake in the middle of the map, whose first and last ones are half beach. */
const [FROM, TO] = [9, 14];
const isOpen = (x: number, y: number) => [x, y].every((at) => at >= FROM && at <= TO + 1);

/** A lake with buildings on these places, all of them with power. */
function town(lots: readonly { x: number; y: number; type?: BuildingType; level?: number }[], powered = true): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = FROM; y <= TO + 1; y++) for (let x = FROM; x <= TO + 1; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
  for (const { x, y, type = 'residential', level = 4 } of lots) {
    world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({ type, footprint: [{ x, y }], anchor: { x, y }, level, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y, w: 1, h: 1 } });
  }
  world.getPowerMap().isPowered = () => powered;
  return world;
}
/** A row of homes behind the shore that is seen at the top of the lake. */
const HOMES = Array.from({ length: 6 }, (_, i) => ({ x: FROM - 2, y: FROM - 1 + i }));

describe('the light of the city on the water', () => {
  it.each([0, 1, 2, 3] as const)('lies in open water below buildings with power, after %d quarter turns', (direction) => {
    const turn = new Turn(direction, SIZE, SIZE);
    // On all four shores, so that some are at the top from every side.
    const homes = [...HOMES, ...HOMES.map(({ x, y }) => ({ x: y, y: x })), ...HOMES.map(({ x, y }) => ({ x: SIZE - 1 - x, y })), ...HOMES.map(({ x, y }) => ({ x: y, y: SIZE - 1 - x }))];
    const trails = trailsOf(seenFrom(town(homes), turn));
    expect(trails.length).toBeGreaterThan(5);
    for (const { x, y, length } of trails) for (const down of [0, length]) {
      const at = turn.corePoint(screenToTileRaw(x, y + down));
      // They stand up to 7 px beside their place.
      const water = [at.x, at.y].map((part) => Math.min(TO + 1, Math.max(FROM, part)));
      expect(isOpen(water[0], water[1])).toBe(true);
      expect(Math.hypot(water[0] - at.x, water[1] - at.y)).toBeLessThan(0.2);
    }
  });

  it('is not there without power, people or a building near the shore', () => {
    expect(trailsOf(town(HOMES, false))).toEqual([]);
    expect(trailsOf(town(HOMES.map((home) => ({ ...home, x: 0, y: home.y - 8 }))))).toEqual([]);
    const left = town(HOMES);
    for (const building of left.getMap().getBuildings().iterBuildings()) building.abandoned = true;
    expect(trailsOf(left)).toEqual([]);
  });

  it('has the colour of the lamps, one trail at a place, and is longer below higher buildings', () => {
    const colors = (type: BuildingType) => new Set(trailsOf(town(HOMES.map((lot) => ({ ...lot, type })))).map(({ color }) => color));
    expect([...colors('industrial')]).toEqual([...LAMPLIGHTS.industrial]);
    expect(colors('residential')).not.toContain(LAMPLIGHTS.industrial[0]);

    const [low, high] = [1, 5].map((level) => trailsOf(town(HOMES.map((lot) => ({ ...lot, level })))));
    const longest = (trails: typeof low) => Math.max(...trails.map(({ length }) => length));
    expect(longest(high)).toBeGreaterThan(longest(low));
    // Two rows of homes, one behind the other.
    const rows = trailsOf(town([...HOMES, ...HOMES.map(({ x, y }) => ({ x: x - 1, y: y - 1 }))]));
    expect(new Set(rows.map(({ x, y }) => `${x} ${y}`)).size).toBe(rows.length);
  });

  it('ends where a hill hides the water', () => {
    const [flat, hilly] = [1, 5].map((height) => {
      const world = town(HOMES);
      for (let y = FROM + 4; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, height);
      return trailsOf(world).reduce((sum, { length }) => sum + length, 0);
    });
    expect(flat).toBeGreaterThan(0);
    expect(hilly).toBeLessThan(flat);
  });

  it.each([['before', 2], ['behind', 0]] as const)('lies %s a bridge along the shore, %d tiles from it, and never on its deck', (side, away) => {
    const DECK_PX = 12;
    const world = town(HOMES.map((home) => ({ ...home, level: 5 })));
    const road = FROM + away;
    for (let y = FROM - 1; y <= TO + 2; y++) world.getMap().setTile(road, y, createTile(road, y, TileType.ROAD));
    const trails = trailsOf(world);
    expect(trails.length).toBeGreaterThan(2);
    for (const { x, y, length } of trails) {
      if (side === 'before') expect(screenToTileRaw(x, y + length + DECK_PX).x).toBeLessThan(road);
      else expect(screenToTileRaw(x, y).x).toBeGreaterThan(road + 1);
    }
  });

  it('starts at the drawn shore of a cape, whose corner is round', () => {
    const world = town([{ x: FROM - 2, y: FROM - 3, level: 5 }]);
    const cape = { x: FROM, y: FROM - 1 };
    for (let y = 1; y < SIZE; y++) for (let x = 1; x < SIZE; x++) if (x > cape.x || y > cape.y) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    const [start] = trailsOf(world).map(({ x, y }) => screenToTileRaw(x, y)).map(({ x, y }) => ({ x: x - cape.x, y: y - cape.y })).filter(({ x, y }) => Math.abs(x - y) < 0.25);
    expect((start.x + start.y) / 2).toBeLessThan(1);
  });

  it('is soft: clear at every edge of its picture, and bright only where it starts', () => {
    const [across, down] = [32, 96];
    for (let look = 0; look < 6; look++) {
      const light = trailPicture(look);
      const row = (y: number) => Math.max(...light.subarray(y * across, (y + 1) * across));
      for (let y = 0; y < down; y++) for (const x of [0, across - 1]) expect(light[y * across + x]).toBeLessThan(0.02);
      expect(Math.max(row(0), row(down - 1))).toBeLessThan(0.1);
      expect(Math.max(...light)).toBeLessThanOrEqual(1);
      expect(row(14)).toBeGreaterThan(2 * row(76));
    }
  });

  it('is worked out at night only, and again only for a new city', () => {
    const container = new Container();
    const water = new WaterLight(container);
    water.render(town(HOMES), 1, 0);
    expect(container.children).toHaveLength(0);
    water.render(town(HOMES), 1, 0.5);
    const [mesh] = container.children as Mesh[];
    expect(mesh.alpha).toBe(0.5);
    water.render(town(HOMES), 1, 1);
    expect(container.children).toEqual([mesh]);
    water.render(town(HOMES), 1, 0);
    expect(mesh.visible).toBe(false);
    water.render(town(HOMES, false), 2, 1);
    expect(container.children).toHaveLength(0);
    water.destroy();
  });
});
