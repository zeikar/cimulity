import { describe, expect, it, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { GroundDetails } from './GroundDetails';
import { Turn } from './turn';

const SIZE = 32;
const ALL = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };

function openLand() {
  const world = new World(SIZE, SIZE, { regenerate: false });
  const view = seenFrom(world, new Turn(0, SIZE, SIZE));
  const ground = new Container();
  return { world, view, ground, details: new GroundDetails(ground) };
}

describe('what grows on the ground', () => {
  it('is drawn again only beside a tile that changed', () => {
    const { world, view, details } = openLand();
    details.render(view, 1, ALL, 1, false);
    const clear = vi.spyOn(Graphics.prototype, 'clear');
    details.render(view, 2, ALL, 1, false);
    expect(clear).not.toHaveBeenCalled();
    world.getMap().setTile(12, 12, createTile(12, 12, TileType.ROAD));
    details.render(view, 3, ALL, 1, false);
    // Tufts and plants of one square.
    expect(clear).toHaveBeenCalledTimes(2);
    clear.mockRestore();
  });

  it('shows no flowers in a data view, from afar, or out of view', () => {
    const { view, ground, details } = openLand();
    const shown = () => ground.children.filter((child) => child.visible && (child as Graphics).context.instructions.length > 0).length;
    details.render(view, 1, ALL, 1, false);
    const all = shown();
    expect(all).toBeGreaterThan(4);
    details.render(view, 1, ALL, 1, true);
    expect(shown()).toBe(0);
    details.render(view, 1, ALL, 0.3, false);
    expect(shown()).toBe(0);
    details.render(view, 1, { ...ALL, maxX: 8 }, 1, false);
    expect(shown()).toBeLessThan(all);
    details.render(view, 1, ALL, 1, false);
    expect(shown()).toBe(all);
  });
});
