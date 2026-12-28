import { Container, Sprite, Texture } from 'pixi.js';
import { expect, it, vi } from 'vitest';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { footprintCells } from '../../core/zoneGrowth';
import { seenFrom } from '../cityView';
import { DepthOrder } from '../depthOrder';
import { screenToTileRaw, tileToScreen } from '../IsoTransform';
import { parksOf } from '../structureLook';
import { Turn } from '../turn';
import { BUS, TRAIN } from '../visuals/style/buildingColors';
import { parkObjectsForCell } from '../visuals/polygon/parkPlan';
import { LAMPLIGHT, NOON, daylightAt, times } from '../visuals/style/daylight';
import { SUMMER } from '../visuals/style/seasons';
import { BoatTrips } from './boatTrips';
import { CAR_LAMPS } from './carShape';
import { CarTraffic } from './carTraffic';
import { SMOKE_SWATCHES } from './chimneySmoke';
import { Construction } from './construction';
import { FootTraffic, type Walker } from './footTraffic';
import { LifeRenderer, swatchesIn } from './LifeRenderer';

it('lets no car wait for people who stand still because they are too far away to be seen', () => {
  vi.spyOn(FootTraffic.prototype, 'isCrossed').mockReturnValue(true);
  const step = vi.spyOn(CarTraffic.prototype, 'step');
  const world = new World(8, 8, { regenerate: false });
  const depth = new DepthOrder();
  depth.update(world);
  const life = new LifeRenderer(new Container());
  const all = { minX: 0, minY: 0, maxX: 7, maxY: 7 };
  const waitsAt = (zoom: number) => {
    const view = { left: -300, right: 300, top: 0, bottom: 300, zoom };
    life.render(world, depth, () => [], { terrain: all, buildings: all }, view, 1 / 60, 1, new Construction(), [], false, { hour: 12, season: SUMMER });
    return step.mock.lastCall![4]?.isCrossed(1, 1, 0) ?? false;
  };
  expect([1, 0.55, 1].map(waitsAt)).toEqual([true, false, true]);
  life.destroy();
  vi.restoreAllMocks();
});

it('plans the boats again when a bridge comes or goes, and not for another road', () => {
  const plan = vi.spyOn(BoatTrips.prototype, 'plan');
  const world = new World(8, 8, { regenerate: false });
  for (const x of [4, 5]) world.getTerrain().unsafeSetVertexHeight(x, 4, 0);
  const depth = new DepthOrder();
  const life = new LifeRenderer(new Container());
  const all = { minX: 0, minY: 0, maxX: 7, maxY: 7 };
  const plansAfter = (x: number, y: number, type: TileType) => {
    world.getMap().setTile(x, y, createTile(x, y, type));
    depth.update(world);
    for (let i = 0; i < 2; i++) life.render(world, depth, () => [], { terrain: all, buildings: all }, { left: -300, right: 300, top: 0, bottom: 300, zoom: 1 }, 1 / 60, 1, new Construction(), [], false, { hour: 12, season: SUMMER });
    return plan.mock.calls.length;
  };
  expect([plansAfter(1, 1, TileType.ROAD), plansAfter(2, 1, TileType.ROAD), plansAfter(4, 4, TileType.ROAD), plansAfter(4, 4, TileType.GRASS)]).toEqual([1, 1, 2, 3]);
  life.destroy();
  vi.restoreAllMocks();
});

it('has every layer ready before a plane needs it, whatever side the airport is seen from', () => {
  const world = new World(24, 24, { regenerate: false });
  world.getStructureMap().addStructure({ type: 'airport', anchor: { x: 9, y: 9 }, footprint: footprintCells({ x: 9, y: 9, w: 5, h: 5 }) });
  world.getMap().setTile(11, 14, createTile(11, 14, TileType.ROAD));
  const all = { minX: 0, minY: 0, maxX: 23, maxY: 23 };
  for (const direction of [0, 1, 2, 3] as const) {
    const seen = seenFrom(world, new Turn(direction, 24, 24)), depth = new DepthOrder(), container = new Container();
    depth.update(seen);
    const life = new LifeRenderer(container);
    const layers = Array.from({ length: 900 }, () => {
      life.render(seen, depth, () => [], { terrain: all, buildings: all }, { left: -800, right: 800, top: 0, bottom: 900, zoom: 1 }, 0.1, 1, new Construction(), [], false, { hour: 12, season: SUMMER });
      return container.children.length;
    });
    expect(new Set(layers).size).toBe(1);
    // One on the ground of the airport and one for the sky.
    expect(layers[0]).toBeGreaterThanOrEqual(2);
    life.destroy();
  }
});

it('has all layers ready before anybody walks into a park, and shows people behind and before the trees from all four sides', () => {
  const world = new World(24, 24, { regenerate: false });
  for (let x = 0; x < 24; x++) world.getMap().setTile(x, 8, createTile(x, 8, TileType.ROAD));
  const parks = footprintCells({ x: 8, y: 9, w: 7, h: 6 });
  for (const tile of parks) {
    world.getMap().setTile(tile.x, tile.y, createTile(tile.x, tile.y, TileType.PARK));
    world.getStructureMap().addStructure({ type: 'park', anchor: tile, footprint: [tile] });
  }
  const objects = [...parksOf(world).values()].flatMap((plan) => parkObjectsForCell(1, plan).map(({ dx, dy }) => ({ tile: { x: plan.x, y: plan.y }, dx, dy })));
  const all = { minX: 0, minY: 0, maxX: 24, maxY: 24 };
  /** From the middle of a tree to each side, in px. */
  const REACH = 12;
  // One at a time, so that the layer that is not empty is theirs.
  const { step } = FootTraffic.prototype;
  let alone: Walker | undefined;
  vi.spyOn(FootTraffic.prototype, 'step').mockImplementation(function (this: FootTraffic, ...args) {
    step.apply(this, args);
    alone = this.walkers.find(({ piece }) => piece.stroll && !piece.stroll.pavement);
    if (alone) this.walkers.splice(0, this.walkers.length, alone);
  });
  for (const direction of [0, 1, 2, 3] as const) {
    const turn = new Turn(direction, 24, 24);
    const seen = seenFrom(world, turn), depth = new DepthOrder(), container = new Container();
    depth.update(seen);
    // As DecorationRenderer puts them there.
    const trees = objects.map(({ tile, dx, dy }) => {
      const [at, lean] = [turn.tile(tile), turn.offset({ x: dx, y: dy })];
      const { x: u, y: v } = screenToTileRaw(lean.x, lean.y);
      const point = { x: at.x + 0.5 + u, y: at.y + 0.5 + v };
      return container.addChild(new Sprite({ texture: Texture.WHITE, anchor: { x: 0.5, y: 1 }, width: 2 * REACH, height: 40, ...tileToScreen(point), zIndex: depth.zIndexOf(at, point) }));
    });
    const life = new LifeRenderer(container);
    const render = (zoom: number) => {
      life.render(seen, depth, () => [], { terrain: all, buildings: all }, { left: -800, right: 800, top: 0, bottom: 900, zoom }, 0.1, 1, new Construction(), [], false, { hour: 12, season: SUMMER });
      return container.children.length;
    };
    const counts = new Set<number>(), wrong = new Set<string>();
    let met = 0;
    for (let i = 0; i < 2500; i++) {
      counts.add(render(1));
      if (!alone) continue;
      const theirs = container.children.filter((child) => !(child instanceof Sprite) && child.alpha === 1);
      expect(theirs.length).toBe(1);
      const feet = tileToScreen(turn.point(alone.at));
      for (const { x, y, zIndex } of trees) {
        // Farther to the side the tree can be on the next tile, which is before or behind this one as a whole: there they hardly touch.
        if (Math.abs(x - feet.x) > REACH + 3 || Math.abs(y - feet.y) < 1 || Math.abs(y - feet.y) > 24) continue;
        met++;
        if (theirs[0].zIndex > zIndex !== feet.y > y) wrong.add(`${direction}: at ${alone.at.x},${alone.at.y}`);
      }
    }
    expect([...wrong]).toEqual([]);
    expect(met).toBeGreaterThan(300);
    expect(counts.size).toBe(1);
    // As few as can be: each one parts the trees for the card. And none where nobody is drawn.
    const layers = render(1) - trees.length;
    expect(layers).toBeGreaterThan(5);
    expect(layers).toBeLessThan(trees.length / 2);
    expect(render(0.55) - trees.length).toBeLessThan(5);
    life.destroy();
  }
  vi.restoreAllMocks();
});

it('dims what moves with the ground, but no lamp of a car, and lights the windows of a train and a bus with the streets', () => {
  const day = swatchesIn(NOON);
  const at = (hour: number, color: number) => swatchesIn(daylightAt(hour))[day.indexOf(color)];
  for (const lamp of CAR_LAMPS) expect(at(23, lamp)).toBe(lamp);
  expect(at(23, TRAIN.body)).toBe(times(TRAIN.body, daylightAt(23).ground));
  for (const pane of [TRAIN.window, BUS.window]) expect(at(23, pane)).toBe(LAMPLIGHT);
  expect(at(20.3, TRAIN.window)).toBe(times(TRAIN.window, daylightAt(20.3).ground));
});

it('gives smoke the light of its chimney, so that it is not blue at night', () => {
  const day = swatchesIn(NOON);
  const { built } = daylightAt(23);
  for (const smoke of SMOKE_SWATCHES) expect(swatchesIn(daylightAt(23))[day.indexOf(smoke)]).toBe(times(smoke, built));
});

it('has paler smoke by a low sun than the walls, or it would look like fire', () => {
  const day = swatchesIn(NOON);
  const green = (color: number) => (color >> 8) & 255;
  for (const smoke of SMOKE_SWATCHES) expect(green(swatchesIn(daylightAt(20.1))[day.indexOf(smoke)])).toBeGreaterThan(1.15 * green(times(smoke, daylightAt(20.1).built)));
});

it('darkens smoke before snow, and nothing else', () => {
  const [day, onSnow] = [swatchesIn(NOON), swatchesIn(NOON, 1)];
  expect(day.filter((color, i) => color !== onSnow[i])).toEqual([...SMOKE_SWATCHES]);
});
