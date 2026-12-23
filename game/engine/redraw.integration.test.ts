/**
 * TileRenderer redraws only what it must. After every frame its picture has to be the one a renderer
 * that redraws everything draws, whatever the order of moves, ticks and actions.
 */

import { describe, expect, it } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import { World } from '../core/World';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { isBuildingPowered } from '../core/PowerMap';
import { createRng } from '../core/prng';
import { StructureRenderer } from '../render/StructureRenderer';
import { TileRenderer } from '../render/TileRenderer';
import { tileToScreen } from '../render/IsoTransform';
import { visibleTileBounds, type VisibleTileBounds } from '../render/viewportCulling';
import { Tool } from '../tools/Tool';
import type { ToolResult } from '../tools';
import { executeClick, executeDrag } from './CommandDispatcher';
import { BLOCKS, buildings, run, servicedTown } from './happinessTestTown';

const SIZE = 26;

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

function viewer(world: World) {
  const ground = new Container();
  const built = new Container();
  const tiles = new TileRenderer(ground, built);
  const structures = new StructureRenderer(built);
  return {
    tiles,
    render(bounds: VisibleTileBounds) {
      tiles.render(world, bounds);
      structures.render(world, tiles.getDepthOrder(), bounds);
    },
    /** Every drawing with its place, shapes and colours, back to front. Only drop shadows share a zIndex; their order does not show. */
    picture() {
      return [ground, built].map((layer) =>
        layer.children
          .map((child): [number, string] => {
            const { context, x, y } = child as Graphics;
            const shapes = context.instructions.map(({ action, data }) => {
              const { style, path } = data as { style: { color: number; alpha: number }; path: { instructions: unknown } };
              return [action, style.color, style.alpha, path.instructions];
            });
            return [child.zIndex, JSON.stringify([x, y, shapes])];
          })
          .sort(([za, a], [zb, b]) => za - zb || (a < b ? -1 : Number(a > b)))
      );
    },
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
  };
}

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

  /** One action, marked as GameSession marks it; how many zone buildings gained or lost power by it. */
  function act(world: World, seen: ReturnType<typeof viewer>, execute: () => ToolResult): number {
    const powered = () => new Map(buildings(world).map((b) => [b.id, isBuildingPowered(b, world.getPowerMap())]));
    const before = powered();
    const { changedTiles, affectedTiles, removedBuildingIds } = execute();
    seen.tiles.markTilesChanged(changedTiles);
    seen.tiles.markTilesChanged(affectedTiles);
    seen.tiles.markBuildingsChanged(removedBuildingIds);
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

  it('while the player builds, tears down and shapes the land', () => {
    const rand = createRng(2);
    const at = () => ({ x: Math.floor(rand() * SIZE), y: Math.floor(rand() * SIZE) });
    const world = town();
    run(world, 100);
    const view = randomView(rand);
    const seen = viewer(world);
    const reference = viewer(world);
    const tools = Object.values(Tool).filter((tool) => tool !== Tool.SELECT);
    const done = new Set<Tool>();
    let switched = 0;
    for (let frame = 0; frame < 500; frame++) {
      if (rand() < 0.2) view.move();
      // Often enough to keep land free for the other tools.
      const tool = rand() < 0.4 ? Tool.BULLDOZE : tools[Math.floor(rand() * tools.length)];
      const start = at();
      const end = { x: Math.min(SIZE - 1, start.x + Math.floor(rand() * 4)), y: Math.min(SIZE - 1, start.y + Math.floor(rand() * 4)) };
      switched += act(world, seen, () => {
        const result = rand() < 0.6 ? executeClick(tool, start, world) : executeDrag(tool, start, end, world);
        if (result.changedTiles.length > 0) done.add(tool);
        return result;
      });
      seen.render(view.bounds());
      reference.tiles.markDirty();
      reference.render(view.bounds());
      expect(seen.picture()).toEqual(reference.picture());
    }
    expect([...done].sort()).toEqual([...tools].sort());
    expect(switched).toBeGreaterThan(20);
  });
});
