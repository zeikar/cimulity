import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/prng';
import { TileType, createTile } from '../../core/Tile';
import { World } from '../../core/World';
import { footprintCells } from '../../core/zoneGrowth';
import { seenFrom } from '../cityView';
import { DepthOrder } from '../depthOrder';
import { screenToTileRaw, tileToScreen } from '../IsoTransform';
import { parksOf } from '../structureLook';
import { Turn } from '../turn';
import type { DecoKind } from '../visuals/polygon/decorationPlacement';
import { parkObjectsForCell } from '../visuals/polygon/parkPlan';
import { FootTraffic, pavementsOf, pointOn } from './footTraffic';
import { ParkLayers, zInPark, type Step, type Thing } from './parkLayers';

const at = (x: number, z: number, half = 10): Thing => ({ z, sides: () => [x - half, x + half] });

describe('zInPark', () => {
  it('has people behind and before the trees, benches and lamps that they touch, from all four sides, at every step of every way', () => {
    const SIZE = 64;
    const world = new World(SIZE, SIZE, { regenerate: false });
    const map = world.getMap();
    for (let i = 0; i < SIZE; i++) for (const y of [9, 30]) map.setTile(i, y, createTile(i, y, TileType.ROAD));
    // One wide, one a strip and one with a hole: all kinds of scenes are there.
    for (const tile of [...footprintCells({ x: 5, y: 10, w: 40, h: 20 }), ...footprintCells({ x: 50, y: 10, w: 1, h: 20 }), ...footprintCells({ x: 5, y: 31, w: 9, h: 9 })]) {
      if (tile.x === 9 && tile.y === 35) continue;
      map.setTile(tile.x, tile.y, createTile(tile.x, tile.y, TileType.PARK));
      world.getStructureMap().addStructure({ type: 'park', anchor: tile, footprint: [tile] });
    }
    const plans = [...parksOf(world).values()];
    expect(plans.map(({ look }) => look)).toEqual(expect.arrayContaining(['walk', 'lake', 'garden', 'fair', 'meadow']));
    const people = new FootTraffic();
    people.plan(pavementsOf(world));
    /** From the middle of the picture to each side, in px at full size, without the thin edge of a crown. */
    const reach: Partial<Record<DecoKind, number>> = { oak: 19, willow: 20, tree0: 17, tree1: 14, birch: 13, fir: 14, bush: 8, bench: 9, lamp: 3 };
    for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, SIZE, SIZE), depth = new DepthOrder();
      depth.update(seenFrom(world, turn));
      /** By a rough place on the screen. */
      const steps = new Map<string, { x: number; y: number; z: number }[]>();
      const cellOf = (x: number, y: number) => `${Math.floor(x / 40)} ${Math.floor(y / 40)}`;
      for (const way of people.parkWays()) for (let i = 0; i <= 20; i++) {
        const on = pointOn(way.path, (way.path.length * i) / 20, 0.5);
        const point = turn.point({ x: way.x + on.x, y: way.y + on.y });
        const step = { ...tileToScreen(point), z: zInPark(point, way, turn, depth) };
        const { sight } = way.stroll!;
        if (sight) {
          // The carousel itself, which is drawn on the tile in front of its middle.
          const middle = turn.point(sight), { x, y } = tileToScreen(middle);
          const z = depth.zIndexOf({ x: Math.floor(middle.x), y: Math.floor(middle.y) }, middle);
          if (Math.abs(step.x - x) < sight.near * 32 * Math.SQRT2 && Math.abs(step.y - y) > 1) expect(step.z > z).toBe(step.y > y);
        }
        const cell = cellOf(step.x, step.y);
        steps.set(cell, [...(steps.get(cell) ?? []), step]);
      }
      let [met, wrong] = [0, 0];
      for (const plan of plans) for (const { kind, scale, dx, dy } of parkObjectsForCell(1, plan)) {
        const tile = turn.tile(plan), lean = turn.offset({ x: dx, y: dy }), { x: u, y: v } = screenToTileRaw(lean.x, lean.y);
        const point = { x: tile.x + 0.5 + u, y: tile.y + 0.5 + v };
        const { x, y } = tileToScreen(point), z = depth.zIndexOf(tile, point);
        const near = (reach[kind] ?? 0) * scale + 2;
        for (const step of [-40, 0, 40].flatMap((dx) => [-40, 0, 40].flatMap((dy) => steps.get(cellOf(x + dx, y + dy)) ?? []))) {
          if (Math.abs(step.x - x) > near || Math.abs(step.y - y) < 2 || step.y > y + 20 || step.y < y - 40) continue;
          met++;
          if (step.z > z !== step.y > y) wrong++;
        }
      }
      expect(met).toBeGreaterThan(3000);
      // Beside a fountain or a carousel there is no right place between it and a bench on another tile, and at the line between two tiles a tree can be 2 px off.
      expect(wrong / met).toBeLessThan(0.0014);
    }
  });
});

describe('ParkLayers', () => {
  it('has one layer for people whom nothing parts', () => {
    const layers = new ParkLayers();
    expect(layers.plan([], [])).toEqual(new Set());
    expect(layers.layerOf(3)).toBe(3);
    expect(layers.plan([], [{ x: 0, z: 1 }, { x: 90, z: 2 }]).size).toBe(1);
    // Beside a tree, behind another one or before a third.
    const [layer, ...more] = layers.plan([at(0, 1), at(100, 2), at(200, 3)], [{ x: 0, z: 1.5 }, { x: 200, z: 2.5 }, { x: 50, z: 0.5 }, { x: 50, z: 3.5 }]);
    expect(more).toEqual([]);
    expect(layer).toBeGreaterThan(1);
    expect(layer).toBeLessThan(3);
  });

  it('has one on each side of what people pass behind and before, and of what is everywhere', () => {
    const steps = [{ x: 0, z: 0.5 }, { x: 0, z: 1.5 }];
    for (const thing of [at(5, 1), { z: 1 }]) {
      const layers = new ParkLayers();
      expect(layers.plan([thing], steps).size).toBe(2);
      expect(layers.layerOf(0.9)).toBeLessThan(1);
      expect(layers.layerOf(1.1)).toBeGreaterThan(1);
    }
    // Two things at one place are both asked.
    expect(new ParkLayers().plan([at(80, 1), at(5, 1)], steps).size).toBe(2);
    expect(new ParkLayers().plan([at(80, 1), at(-80, 1)], steps).size).toBe(1);
  });

  it('shows everybody right before and behind all that they touch, and people among each other, with few layers', () => {
    const random = createRng(3);
    let [layersInAll, thingsInAll] = [0, 0];
    for (let round = 0; round < 200; round++) {
      const some = <T>(n: number, make: () => T) => Array.from({ length: n }, make);
      const place = () => ({ x: random() * 400, z: random() * 10 });
      const spots = some(30, () => ({ ...place(), half: 4 + random() * 16 }));
      const steps: Step[] = some(60, place).sort((a, b) => a.z - b.z);
      const layers = new ParkLayers();
      const planned = layers.plan(spots.map(({ x, z, half }) => at(x, z, half)), steps);
      let before = -Infinity;
      for (const { x, z } of steps) {
        const layer = layers.layerOf(z);
        expect(planned.has(layer)).toBe(true);
        expect(layer).toBeGreaterThanOrEqual(before);
        before = layer;
        for (const spot of spots) if (Math.abs(spot.x - x) < spot.half + 5) expect(layer > spot.z).toBe(z > spot.z);
      }
      layersInAll += planned.size;
      thingsInAll += spots.length;
    }
    expect(layersInAll).toBeLessThan(thingsInAll * 0.7);
  });
});
