import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import { World } from '../core/World';
import { StructureRenderer } from './StructureRenderer';

describe('StructureRenderer', () => {
  it('redraws when a reset hands an id to another type', () => {
    const world = new World(4, 4, { regenerate: false });
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const place = (type: 'water_tower' | 'park') => {
      world.getStructureMap().clear();
      world.getStructureMap().addStructure({ type, footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
      renderer.render(world);
      return [...container.children] as Graphics[];
    };

    const tower = place('water_tower');
    expect(place('water_tower')).toEqual(tower);
    const park = place('park');
    expect(park).toHaveLength(2);
    expect(tower.every((g) => g.destroyed)).toBe(true);
    renderer.destroy();
  });
});
