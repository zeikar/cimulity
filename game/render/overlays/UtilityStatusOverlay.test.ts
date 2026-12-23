import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { World } from '@/game/core/World';
import { TileType, createTile } from '@/game/core/Tile';
import { TileRenderer, buildPixiAppRegistry } from '../TileRenderer';
import { UtilityStatusOverlay } from './UtilityStatusOverlay';

describe('UtilityStatusOverlay', () => {
  it('sorts the icon of an empty zone with the buildings, and keeps a roof badge above them all', () => {
    const world = new World(8, 8, { regenerate: false });
    const map = world.getMap();
    map.setTile(3, 3, createTile(3, 3, TileType.ZONE_RESIDENTIAL));
    const at = (x: number, y: number) =>
      map.getBuildings().addBuilding({
        type: 'commercial', level: 5, density: 2, age: 0, abandoned: false, frontage: 'S',
        anchor: { x, y }, footprint: [{ x, y }], structureRect: { x, y, w: 1, h: 1 },
      });
    const buildings = new Container();
    const roofs = new Container();
    const registry = buildPixiAppRegistry();
    const tiles = new TileRenderer(new Container(), buildings, registry);
    const overlay = new UtilityStatusOverlay(roofs, buildings, registry);
    const render = () => {
      tiles.markDirty();
      tiles.render(world);
      overlay.render(world, tiles.getDepthOrder());
    };
    const zIndexOf = (x: number, y: number) => tiles.getDepthOrder().zIndexAt(x, y);

    render();
    const [icon, ...others] = buildings.children;
    expect(others).toHaveLength(0);
    expect(icon.zIndex).toBe(zIndexOf(3, 3));

    at(2, 2);
    at(4, 4);
    render();
    // More buildings move the ranks, and the icon with them.
    expect(icon.zIndex).toBe(zIndexOf(3, 3));
    expect(icon.zIndex).toBeGreaterThan(zIndexOf(2, 2));
    expect(icon.zIndex).toBeLessThan(zIndexOf(4, 4));
    expect(roofs.children).toHaveLength(2);

    at(3, 3);
    render();
    expect(icon.destroyed).toBe(true);
    overlay.destroy();
    tiles.destroy();
  });
});
