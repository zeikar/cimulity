import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import { ELEVATION_HEIGHT } from '@/game/core';
import type { BuildingVisualInput } from '../TileVisual';
import { SHADOW_Z } from './paintKit';
import { ZoneBuildingVisual } from './ZoneBuildingVisual';

const input: BuildingVisualInput = {
  buildingId: 1,
  type: 'residential',
  level: 1,
  density: 0,
  structureRect: { x: 0, y: 0, w: 1, h: 1 },
  abandoned: false,
  powered: true,
};

describe('ZoneBuildingVisual', () => {
  it('adds a building and its shadow, and unmount removes both', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const body = visual.mount(input, parent);
    expect(parent.children.map((c) => c.zIndex)).toEqual([SHADOW_Z, 0]);
    visual.unmount(body);
    expect(parent.children).toHaveLength(0);
    visual.dispose();
  });

  it('shares one drawing per state and swaps it when the power goes', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const [a, b] = [visual.mount(input, parent), visual.mount(input, parent)] as Graphics[];
    expect(a.context).toBe(b.context);
    visual.update({ ...input, powered: false }, a);
    expect(a.context).not.toBe(b.context);
    visual.dispose();
  });

  it('puts the badge on the middle of the roof, at the height the building stands on', () => {
    // The middle of a one-tile lot is 16 px below its back corner; a level 5 ridge is 52 px up.
    const badge = new ZoneBuildingVisual().getBadgePoint({ ...input, level: 5, renderHeight: 2 });
    expect(badge.x).toBeCloseTo(0);
    expect(badge.y).toBeCloseTo(16 - 52 - 2 * ELEVATION_HEIGHT);
  });
});
