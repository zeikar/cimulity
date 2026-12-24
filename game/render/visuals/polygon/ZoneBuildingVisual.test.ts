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

  it('draws an abandoned building the same with or without power, and unlike any lived-in one', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const drawing = (state: Partial<BuildingVisualInput>) =>
      (visual.mount({ ...input, ...state }, parent) as Graphics).context;
    const abandoned = drawing({ abandoned: true });
    expect(drawing({ abandoned: true, powered: false })).toBe(abandoned);
    expect(abandoned).not.toBe(drawing({}));
    expect(abandoned).not.toBe(drawing({ powered: false }));
    visual.dispose();
  });

  it('takes one grey drawing for every tint, keeps it through an update, and gets its own back', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const [a, b] = [visual.mount(input, parent), visual.mount(input, parent)] as Graphics[];
    const own = a.context;
    visual.setTint(a, 0xff0000);
    visual.setTint(b, 0x0000ff);
    expect(a.context).toBe(b.context);
    expect(a.context).not.toBe(own);
    const colors = a.context.instructions.map(({ data }) => (data as { style: { color: number } }).style.color);
    expect(colors.every((color) => (color >> 16) === (color & 0xff))).toBe(true);
    expect(own.instructions.map(({ data }) => (data as { style: { color: number } }).style.color)).not.toEqual(colors);
    visual.update({ ...input, powered: false }, a);
    expect(a.tint).toBe(0xff0000);
    visual.update(input, a);
    visual.setTint(a, null);
    expect([a.context, a.tint]).toEqual([own, 0xffffff]);
    visual.dispose();
  });

  it('batches both drawings, and lets go of them when the building is unmounted', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const body = visual.mount(input, parent);
    const drawings = (parent.children as Graphics[]).map((g) => g.context);
    expect(drawings.map((d) => d.batchMode)).toEqual(['batch', 'batch']);
    visual.unmount(body);
    for (const event of ['update', 'unload'] as const) {
      expect(drawings.map((d) => d.listenerCount(event))).toEqual([0, 0]);
    }
    visual.dispose();
  });

  it('puts the badge on the middle of the roof, at the height the building stands on', () => {
    // The middle of a one-tile lot is 16 px below its back corner; a level 5 ridge is 52 px up.
    const badge = new ZoneBuildingVisual().getBadgePoint({ ...input, level: 5, renderHeight: 2 });
    expect(badge.x).toBeCloseTo(0);
    expect(badge.y).toBeCloseTo(16 - 52 - 2 * ELEVATION_HEIGHT);
  });

  it('fades the shadow with the building, but keeps that of what stood there before while the building waits unseen', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const body = visual.mount(input, parent);
    const shadow = parent.children.find((child) => child !== body)!;
    visual.setHeight(body, 1, 0.25);
    expect([body.alpha, shadow.alpha]).toEqual([0.25, 0.25]);
    visual.setHeight(body, 0.5, 0);
    expect([body.alpha, shadow.alpha]).toEqual([0, 1]);
    visual.dispose();
  });

  it('draws every building of one size as the same low block while a view asks for it', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const tower: BuildingVisualInput = { ...input, buildingId: 2, type: 'commercial', level: 5, density: 2 };
    const [home, office] = [input, tower].map((b) => visual.mount(b, parent)) as Graphics[];
    const own = office.context;
    visual.low = true;
    visual.update(input, home);
    visual.update(tower, office);
    expect(office.context).toBe(home.context);
    expect(-visual.getSilhouette(office).minY).toBeLessThan(20);
    visual.low = false;
    visual.update(tower, office);
    expect(office.context).toBe(own);
    visual.dispose();
  });
});
