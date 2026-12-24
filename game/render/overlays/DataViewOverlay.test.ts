import { expect, it } from 'vitest';
import { Container, GpuGraphicsContext, buildContextBatches, type Graphics } from 'pixi.js';
import { World } from '@/game/core/World';
import { TileType, createTile } from '@/game/core/Tile';
import { DataViewOverlay } from './DataViewOverlay';

// Else each of the hundreds of letters over a zoned district is a draw call of its own.
it.each([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy])))('draws letters that Pixi batches, on a slope of %i, %i', (dx, dy) => {
  const world = new World(4, 4, { regenerate: false });
  for (let y = 0; y <= 4; y++) for (let x = 0; x <= 4; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 8 + dx * x + dy * y);
  [TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL, TileType.ZONE_INDUSTRIAL].forEach((type, x) => world.getMap().setTile(x, 1, createTile(x, 1, type)));
  const container = new Container();
  const all = { minX: 0, maxX: 4, minY: 0, maxY: 4 };
  new DataViewOverlay(container).render(world, 'utilities', () => null, { terrain: all, buildings: all });

  const vertices = (container.children as Graphics[]).map(({ context }) => {
    const gpu = new GpuGraphicsContext();
    buildContextBatches(context, gpu);
    return gpu.geometryData.vertices.length / 2;
  });
  expect(vertices).toHaveLength(3);
  expect(Math.min(...vertices)).toBeGreaterThan(0);
  expect(Math.max(...vertices)).toBeLessThan(200);
});
