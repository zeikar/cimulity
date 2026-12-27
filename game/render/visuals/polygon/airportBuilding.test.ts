import { describe, expect, it } from 'vitest';
import { SIDES } from '@/game/render/streetSides';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { drawAirport } from './airportBuilding';

describe('the drawing of an airport', () => {
  it('stands on its 5 by 5 tiles', () => {
    for (const front of SIDES) {
      const kit = drawAirport(1, front);
      const along = kit.shapes.flatMap((s) => s.points).map((p) => [p.x / 2 + p.y, p.y - p.x / 2]);
      // Along the two axes of the map, in px: 32 a tile.
      for (const axis of [0, 1]) expect(Math.max(...along.map((v) => v[axis])), front).toBeLessThanOrEqual(5 * 32 + 1);
      expect(kit.top).toBeLessThanOrEqual(MAX_BUILDING_LIFT_PX);
    }
  });

  it('shows another side for every turn, and its lamps shine at night', () => {
    const kits = SIDES.map((front) => drawAirport(1, front));
    expect(new Set(kits.map(({ shapes }) => JSON.stringify(shapes))).size).toBe(4);
    for (const { shapes } of kits) expect(shapes.some(({ lit }) => lit)).toBe(true);
  });
});
