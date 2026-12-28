/**
 * TileRenderer redraws only what it must. After every frame its picture has to be the one a renderer
 * that redraws everything draws, whatever the order of moves, ticks and actions.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import { World } from '../core/World';
import * as landmarks from '../core/landmarks';
import { workingHarbours } from '../core/harbour';
import { coast } from '../core/testCoast';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { MILESTONES } from '../core/milestones';
import { isBuildingPowered } from '../core/PowerMap';
import { createRng } from '../core/prng';
import { StructureRenderer } from '../render/StructureRenderer';
import { TileRenderer, type Portion } from '../render/TileRenderer';
import type { View } from '../render/life/carTraffic';
import { coreOf, seenFrom, type CityView } from '../render/cityView';
import { NOT_TURNED, Turn } from '../render/turn';
import { DataViewOverlay } from '../render/overlays/DataViewOverlay';
import { BuildingColors, NO_DATA_COLOR } from '../render/dataViewColors';
import type { DataView } from '../render/dataView';
import { tileToScreen } from '../render/IsoTransform';
import { visibleTileBounds, type VisibleTileBounds } from '../render/viewportCulling';
import { Tool } from '../tools/Tool';
import type { ToolResult } from '../tools';
import type { TileCoord } from '../types/coordinates';
import { executeClick, executeDrag } from './CommandDispatcher';
import { BLOCKS, buildings, run, servicedTown } from './happinessTestTown';

const SIZE = 26;

afterEach(() => {
  vi.restoreAllMocks();
});

function town(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  servicedTown(world, BLOCKS.length);
  world.setMoney(10_000_000);
  return world;
}

function loadedTown(): World {
  const saved = town();
  run(saved, 100);
  const world = new World(SIZE, SIZE, { regenerate: false });
  expect(deserializeWorldInto(world, serializeWorld(saved))).toBe(true);
  return world;
}

/** `cityNow`: a function where the city is turned under it. */
function viewer(cityNow: CityView | (() => CityView)) {
  const now = typeof cityNow === 'function' ? cityNow : () => cityNow;
  const ground = new Container();
  const built = new Container();
  const tiles = new TileRenderer(ground, built);
  const structures = new StructureRenderer(built);
  const painted = new Container();
  const overlay = new DataViewOverlay(painted);
  const colors = new BuildingColors();
  /** Every drawing with its place, shapes and colours, back to front. Only drop shadows share a zIndex; their order does not show. */
  const drawings = (layer: Container) =>
    layer.children
      .map((child): [number, string] => {
        const { x, y, tint } = child;
        // A zone building has two drawings.
        const parts = child instanceof Graphics ? [child] : (child.children as Graphics[]).filter(({ visible }) => visible);
        const shapes = parts.flatMap(({ context }) => context.instructions).map(({ action, data }) => {
          if (action === 'texture') return [action, data.dx, data.dy, data.dw, data.dh, data.alpha, data.transform];
          const { style, path } = data as { style: { color: number; alpha: number }; path: { instructions: unknown } };
          return [action, style.color, style.alpha, path.instructions];
        });
        return [child.zIndex, JSON.stringify([x, y, tint, shapes])];
      })
      .sort(([za, a], [zb, b]) => za - zb || (a < b ? -1 : Number(a > b)));
  return {
    tiles,
    /** As PixiApp does it. */
    render(bounds: VisibleTileBounds, view: DataView = 'none', portion: Portion | null = null) {
      const world = now();
      const viewing = view !== 'none';
      const colorOf = colors.of(view, coreOf(world));
      tiles.render(world, bounds, viewing ? (building) => colorOf(building) ?? NO_DATA_COLOR : null, false, 1, view, portion);
      structures.render(world, tiles.getDepthOrder(), bounds, view);
      if (viewing) overlay.render(world, view, colorOf, bounds);
      else overlay.clear();
    },
    picture: () => [ground, painted, built].map(drawings),
    /** What a view paints. The letters of empty zones lie between two tiles in depth. */
    data: () => drawings(painted).filter(([z]) => Number.isInteger(z)),
    letters:() => drawings(painted).filter(([z]) => !Number.isInteger(z)),
  };
}

/** A window of 300x200 px that jumps, drifts and zooms over the map. */
function randomView(rand: () => number) {
  const centre = { x: SIZE / 2, y: SIZE / 2 };
  let zoom = 1;
  return {
    move() {
      if (rand() < 0.3) zoom = [0.5, 0.8, 1, 1.5][Math.floor(rand() * 4)];
      const step = rand() < 0.2 ? SIZE : 2;
      for (const axis of ['x', 'y'] as const) {
        centre[axis] = Math.min(SIZE, Math.max(0, centre[axis] + (rand() - 0.5) * step));
      }
    },
    bounds() {
      const at = tileToScreen(centre);
      return visibleTileBounds({
        cameraX: 150 - at.x * zoom, cameraY: 100 - at.y * zoom, zoom,
        viewportW: 300, viewportH: 200, mapWidth: SIZE, mapHeight: SIZE,
      });
    },
    window(): View {
      const { x, y } = tileToScreen(centre);
      return { left: x - 150 / zoom, right: x + 150 / zoom, top: y - 100 / zoom, bottom: y + 100 / zoom, zoom };
    },
  };
}

describe('power, water, traffic and land value', () => {
  it('are those of the same place in core, whatever side the city is seen from', () => {
    const world = town();
    run(world, 200);
    world.recomputeLandValueIfDirty();
    const read = (city: CityView, x: number, y: number) =>
      [city.getPowerMap().isPowered(x, y), city.getWaterMap().isWatered(x, y), city.getTrafficMap().getCongestion(x, y), city.getLandValue().getValue(x, y)];
    const seen = [0, 1, 2, 3].map(() => new Set<unknown>());
    for (const direction of [1, 2, 3] as const) {
      const turn = new Turn(direction, SIZE, SIZE);
      const city = seenFrom(world, turn);
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const at = turn.tile({ x, y });
        const here = read(city, at.x, at.y);
        expect(here).toEqual(read(world, x, y));
        here.forEach((value, i) => seen[i].add(value));
      }
    }
    for (const values of seen) expect(values.size).toBeGreaterThan(1);
  });
});

describe('what TileRenderer leaves alone is still right', () => {
  it.each([['a new', town], ['a loaded', loadedTown]])('while the view moves over %s town that grows', (_, make) => {
    const rand = createRng(1);
    const world = make();
    const view = randomView(rand);
    const seen = viewer(world);
    const reference = viewer(world);
    let grown = 0;
    for (let frame = 0; frame < 300; frame++) {
      if (rand() < 0.6) view.move();
      if (rand() < 0.5) {
        const { changedTiles, changedBuildingIds } = world.tick();
        grown += changedBuildingIds.length;
        seen.tiles.markTilesChanged(changedTiles);
        seen.tiles.markBuildingsChanged(changedBuildingIds);
      }
      seen.render(view.bounds());
      reference.tiles.markDirty();
      reference.render(view.bounds());
      expect(seen.picture()).toEqual(reference.picture());
    }
    expect(grown).toBeGreaterThan(20);
  });

  it('when what comes into view is drawn in portions, while the town grows, is rebuilt and the view moves on', () => {
    // Every look at the clock is a tick of it, and so every tile and building takes one.
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now++);
    const rand = createRng(5);
    const world = town();
    run(world, 100);
    const view = randomView(rand);
    const [seen, reference] = [viewer(world), viewer(world)];
    const tools = [Tool.BULLDOZE, Tool.BULLDOZE, Tool.ROAD, Tool.ZONE_RESIDENTIAL, Tool.POWER_PLANT, Tool.TERRAIN_UP];
    let [waited, compared, sinceMove] = [0, 0, 0];
    seen.render(view.bounds());
    for (let frame = 0; frame < 600; frame++) {
      if (++sinceMove > 12 || rand() < 0.02) {
        view.move();
        sinceMove = 0;
      }
      if (rand() < 0.3) {
        const { changedTiles, changedBuildingIds } = world.tick();
        seen.tiles.markTilesChanged(changedTiles);
        seen.tiles.markBuildingsChanged(changedBuildingIds);
      }
      if (rand() < 0.2) act(world, seen, () => executeClick(tools[Math.floor(rand() * tools.length)], { x: Math.floor(rand() * SIZE), y: Math.floor(rand() * SIZE) }, world));
      seen.render(view.bounds(), 'none', { until: now + 30, window: view.window(), isHidden: false });
      if (seen.tiles.isWaiting()) {
        waited++;
        continue;
      }
      reference.tiles.markDirty();
      reference.render(view.bounds());
      expect(seen.picture()).toEqual(reference.picture());
      compared++;
    }
    expect(waited).toBeGreaterThan(50);
    expect(compared).toBeGreaterThan(200);
  });

  it('after turns that are drawn in portions behind the old picture, while the town grows and is rebuilt, and with a turn before the last one is done', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now++);
    const rand = createRng(7);
    const world = town();
    run(world, 100);
    let turn = new Turn(0, SIZE, SIZE);
    let city: CityView = world;
    const seen = viewer(() => city);
    // The window can change its size meanwhile.
    const [large, small] = [SIZE, SIZE - 6].map((maxX) => ({ minX: 0, maxX, minY: 0, maxY: SIZE })).map((all) => ({ terrain: all, buildings: all }));
    let bounds = large;
    seen.render(bounds);
    let [waited, unfinished] = [0, 0];
    for (const direction of [1, 2, 3, 0, 3, 1, 2] as const) {
      if (seen.tiles.isWaiting()) unfinished++;
      const before = turn;
      turn = new Turn(direction, SIZE, SIZE);
      city = seenFrom(world, turn);
      seen.tiles.turned(before, turn);
      for (let frame = 0; frame < (direction === 3 ? 3 : 100) && (frame === 0 || seen.tiles.isWaiting()); frame++) {
        const { changedTiles, changedBuildingIds } = world.tick();
        seen.tiles.markTilesChanged(changedTiles.map((tile) => turn.tile(tile)));
        seen.tiles.markBuildingsChanged(changedBuildingIds);
        const at = { x: Math.floor(rand() * SIZE), y: Math.floor(rand() * SIZE) };
        act(world, seen, () => executeClick(rand() < 0.5 ? Tool.BULLDOZE : Tool.ROAD, at, world), turn);
        if (rand() < 0.2) bounds = bounds === large ? small : large;
        seen.render(bounds, 'none', { until: now + 60, window: randomView(rand).window(), isHidden: true });
        if (seen.tiles.isWaiting()) waited++;
      }
      if (seen.tiles.isWaiting()) continue;
      const fresh = viewer(() => city);
      fresh.render(bounds);
      expect(seen.picture()).toEqual(fresh.picture());
    }
    expect(waited).toBeGreaterThan(50);
    expect(unfinished).toBe(2);
  });

  /** One action, marked as GameSession and PixiApp mark it; how many zone buildings gained or lost power by it. */
  function act(world: World, seen: ReturnType<typeof viewer>, execute: () => ToolResult, turn = NOT_TURNED): number {
    const powered = () => new Map(buildings(world).map((b) => [b.id, isBuildingPowered(b, world.getPowerMap())]));
    const before = powered();
    const { changedTiles, affectedTiles, removedBuildingIds, cutBuildingIds } = execute();
    seen.tiles.markTilesChanged([...changedTiles, ...affectedTiles].map((tile) => turn.tile(tile)));
    seen.tiles.markBuildingsChanged([...removedBuildingIds, ...cutBuildingIds]);
    return [...powered()].filter(([id, on]) => before.has(id) && before.get(id) !== on).length;
  }

  it('when a power plant or a road is torn down and built again', () => {
    const world = town();
    run(world, 200);
    const seen = viewer(world);
    const reference = viewer(world);
    const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
    seen.render({ terrain: all, buildings: all });
    const [plant] = [...world.getStructureMap().iterStructures()].filter((s) => s.type === 'power_plant');
    // The plant touches the roads round the last block only through these two.
    const roads = [Tool.BULLDOZE, Tool.ROAD].flatMap((tool) =>
      [{ x: 21, y: 10 }, { x: 21, y: 11 }].map((at) => [tool, at] as const));
    let switched = 0;
    for (const [tool, at] of [[Tool.BULLDOZE, plant.anchor], [Tool.POWER_PLANT, plant.anchor], ...roads] as const) {
      switched += act(world, seen, () => executeClick(tool, at, world));
      seen.render({ terrain: all, buildings: all });
      reference.tiles.markDirty();
      reference.render({ terrain: all, buildings: all });
      expect(seen.picture()).toEqual(reference.picture());
    }
    // The whole town, four times.
    expect(switched).toBeGreaterThan(4 * 20);
  });

  it.each([0, 1] as const)('while the player builds, tears down and shapes the land, seen from side %i', (direction) => {
    const rand = createRng(1);
    const at = () => ({ x: Math.floor(rand() * SIZE), y: Math.floor(rand() * SIZE) });
    const world = town();
    run(world, 100);
    const turn = new Turn(direction, SIZE, SIZE);
    const city = seenFrom(world, turn);
    const view = randomView(rand);
    const seen = viewer(city);
    const reference = viewer(city);
    // This town is too small to earn a landmark.
    vi.spyOn(landmarks, 'landmarkReady').mockReturnValue(true);
    world.setMilestone(MILESTONES.length - 1);
    world.setMoney(20_000_000);
    // Clicks at random hardly ever find a place for a harbour or an airport; the next tests build them.
    const tools = Object.values(Tool).filter((tool) => tool !== Tool.SELECT && tool !== Tool.HARBOUR && tool !== Tool.FERRY_TERMINAL && tool !== Tool.AIRPORT);
    const done = new Set<Tool>();
    let switched = 0;
    for (let frame = 0; frame < 900; frame++) {
      if (rand() < 0.2) view.move();
      // Often enough to keep land free for the other tools.
      const tool = rand() < 0.45 ? Tool.BULLDOZE : tools[Math.floor(rand() * tools.length)];
      const start = at();
      const end = { x: Math.min(SIZE - 1, start.x + Math.floor(rand() * 4)), y: Math.min(SIZE - 1, start.y + Math.floor(rand() * 4)) };
      switched += act(world, seen, () => {
        const result = rand() < 0.6 ? executeClick(tool, start, world) : executeDrag(tool, start, end, world);
        if (result.changedTiles.length > 0) done.add(tool);
        return result;
      }, turn);
      seen.render(view.bounds());
      reference.tiles.markDirty();
      reference.render(view.bounds());
      expect(seen.picture()).toEqual(reference.picture());
    }
    expect([...done].sort()).toEqual([...tools].sort());
    expect(switched).toBeGreaterThan(20);
  });

  it.each([0, 1, 2, 3] as const)('when a harbour is built, its way to the sea closed, its road taken and it is torn down, seen from side %i', (direction) => {
    const world = coast(SIZE, 16);
    world.setMilestone(MILESTONES.length - 1);
    world.setMoney(1_000_000);
    const turn = new Turn(direction, SIZE, SIZE);
    const city = seenFrom(world, turn);
    const [seen, reference] = [viewer(city), viewer(city)];
    const all = { terrain: { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE }, buildings: { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE } };
    seen.render(all);
    const quay = { x: 11, y: 16 }, below = { x: 11, y: 19 };
    const steps = [[Tool.ROAD, { x: 4, y: 12 }, { x: 20, y: 12 }], [Tool.HARBOUR, quay], [Tool.TERRAIN_UP, below], [Tool.BULLDOZE, { x: 4, y: 12 }, { x: 20, y: 12 }], [Tool.TERRAIN_DOWN, below], [Tool.BULLDOZE, { x: 11, y: 14 }]] as const;
    const working: number[] = [];
    const pictures = steps.map(([tool, from, to = from]) => {
      act(world, seen, () => {
        const result = executeDrag(tool, from, to, world);
        expect(result.changedTiles.length, tool).toBeGreaterThan(0);
        working.push(workingHarbours(world).length);
        return result;
      }, turn);
      seen.render(all);
      reference.tiles.markDirty();
      reference.render(all);
      expect(seen.picture()).toEqual(reference.picture());
      return JSON.stringify(seen.picture());
    });
    expect(pictures[1]).not.toBe(pictures[0]);
    expect(working).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it.each([0, 1, 2, 3] as const)('when an airport is built, turns to another road and is torn down, seen from side %i', (direction) => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    world.setMilestone(MILESTONES.length - 1);
    world.setMoney(1_000_000);
    const turn = new Turn(direction, SIZE, SIZE);
    const [seen, reference] = [viewer(seenFrom(world, turn)), viewer(seenFrom(world, turn))];
    const all = { terrain: { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE }, buildings: { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE } };
    seen.render(all);
    const steps = [[Tool.AIRPORT, { x: 10, y: 10 }], [Tool.ROAD, { x: 15, y: 12 }], [Tool.BULLDOZE, { x: 15, y: 12 }], [Tool.ROAD, { x: 12, y: 9 }], [Tool.BULLDOZE, { x: 14, y: 14 }]] as const;
    const pictures = steps.map(([tool, at]) => {
      act(world, seen, () => {
        const result = executeClick(tool, at, world);
        expect(result.changedTiles.length, tool).toBeGreaterThan(0);
        return result;
      }, turn);
      seen.render(all);
      reference.tiles.markDirty();
      reference.render(all);
      expect(seen.picture()).toEqual(reference.picture());
      return JSON.stringify(seen.picture());
    });
    expect(new Set(pictures).size).toBe(steps.length);
  });

  it('while data views open and close over a city that grows, loses power and is rebuilt', () => {
    const rand = createRng(3);
    const world = town();
    run(world, 100);
    const view = randomView(rand);
    const seen = viewer(world);
    const tools = [Tool.ROAD, Tool.BULLDOZE, Tool.POWER_PLANT, Tool.SCHOOL, Tool.TERRAIN_UP, Tool.TERRAIN_DOWN];
    const views: DataView[] = ['none', 'traffic', 'jobs', 'utilities', 'services', 'land', 'subway'];
    const drawn = new Set<DataView>();
    let shown: DataView = 'none';
    for (let frame = 0; frame < 200; frame++) {
      if (rand() < 0.3) shown = views[Math.floor(rand() * views.length)];
      if (rand() < 0.2) view.move();
      if (rand() < 0.5) {
        const { changedTiles, changedBuildingIds } = world.tick();
        seen.tiles.markTilesChanged(changedTiles);
        seen.tiles.markBuildingsChanged(changedBuildingIds);
      }
      if (rand() < 0.4) act(world, seen, () => executeClick(tools[Math.floor(rand() * tools.length)], { x: Math.floor(rand() * SIZE), y: Math.floor(rand() * SIZE) }, world));
      seen.render(view.bounds(), shown);
      const fresh = viewer(world);
      fresh.render(view.bounds(), shown);
      expect(seen.picture()).toEqual(fresh.picture());
      if (seen.data().length > 0) drawn.add(shown);
    }
    expect([...drawn].sort()).toEqual(views.slice(1).sort());
  });

  const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
  const everything = { terrain: all, buildings: all };

  // Without a tick in between, as while the game is paused.
  it.each<[string, DataView, Tool, TileCoord[]]>([
    ['roads built beside busy ones', 'traffic', Tool.ROAD, Array.from({ length: 19 }, (_, i) => ({ x: i + 2, y: 0 }))],
    ['raised ground', 'land', Tool.TERRAIN_UP, [{ x: 24, y: 24 }]],
    ['a new park', 'land', Tool.PARK, [{ x: 24, y: 20 }]],
  ])('at once for %s', (_, shown, tool, tiles) => {
    const world = town();
    run(world, 100);
    const seen = viewer(world);
    seen.render(everything, shown);
    const before = seen.data();
    for (const tile of tiles) act(world, seen, () => executeClick(tool, tile, world));
    seen.render(everything, shown);
    // Else the new viewer would only see what the old one has brought up to date.
    world.recomputeLandValueIfDirty();
    const fresh = viewer(world);
    fresh.render(everything, shown);
    expect(seen.data()).not.toEqual(before);
    expect(seen.picture()).toEqual(fresh.picture());
  });

  it.each<DataView>(['traffic', 'jobs', 'utilities', 'services', 'land', 'subway'])('for empty zones, which %s tells apart by their type', (shown) => {
    const world = town();
    const seen = viewer(world);
    const letters = [null, Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL, Tool.BULLDOZE].map((tool) => {
      if (tool) act(world, seen, () => executeClick(tool, { x: 24, y: 20 }, world));
      seen.render(everything, shown);
      return JSON.stringify(seen.letters());
    });
    expect(new Set(letters).size).toBe(4);
    expect(letters[4]).toBe(letters[0]);
  });
});
