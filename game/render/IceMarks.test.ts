import { Container, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { SEA_LEVEL } from '../core/Terrain';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { FREEZE } from './frozenLakes';
import { IceMarks, iceMarks } from './IceMarks';
import { screenToTileRaw } from './IsoTransform';
import { Turn } from './turn';

const SIZE = 40;
/** A square lake, up to `to` on both axes. */
function lake(to = 34): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = 6; y <= to; y++) for (let x = 6; x <= to; x++) world.getTerrain().unsafeSetVertexHeight(x, y, SEA_LEVEL);
  return world;
}

describe('iceMarks', () => {
  it('has cracks and shine on some tiles of a frozen lake, all of them on its ice, from every side', () => {
    const world = lake();
    const counts = ([0, 1, 2, 3] as const).map((direction) => {
      const marks = iceMarks(seenFrom(world, new Turn(direction, SIZE, SIZE)));
      for (const { points } of marks) for (const point of points) {
        const { x, y } = screenToTileRaw(point.x, point.y);
        expect(Math.min(x, y)).toBeGreaterThan(5.8);
        expect(Math.max(x, y)).toBeLessThan(34.2);
      }
      return ['crack', 'shine'].map((kind) => marks.filter((mark) => mark.kind === kind).length);
    });
    expect(counts[0][0]).toBeGreaterThan(30);
    expect(counts[0][1]).toBeGreaterThan(30);
    expect(new Set(counts.map(String)).size).toBe(1);
  });

  it('has none on open water, on land or under a bridge', () => {
    expect(iceMarks(lake(SIZE))).toEqual([]);
    expect(iceMarks(new World(SIZE, SIZE, { regenerate: false }))).toEqual([]);
    const world = lake();
    for (let x = 6; x < 34; x++) world.getMap().setTile(x, 20, createTile(x, 20, TileType.ROAD));
    for (const { points } of iceMarks(world)) for (const point of points) expect(Math.abs(screenToTileRaw(point.x, point.y).y - 20.5)).toBeGreaterThan(0.5);
  });
});

describe('IceMarks', () => {
  it('shows them once the ice is thick, and draws them again only for another city', () => {
    const container = new Container(), ice = new IceMarks(container), graphics = container.children[0] as Graphics;
    let drawn = 0;
    const { clear } = graphics;
    graphics.clear = () => { drawn++; return clear.call(graphics); };
    const world = lake();
    for (const winter of [0, 0.5, FREEZE.to]) {
      ice.render(world, 1, winter);
      expect(graphics.visible).toBe(false);
    }
    expect(drawn).toBe(0);
    for (const [revision, winter] of [[1, 0.95], [1, 1], [2, 1]]) ice.render(world, revision, winter);
    expect([graphics.visible, graphics.alpha, drawn]).toEqual([true, 1, 2]);
    expect(graphics.context.instructions).toHaveLength(3);
    ice.render(lake(SIZE), 3, 1);
    expect(graphics.context.instructions).toHaveLength(0);
    ice.destroy();
  });
});
