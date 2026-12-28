/** How whole blocks and cities join, where every building has all it needs: only the rules of joining decide. */

import { describe, expect, it, vi } from 'vitest';
import { World, ZONE_GROWTH_INTERVAL } from './World';
import type { Building } from './Building';
import { lotBboxOf } from './buildingFootprint';
import { ZONE_MAX_LEVEL } from './growthConstants';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';
import { TileType, createTile } from './Tile';
import { footprintCells } from './zoneGrowth';

function provide(world: World, demand: number): World {
  for (const cover of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) vi.spyOn(cover, 'getCoverage').mockReturnValue(255);
  vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
  vi.spyOn(world.getWaterMap(), 'isWatered').mockReturnValue(true);
  vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(1);
  vi.spyOn(world.getLandValue(), 'getValueBeforeLosses').mockReturnValue(1);
  vi.spyOn(world, 'getDemand').mockReturnValue({ residential: demand, commercial: demand, industrial: demand });
  return world;
}

/** `across` by `down` blocks of `w` by `h` tiles zoned for shops, with a street round each. */
function shops([across, down]: [number, number], [w, h]: [number, number], demand = 1): World {
  const world = new World(across * (w + 1) + 4, down * (h + 1) + 4, { regenerate: false });
  for (let y = 0; y <= down * (h + 1); y++) {
    for (let x = 0; x <= across * (w + 1); x++) world.getMap().setTile(x, y + 3, createTile(x, y + 3, x % (w + 1) === 0 || y % (h + 1) === 0 ? TileType.ROAD : TileType.ZONE_COMMERCIAL));
  }
  const plant = footprintCells({ x: 0, y: 0, w: 3, h: 3 });
  for (const { x, y } of plant) world.getMap().setTile(x, y, createTile(x, y, TileType.FUSION_PLANT));
  expect(world.getStructureMap().addStructure({ type: 'fusion_plant', anchor: plant[0], footprint: plant })).not.toBeNull();
  return provide(world, demand);
}

const all = (world: World) => world.getMap().getBuildings().getAllBuildings();
const size = ({ structureRect: { w, h } }: Building) => `${Math.max(w, h)}x${Math.min(w, h)}`;

function pass(world: World, passes = 1): void {
  for (let i = 0; i < passes * ZONE_GROWTH_INTERVAL; i++) {
    world.setMoney(1e7);
    world.tick();
  }
}

/** Shops as they first come, one for every street side, but fully grown. */
function grown(across: number, down: number, block: [number, number], demand: number, age: number): World {
  const world = shops([across, down], block, demand);
  pass(world);
  for (const shop of all(world)) Object.assign(shop, { level: ZONE_MAX_LEVEL, density: 1, age });
  return world;
}

describe('a block with all it needs', () => {
  it.each([[2, 4], [2, 6], [2, 8], [4, 4], [4, 5]] as [number, number][])('of %i by %i tiles gets a high-rise from empty land', (w, h) => {
    const world = shops([1, 1], [w, h]);
    pass(world, 150);
    const towers = all(world).filter(({ density }) => density === 2);
    expect(towers.length).toBeGreaterThan(0);
    for (const tower of towers) expect(['3x2', '3x3']).toContain(size(tower));
    if (w === 4 && h === 4) expect(all(world).length, 'smaller buildings beside them').toBeGreaterThan(towers.length);
  });

  it('keeps land for a high-rise together while one of its buildings still waits', () => {
    const world = grown(1, 1, [3, 2], 1, 100);
    const shopsThere = all(world);
    expect(shopsThere.map(size)).toEqual(Array(6).fill('1x1'));
    shopsThere[5].age = 0;
    let passes = 0;
    for (; all(world).length === 6 && passes < 20; passes++) pass(world);
    expect(all(world).map(size)).toEqual(['3x2']);
    expect(passes).toBeGreaterThan(1);
  });

  it('does not keep land that is too small for a high-rise', () => {
    const world = grown(1, 1, [2, 2], 1, 100);
    all(world)[3].age = 0;
    pass(world);
    expect(all(world).map(size)).toContain('2x1');
  });

  it('does not let land for a high-rise wait for larger land', () => {
    const world = grown(1, 1, [3, 3], 1, 100);
    Object.assign(world.getMap().getBuildings().getBuildingAt(1, 6)!, { age: 0 });
    pass(world);
    expect(all(world).map(size)).toContain('3x2');
  });

  it.each([
    ['demand is weak', 0.05, { age: 0 }, TileType.ZONE_COMMERCIAL],
    ['the one that is missing is not fully grown', 1, { level: 4, age: 0 }, TileType.ZONE_COMMERCIAL],
    ['the one that is missing is of another use', 1, { type: 'industrial', age: 0 }, TileType.ZONE_INDUSTRIAL],
  ] as const)('waits for nobody where %s', (_, demand, change, zone) => {
    const world = grown(1, 1, [3, 2], demand, 100);
    const last = all(world)[5];
    Object.assign(last, change);
    world.getMap().setTile(last.anchor.x, last.anchor.y, createTile(last.anchor.x, last.anchor.y, zone));
    pass(world);
    expect(all(world).length).toBeLessThan(6);
    expect(all(world).map(size)).not.toContain('3x2');
  });
});

describe('a city where everybody may join at once', () => {
  /** 60 blocks that each could be one high-rise, in 10 rows of 6: 360 shops, so four joins a pass. */
  const waiting = () => grown(6, 10, [3, 2], 1, 100);
  const joined = (world: World) => all(world).filter((shop) => size(shop) !== '1x1');
  /** What stands, wherever it is in memory. */
  const plan = (world: World) => all(world).map(({ footprint, density, id }) => ({ ...lotBboxOf(footprint), density, id })).sort((a, b) => a.y - b.y || a.x - b.x);

  it('joins a few at a time, all over the map, and never on smaller land than it would have had', () => {
    const world = waiting();
    expect(all(world)).toHaveLength(360);
    const people = world.getPopulation();
    const joins: number[] = [];
    let before = 0;
    while (all(world).length > 60 && joins.length < 30) {
      pass(world);
      const now = joined(world);
      for (const shop of now) expect(size(shop)).toBe('3x2');
      joins.push(now.length - before);
      before = now.length;
      if (joins.length === 3) {
        const rows = now.map(({ anchor }) => anchor.y);
        expect(Math.max(...rows) - Math.min(...rows), 'from north to south').toBeGreaterThan(15);
      }
    }
    expect(joins.slice(0, 2)).toEqual([4, 4]);
    expect(Math.min(...joins)).toBe(3);
    expect(joins.length).toBeGreaterThanOrEqual(15);
    expect(joins.length).toBeLessThanOrEqual(20);
    expect(world.getPopulation()).toBeGreaterThanOrEqual(people);
  });

  it('goes on the same after saving and loading, and in any order in memory', () => {
    const world = waiting();
    pass(world, 3);
    const copy = new World(world.getMap().getWidth(), world.getMap().getHeight(), { regenerate: false });
    expect(deserializeWorldInto(copy, serializeWorld(world))).toBe(true);
    provide(copy, 1);
    const buildings = copy.getMap().getBuildings();
    const inOrder = buildings.iterBuildings.bind(buildings);
    vi.spyOn(buildings, 'iterBuildings').mockImplementation(() => [...inOrder()].reverse().values());
    for (const one of [world, copy]) pass(one, 5);
    expect(joined(world).length).toBeGreaterThan(20);
    expect(plan(copy)).toEqual(plan(world));
  });
});
