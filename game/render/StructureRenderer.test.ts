import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import { World } from '../core/World';
import type { DataView } from './dataView';
import { DepthOrder } from './depthOrder';
import { StructureRenderer } from './StructureRenderer';
import { SHADOW_Z } from './visuals/polygon/paintKit';

describe('StructureRenderer', () => {
  it('redraws when a reset hands an id to another type', () => {
    const world = new World(4, 4, { regenerate: false });
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    const place = (type: 'water_tower' | 'park') => {
      world.getStructureMap().clear();
      world.getStructureMap().addStructure({ type, footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
      depth.update(world);
      renderer.render(world, depth);
      return [...container.children] as Graphics[];
    };

    const tower = place('water_tower');
    expect(place('water_tower')).toEqual(tower);
    const park = place('park');
    expect(park).toHaveLength(2);
    expect(tower.every((g) => g.destroyed)).toBe(true);
    renderer.destroy();
  });

  it('greys every structure in a data view except those it is about', () => {
    const world = new World(6, 6, { regenerate: false });
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
    const block = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }];
    world.getStructureMap().addStructure({ type: 'police_station', footprint: block, anchor: block[0] });
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    depth.update(world);
    const drawn = (view: DataView) => {
      renderer.render(world, depth, undefined, view);
      return (container.children.filter((c) => c.zIndex !== SHADOW_Z) as Graphics[]).map(({ context, tint }) => ({ context, tint }));
    };
    const [tower, police] = drawn('none');
    const utilities = drawn('utilities');
    expect(utilities[0]).toEqual(tower);
    expect(utilities[1].context).not.toBe(police.context);
    const services = drawn('services');
    expect(services[0].context).not.toBe(tower.context);
    expect(services[1]).toEqual(police);
    expect(drawn('land').some(({ context }) => context === tower.context || context === police.context)).toBe(false);
    expect(drawn('none')).toEqual([tower, police]);
    renderer.destroy();
  });

  it('is a low block in the views about the ground, also for the pointer, and a park stays as it is', () => {
    const world = new World(6, 6, { regenerate: false });
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
    world.getStructureMap().addStructure({ type: 'park', footprint: [{ x: 3, y: 3 }], anchor: { x: 3, y: 3 } });
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    depth.update(world);
    const tops = (view: DataView) => {
      renderer.render(world, depth, undefined, view);
      return [...renderer.pickTargets(world)].map(({ silhouette }) => -silhouette.minY);
    };
    const [tower, park] = tops('jobs');
    expect(tower).toBeGreaterThan(60);
    for (const view of ['traffic', 'land'] as const) {
      const [low, same] = tops(view);
      expect(low).toBeLessThan(20);
      expect(same).toBe(park);
    }
    expect(tops('none')).toEqual([tower, park]);
    renderer.destroy();
  });

  it('sorts a structure by the depth of its anchor, and a park just above the shadows', () => {
    const world = new World(6, 6, { regenerate: false });
    const add = (type: 'water_tower' | 'park', at: number) =>
      world.getStructureMap().addStructure({ type, footprint: [{ x: at, y: at }], anchor: { x: at, y: at } });
    add('water_tower', 1);
    add('water_tower', 3);
    add('park', 5);
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    depth.update(world);
    renderer.render(world, depth);

    const [back, front, park] = container.children.filter((c) => c.zIndex !== SHADOW_Z).map((c) => c.zIndex);
    expect([back, front]).toEqual([depth.zIndexAt(1, 1), depth.zIndexAt(3, 3)]);
    expect(front).toBeGreaterThan(back);
    expect(park).toBe(SHADOW_Z + 1);
    renderer.destroy();
  });
});
