import { describe, expect, it } from 'vitest';
import type { Building } from '../core/Building';
import type { Rect } from '../core/buildingFootprint';
import { structureFootprintSize, type StructureType } from '../core/StructureMap';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { SIGHTS, buildingNameAt, losesNameNext, sightTiles, sightsOf, towerSight, type Sight } from './sights';
import { towerForms } from './towerForms';
import { FACTORIES, FORMS, GARDEN_TOWER, QUARTERS, charmAt, drawZoneBuilding, tradeAt, zoneLookOf } from './visuals/polygon/zoneBuildings';
import { KETTLE, LOG, SOLAR, WHEAT } from './visuals/style/buildingColors';

const SIZE = 48;
const empty = () => new World(SIZE, SIZE, { regenerate: false });
const cells = ({ x, y, w, h }: Rect) => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
const place = (world: World, type: StructureType, x: number, y: number) =>
  world.getStructureMap().addStructure({ type, footprint: cells({ x, y, ...structureFootprintSize(type) }), anchor: { x, y } })!;
const park = (x: number, y: number, size: number): World => {
  const world = empty();
  for (const cell of cells({ x, y, w: size, h: size })) place(world, 'park', cell.x, cell.y);
  return world;
};
const shop = (world: World, rect: Rect, more: Partial<Building> = {}) =>
  world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: cells(rect), anchor: { x: rect.x, y: rect.y }, level: 5, density: 2, age: 0, abandoned: false, frontage: 'S', structureRect: rect, ...more })!;

describe('towerSight', () => {
  it('names each tower that no other looks like, and none of the four forms that stand in every quarter', () => {
    const all = Array.from({ length: GARDEN_TOWER + 1 }, (_, form) => Array.from({ length: QUARTERS }, (_, quarter) => towerSight({ form, quarter })));
    expect(all.slice(0, FORMS - 1).flat().every((sight) => sight === undefined)).toBe(true);
    const named = new Set(all.slice(FORMS - 1).flat());
    expect(named).toEqual(new Set(SIGHTS.slice(SIGHTS.indexOf('gables'))));
    expect(new Set(all[FORMS - 1]).size).toBe(QUARTERS);
  });
});

describe('buildingNameAt', () => {
  const at = { x: 8, y: 8 };
  const nameOf = (more: Partial<Building>, rect: Rect = { ...at, w: 1, h: 1 }) => {
    const world = empty();
    shop(world, rect, { density: 0, ...more });
    return buildingNameAt(world, { x: rect.x + rect.w - 1, y: rect.y });
  };

  /** What stands before or on each works and on no other: a gear is the only ring of 40 points. */
  const MARKS: Record<(typeof FACTORIES)[number], (shape: { color: number; points: readonly unknown[] }) => boolean> = {
    machine_works: ({ points }) => points.length === 40,
    brewery: ({ color }) => color === KETTLE.band,
    sawmill: ({ color }) => color === LOG.end,
    grain_mill: ({ color }) => color === WHEAT,
    assembly_plant: ({ color }) => color === SOLAR.cell,
  };

  it('names a factory by what is drawn on it, from level 4 on', () => {
    const seen = new Set<string>();
    for (const [w, h] of [[1, 1], [2, 2]]) for (const density of [0, 1, 2] as const) for (let x = 4; x < 14; x++) {
      const world = empty(), rect = { x, y: 8, w, h };
      const building = shop(world, rect, { type: 'industrial', density, level: density === 0 ? 4 : 5 });
      const { shapes } = drawZoneBuilding({ ...zoneLookOf(building), condition: 'normal' });
      const name = buildingNameAt(world, rect);
      expect(FACTORIES.filter((factory) => shapes.some(MARKS[factory])), `${x}, ${w}, ${density}`).toEqual([name]);
      seen.add(name!);
      building.level = 3;
      if (density > 0) continue;
      expect(buildingNameAt(world, rect)).toBeUndefined();
      expect(FACTORIES.filter((factory) => drawZoneBuilding({ ...zoneLookOf(building), condition: 'normal' }).shapes.some(MARKS[factory]))).toEqual([]);
    }
    expect(seen.size).toBe(FACTORIES.length);
  });

  it('names a shop by its trade, a store below level 4 as a market hall, and one of level 1 not at all', () => {
    for (const trade of ['cinema', 'hotel', 'store', 'bank'] as const) {
      const rect = { ...cells({ x: 0, y: 0, w: SIZE, h: SIZE }).find(({ x, y }) => tradeAt(x, y) === trade)!, w: 1, h: 1 };
      expect([1, 2, 3, 4, 5].map((level) => nameOf({ level }, rect))).toEqual([undefined, ...(trade === 'store' ? ['market', 'market'] : [trade, trade]), trade, trade]);
      expect(nameOf({ density: 1 }, rect)).toBe(trade);
      expect(nameOf({ level: 4, abandoned: true }, rect)).toBeUndefined();
    }
  });

  it('names a small house by what it has of its own, from level 3 on until it is a block of flats', () => {
    const type = 'residential';
    for (const charm of ['turret', 'timber', 'boat', 'winterGarden', 'ivy', 'bakery'] as const) {
      const rect = { ...cells({ x: 0, y: 0, w: SIZE, h: SIZE }).find(({ x, y }) => charmAt(x, y) === charm)!, w: 1, h: 1 };
      expect([1, 2, 3, 4, 5].map((level) => nameOf({ type, level }, rect))).toEqual([undefined, undefined, charm, charm, undefined]);
      expect(nameOf({ type, level: 4, abandoned: true }, rect)).toBeUndefined();
    }
  });

  it('knows when the next step takes the look of a building away', () => {
    const everywhere = cells({ x: 0, y: 2, w: SIZE, h: SIZE - 2 });
    const loses = (rect: Rect, more: Partial<Building>) => {
      const world = empty();
      shop(world, rect, { density: 0, ...more });
      return losesNameNext(world, rect);
    };
    const type = 'residential', house = { ...everywhere.find(({ x, y }) => charmAt(x, y) === 'boat')!, w: 1, h: 1 };
    expect([1, 2, 3, 4, 5].map((level) => loses(house, { type, level }))).toEqual([false, false, false, true, false]);
    expect(loses(house, { type, level: 4, abandoned: true })).toBe(false);
    // On a lot three deep it covers a second tile before it gains a level.
    const deep = { ...house, y: house.y - 2, h: 3 };
    expect([3, 4].map((level) => loses(deep, { type, level, structureRect: house }))).toEqual([true, true]);
    const shopOf = (trade: string) => ({ ...everywhere.find(({ x, y }) => tradeAt(x, y) === trade)!, w: 1, h: 1 });
    expect([1, 2, 3, 4, 5].map((level) => loses(shopOf('store'), { level })), 'a market hall').toEqual([false, false, true, false, false]);
    expect([1, 2, 3, 4, 5].some((level) => loses(shopOf('cinema'), { level }) || loses(house, { type: 'industrial', level }))).toBe(false);
    expect(losesNameNext(empty(), at)).toBe(false);
  });

  it('names no ordinary shop, no ordinary home, no abandoned factory and no empty tile', () => {
    const plain = cells({ x: 0, y: 0, w: SIZE, h: SIZE }).find(({ x, y }) => tradeAt(x, y) === undefined)!;
    expect(nameOf({ level: 4 }, { ...plain, w: 1, h: 1 })).toBeUndefined();
    for (const density of [0, 1, 2] as const) expect(nameOf({ type: 'residential', density }, { ...at, w: 2, h: 2 })).toBeUndefined();
    expect(nameOf({ type: 'industrial', abandoned: true })).toBeUndefined();
    expect(buildingNameAt(empty(), at)).toBeUndefined();
  });

  it('names each skyscraper as the tower that stands there, not as its place alone would have it', () => {
    const world = empty();
    for (let y = 0; y < SIZE; y += 4) for (let x = 0; x < SIZE; x += 4) shop(world, { x, y, w: 3, h: 3 });
    const forms = towerForms(world);
    const alone = [];
    for (const building of world.getMap().getBuildings().iterBuildings()) {
      const { quarter, form } = zoneLookOf(building);
      const name = buildingNameAt(world, building.structureRect);
      expect(name).toBe(towerSight({ quarter, form: forms.get(building.id)! }));
      alone.push(towerSight({ quarter, form }) === name);
    }
    expect(alone).toContain(false);
  });
});

describe('sightTiles', () => {
  const inOrder = (tiles: ReadonlyArray<{ x: number; y: number }>) => [...tiles].sort((a, b) => a.y - b.y || a.x - b.x);

  it('are those of a whole park scene', () => {
    const world = park(6, 6, 6);
    const { x, y } = sightsOf(world).get('lake')!;
    expect(sightTiles(world, { x, y })).toEqual(cells({ x: x - 1, y: y - 1, w: 3, h: 3 }));
  });

  it('are those of a whole bridge', () => {
    const world = empty();
    for (let y = 0; y <= SIZE; y++) for (let x = 6; x < 13; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    for (let x = 0; x < 30; x++) world.getMap().setTile(x, 10, createTile(x, 10, TileType.ROAD));
    expect(inOrder(sightTiles(world, sightsOf(world).get('cable-stayed')!))).toEqual(cells({ x: 5, y: 10, w: 8, h: 1 }));
  });

  it('are the lot of a building, what is placed, or the tile itself', () => {
    const world = empty();
    place(world, 'harbour', 3, 4);
    shop(world, { x: 20, y: 2, w: 2, h: 3 });
    expect(sightTiles(world, { x: 4, y: 5 })).toEqual(cells({ x: 3, y: 4, w: 3, h: 3 }));
    expect(sightTiles(world, { x: 20, y: 2 })).toEqual(cells({ x: 20, y: 2, w: 2, h: 3 }));
    expect(sightTiles(world, { x: 30, y: 30 })).toEqual([{ x: 30, y: 30 }]);
  });
});

describe('sightsOf', () => {
  it('finds none in an empty city', () => {
    expect(sightsOf(empty()).size).toBe(0);
  });

  it('finds what is placed, in its middle, and only for as long as it stands', () => {
    const world = empty();
    const harbour = place(world, 'harbour', 3, 4);
    place(world, 'airport', 10, 10);
    place(world, 'hospital', 30, 30);
    expect([...sightsOf(world)]).toEqual([['harbour', { x: 4, y: 5 }], ['airport', { x: 12, y: 12 }]]);
    world.getStructureMap().removeStructure(harbour.id);
    expect([...sightsOf(world).keys()]).toEqual(['airport']);
  });

  it('finds a long bridge by its kind, in its middle', () => {
    const world = empty();
    for (let y = 0; y <= SIZE; y++) for (let x = 6; x < 13; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    for (let x = 0; x < 30; x++) world.getMap().setTile(x, 10, createTile(x, 10, TileType.ROAD));
    expect([...sightsOf(world)]).toEqual([['cable-stayed', { x: 9, y: 10 }]]);
  });

  it('finds a fair in some parks of 2 by 2 tiles, and a great lake in most of 6 by 6', () => {
    const has = (sight: Sight, size: number) => Array.from({ length: 100 }, (_, i) => sightsOf(park(4 + (i % 10), 4 + Math.floor(i / 10), size)).has(sight)).filter(Boolean).length;
    expect(has('fair', 2)).toBeGreaterThan(10);
    expect(has('lake', 2)).toBe(0);
    expect(has('lake', 6)).toBeGreaterThan(80);
  });

  it('finds the shops that one can name, but no market hall as a department store', () => {
    const at = (trade: string) => cells({ x: 0, y: 0, w: SIZE, h: SIZE }).find(({ x, y }) => tradeAt(x, y) === trade)!;
    for (const trade of ['cinema', 'hotel', 'store', 'bank'] as const) {
      const world = empty();
      const building = shop(world, { ...at(trade), w: 1, h: 1 }, { level: 3, density: 0 });
      const { x, y } = building.structureRect;
      expect([...sightsOf(world)]).toEqual(trade === 'store' ? [] : [[trade, { x, y }]]);
      building.level = 4;
      expect([...sightsOf(world)]).toEqual([[trade, { x, y }]]);
      building.abandoned = true;
      expect(sightsOf(world).size).toBe(0);
    }
  });

  it('finds the towers of the largest land, first the one with the lanterns', () => {
    const world = empty();
    shop(world, { x: 2, y: 2, w: 4, h: 3 });
    expect([...sightsOf(world)]).toEqual([['twins', { x: 2, y: 2 }]]);
    shop(world, { x: 20, y: 2, w: 3, h: 4 });
    expect([...sightsOf(world)].at(-1)).toEqual(['garden_tower', { x: 20, y: 2 }]);
  });

  it('finds every form in a city of many towers on 3 by 3 tiles', () => {
    const world = empty();
    for (let y = 0; y < SIZE; y += 4) for (let x = 0; x < SIZE; x += 4) shop(world, { x, y, w: 3, h: 3 });
    const found = sightsOf(world);
    expect(SIGHTS.slice(SIGHTS.indexOf('gables'), SIGHTS.indexOf('twins')).filter((sight) => !found.has(sight))).toEqual([]);
  });
});
