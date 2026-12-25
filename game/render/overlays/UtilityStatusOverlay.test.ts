import { describe, expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { ELEVATION_HEIGHT } from '@/game/core/Terrain';
import { World } from '@/game/core/World';
import { TileType, createTile } from '@/game/core/Tile';
import { executeClick, executeDrag } from '@/game/engine/CommandDispatcher';
import { zoneSlopes } from '@/game/engine/zonedSlopes';
import { Tool } from '@/game/tools';
import { TileRenderer, buildPixiAppRegistry } from '../TileRenderer';
import { seenFrom } from '../cityView';
import { screenToTileRaw } from '../IsoTransform';
import { Construction } from '../life/construction';
import { Turn } from '../turn';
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
      overlay.render(world, tiles.getDepthOrder(), undefined, new Construction());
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

  it('shows a roof badge only once a new building is up', () => {
    const world = new World(8, 8, { regenerate: false });
    const buildings = new Container();
    const roofs = new Container();
    const registry = buildPixiAppRegistry();
    const construction = new Construction();
    const tiles = new TileRenderer(new Container(), buildings, registry, construction);
    const overlay = new UtilityStatusOverlay(roofs, buildings, registry);
    const badge = (seconds: number) => {
      construction.step(seconds, true);
      tiles.render(world);
      overlay.render(world, tiles.getDepthOrder(), undefined, construction);
      return roofs.children[0]?.alpha;
    };
    expect(badge(0)).toBeUndefined();
    const { id } = world.getMap().getBuildings().addBuilding({
      type: 'residential', level: 1, density: 0, age: 0, abandoned: false, frontage: 'S',
      anchor: { x: 3, y: 3 }, footprint: [{ x: 3, y: 3 }], structureRect: { x: 3, y: 3, w: 1, h: 1 },
    })!;
    tiles.markBuildingsChanged([id]);
    expect(badge(0)).toBe(0);
    expect(badge(0.7)).toBe(0);
    expect(badge(2)).toBe(1);
    overlay.destroy();
    tiles.destroy();
  });

  it('asks for the badge point of the look that the building is drawn with', () => {
    const world = new World(8, 8, { regenerate: false });
    const { id } = world.getMap().getBuildings().addBuilding({
      type: 'residential', level: 1, density: 0, age: 0, abandoned: false, frontage: 'E',
      anchor: { x: 3, y: 3 }, footprint: [{ x: 3, y: 3 }], structureRect: { x: 3, y: 3, w: 1, h: 1 },
    })!;
    const registry = buildPixiAppRegistry();
    const visual = registry.getBuilding('residential');
    const [mount, badge] = [vi.spyOn(visual, 'mount'), vi.spyOn(visual, 'getBadgePoint')];
    const buildings = new Container();
    const tiles = new TileRenderer(new Container(), buildings, registry);
    const overlay = new UtilityStatusOverlay(new Container(), buildings, registry);
    tiles.render(world);
    overlay.render(world, tiles.getDepthOrder(), undefined, new Construction());
    // The street has no say in it.
    expect({ ...badge.mock.lastCall![0], street: 'SE' }).toEqual(mount.mock.lastCall![0]);
    expect(badge.mock.lastCall![0]).toMatchObject({ buildingId: id, frontage: 'E' });
    overlay.destroy();
    tiles.destroy();
  });

  it.each([0, 1, 2, 3] as const)('keeps the signs of empty zones on their tiles, seen from side %i', (direction) => {
    const world = new World(12, 9, { regenerate: false });
    const map = world.getMap();
    // Two areas without a road, a small one and one of two blocks, and one beside a street without power.
    const zone = (x0: number, y0: number, w: number, h: number) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) map.setTile(x, y, createTile(x, y, TileType.ZONE_COMMERCIAL));
    };
    zone(0, 0, 2, 2);
    zone(4, 0, 8, 4);
    zone(1, 7, 4, 1);
    for (let x = 0; x < 12; x++) map.setTile(x, 8, createTile(x, 8, TileType.ROAD));
    const turn = new Turn(direction, 12, 9);
    const city = seenFrom(world, turn);
    const buildings = new Container();
    const registry = buildPixiAppRegistry();
    const tiles = new TileRenderer(new Container(), buildings, registry);
    const overlay = new UtilityStatusOverlay(new Container(), buildings, registry);
    tiles.render(city);
    overlay.render(city, tiles.getDepthOrder(), undefined, new Construction());
    const height = world.getTerrain().getRenderHeight(0, 0);
    const places = buildings.children.map(({ position }) => {
      // From the sign at the back corner of its tile to the middle of the tile.
      const { x, y } = screenToTileRaw(position.x, position.y + height * ELEVATION_HEIGHT + 13);
      const core = turn.coreTile({ x: Math.floor(x), y: Math.floor(y) });
      return [core.x, core.y];
    });
    expect(places.sort((a, b) => a[0] - b[0] || a[1] - b[1])).toEqual([[0, 0], [2, 7], [5, 1], [9, 1]]);
    overlay.destroy();
    tiles.destroy();
  });

  it('has one icon for an area without a road, and for tiles on a slope one above everything built, at every zoom', () => {
    const world = new World(8, 8, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 3 }, { x: 7, y: 3 }, world);
    executeClick(Tool.POWER_PLANT, { x: 0, y: 1 }, world);
    executeClick(Tool.TERRAIN_UP, { x: 5, y: 5 }, world);
    zoneSlopes(world, Tool.ZONE_RESIDENTIAL, { x: 3, y: 4 }, { x: 5, y: 4 });
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 4 }, { x: 5, y: 4 }, world);
    const buildings = new Container();
    const registry = buildPixiAppRegistry();
    const tiles = new TileRenderer(new Container(), buildings, registry);
    const above = new Container();
    const overlay = new UtilityStatusOverlay(above, buildings, registry);
    const icons = (zoom?: number) => {
      tiles.markDirty();
      tiles.render(world);
      overlay.render(world, tiles.getDepthOrder(), undefined, new Construction(), zoom);
      expect(above.children.map(({ visible }) => visible)).toEqual([true]);
      return buildings.children.filter(({ visible }) => visible).length;
    };
    // Tile 3 is flat and powered, 5 is a ramp, and the uneven ground between takes no zone.
    expect(icons()).toBe(0);
    executeDrag(Tool.BULLDOZE, { x: 0, y: 3 }, { x: 7, y: 3 }, world);
    expect(icons()).toBe(1);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 1, y: 5 }, { x: 3, y: 5 }, world);
    expect(icons()).toBe(1);
    expect(icons(0.4)).toBe(0);
    overlay.destroy();
    tiles.destroy();
  });
});
