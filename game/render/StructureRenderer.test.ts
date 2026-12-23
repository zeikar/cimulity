import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import { World } from '../core/World';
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
