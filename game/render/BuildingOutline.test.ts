import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import { createTile, TileType } from '../core/Tile';
import { World } from '../core/World';
import type { Building } from '../core/Building';
import type { StructureType } from '../core/StructureMap';
import { BuildingOutline } from './BuildingOutline';
import { SEE_THROUGH } from './seeThrough';
import { HOVER_COLOR, SELECTED_COLOR } from './SelectionRenderer';
import { StructureRenderer } from './StructureRenderer';
import { TileRenderer } from './TileRenderer';

const home = (x: number, y: number, w = 1, level = 3): Omit<Building, 'id'> => ({
  type: 'residential', level, density: 0, age: 0, abandoned: false, frontage: 'S', anchor: { x, y },
  footprint: Array.from({ length: w }, (_, i) => ({ x: x + i, y })), structureRect: { x, y, w, h: 1 },
});

function city() {
  const world = new World(12, 12, { regenerate: false });
  const layer = new Container();
  const tiles = new TileRenderer(new Container(), layer);
  const structures = new StructureRenderer(layer);
  const buildings = world.getMap().getBuildings();
  const outline = new BuildingOutline(layer, SELECTED_COLOR);
  const line = () => layer.children.find((child) => child.label === 'outline') as Graphics | undefined;
  return {
    world, layer, tiles, structures, outline, buildings, line,
    draw() {
      tiles.markDirty();
      tiles.render(world);
      structures.render(world, tiles.getDepthOrder());
    },
    place(type: StructureType, x: number, y: number) {
      return world.getStructureMap().addStructure({ type, footprint: [{ x, y }], anchor: { x, y } });
    },
  };
}

describe('BuildingOutline', () => {
  it('lies round its building, just behind it and in front of all that the building covers', () => {
    const { layer, tiles, structures, outline, buildings, place, draw, line } = city();
    const [back, middle] = [buildings.addBuilding(home(4, 4))!, buildings.addBuilding(home(5, 5))!];
    const tower = place('water_tower', 6, 6)!;
    draw();
    const zOf = (id: number) => tiles.drawn(id)!.body.zIndex;
    for (const [drawn, below] of [[tiles.drawn(middle.id)!, zOf(back.id)], [structures.drawn(tower.id)!, zOf(middle.id)]] as const) {
      outline.render(drawn, 1);
      const { body, silhouette } = drawn;
      expect(line()!.position).toMatchObject({ x: body.x, y: body.y });
      expect(line()!.zIndex).toBeLessThan(body.zIndex);
      expect(line()!.zIndex).toBeGreaterThan(below);
      const { minX, maxX, minY, maxY } = line()!.context.bounds;
      const points = silhouette.shapes.flatMap((shape) => shape.points);
      expect(minX).toBeLessThan(Math.min(...points.map((p) => p.x)));
      expect(maxX).toBeGreaterThan(Math.max(...points.map((p) => p.x)));
      expect(minY).toBeLessThan(Math.min(...points.map((p) => p.y)));
      expect(maxY).toBeGreaterThan(Math.max(...points.map((p) => p.y)));
    }
    expect(layer.children.filter((child) => child.label === 'outline')).toHaveLength(1);
  });

  it('follows its building when that rises, grows and gets another place in the draw order', () => {
    const { world, tiles, outline, buildings, draw, line } = city();
    const house = buildings.addBuilding(home(6, 6))!;
    draw();
    const { body } = tiles.drawn(house.id)!;
    body.scale.set(1, 0.4);
    outline.render(tiles.drawn(house.id), 1);
    expect(line()!.scale).toMatchObject({ x: 1, y: 0.4 });
    expect(line()!.origin).toMatchObject({ x: body.origin.x, y: body.origin.y });
    body.scale.set(1);
    const [height, z] = [line()!.context.bounds.height, line()!.zIndex];

    house.level = 5;
    world.getMap().setTile(6, 5, createTile(6, 5, TileType.ROAD));
    draw();
    outline.render(tiles.drawn(house.id), 1);
    expect(line()!.context.bounds.height).toBeGreaterThan(height);
    expect(line()!.zIndex).toBeGreaterThan(z);
    expect(line()!.zIndex).toBeLessThan(tiles.drawn(house.id)!.body.zIndex);
  });

  it('is drawn again only for another shape or zoom, as this makes Pixi collect the whole layer', () => {
    const { tiles, outline, buildings, draw, line } = city();
    const house = buildings.addBuilding(home(6, 6))!;
    draw();
    outline.render(tiles.drawn(house.id), 1);
    // As the renderer leaves it after a frame.
    line()!.context.dirty = false;
    outline.render(tiles.drawn(house.id), 1);
    expect(line()!.context.dirty).toBe(false);
    const { width } = line()!.context.bounds;
    outline.render(tiles.drawn(house.id), 2);
    expect(line()!.context.dirty).toBe(true);
    expect(line()!.context.bounds.width).toBeGreaterThan(width);
  });

  it('leaves the layer with its building, and comes back', () => {
    const { tiles, outline, buildings, draw, line } = city();
    const house = buildings.addBuilding(home(6, 6))!;
    draw();
    outline.render(tiles.drawn(house.id), 1);
    buildings.removeBuilding(house.id);
    draw();
    expect(tiles.drawn(house.id)).toBeNull();
    outline.render(tiles.drawn(house.id), 1);
    expect(line()).toBeUndefined();
    const next = buildings.addBuilding(home(6, 6))!;
    draw();
    outline.render(tiles.drawn(next.id), 1);
    expect(line()).toBeDefined();
  });

  it('is gone while one can see through its building, which would not hide the lines inside', () => {
    const { world, tiles, outline, buildings, draw, line } = city();
    const house = buildings.addBuilding(home(6, 6))!;
    draw();
    const [{ resize }] = tiles.pickTargets(world);
    for (const opacity of [1, SEE_THROUGH, 1]) {
      resize!(1, opacity);
      outline.render(tiles.drawn(house.id), 1);
      expect(line() !== undefined).toBe(opacity === 1);
    }
  });

  it('has a colour of its own for the selected and the hovered building', () => {
    const { tiles, buildings, draw } = city();
    const house = buildings.addBuilding(home(6, 6))!;
    draw();
    const colors = [HOVER_COLOR, SELECTED_COLOR].map((color) => {
      const layer = new Container();
      new BuildingOutline(layer, color).render(tiles.drawn(house.id), 1);
      return (layer.children[0] as Graphics).context.instructions.map(({ data }) => (data as { style: { color: number } }).style.color).at(-1);
    });
    expect(colors).toEqual([HOVER_COLOR, SELECTED_COLOR]);
  });
});
