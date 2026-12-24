import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import { ELEVATION_HEIGHT } from '@/game/core';
import type { BuildingVisualInput } from '../TileVisual';
import { SHADOW_Z } from './paintKit';
import { ZoneBuildingVisual } from './ZoneBuildingVisual';
import { TOP_PX } from './zoneBuildings';

const input: BuildingVisualInput = {
  buildingId: 1,
  type: 'residential',
  level: 1,
  density: 0,
  structureRect: { x: 0, y: 0, w: 1, h: 1 },
  frontage: 'S',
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
    const visual = new ZoneBuildingVisual();
    const [ground, hill] = [0, 2].map((renderHeight) => visual.getBadgePoint({ ...input, level: 5, renderHeight }));
    expect(hill).toEqual({ x: ground.x, y: ground.y - 2 * ELEVATION_HEIGHT });
    // The middle of a one-tile lot is 16 px below its back corner.
    expect(ground.y).toBeLessThan(16 - 0.7 * TOP_PX.residential[5][0]);
    visual.dispose();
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

  it('keeps every drawing of a big city through a blackout', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const city = Array.from({ length: 1200 }, (_, i): BuildingVisualInput => ({
      ...input, buildingId: i, type: 'commercial', level: 2 + (i % 4), structureRect: { x: i % 60, y: i >> 5, w: 1, h: 1 },
    }));
    const bodies = city.map((b) => visual.mount(b, parent)) as Graphics[];
    const drawings = bodies.map((body) => body.context);
    expect(new Set(drawings).size).toBeGreaterThan(600);
    city.forEach((b, i) => visual.update({ ...b, powered: false }, bodies[i]));
    expect(drawings.some((drawing) => drawing.destroyed)).toBe(false);
    city.forEach((b, i) => visual.update(b, bodies[i]));
    expect(bodies.every((body, i) => body.context === drawings[i])).toBe(true);
    visual.dispose();
  });

  it('lets go of drawings that no building has shown for long, never of one that shows', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const shown = visual.mount(input, parent) as Graphics;
    const at = (x: number, y: number): BuildingVisualInput => ({ ...input, structureRect: { x, y, w: 1, h: 1 }, type: 'commercial' });
    const first = visual.mount(at(1, 0), parent) as Graphics;
    const drawing = first.context;
    visual.unmount(first);
    // Looks repeat after a while, so take many places, ids and levels.
    for (let i = 0; i < 1200; i++) visual.unmount(visual.mount({ ...at(2 + (i % 60), 1 + (i >> 5)), buildingId: i, level: 2 + (i % 4) }, parent));
    expect(drawing.destroyed).toBe(true);
    expect(shown.context.destroyed).toBe(false);
    visual.dispose();
  });

  it('lets go of drawings that one building has grown out of', () => {
    const visual = new ZoneBuildingVisual();
    const body = visual.mount(input, new Container()) as Graphics;
    const drawing = body.context;
    for (let i = 0; i < 1200; i++) visual.update({ ...input, buildingId: i, type: 'commercial', level: 2 + (i % 4), structureRect: { x: i % 60, y: i >> 5, w: 1, h: 1 } }, body);
    expect(drawing.destroyed).toBe(true);
    expect(body.context.destroyed).toBe(false);
    visual.dispose();
  });

  it('puts the badge on the low block while that is what stands there', () => {
    const visual = new ZoneBuildingVisual();
    const tower: BuildingVisualInput = { ...input, type: 'commercial', level: 5, density: 2 };
    const high = visual.getBadgePoint(tower);
    visual.low = true;
    const low = visual.getBadgePoint(tower);
    expect(low.y - high.y).toBeGreaterThan(100);
    // The middle of a one-tile lot is 16 px below its back corner.
    expect(16 - low.y).toBeLessThan(20);
    visual.dispose();
  });
});
