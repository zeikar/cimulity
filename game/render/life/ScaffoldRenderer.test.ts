import { describe, expect, it, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import { World } from '../../core/World';
import { TileRenderer } from '../TileRenderer';
import { Construction } from './construction';
import { ScaffoldRenderer } from './ScaffoldRenderer';

describe('ScaffoldRenderer', () => {
  it.each(['in the same frame', 'in the next frame'])('shows what stood there before through a blackout of a big city %s', (when) => {
    const world = new World(64, 64, { regenerate: false });
    const buildings = world.getMap().getBuildings();
    const city = Array.from({ length: 1000 }, (_, i) => {
      const at = { x: 2 * (i % 32), y: i >> 5 };
      return buildings.addBuilding({
        type: 'commercial', level: 2 + (i % 3), density: 0, age: 0, abandoned: false, frontage: 'S', anchor: at, footprint: [at], structureRect: { ...at, w: 1, h: 1 },
      })!;
    });
    const isPowered = vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
    const layer = new Container();
    const construction = new Construction();
    const tiles = new TileRenderer(new Container(), layer, undefined, construction);
    const scaffold = new ScaffoldRenderer(layer);
    const frame = (seconds: number) => {
      construction.step(seconds, true);
      tiles.render(world);
      scaffold.render(construction, tiles.getDepthOrder());
    };
    const drawn = () => layer.children.flatMap((child) => (child instanceof Graphics ? [child] : (child.children as Graphics[])));
    const destroyed = () => drawn().filter(({ context }) => context.destroyed).length;
    frame(0);
    const before = layer.children.length;

    for (const building of city.slice(0, 20)) building.level = 5;
    tiles.markBuildingsChanged(city.slice(0, 20).map(({ id }) => id));
    if (when === 'in the next frame') frame(0.01);
    isPowered.mockReturnValue(false);
    tiles.markTilesChanged([{ x: 1, y: 63 }]);
    frame(0.01);
    expect([...construction.underWay()].flatMap((work) => work.before)).toHaveLength(20);
    expect(destroyed()).toBe(0);

    // All of it is over, and nothing of it stays.
    const shown = [...construction.underWay()].flatMap((work) => work.before.flatMap(({ drawings }) => drawings));
    frame(9);
    frame(0);
    expect(layer.children).toHaveLength(before);
    expect(shown.every((drawing) => drawing.destroyed)).toBe(true);
    expect(destroyed()).toBe(0);
    scaffold.destroy();
    tiles.destroy();
  });
});
