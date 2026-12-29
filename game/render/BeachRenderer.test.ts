import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createTile, TileType } from '../core/Tile';
import { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { BeachRenderer } from './BeachRenderer';
import { DepthOrder } from './depthOrder';

const SIZE = 40;
const DAY = { hour: 12, summer: 1, winter: 0, rain: 0 };

/** A shore along the map with homes behind it. `collected`: whether Pixi has to collect the whole stage again since the last time. */
function setUp() {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, x < 20 ? 1 : 0);
  for (let y = 0; y < SIZE; y++) {
    world.getMap().setTile(16, y, createTile(16, y, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [{ x: 16, y }], anchor: { x: 16, y }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x: 16, y, w: 1, h: 1 } });
  }
  const stage = new Container({ isRenderGroup: true }), depth = new DepthOrder(), renderer = new BeachRenderer(stage);
  const render = (now: Partial<typeof DAY>, planned: TileCoord[] = []) => renderer.render(world, depth, false, { ...DAY, ...now }, planned);
  const collected = () => {
    const did = stage.renderGroup.structureDidChange;
    stage.renderGroup.structureDidChange = false;
    return did;
  };
  const seen = () => stage.children.filter((scene) => scene.visible && scene.alpha > 0).length;
  return { render, collected, seen };
}

describe('BeachRenderer', () => {
  it('never makes Pixi collect the whole stage again when somebody comes or goes', () => {
    const { render, collected, seen } = setUp();
    render({ hour: 0 });
    expect(collected()).toBe(true);
    expect(seen()).toBe(0);
    const counts = new Set<number>();
    const look = () => {
      expect(collected()).toBe(false);
      counts.add(seen());
    };
    for (let hour = 0; hour < 24; hour += 0.05) { render({ hour }); look(); }
    for (let rain = 0; rain < 1; rain += 0.02) { render({ rain }); look(); }
    for (let summer = 1; summer > 0; summer -= 0.02) { render({ summer, winter: 1 - summer }); look(); }
    expect(counts.size).toBeGreaterThan(5);
  });

  it('hides everybody under the preview of a tool, on the beach and in the water', () => {
    const { render, collected, seen } = setUp();
    render({});
    collected();
    expect(seen()).toBeGreaterThan(5);
    for (const x of [19, 20]) {
      render({}, Array.from({ length: SIZE }, (_, y) => ({ x, y })));
      expect(seen()).toBe(0);
    }
    expect(collected()).toBe(false);
  });
});
