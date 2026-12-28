/**
 * TileRenderer unit tests.
 *
 * Pixi is not available in the test environment, so we inject stub visuals
 * and a fake Container into TileRenderer via the optional registry constructor
 * parameter. The stubs record every update/mount call so we can assert that
 * terrain-elevation changes drive a re-sync.
 */

import { describe, it, expect, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import { TileRenderer, frontAt } from './TileRenderer';
import { isDevelopedLand } from './visuals/polygon/roadDrawing';
import { VisualRegistry } from './visuals/visualRegistry';
import { silhouetteOf } from './buildingPick';
import { seenFrom } from './cityView';
import { Turn } from './turn';
import { Construction } from './life/construction';
import { farFromMiddle, isInWindow, iterateVisibleTiles } from './viewportCulling';
import { World } from '../core/World';
import { TileType, createTile } from '../core/Tile';
import type { TerrainTileVisual, BuildingVisual, TileVisualInput, BuildingVisualInput } from './visuals/TileVisual';
import type { CornerHeights } from './terrain/tileCornerHeights';

// Minimal Container stub: TileRenderer only calls addChild / removeChild on the
// parent containers, and inspects nothing on the returned DisplayObjects.
function makeContainer(): Container {
  const children: Container[] = [];
  const c = {
    addChild: vi.fn((child: Container) => { children.push(child); return child; }),
    removeChild: vi.fn((child: Container) => {
      const i = children.indexOf(child);
      if (i !== -1) children.splice(i, 1);
      return child;
    }),
    destroy: vi.fn(),
  } as unknown as Container;
  return c;
}

function makeDisplayObject(): Container {
  return { destroy: vi.fn() } as unknown as Container;
}

function setTileCorners(world: World, x: number, y: number, h: number): void {
  const terrain = world.getTerrain();
  terrain.unsafeSetVertexHeight(x, y, h);
  terrain.unsafeSetVertexHeight(x + 1, y, h);
  terrain.unsafeSetVertexHeight(x + 1, y + 1, h);
  terrain.unsafeSetVertexHeight(x, y + 1, h);
}

interface UpdateRecord {
  x: number;
  y: number;
  renderHeight: number | undefined;
  cornerHeights: CornerHeights | undefined;
}

function makeStubTerrainVisual(): TerrainTileVisual & { updates: UpdateRecord[]; mounts: UpdateRecord[] } {
  const updates: UpdateRecord[] = [];
  const mounts: UpdateRecord[] = [];
  const visual: TerrainTileVisual & { updates: UpdateRecord[]; mounts: UpdateRecord[] } = {
    layer: 'terrain' as const,
    updates,
    mounts,
    mount: vi.fn((input: TileVisualInput, parent: Container) => {
      mounts.push({ x: input.x, y: input.y, renderHeight: input.renderHeight, cornerHeights: input.cornerHeights });
      const obj = makeDisplayObject();
      (parent as ReturnType<typeof makeContainer>).addChild(obj);
      return obj;
    }),
    update: vi.fn((input: TileVisualInput) => {
      updates.push({ x: input.x, y: input.y, renderHeight: input.renderHeight, cornerHeights: input.cornerHeights });
    }),
    unmount: vi.fn((obj: Container) => { obj.destroy(); }),
  };
  return visual;
}

function makeStubRegistry(terrainVisual: TerrainTileVisual): VisualRegistry {
  const registry = new VisualRegistry();
  const allTypes: TileType[] = [
    TileType.DIRT, TileType.GRASS, TileType.ROAD,
    TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL, TileType.ZONE_INDUSTRIAL,
  ];
  for (const t of allTypes) registry.registerTerrain(t, terrainVisual);

  const stubBuilding: BuildingVisual = {
    layer: 'building' as const,
    low: false, prepare: vi.fn(() => true),
    mount: vi.fn((_input, parent) => { const o = makeDisplayObject(); (parent as ReturnType<typeof makeContainer>).addChild(o); return o; }),
    update: vi.fn(),
    unmount: vi.fn((o) => o.destroy()),
    getBadgePoint: () => ({ x: 0, y: 0 }),
    setTint: vi.fn(),
    setHeight: vi.fn(), getDrawings: () => ({ drawings: [], masses: [] }),
    getSilhouette: () => silhouetteOf([]),
  };
  const buildingTypes = ['residential', 'commercial', 'industrial'] as const;
  for (const t of buildingTypes) registry.registerBuilding(t, stubBuilding);

  return registry;
}

describe('TileRenderer — structureRect propagation', () => {
  it('passes building.structureRect to the building visual mount call', () => {
    const world = new World(4, 4, { regenerate: false });

    // 1x4 lot at (0,0..3), frontage='S' → structureRect pins to the S edge: y+h = lot.y+lot.h = 4, so y=3, h=1.
    const structureRect = { x: 0, y: 3, w: 1, h: 1 };
    const footprint = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }];
    const anchor = { x: 0, y: 0 };
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint,
      anchor,
      level: 1,
      density: 0,
      age: 0,
      abandoned: false,
      frontage: 'S',
      structureRect,
    });

    const terrainContainer = makeContainer();
    const buildingContainer = makeContainer();
    const terrainVisual = makeStubTerrainVisual();

    // Build a registry with a stub building visual that captures mount inputs.
    const mountInputs: BuildingVisualInput[] = [];
    const stubBuilding: BuildingVisual = {
      layer: 'building' as const,
      low: false, prepare: vi.fn(() => true),
      mount: vi.fn((input: BuildingVisualInput, parent: Container) => {
        mountInputs.push(input);
        const o = makeDisplayObject();
        (parent as ReturnType<typeof makeContainer>).addChild(o);
        return o;
      }),
      update: vi.fn(),
      unmount: vi.fn((o) => o.destroy()),
      getBadgePoint: () => ({ x: 0, y: 0 }),
      setTint: vi.fn(),
      setHeight: vi.fn(), getDrawings: () => ({ drawings: [], masses: [] }),
      getSilhouette: () => silhouetteOf([]),
    };
    const registry = new VisualRegistry();
    const allTileTypes: TileType[] = [
      TileType.DIRT, TileType.GRASS, TileType.ROAD,
      TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL, TileType.ZONE_INDUSTRIAL,
    ];
    for (const t of allTileTypes) registry.registerTerrain(t, terrainVisual);
    const buildingTypes = ['residential', 'commercial', 'industrial'] as const;
    for (const t of buildingTypes) registry.registerBuilding(t, stubBuilding);

    const renderer = new TileRenderer(terrainContainer, buildingContainer, registry);
    expect(() => renderer.render(world)).not.toThrow();

    expect(mountInputs).toHaveLength(1);
    expect(mountInputs[0].structureRect).toEqual(structureRect);
  });
});

describe('TileRenderer — yards', () => {
  it.each([0, 1, 2, 3] as const)('are gone from land that a standing building gave up, seen from side %i', (direction) => {
    const world = new World(6, 6, { regenerate: false });
    const buildings = world.getMap().getBuildings();
    const [house, whole] = [1, 3].map((x) => buildings.addBuilding({
      type: 'residential', footprint: [1, 2, 3, 4].map((y) => ({ x, y })), anchor: { x, y: 1 }, level: 1, density: 0, age: 0,
      abandoned: false, frontage: 'S', structureRect: { x, y: 4, w: 1, h: 1 },
    })!);
    const city = seenFrom(world, new Turn(direction, 6, 6));
    const draw = () => {
      const terrain = makeContainer();
      const renderer = new TileRenderer(terrain, makeContainer(), makeStubRegistry(makeStubTerrainVisual()));
      renderer.render(city);
      /** Where a yard is drawn now. What lies above all tiles is no yard. */
      const drawn = () => vi.mocked(terrain.addChild).mock.calls.flat()
        .filter((child): child is Graphics => child instanceof Graphics && !child.destroyed && child.zIndex < Number.MAX_SAFE_INTEGER);
      // What stands in them is one drawing for each lot, in a batch.
      const furniture = () => drawn().filter(({ context }) => context.batchMode === 'batch').map(({ zIndex }) => zIndex).sort();
      const yards = () => drawn().filter(({ context }) => context.batchMode !== 'batch').map(({ context: { bounds: { minX, minY } } }) => `${minX},${minY}`).sort();
      return { renderer, furniture, yards };
    };
    const { renderer, furniture, yards } = draw();
    expect(yards()).toHaveLength(8);
    expect(furniture()).toHaveLength(2);

    buildings.setLot(buildings.getBuilding(house.id)!, { x: 1, y: 3, w: 1, h: 2 });
    renderer.markBuildingsChanged([house.id]);
    renderer.render(city);
    expect(yards()).toHaveLength(6);
    expect(yards()).toEqual(draw().yards());
    expect(furniture()).toEqual(draw().furniture());

    buildings.setLot(buildings.getBuilding(house.id)!, { x: 1, y: 4, w: 1, h: 1 });
    renderer.markBuildingsChanged([house.id]);
    renderer.render(city);
    expect(furniture()).toHaveLength(1);

    // And back again, when that land is free later.
    buildings.setLot(buildings.getBuilding(house.id)!, { x: 1, y: 1, w: 1, h: 4 });
    renderer.markBuildingsChanged([house.id, whole.id]);
    renderer.render(city);
    expect(yards()).toHaveLength(8);
    expect(yards()).toEqual(draw().yards());
  });
});

describe('TileRenderer — streets', () => {
  const home = { type: 'residential' as const, level: 1, density: 0 as const, age: 0, abandoned: false };
  /** A street along y = 3 with a home of two tiles to its north, whose garden lies behind it. */
  function street(): World {
    const world = new World(6, 6, { regenerate: false });
    for (let x = 0; x < 6; x++) world.getMap().setTile(x, 3, createTile(x, 3, TileType.ROAD));
    for (const x of [1, 2]) for (const y of [1, 2]) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
    return world;
  }
  const lot = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }];

  it('is drawn again when a building beside it looks another way from the street, and not when it only grows', () => {
    const world = street();
    const map = world.getMap();
    for (const { x, y } of lot) map.setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
    const building = map.getBuildings().addBuilding({ ...home, footprint: lot, anchor: lot[0], frontage: 'S', structureRect: { x: 1, y: 2, w: 2, h: 1 } })!;
    const visual = makeStubTerrainVisual();
    const renderer = new TileRenderer(makeContainer(), makeContainer(), makeStubRegistry(visual));
    renderer.render(world);
    const redrawn = () => {
      visual.updates.length = 0;
      renderer.markBuildingsChanged([building.id]);
      renderer.render(world);
      return visual.updates.map(({ x, y }) => `${x},${y}`).sort();
    };
    building.level = 2;
    for (const { x, y } of lot) map.setTile(x, y, { ...map.getTile(x, y)!, level: 2 });
    renderer.markTilesChanged(lot);
    expect(redrawn()).toEqual(['1,1', '1,2', '2,1', '2,2']);
    building.abandoned = true;
    expect(redrawn()).toEqual(expect.arrayContaining(['1,3', '2,3']));
  });

  it('tells the road what stands beside it, with the way to a door on every tile of a home but not of its garden', () => {
    const world = street();
    const map = world.getMap();
    const at = (x: number) => frontAt(map, { x, y: 2 });
    expect(at(1)).toBeNull();
    const building = map.getBuildings().addBuilding({ ...home, footprint: lot, anchor: lot[0], frontage: 'S', structureRect: { x: 1, y: 2, w: 2, h: 1 } })!;
    expect([at(0), at(1), at(2), at(3)]).toEqual([null, 'door', 'door', null]);
    expect(frontAt(map, { x: 1, y: 1 })).toBe('home');
    building.density = 2;
    expect(at(2)).toBe('open');
    building.abandoned = true;
    expect(at(2)).toBeNull();
    expect(frontAt(map, { x: 9, y: 9 })).toBeNull();
  });

  it.each([0, 1, 2, 3] as const)('are drawn again when a home comes or goes beside them, seen from side %i', (direction) => {
    const world = street();
    const turn = new Turn(direction, 6, 6);
    const city = seenFrom(world, turn);
    const terrain = makeStubTerrainVisual();
    const renderer = new TileRenderer(makeContainer(), makeContainer(), makeStubRegistry(terrain));
    renderer.render(city);
    const redrawn = () => {
      const tiles = terrain.updates.splice(0).map(({ x, y }) => turn.coreTile({ x, y })).filter(({ y }) => y === 3).map(({ x }) => x);
      return tiles.sort((a, b) => a - b);
    };
    redrawn();
    const building = world.getMap().getBuildings().addBuilding({ ...home, footprint: lot, anchor: lot[0], frontage: 'S', structureRect: { x: 1, y: 2, w: 2, h: 1 } })!;
    renderer.markBuildingsChanged([building.id]);
    renderer.render(city);
    expect(redrawn()).toEqual([0, 1, 2, 3]);
    world.getMap().getBuildings().removeBuilding(building.id);
    renderer.markBuildingsChanged([building.id]);
    renderer.render(city);
    expect(redrawn()).toEqual([0, 1, 2, 3]);
  });
});

describe('TileRenderer — long bridges', () => {
  it.each([0, 1, 2, 3] as const)('get their slim deck from end to end with the tile that makes them long, seen from side %i', (direction) => {
    const world = new World(16, 16, { regenerate: false });
    for (let y = 0; y <= 16; y++) for (let x = 3; x <= 12; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    const road = (x: number) => world.getMap().setTile(x, 8, createTile(x, 8, TileType.ROAD));
    for (let x = 0; x <= 5; x++) road(x);
    const turn = new Turn(direction, 16, 16);
    const city = seenFrom(world, turn);
    const terrain = makeStubTerrainVisual();
    const renderer = new TileRenderer(makeContainer(), makeContainer(), makeStubRegistry(terrain));
    renderer.render(city);
    const slim = () => vi.mocked(terrain.update).mock.calls.splice(0).filter(([input]) => input.slimDeck).map(([{ x, y }]) => turn.coreTile({ x, y }).x).sort((a, b) => a - b);
    expect(renderer.getSpans()).toEqual([]);
    road(6);
    renderer.markTilesChanged([turn.tile({ x: 6, y: 8 })]);
    renderer.render(city);
    expect(renderer.getSpans()).toMatchObject([{ kind: 'truss', tiles: [{ x: 2 }, { x: 3 }, { x: 4 }, { x: 5 }] }]);
    expect(slim()).toEqual([2, 3, 4, 5]);
    world.getMap().setTile(6, 8, createTile(6, 8, TileType.GRASS));
    renderer.markTilesChanged([turn.tile({ x: 6, y: 8 })]);
    renderer.render(city);
    expect(renderer.getSpans()).toEqual([]);
    // Also 2, which lies beyond the reach of the change.
    const arches = vi.mocked(terrain.update).mock.calls.filter(([input]) => !input.slimDeck).map(([{ x, y }]) => turn.coreTile({ x, y }).x);
    expect(arches).toEqual(expect.arrayContaining([2, 3, 4, 5]));
  });
});

describe('TileRenderer — empty zones', () => {
  it.each([0, 1, 2, 3] as const)('show line and sign only while no building has the tile, seen from side %i', (direction) => {
    const world = new World(6, 6, { regenerate: false });
    const map = world.getMap();
    for (const x of [1, 2, 3]) map.setTile(x, 2, createTile(x, 2, TileType.ZONE_RESIDENTIAL));
    const turn = new Turn(direction, 6, 6);
    const city = seenFrom(world, turn);
    const terrain = makeStubTerrainVisual();
    const renderer = new TileRenderer(makeContainer(), makeContainer(), makeStubRegistry(terrain));
    renderer.render(city);
    /** What was drawn again, by x in core: is it an empty zone, and how many of the eight tiles round it belong to that? */
    const redrawn = () => {
      const calls = vi.mocked(terrain.update).mock.calls.splice(0).map(([input]) => input);
      return Object.fromEntries(calls.map(({ x, y, sameZone }) => {
        const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => sameZone?.(dx, dy) ?? false)).filter(Boolean).length - 1;
        return [turn.coreTile({ x, y }).x, sameZone ? around : null];
      }));
    };
    const { id } = map.getBuildings().addBuilding({
      type: 'residential', footprint: [{ x: 1, y: 2 }], anchor: { x: 1, y: 2 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x: 1, y: 2, w: 1, h: 1 },
    })!;
    renderer.markBuildingsChanged([id]);
    renderer.render(city);
    expect(redrawn()).toEqual({ 1: null });
    map.getBuildings().removeBuilding(id);
    renderer.markBuildingsChanged([id]);
    renderer.render(city);
    expect(redrawn()).toEqual({ 1: 1 });
    // The line of the next tile closes where the area ends now.
    map.setTile(3, 2, createTile(3, 2, TileType.GRASS));
    renderer.markTilesChanged([turn.tile({ x: 3, y: 2 })]);
    renderer.render(city);
    expect(redrawn()).toMatchObject({ 2: 1 });
  });
});

describe('TileRenderer — power and draw order', () => {
  const lot = (x: number, w: number) => ({
    type: 'residential' as const, anchor: { x, y: 0 },
    footprint: Array.from({ length: w }, (_, i) => ({ x: x + i, y: 0 })),
    level: 1, density: 0 as const, age: 0, abandoned: false, frontage: 'S' as const,
    structureRect: { x, y: 0, w, h: 1 },
  });

  it('tells the visual whether the building has power', () => {
    const world = new World(4, 4, { regenerate: false });
    world.getMap().getBuildings().addBuilding(lot(0, 1));
    const visual = makeStubRegistry(makeStubTerrainVisual());
    const renderer = new TileRenderer(makeContainer(), makeContainer(), visual);
    renderer.render(world);
    const { mount, update } = visual.getBuilding('residential');
    expect(vi.mocked(mount).mock.lastCall?.[0].powered).toBe(false);

    vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
    renderer.markDirty();
    renderer.render(world);
    expect(vi.mocked(update).mock.lastCall?.[0].powered).toBe(true);
  });

  it('tells the visual on which side the street lies, which keeps the look through growth', () => {
    const world = new World(4, 4, { regenerate: false });
    world.getMap().getBuildings().addBuilding({ ...lot(0, 1), frontage: 'E' });
    const registry = makeStubRegistry(makeStubTerrainVisual());
    new TileRenderer(makeContainer(), makeContainer(), registry).render(world);
    expect(vi.mocked(registry.getBuilding('residential').mount).mock.lastCall?.[0].frontage).toBe('E');
  });

  it('leaves the opacity of a building under construction to the scaffolding', () => {
    const world = new World(4, 4, { regenerate: false });
    const construction = new Construction();
    const renderer = new TileRenderer(new Container(), new Container(), undefined, construction);
    const frame = (seconds: number) => {
      construction.step(seconds, true);
      renderer.render(world);
      return [...renderer.pickTargets(world)].map(({ resize }) => resize === null);
    };
    frame(0);
    renderer.markBuildingsChanged([world.getMap().getBuildings().addBuilding(lot(0, 1))!.id]);
    expect(frame(0)).toEqual([true]);
    expect(frame(9)).toEqual([false]);
  });

  it('refreshes the draw order of mounted buildings when another one appears', () => {
    const world = new World(6, 6, { regenerate: false });
    const buildings = world.getMap().getBuildings();
    buildings.addBuilding(lot(4, 1));
    const registry = makeStubRegistry(makeStubTerrainVisual());
    const renderer = new TileRenderer(makeContainer(), makeContainer(), registry);
    renderer.render(world);
    const { id } = buildings.addBuilding(lot(0, 4))!;
    renderer.markBuildingsChanged([id]);
    renderer.render(world);
    const { mount } = registry.getBuilding('residential');
    const [front, back] = vi.mocked(mount).mock.results.map((r) => (r.value as Container).zIndex);
    expect(front).toBe(renderer.getDepthOrder().zIndexAt(4, 0));
    expect(back).toBeLessThan(front);
  });
});

describe('TileRenderer — portions', () => {
  const tileKey = ({ x, y }: { x: number; y: number }) => `${x},${y}`;
  const all = { minX: 0, maxX: 24, minY: 0, maxY: 24 };
  /** 200 px to each side of the middle of the map, and 200 up and down. */
  const window = { left: -200, right: 200, top: 184, bottom: 584, zoom: 1 };

  function zoomedOut(isHidden: boolean) {
    const world = new World(24, 24, { regenerate: false });
    const drawn: { x: number; y: number; object: Container }[] = [];
    const visual = { ...makeStubTerrainVisual(), mount: ({ x, y }: TileVisualInput, parent: Container) => {
      const object = parent.addChild(new Container());
      drawn.push({ x, y, object });
      return object;
    } };
    const ready = vi.fn();
    const ground = new Container();
    const renderer = new TileRenderer(ground, new Container(), makeStubRegistry(visual), undefined, ready);
    const none = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    renderer.render(world, { terrain: none, buildings: none });
    const frame = (until: number, seen = window) => renderer.render(world, { terrain: all, buildings: all }, null, false, 1, 'none', { until, window: seen, isHidden });
    const before = ground.children.length;
    return { renderer, drawn, ready, frame, ground, arrived: () => ground.children.length - before };
  }

  it('are missing from the picture from the moment that all has to be drawn again', () => {
    const { renderer, frame } = zoomedOut(false);
    while (renderer.isWaiting()) frame(Infinity);
    renderer.markDirty();
    expect(renderer.isWaiting()).toBe(true);
    frame(Infinity);
    expect(renderer.isWaiting()).toBe(false);
  });

  it('begin with the ground in the window, all of it whatever the time, and go outwards from there', () => {
    const { renderer, drawn, ready, frame, arrived } = zoomedOut(false);
    frame(-Infinity);
    const inWindow = [...iterateVisibleTiles(all)].filter((tile) => isInWindow(tile, window)).map(tileKey);
    expect(drawn.map(tileKey).sort()).toEqual(inWindow.sort());
    expect([arrived(), renderer.isWaiting()]).toEqual([inWindow.length, true]);
    frame(Infinity);
    expect(drawn).toHaveLength(24 * 24);
    const far = drawn.slice(inWindow.length).map((tile) => farFromMiddle(tile, window));
    expect(far).toEqual([...far].sort((a, b) => a - b));
    expect(ready).toHaveBeenCalledTimes(24 * 24);
  });

  it('gather while the window stands still, but ground that comes into it is there at once', () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now++);
    const { drawn, ground, frame, arrived } = zoomedOut(false);
    frame(-Infinity);
    const before = arrived();
    frame(now + 60);
    expect(drawn.length).toBeGreaterThan(before);
    expect(arrived()).toBe(before);
    const moved = { ...window, left: 0, right: 400, top: 300, bottom: 700 };
    frame(-Infinity, moved);
    clock.mockRestore();
    const there = drawn.filter(({ object }) => object.parent === ground).map(tileKey);
    expect(there).toEqual(expect.arrayContaining([...iterateVisibleTiles(all)].filter((tile) => isInWindow(tile, moved)).map(tileKey)));
    expect(there.length).toBeLessThan(24 * 24);
  });

  it('arrive together at the end behind an old picture, however many they are', () => {
    // Every look at the clock is a tick of it.
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now++);
    const { renderer, drawn, frame, arrived } = zoomedOut(true);
    let frames = 0;
    do {
      frame(now + 60);
      frames++;
      // With the tufts of grass, which come when it is all there.
      if (renderer.isWaiting()) expect(arrived()).toBe(0);
      else expect(arrived()).toBeGreaterThanOrEqual(24 * 24);
    } while (renderer.isWaiting());
    clock.mockRestore();
    expect(frames).toBeGreaterThan(8);
    expect(drawn).toHaveLength(24 * 24);
  });

  it('leave no dust behind an old picture, where a building may still be drawn as it stood before the turn', () => {
    const world = new World(24, 24, { regenerate: false });
    const buildings = world.getMap().getBuildings();
    const home = (x: number) => buildings.addBuilding({
      type: 'residential', footprint: [{ x, y: 0 }], anchor: { x, y: 0 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 0, w: 1, h: 1 },
    })!;
    const old = home(0);
    const construction = new Construction();
    construction.step(0, true);
    const renderer = new TileRenderer(new Container(), new Container(), undefined, construction);
    renderer.render(world);
    const frame = () => renderer.render(seenFrom(world, new Turn(1, 24, 24)), { terrain: all, buildings: all }, null, false, 1, 'none', { until: -Infinity, window, isHidden: true });
    renderer.markDirty();
    frame();
    buildings.removeBuilding(old.id);
    renderer.markBuildingsChanged([old.id, home(5).id]);
    frame();
    expect(renderer.isWaiting()).toBe(true);
    expect(construction.isActive()).toBe(false);
  });
});

describe('TileRenderer — buildings out of view', () => {
  it('are prepared one after the other until the time is up, and again only after a change', () => {
    const world = new World(6, 6, { regenerate: false });
    for (const x of [0, 1, 4, 5]) world.getMap().getBuildings().addBuilding({
      type: 'residential', anchor: { x, y: 0 }, footprint: [{ x, y: 0 }], level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 0, w: 1, h: 1 },
    });
    const registry = makeStubRegistry(makeStubTerrainVisual());
    const prepare = vi.mocked(registry.getBuilding('residential').prepare);
    const renderer = new TileRenderer(makeContainer(), makeContainer(), registry);
    const here = { minX: 0, maxX: 3, minY: 0, maxY: 6 };
    renderer.render(world, { terrain: here, buildings: here });

    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(9);
    expect(renderer.prepare(world, 3)).toBe(false);
    expect(prepare).toHaveBeenCalledTimes(1);
    clock.mockRestore();
    expect(renderer.prepare(world, Infinity)).toBe(true);
    expect(prepare.mock.calls.map(([{ structureRect }]) => structureRect.x).sort()).toEqual([4, 5]);
    expect(renderer.prepare(world, Infinity)).toBe(true);
    expect(prepare).toHaveBeenCalledTimes(2);

    renderer.markBuildingsChanged([1]);
    renderer.render(world, { terrain: here, buildings: here });
    renderer.prepare(world, Infinity);
    expect(prepare).toHaveBeenCalledTimes(4);

    // No room for more of them.
    renderer.markBuildingsChanged([1]);
    renderer.render(world, { terrain: here, buildings: here });
    prepare.mockReturnValueOnce(false);
    expect(renderer.prepare(world, Infinity)).toBe(true);
    expect(prepare).toHaveBeenCalledTimes(5);
  });
});

describe('TileRenderer — low blocks', () => {
  it('redraws every mounted building once when a view about the ground comes or goes', () => {
    const world = new World(6, 6, { regenerate: false });
    world.getMap().getBuildings().addBuilding({
      type: 'residential', footprint: [{ x: 2, y: 2 }], anchor: { x: 2, y: 2 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x: 2, y: 2, w: 1, h: 1 },
    });
    const registry = makeStubRegistry(makeStubTerrainVisual());
    const visual = registry.getBuilding('residential');
    const renderer = new TileRenderer(makeContainer(), makeContainer(), registry);
    const updates = () => vi.mocked(visual.update).mock.calls.length;
    renderer.render(world);
    expect([visual.low, updates()]).toEqual([false, 0]);
    renderer.render(world, undefined, null, true);
    renderer.render(world, undefined, null, true);
    expect([visual.low, updates()]).toEqual([true, 1]);
    renderer.render(world);
    expect([visual.low, updates()]).toEqual([false, 2]);
  });
});

describe('TileRenderer — terrain revision dirty detection', () => {
  it('re-syncs tiles when terrainRev changes after initial render', () => {
    const world = new World(4, 4, { regenerate: false });
    const terrainContainer = makeContainer();
    const buildingContainer = makeContainer();
    const terrainVisual = makeStubTerrainVisual();
    const registry = makeStubRegistry(terrainVisual);

    const renderer = new TileRenderer(terrainContainer, buildingContainer, registry);

    // First render — fullDirty is true, so all tiles mount.
    renderer.render(world);
    const mountCallCount = (terrainVisual.mount as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(mountCallCount).toBe(16); // 4×4 tiles

    // Clear recorded updates so we can count only the next pass.
    terrainVisual.updates.length = 0;
    (terrainVisual.update as ReturnType<typeof vi.fn>).mockClear();

    // Second render with NO mutation — should NOT trigger a full pass (no update calls for already-mounted tiles).
    renderer.render(world);
    expect((terrainVisual.update as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);

    // Mutate tile vertices at (1,1): terrainRev bumps.
    setTileCorners(world, 1, 1, 2);
    const revBefore = world.getTerrainRevision();
    expect(revBefore).toBeGreaterThan(0);

    // Third render — terrainDirty must be true → full pass → update called for every tile.
    renderer.render(world);
    const updateCalls = (terrainVisual.update as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(updateCalls).toBe(16); // all tiles re-synced

    // The tile at (1,1) must have received renderHeight = 2.
    const tile11Updates = terrainVisual.updates.filter((r) => r.renderHeight === 2);
    expect(tile11Updates.length).toBeGreaterThanOrEqual(1);
  });

  it('syncTile populates cornerHeights correctly', () => {
    const world = new World(3, 3, { regenerate: false });
    const terrainContainer = makeContainer();
    const buildingContainer = makeContainer();
    const terrainVisual = makeStubTerrainVisual();
    const registry = makeStubRegistry(terrainVisual);

    const renderer = new TileRenderer(terrainContainer, buildingContainer, registry);

    // First render — mount path.
    renderer.render(world);

    // Mutate center tile vertices to height 2, bumping terrainRev.
    setTileCorners(world, 1, 1, 2);

    // Clear mount records so we focus on update pass.
    terrainVisual.updates.length = 0;

    // Second render — update path (terrainRev changed → full pass).
    renderer.render(world);

    // Center tile (1,1): its four shared vertices were raised to 2.
    const r11 = terrainVisual.updates.find((r) => r.x === 1 && r.y === 1);
    expect(r11).toBeDefined();
    expect(r11!.renderHeight).toBe(2);
    expect(r11!.cornerHeights).toEqual({ topH: 2, rightH: 2, bottomH: 2, leftH: 2 });

    // Corner tile (0,0): all elevations at MIN_LAND_ELEVATION=1 → flat, all corner heights 1.
    const r00 = terrainVisual.updates.find((r) => r.x === 0 && r.y === 0);
    expect(r00).toBeDefined();
    expect(r00!.cornerHeights).toEqual({ topH: 1, rightH: 1, bottomH: 2, leftH: 1 });
  });

  it('does NOT trigger extra full pass when terrainRev is stable across frames', () => {
    const world = new World(4, 4, { regenerate: false });
    const terrainVisual = makeStubTerrainVisual();
    const renderer = new TileRenderer(
      makeContainer(), makeContainer(), makeStubRegistry(terrainVisual)
    );

    renderer.render(world); // first render (fullDirty)
    (terrainVisual.update as ReturnType<typeof vi.fn>).mockClear();

    renderer.render(world); // second render — no mutation
    renderer.render(world); // third render — no mutation
    expect((terrainVisual.update as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});

describe('isDevelopedLand', () => {
  it('returns true for zone tile types', () => {
    expect(isDevelopedLand(TileType.ZONE_RESIDENTIAL)).toBe(true);
    expect(isDevelopedLand(TileType.ZONE_COMMERCIAL)).toBe(true);
    expect(isDevelopedLand(TileType.ZONE_INDUSTRIAL)).toBe(true);
  });

  it('returns true for service, utility, and park structure types', () => {
    expect(isDevelopedLand(TileType.POWER_PLANT)).toBe(true);
    expect(isDevelopedLand(TileType.WATER_TOWER)).toBe(true);
    expect(isDevelopedLand(TileType.POLICE_STATION)).toBe(true);
    expect(isDevelopedLand(TileType.FIRE_STATION)).toBe(true);
    expect(isDevelopedLand(TileType.HOSPITAL)).toBe(true);
    expect(isDevelopedLand(TileType.SCHOOL)).toBe(true);
    expect(isDevelopedLand(TileType.PARK)).toBe(true);
    expect(isDevelopedLand(TileType.CENTRAL_STATION)).toBe(true);
    expect(isDevelopedLand(TileType.BOTANICAL_GARDEN)).toBe(true);
    expect(isDevelopedLand(TileType.SKY_TOWER)).toBe(true);
  });

  it('returns false for non-built-up tile types', () => {
    expect(isDevelopedLand(TileType.GRASS)).toBe(false);
    expect(isDevelopedLand(TileType.DIRT)).toBe(false);
    expect(isDevelopedLand(TileType.ROAD)).toBe(false);
  });
});

describe('road developedNeighbors wiring', () => {
  // Layout (3×3): center tile (1,1) = ROAD, east tile (2,1) = ZONE_RESIDENTIAL (developed),
  // north tile (1,0) = GRASS (non-developed). Verifies syncTile supplies the correct probe.
  function makeFullInputCapture() {
    const captured: TileVisualInput[] = [];
    const visual: TerrainTileVisual = {
      layer: 'terrain' as const,
      mount: vi.fn((input: TileVisualInput, parent: Container) => {
        captured.push(input);
        const obj = makeDisplayObject();
        (parent as ReturnType<typeof makeContainer>).addChild(obj);
        return obj;
      }),
      update: vi.fn((input: TileVisualInput) => { captured.push(input); }),
      unmount: vi.fn((obj: Container) => { obj.destroy(); }),
    };
    return { visual, captured };
  }

  function makeRegistryForCapture(visual: TerrainTileVisual): VisualRegistry {
    const registry = new VisualRegistry();
    const allTypes: TileType[] = [
      TileType.DIRT, TileType.GRASS, TileType.ROAD,
      TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL, TileType.ZONE_INDUSTRIAL,
      TileType.PARK,
    ];
    for (const t of allTypes) registry.registerTerrain(t, visual);
    const stubBuilding: BuildingVisual = {
      layer: 'building' as const,
      low: false, prepare: vi.fn(() => true),
      mount: vi.fn((_input, parent) => { const o = makeDisplayObject(); (parent as ReturnType<typeof makeContainer>).addChild(o); return o; }),
      update: vi.fn(),
      unmount: vi.fn((o) => o.destroy()),
      getBadgePoint: () => ({ x: 0, y: 0 }),
      setTint: vi.fn(),
      setHeight: vi.fn(), getDrawings: () => ({ drawings: [], masses: [] }),
      getSilhouette: () => silhouetteOf([]),
    };
    for (const t of ['residential', 'commercial', 'industrial'] as const) registry.registerBuilding(t, stubBuilding);
    return registry;
  }

  it('road tile receives developedNeighbors probe; non-road tile does not', () => {
    const world = new World(3, 3, { regenerate: false });
    // Place a zone tile at (2,1) — developed neighbour east of the road.
    world.getMap().setTile(2, 1, createTile(2, 1, TileType.ZONE_RESIDENTIAL));
    // (1,0) is GRASS by default — non-developed north neighbour.
    // Set (1,1) to ROAD.
    world.getMap().setTile(1, 1, createTile(1, 1, TileType.ROAD));

    const { visual, captured } = makeFullInputCapture();
    const registry = makeRegistryForCapture(visual);
    const renderer = new TileRenderer(makeContainer(), makeContainer(), registry);
    renderer.render(world);

    // Find the road tile input.
    const roadInput = captured.find((inp) => inp.x === 1 && inp.y === 1);
    expect(roadInput).toBeDefined();
    expect(roadInput!.developedNeighbors).toBeDefined();
    // East neighbour (dx=+1, dy=0) is ZONE_RESIDENTIAL → developed = true.
    expect(roadInput!.developedNeighbors!(1, 0)).toBe(true);
    // North neighbour (dx=0, dy=-1) is GRASS → developed = false.
    expect(roadInput!.developedNeighbors!(0, -1)).toBe(false);
    // Out-of-bounds offset → getTile returns null → developed = false.
    expect(roadInput!.developedNeighbors!(-10, -10)).toBe(false);

    // roadNeighbors is also defined for road tiles.
    expect(roadInput!.roadNeighbors).toBeDefined();

    // A non-road tile (e.g. ZONE_RESIDENTIAL at (2,1)) must NOT have developedNeighbors.
    const zoneInput = captured.find((inp) => inp.x === 2 && inp.y === 1);
    expect(zoneInput).toBeDefined();
    expect(zoneInput!.developedNeighbors).toBeUndefined();
    expect(zoneInput!.roadNeighbors).toBeUndefined();
  });
});
