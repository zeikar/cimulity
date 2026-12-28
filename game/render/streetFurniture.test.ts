import { describe, expect, it } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { streetFurniture } from './streetFurniture';

/** A street along y = 8 with shops on the west half of its north side, meadows elsewhere. */
function street(): World {
  const world = new World(20, 20, { regenerate: false });
  const map = world.getMap();
  for (let x = 0; x < 20; x++) map.setTile(x, 8, createTile(x, 8, TileType.ROAD));
  for (let x = 1; x < 9; x++) {
    map.setTile(x, 7, createTile(x, 7, TileType.ZONE_COMMERCIAL));
    map.getBuildings().addBuilding({ type: 'commercial', footprint: [{ x, y: 7 }], anchor: { x, y: 7 }, level: 2, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 7, w: 1, h: 1 } });
  }
  return world;
}

describe('streetFurniture', () => {
  it('stands on the pavement of streets in town, never on the asphalt', () => {
    const at = streetFurniture(street());
    const all = Array.from({ length: 8 }, (_, i) => at(i + 1, 8));
    expect(all.every((things) => things !== null)).toBe(true);
    expect(new Set(all.flatMap((things) => things!.map(({ kind }) => kind))).has('lamp')).toBe(true);
    for (const { v } of all.flatMap((things) => things!)) expect(Math.abs(v - 0.5)).toBeGreaterThan(0.28);
  });

  it('is nowhere without a pavement: beside a road, along one through the land, and on a track', () => {
    const world = street();
    expect([streetFurniture(world)(4, 7), streetFurniture(world)(-1, 8), streetFurniture(world)(16, 8)]).toEqual([null, null, null]);
    world.getRails().set(4, 8, true);
    expect(streetFurniture(world)(4, 8)).toBeNull();
  });

  it.each(['getBusStops', 'getEntrances'] as const)('leaves the pavement to what %s has, which is still one', (layer) => {
    const world = street();
    const x = Array.from({ length: 8 }, (_, i) => i + 1).find((at) => streetFurniture(world)(at, 8)?.some(({ kind }) => kind === 'lamp'))!;
    world[layer]().set(x, 8, true);
    expect(streetFurniture(world)(x, 8)).toEqual([]);
  });
});
