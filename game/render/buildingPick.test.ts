import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { ELEVATION_HEIGHT } from '../core';
import { World } from '../core/World';
import type { Building } from '../core/Building';
import { structureFootprintSize, type StructureType } from '../core/StructureMap';
import type { ScreenCoord } from '../types/coordinates';
import { frontmostAt, silhouetteOf, type PickTarget } from './buildingPick';
import { StructureRenderer } from './StructureRenderer';
import { TileRenderer } from './TileRenderer';
import type { VisibleTileBounds } from './viewportCulling';
import { centralStationFaces } from './visuals/polygon/centralStationGeometry';
import { fracToLocal } from './visuals/polygon/massingGeometry';

const square = (x: number, y: number, size: number) => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

describe('frontmostAt', () => {
  const target = (over: Partial<PickTarget> = {}): PickTarget => ({
    // Two towers with a gap between them, and a 2 px pole on the left one.
    silhouette: silhouetteOf([
      { points: square(0, 0, 10) },
      { points: square(30, 0, 10) },
      { points: [{ x: 5, y: 0 }, { x: 5, y: -20 }], line: 2 },
    ]),
    at: { x: 100, y: 50 },
    z: 1,
    tile: { x: 7, y: 8 },
    ...over,
  });

  it('hits the shapes where they are placed, and neither the gap nor the box around them', () => {
    const at = (x: number, y: number) => frontmostAt({ x: 100 + x, y: 50 + y }, [target()]);
    expect(at(5, 5)).toEqual({ x: 7, y: 8 });
    expect(at(35, 5)).toEqual({ x: 7, y: 8 });
    expect(at(20, 5)).toBeNull();
    expect(at(35, -10)).toBeNull();
    expect(at(41, 5)).toBeNull();
  });

  it('hits a line as wide as it is drawn, up to its end', () => {
    const at = (x: number, y: number) => frontmostAt({ x: 100 + x, y: 50 + y }, [target()]);
    expect(at(5.9, -10)).not.toBeNull();
    expect(at(6.5, -10)).toBeNull();
    expect(at(5, -20.5)).not.toBeNull();
    expect(at(5, -22)).toBeNull();
  });

  it('hits the edge drawn around a shape, also where a sharp corner sticks out', () => {
    // A roof 10 px wide and 15 px high: the tip of its 1.4 px edge is 0.7 / sin(18.4 degrees) = 2.21 px above the ridge.
    const roof = [{ x: 0, y: 0 }, { x: 5, y: -15 }, { x: 10, y: 0 }];
    const at = (x: number, y: number, outline: boolean) =>
      frontmostAt({ x: 100 + x, y: 50 + y }, [target({ silhouette: silhouetteOf([{ points: roof, outline }]) })]) !== null;
    expect(at(5, 0.6, true)).toBe(true);
    expect(at(5, 0.8, true)).toBe(false);
    expect(at(5, -17.1, true)).toBe(true);
    expect(at(5, -17.4, true)).toBe(false);
    expect(at(5, 0.6, false)).toBe(false);
    expect(at(5, -17.1, false)).toBe(false);
  });

  it('takes the one drawn last, whatever the order it comes in', () => {
    const back = target({ z: 3, tile: { x: 1, y: 1 } });
    const front = target({ z: 4, tile: { x: 2, y: 2 } });
    const elsewhere = target({ z: 9, at: { x: 500, y: 50 } });
    for (const order of [[back, front, elsewhere], [elsewhere, front, back]]) {
      expect(frontmostAt({ x: 105, y: 55 }, order)).toEqual({ x: 2, y: 2 });
    }
    expect(frontmostAt({ x: 0, y: 0 }, [])).toBeNull();
  });
});

describe('picking what the renderers have drawn', () => {
  function setup(size = 12) {
    const world = new World(size, size, { regenerate: false });
    const buildings = new Container();
    const tiles = new TileRenderer(new Container(), buildings);
    const structures = new StructureRenderer(buildings);
    const render = (visible?: VisibleTileBounds) => {
      tiles.render(world, visible);
      structures.render(world, tiles.getDepthOrder(), visible);
    };
    const pick = (point: ScreenCoord) => frontmostAt(point, [...tiles.pickTargets(world), ...structures.pickTargets(world)]);
    const addBuilding = (over: Partial<Building>) => {
      const { x, y, w, h } = over.structureRect!;
      const footprint = Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
      return world.getMap().getBuildings().addBuilding({
        type: 'commercial', level: 5, density: 0, age: 0, abandoned: false, frontage: 'S', anchor: { x, y }, footprint,
        ...over, structureRect: over.structureRect!,
      })!;
    };
    const addStructure = (type: StructureType, x: number, y: number) => {
      const { w, h } = structureFootprintSize(type);
      const footprint = Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
      return world.getStructureMap().addStructure({ type, footprint, anchor: { x, y } })!;
    };
    /** Point `lift` px above ground point (tx, ty), which is in tiles of the whole map. */
    const above = (tx: number, ty: number, lift: number) => {
      const ground = world.getTerrain().getRenderHeight(0, 0) * ELEVATION_HEIGHT;
      return fracToLocal(tx, ty, lift + ground);
    };
    return { world, tiles, render, pick, addBuilding, addStructure, above };
  }

  it('the clock of a station is the station, and the sky beside its tower is not', () => {
    const { render, pick, addStructure, above } = setup();
    addStructure('central_station', 6, 6);
    render();
    const origin = above(6, 6, 0);
    for (const { center } of centralStationFaces('clock').tower.clocks) {
      expect(pick({ x: origin.x + center.x, y: origin.y + center.y })).toEqual({ x: 6, y: 6 });
    }
    expect(pick(above(7.6, 6.35, 80))).toBeNull();
    // Tower cap, hall roof, gable and both hall walls, each on that face alone.
    for (const [x, y, lift] of [[0.4, 0.52, 97], [1, 1.6, 34], [1.9, 1.28, 34], [1, 1.9, 14], [1.9, 1.3, 14]]) {
      expect(pick(above(6 + x, 6 + y, lift)), `${x},${y},${lift}`).toEqual({ x: 6, y: 6 });
    }
  });

  it('a police station covers the building behind it and gives way as soon as it is gone', () => {
    const { world, render, pick, addBuilding, addStructure, above } = setup();
    addBuilding({ structureRect: { x: 4, y: 4, w: 1, h: 1 } });
    const police = addStructure('police_station', 5, 5);
    render();
    const facade = above(4.5, 4.5, 10);
    expect(pick(facade)).toEqual({ x: 5, y: 5 });

    world.getStructureMap().removeStructure(police.id);
    // Before the next frame the station is still on the screen.
    expect(pick(facade)).toEqual({ x: 4, y: 4 });
    render();
    expect(pick(facade)).toEqual({ x: 4, y: 4 });
  });

  it('a leg of a water tower is the tower, and the gap between two legs is not', () => {
    // In a harbour neighbourhood, where the towers have legs.
    const { render, pick, addStructure, above } = setup(24);
    addStructure('water_tower', 17, 18);
    render();
    expect(pick(above(17.74, 18.26, 10))).toEqual({ x: 17, y: 18 });
    expect(pick(above(17.6, 18.4, 10))).toBeNull();
  });

  it('a tower covers the building behind it and gives way as soon as it is gone', () => {
    const { world, tiles, render, pick, addBuilding, above } = setup();
    addBuilding({ structureRect: { x: 4, y: 4, w: 1, h: 1 } });
    const front = addBuilding({ structureRect: { x: 5, y: 5, w: 1, h: 1 }, density: 2 });
    render();
    const facade = above(4.5, 4.5, 10);
    expect(pick(facade)).toEqual({ x: 5, y: 5 });

    world.getMap().getBuildings().removeBuilding(front.id);
    // Before the next frame the tower is still on the screen.
    expect(pick(facade)).toEqual({ x: 4, y: 4 });
    tiles.markBuildingsChanged([front.id]);
    render();
    expect(pick(facade)).toEqual({ x: 4, y: 4 });
  });

  it('follows a building that grew, left the view and came back', () => {
    const { world, tiles, render, pick, addBuilding, above } = setup();
    const { id } = addBuilding({ structureRect: { x: 5, y: 5, w: 1, h: 1 }, level: 1 });
    render();
    const high = above(5.5, 5.5, 45);
    expect(pick(high)).toBeNull();
    world.getMap().getBuildings().getBuilding(id)!.level = 5;
    tiles.markBuildingsChanged([id]);
    render();
    expect(pick(high)).toEqual({ x: 5, y: 5 });

    const away = { minX: 0, maxX: 2, minY: 0, maxY: 2 };
    render({ terrain: away, buildings: away });
    expect(pick(high)).toBeNull();
    render();
    expect(pick(high)).toEqual({ x: 5, y: 5 });
  });

  it('answers with a tile the building stands on, not with the corner of a deeper lot', () => {
    const { render, pick, addBuilding, above } = setup();
    const footprint = [3, 4, 5, 6].map((y) => ({ x: 5, y }));
    addBuilding({ footprint, anchor: { x: 5, y: 3 }, structureRect: { x: 5, y: 6, w: 1, h: 1 } });
    render();
    expect(pick(above(5.5, 6.5, 20))).toEqual({ x: 5, y: 6 });
  });
});
