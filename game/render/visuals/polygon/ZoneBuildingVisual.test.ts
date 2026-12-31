import { describe, expect, it, vi } from 'vitest';
import { Container, Texture, type Graphics, type GraphicsContext } from 'pixi.js';
import { ELEVATION_HEIGHT } from '@/game/core';
import type { BuildingVisualInput } from '../TileVisual';
import { times } from '../style/daylight';
import { SHADOW_COLOR } from '../style/tone';
import * as paintKit from './paintKit';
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
  street: 'SW',
  abandoned: false,
  powered: true,
};

const layers = (building: Container) => (building.children as Graphics[]).map(({ context }) => context);
const bodyOf = (building: Container) => layers(building)[0];
const colorsOf = ({ instructions }: GraphicsContext) => instructions.map(({ data }) => (data as { style: { color: number } }).style.color);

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
    const [a, b] = [visual.mount(input, parent), visual.mount(input, parent)];
    expect(layers(a).every((drawing, i) => drawing === layers(b)[i])).toBe(true);
    visual.update({ ...input, powered: false }, a);
    expect(bodyOf(a)).not.toBe(bodyOf(b));
    visual.dispose();
  });

  it('has no shadow on higher ground before it', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const lowest = (horizon?: BuildingVisualInput['horizon']) => {
      visual.mount({ ...input, horizon }, parent);
      const { context } = parent.children.at(-2) as Graphics;
      expect(context.instructions.length).toBeGreaterThan(0);
      return context.bounds.maxY;
    };
    expect(lowest()).toBeGreaterThan(22);
    expect(lowest([{ x: -100, y: 20 }, { x: 100, y: 20 }])).toBeCloseTo(20, 1);
    visual.dispose();
  });

  it('paints nothing for a building that was prepared', () => {
    const visual = new ZoneBuildingVisual();
    const paint = vi.spyOn(paintKit, 'paintFaces');
    visual.prepare(input);
    expect(paint).toHaveBeenCalled();
    paint.mockClear();
    visual.mount(input, new Container());
    expect(paint).not.toHaveBeenCalled();
    paint.mockRestore();
    visual.dispose();
  });

  it('is prepared only while there is room, so that a building that leaves the view has none of them painted again', () => {
    const visual = new ZoneBuildingVisual();
    const city = Array.from({ length: 1200 }, (_, i) => ({ ...input, buildingId: i, level: 2 + (i % 4), structureRect: { x: i % 60, y: i >> 5, w: 1, h: 1 } }));
    expect(city.findIndex((building) => !visual.prepare(building))).toBeGreaterThan(400);
    const paint = vi.spyOn(paintKit, 'paintFaces');
    visual.unmount(visual.mount({ ...input, abandoned: true }, new Container()));
    paint.mockClear();
    expect(city.some((building) => visual.prepare(building))).toBe(false);
    expect(paint).not.toHaveBeenCalled();
    paint.mockRestore();
    visual.dispose();
  });

  it('draws only the front again when a turn or a road brings the street to another wall, and keeps it for the way back', () => {
    const visual = new ZoneBuildingVisual();
    // A house without anything see-through over its door: from behind its front is empty.
    const house = { ...input, buildingId: 2 };
    const building = visual.mount(house, new Container());
    const [body, front] = layers(building);
    visual.update({ ...house, street: 'away' }, building);
    expect(visual.getDrawings(building).drawings.every((drawing) => drawing === body)).toBe(true);
    expect(building.children.map(({ visible }) => visible)).toEqual([true, false]);
    visual.update({ ...house, street: 'SE' }, building);
    expect(bodyOf(building)).toBe(body);
    expect(layers(building)[1]).not.toBe(front);
    expect(visual.getDrawings(building).drawings.every((drawing, i) => drawing === layers(building)[i])).toBe(true);
    visual.update(house, building);
    expect(layers(building)[1]).toBe(front);
    visual.dispose();
    expect([body.destroyed, front.destroyed]).toEqual([true, true]);
  });

  it('draws an abandoned building the same with or without power, and unlike any lived-in one', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const drawing = (state: Partial<BuildingVisualInput>) =>
      bodyOf(visual.mount({ ...input, ...state }, parent));
    const abandoned = drawing({ abandoned: true });
    expect(drawing({ abandoned: true, powered: false })).toBe(abandoned);
    expect(abandoned).not.toBe(drawing({}));
    expect(abandoned).not.toBe(drawing({ powered: false }));
    visual.dispose();
  });

  it('takes one grey drawing for every tint, keeps it through an update, and gets its own back', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const [a, b] = [visual.mount(input, parent), visual.mount(input, parent)];
    const own = layers(a);
    visual.setTint(a, 0xff0000);
    visual.setTint(b, 0x0000ff);
    layers(a).forEach((grey, i) => {
      expect(grey).toBe(layers(b)[i]);
      expect(grey).not.toBe(own[i]);
      expect(colorsOf(grey).every((color) => (color >> 16) === (color & 0xff))).toBe(true);
      expect(colorsOf(own[i])).not.toEqual(colorsOf(grey));
    });
    visual.update({ ...input, powered: false }, a);
    expect(a.tint).toBe(0xff0000);
    visual.update(input, a);
    visual.setTint(a, null);
    layers(a).forEach((drawing, i) => expect(drawing).toBe(own[i]));
    expect(a.tint).toBe(0xffffff);
    visual.dispose();
  });

  it('has a grey shadow under a tint, whose colour alone may say something', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const building = visual.mount(input, parent);
    const shadow = parent.children.find((child) => child !== building) as Graphics;
    const seen = () => colorsOf(shadow.context).map((color) => times(color, shadow.tint));
    expect(seen().every((color) => color === SHADOW_COLOR)).toBe(true);
    visual.setTint(building, 0x0000ff);
    for (const color of seen()) expect(new Set([color >> 16, (color >> 8) & 255, color & 255]).size).toBe(1);
    visual.setTint(building, null);
    expect(seen().every((color) => color === SHADOW_COLOR)).toBe(true);
    visual.dispose();
  });

  it('batches its drawings, and lets go of them when the building is unmounted', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const body = visual.mount(input, parent);
    const drawings = [(parent.children[0] as Graphics).context, ...layers(body)];
    expect(drawings.map((d) => d.batchMode)).toEqual(['batch', 'batch', 'batch']);
    visual.unmount(body);
    for (const event of ['update', 'unload'] as const) {
      expect(drawings.map((d) => d.listenerCount(event))).toEqual([0, 0, 0]);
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

  it('draws every building of one size and zone as the same low block while a view asks for it', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const tower: BuildingVisualInput = { ...input, buildingId: 2, type: 'commercial', level: 5, density: 2 };
    const [home, office] = [input, tower].map((b) => visual.mount(b, parent));
    const own = bodyOf(office);
    visual.low = true;
    visual.update(input, home);
    visual.update(tower, office);
    const shop = visual.mount({ ...tower, buildingId: 3, level: 2 }, parent);
    expect(bodyOf(office)).toBe(bodyOf(shop));
    // In the colour of its zone and the light of the day; a tint from a data view or a reach has neither.
    expect(colorsOf(bodyOf(office))).not.toEqual(colorsOf(bodyOf(home)));
    visual.setTint(shop, 0xffffff);
    expect(bodyOf(shop).instructions.map(({ data }) => (data as { style: { texture: Texture } }).style.texture === Texture.WHITE).every(Boolean)).toBe(true);
    expect(bodyOf(office).instructions.map(({ data }) => (data as { style: { texture: Texture } }).style.texture === Texture.WHITE).some(Boolean)).toBe(false);
    expect(office.children.map(({ visible }) => visible)).toEqual([true, false]);
    expect(-visual.getSilhouette(office).minY).toBeLessThan(20);
    visual.low = false;
    visual.update(tower, office);
    expect(bodyOf(office)).toBe(own);
    expect(office.children.map(({ visible }) => visible)).toEqual([true, true]);
    visual.dispose();
  });

  it('keeps every drawing of a big city through a blackout', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const city = Array.from({ length: 1200 }, (_, i): BuildingVisualInput => ({
      ...input, buildingId: i, type: 'commercial', level: 2 + (i % 4), structureRect: { x: i % 60, y: i >> 5, w: 1, h: 1 },
    }));
    const bodies = city.map((b) => visual.mount(b, parent));
    const drawings = bodies.map(bodyOf);
    expect(new Set(drawings).size).toBeGreaterThan(600);
    city.forEach((b, i) => visual.update({ ...b, powered: false }, bodies[i]));
    expect(drawings.some((drawing) => drawing.destroyed)).toBe(false);
    city.forEach((b, i) => visual.update(b, bodies[i]));
    expect(bodies.every((body, i) => bodyOf(body) === drawings[i])).toBe(true);
    visual.dispose();
  });

  it('lets go of drawings that no building has shown for long, never of one that shows', () => {
    const visual = new ZoneBuildingVisual();
    const parent = new Container();
    const shown = bodyOf(visual.mount(input, parent));
    const at = (x: number, y: number): BuildingVisualInput => ({ ...input, structureRect: { x, y, w: 1, h: 1 }, type: 'commercial' });
    const first = visual.mount(at(1, 0), parent);
    const drawing = bodyOf(first);
    visual.unmount(first);
    // Looks repeat after a while, so take many places, ids and levels.
    for (let i = 0; i < 1200; i++) visual.unmount(visual.mount({ ...at(2 + (i % 60), 1 + (i >> 5)), buildingId: i, level: 2 + (i % 4) }, parent));
    expect(drawing.destroyed).toBe(true);
    expect(shown.destroyed).toBe(false);
    visual.dispose();
  });

  it('lets go of drawings that one building has grown out of', () => {
    const visual = new ZoneBuildingVisual();
    const body = visual.mount(input, new Container());
    const drawing = bodyOf(body);
    for (let i = 0; i < 1200; i++) visual.update({ ...input, buildingId: i, type: 'commercial', level: 2 + (i % 4), structureRect: { x: i % 60, y: i >> 5, w: 1, h: 1 } }, body);
    expect(drawing.destroyed).toBe(true);
    expect(bodyOf(body).destroyed).toBe(false);
    visual.dispose();
  });

  // Pixi reads the drawing of a hidden Graphics too, and a destroyed one stops its ticker for good.
  it.each([['a turn hides its front', 'away', false], ['it is a low block', 'SW', true]] as const)('has no destroyed drawing after %s', (_, street, low) => {
    const visual = new ZoneBuildingVisual();
    // From behind its front is empty.
    const house = { ...input, buildingId: 2 };
    const building = visual.mount(house, new Container());
    visual.low = low;
    visual.update({ ...house, street }, building);
    expect(building.children.map(({ visible }) => visible)).toEqual([true, false]);
    expect(layers(building).map(({ destroyed }) => destroyed)).toEqual([false, false]);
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
