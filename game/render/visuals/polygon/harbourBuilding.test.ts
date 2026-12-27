import { describe, expect, it } from 'vitest';
import { ELEVATION_HEIGHT } from '@/game/core/Terrain';
import { coast } from '@/game/core/testCoast';
import { footprintCells } from '@/game/core/zoneGrowth';
import { DepthOrder } from '@/game/render/depthOrder';
import { seenFrom } from '@/game/render/cityView';
import { SIDES } from '@/game/render/streetSides';
import { placeOf } from '@/game/render/structureLook';
import { Turn } from '@/game/render/turn';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { drawFerryTerminal } from './ferryBuilding';
import { drawHarbour } from './harbourBuilding';

describe.each([['harbour', drawHarbour], ['ferry terminal', drawFerryTerminal]])('the drawing of a %s', (_, draw) => {
  it('stands on its ground and on one tile of shore, but for the booms over the ship and the wall in the water', () => {
    for (const water of SIDES) {
      const kit = draw(1, water);
      const [fx, fy] = kit.shapes.flatMap((s) => s.points).reduce(([x, y], p) => [Math.max(x, p.x / 2 + p.y), Math.max(y, p.y - p.x / 2)], [-Infinity, -Infinity]);
      // Along the two axes of the map, in px: 32 a tile.
      expect(fx, water).toBeLessThanOrEqual((water === 'SE' ? 4 : 3) * 32 + ELEVATION_HEIGHT + 1);
      expect(fy, water).toBeLessThanOrEqual((water === 'SW' ? 4 : 3) * 32 + ELEVATION_HEIGHT + 1);
      expect(kit.top).toBeLessThanOrEqual(MAX_BUILDING_LIFT_PX);
    }
  });

  it('shows another side for every turn, and its lamps shine at night', () => {
    const kits = SIDES.map((water) => draw(1, water));
    expect(new Set(kits.map(({ shapes }) => JSON.stringify(shapes))).size).toBe(4);
    for (const { shapes } of kits) expect(shapes.some(({ lit }) => lit)).toBe(true);
  });
});

describe('a harbour in the city', () => {
  const SIZE = 16;
  const city = () => {
    const world = coast(SIZE, 9);
    world.getStructureMap().addStructure({ type: 'harbour', anchor: { x: 6, y: 6 }, footprint: footprintCells({ x: 6, y: 6, w: 3, h: 3 }) });
    return world;
  };

  it('has its quay at the water, whatever side it is seen from', () => {
    const sides = ([0, 1, 2, 3] as const).map((direction) => {
      const seen = seenFrom(city(), new Turn(direction, SIZE, SIZE));
      const [harbour] = [...seen.getStructureMap().iterStructures()];
      return placeOf(seen, harbour).water!;
    });
    expect(sides[0]).toBe('SW');
    expect(new Set(sides).size).toBe(4);
  });

  it('is one with its quay in the order of drawing', () => {
    const depth = new DepthOrder();
    depth.update(city());
    const mine = depth.zIndexAt(6, 6);
    for (const [x, y] of [[8, 8], [6, 9], [8, 9]]) expect(depth.zIndexAt(x, y)).toBe(mine);
    expect(depth.zIndexAt(9, 9)).toBeGreaterThan(mine);
    expect(depth.zIndexAt(5, 9)).toBeLessThan(mine);
  });
});
