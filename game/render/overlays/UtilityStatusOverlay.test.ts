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
import { StructureRenderer } from '../StructureRenderer';
import { MILESTONES } from '@/game/core/milestones';
import { footprintCells } from '@/game/core/zoneGrowth';
import { structureFootprintSize, type StructureType } from '@/game/core/StructureMap';
import { UtilityStatusOverlay } from './UtilityStatusOverlay';

const NO_STRUCTURES = { drawn: () => null };

describe('the sign over a building that no road touches', () => {
  const SIZE = 24;

  /** A city with these structures, the first one's corner on 2, 2, each on ground of its own. */
  function scene(types: readonly StructureType[], direction: 0 | 1 | 2 | 3 = 0) {
    const world = new World(SIZE, SIZE, { regenerate: false });
    world.setMilestone(MILESTONES.length - 1);
    const place = (type: StructureType, i: number) => {
      const anchor = { x: 2 + 5 * (i % 4), y: 2 + 5 * Math.floor(i / 4) };
      return world.getStructureMap().addStructure({ type, anchor, footprint: footprintCells({ ...anchor, ...structureFootprintSize(type) }) })!;
    };
    const structures = types.map(place);
    const buildings = new Container();
    const above = new Container();
    const registry = buildPixiAppRegistry();
    const construction = new Construction();
    const tiles = new TileRenderer(new Container(), buildings, registry, construction);
    const drawn = new StructureRenderer(buildings, construction);
    const overlay = new UtilityStatusOverlay(above, buildings, registry, drawn, tiles);
    const city = seenFrom(world, new Turn(direction, SIZE, SIZE));
    const render = (zoom = 1) => {
      tiles.markDirty();
      tiles.render(city);
      drawn.render(city, tiles.getDepthOrder());
      overlay.render(city, tiles.getDepthOrder(), undefined, construction, zoom);
      return above.children.filter(({ visible, alpha }) => visible && alpha > 0);
    };
    return { world, structures, above, construction, drawn, overlay, city, render };
  }

  it.each([['power_plant', 1], ['water_tower', 1], ['police_station', 1], ['fire_station', 1], ['hospital', 1], ['school', 1],
    ['park', 0], ['central_station', 0], ['botanical_garden', 0], ['sky_tower', 0]] as const)('%s has %i', (type, signs) => {
    const { render, overlay, above } = scene([type]);
    expect(render()).toHaveLength(signs);
    expect(render(0.2)).toHaveLength(signs);
    overlay.destroy();
    expect(above.children).toHaveLength(0);
  });

  it.each([0, 1, 2, 3] as const)('hangs just above each of them, seen from side %i, until a road touches it', (direction) => {
    const { world, structures, drawn, render } = scene(['power_plant', 'police_station'], direction);
    const places = () => render().map(({ x, y }) => [x, y].map(Math.round)).sort((a, b) => a[0] - b[0]);
    const topOf = ({ id }: { id: number }) => {
      const { body, silhouette: { shapes } } = drawn.drawn(id)!;
      const points = shapes.flatMap((shape) => shape.points);
      const y = Math.min(...points.map((point) => point.y));
      // The mouth of a chimney is round, the lamp of the police pointed.
      const top = points.filter((point) => point.y < y + 1).map((point) => point.x);
      return [body.x + (Math.min(...top) + Math.max(...top)) / 2, body.y + y - 8].map(Math.round);
    };
    expect(places()).toEqual(structures.map(topOf).sort((a, b) => a[0] - b[0]));
    // A road at a corner does not touch it.
    world.getMap().setTile(1, 1, createTile(1, 1, TileType.ROAD));
    expect(places()).toHaveLength(2);
    world.getMap().setTile(1, 2, createTile(1, 2, TileType.ROAD));
    expect(places()).toEqual([topOf(structures[1])]);
    world.getMap().setTile(1, 2, createTile(1, 2, TileType.GRASS));
    expect(places()).toHaveLength(2);
    world.getStructureMap().removeStructure(structures[0].id);
    expect(places()).toEqual([topOf(structures[1])]);
  });

  it.each([0, 2] as const)('waits until the building is up, seen from side %i', (direction) => {
    const { structures: [{ id }], drawn, construction, city, render } = scene(['fire_station'], direction);
    drawn.markTilesChanged([city.getStructureMap().getStructure(id)!.anchor]);
    construction.step(0, true);
    expect(render()).toHaveLength(0);
    construction.step(60, true);
    expect(render()).toHaveLength(1);
  });

  it('lies under the badges, and takes the light of the hour, which they do not', () => {
    const { world, above, overlay, render } = scene(['police_station']);
    world.getMap().getBuildings().addBuilding({
      type: 'residential', level: 1, density: 0, age: 0, abandoned: false, frontage: 'S',
      anchor: { x: 3, y: 4 }, footprint: [{ x: 3, y: 4 }], structureRect: { x: 3, y: 4, w: 1, h: 1 },
    });
    const tints = () => above.children.map(({ tint }) => tint);
    overlay.showLight(0x8090c0);
    render();
    expect(tints()).toEqual([0x8090c0, 0xffffff]);
    overlay.showLight(0xffe0c0);
    expect(tints()).toEqual([0xffe0c0, 0xffffff]);
  });
});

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
    const overlay = new UtilityStatusOverlay(roofs, buildings, registry, NO_STRUCTURES, tiles);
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
    const overlay = new UtilityStatusOverlay(roofs, buildings, registry, NO_STRUCTURES, tiles);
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
    const overlay = new UtilityStatusOverlay(new Container(), buildings, registry, NO_STRUCTURES, tiles);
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
    const overlay = new UtilityStatusOverlay(new Container(), buildings, registry, NO_STRUCTURES, tiles);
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

  it('has one icon for an area without a road, and for tiles too steep for theirs one above everything built, at every zoom', () => {
    const world = new World(8, 8, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 3 }, { x: 7, y: 3 }, world);
    executeClick(Tool.POWER_PLANT, { x: 0, y: 1 }, world);
    for (let i = 0; i < 3; i++) executeClick(Tool.TERRAIN_UP, { x: 5, y: 5 }, world);
    zoneSlopes(world, Tool.ZONE_RESIDENTIAL, { x: 3, y: 4 }, { x: 5, y: 4 });
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 3, y: 4 }, { x: 5, y: 4 }, world);
    const buildings = new Container();
    const registry = buildPixiAppRegistry();
    const tiles = new TileRenderer(new Container(), buildings, registry);
    const above = new Container();
    const overlay = new UtilityStatusOverlay(above, buildings, registry, NO_STRUCTURES, tiles);
    const icons = (zoom?: number) => {
      tiles.markDirty();
      tiles.render(world);
      overlay.render(world, tiles.getDepthOrder(), undefined, new Construction(), zoom);
      return [above, buildings].map(({ children }) => children.filter(({ visible }) => visible).length);
    };
    // Tile 3 is flat and powered, 5 climbs three steps, and the uneven ground between takes no zone.
    expect(icons()).toEqual([1, 0]);
    expect(icons(0.4)).toEqual([1, 0]);
    // Two steps get walls.
    world.getTerrain().unsafeSetVertexHeight(5, 5, 3);
    world.getTerrain().unsafeSetVertexHeight(6, 5, 3);
    expect(icons()).toEqual([0, 0]);
    // Without a road no slope is too steep for it.
    executeDrag(Tool.BULLDOZE, { x: 0, y: 3 }, { x: 7, y: 3 }, world);
    expect(icons()).toEqual([0, 2]);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 1, y: 5 }, { x: 3, y: 5 }, world);
    expect(icons()).toEqual([0, 2]);
    expect(icons(0.4)).toEqual([0, 0]);
    overlay.destroy();
    tiles.destroy();
  });
});
