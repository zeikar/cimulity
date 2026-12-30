import { Container, Mesh, Sprite, Texture } from 'pixi.js';
import { expect, it, vi } from 'vitest';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { footprintCells } from '../../core/zoneGrowth';
import { seenFrom } from '../cityView';
import { DepthOrder } from '../depthOrder';
import { screenToTileRaw, tileToScreen, tileToScreenWithHeight } from '../IsoTransform';
import { parksOf } from '../structureLook';
import { Turn } from '../turn';
import { BUS, TRAIN } from '../visuals/style/buildingColors';
import { parkObjectsForCell } from '../visuals/polygon/parkPlan';
import { GRASS, HEATH } from '../visuals/style/groundColors';
import { LAMPLIGHT, NOON, daylightAt, mixColor, times } from '../visuals/style/daylight';
import { SUMMER } from '../visuals/style/seasons';
import { Birds } from './birds';
import { BoatTrips } from './boatTrips';
import { CAR_LAMPS } from './carShape';
import { CarTraffic } from './carTraffic';
import { SMOKE_SWATCHES } from './chimneySmoke';
import { Construction } from './construction';
import { FootTraffic, type Walker } from './footTraffic';
import { PALE_GOAT } from './herdShape';
import { Herds } from './herds';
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
  // One at a time, and no animals, so that the layer that is not empty is theirs.
  vi.spyOn(Birds.prototype, 'step').mockImplementation(() => {});
  vi.spyOn(Herds.prototype, 'plan').mockImplementation(() => {});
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

it('draws a herd before what stands behind its block and behind what stands before it from all four sides, and only close up', () => {
  vi.spyOn(Birds.prototype, 'step').mockImplementation(() => {});
  vi.spyOn(BoatTrips.prototype, 'plan').mockImplementation(() => {});
  const plan = vi.spyOn(Herds.prototype, 'plan');
  const all = { minX: 0, minY: 0, maxX: 63, maxY: 63 };
  for (const seed of [1, 2, 3]) {
    const world = new World(64, 64, { regenerate: false });
    world.regenerateTerrain(seed);
    for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, 64, 64), seen = seenFrom(world, turn), depth = new DepthOrder(), container = new Container();
      depth.update(seen);
      const life = new LifeRenderer(container);
      const drawnAt = (zoom: number) => {
        life.render(seen, depth, () => [], { terrain: all, buildings: all }, { left: -900, right: 900, top: 500, bottom: 1500, zoom }, 0.1, 1, new Construction(), [], false, { hour: 12, season: SUMMER });
        return container.children.map((child) => {
          const positions = [...(child as Mesh).geometry.getBuffer('aPosition').data];
          // The unused end of a buffer is all 0.
          const points = positions.flatMap((x, i) => (i % 2 === 0 && positions[i + 1] !== 0 ? [{ x, y: positions[i + 1] }] : []));
          return { zIndex: child.zIndex, minX: Math.min(...points.map(({ x }) => x)), maxX: Math.max(...points.map(({ x }) => x)), minY: Math.min(...points.map(({ y }) => y)), maxY: Math.max(...points.map(({ y }) => y)) };
        }).filter(({ minX }) => minX < Infinity);
      };
      const meshes = drawnAt(1);
      const { herds } = plan.mock.contexts.at(-1) as Herds;
      expect(herds.length).toBeGreaterThan(3);
      expect(meshes).toHaveLength(herds.length);
      for (const { place } of herds) {
        const cells = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => turn.tile({ x: place.x + dx, y: place.y + dy }));
        const [x, y] = [Math.min(...cells.map((cell) => cell.x)), Math.min(...cells.map((cell) => cell.y))];
        const middle = tileToScreenWithHeight({ x: x + 1, y: y + 1 }, seen.getTerrain().getRenderHeight(x, y));
        // The block is 128 by 64 px, and a head reaches over its edge.
        const mesh = meshes.find(({ minX, maxX, minY, maxY }) => minX > middle.x - 64 && maxX < middle.x + 64 && minY > middle.y - 60 && maxY < middle.y + 32)!;
        for (const [dx, dy] of [[-1, 0], [-1, 1], [0, -1], [1, -1], [-1, -1]]) if (x + dx >= 0 && y + dy >= 0) expect(depth.zIndexAt(x + dx, y + dy)).toBeLessThan(mesh.zIndex);
        for (const [dx, dy] of [[2, 0], [2, 1], [0, 2], [1, 2], [2, 2]]) expect(depth.zIndexAt(x + dx, y + dy)).toBeGreaterThan(mesh.zIndex);
      }
      expect(drawnAt(0.55)).toEqual([]);
      life.destroy();
    }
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

it('takes most of the blue of the night from a white goat, and leaves its coat paler than the heath it stands on', () => {
  const day = swatchesIn(NOON), light = daylightAt(23);
  const blueness = (color: number) => (color & 255) - (color >> 16), green = (color: number) => (color >> 8) & 255;
  const [coat, shade] = PALE_GOAT.map((color) => swatchesIn(light)[day.indexOf(color)]);
  expect(blueness(coat)).toBeLessThan(0.35 * blueness(times(PALE_GOAT[0], light.ground)));
  expect(blueness(shade)).toBeLessThan(0.35 * blueness(times(PALE_GOAT[1], light.ground)));
  for (const color of [HEATH.straw, HEATH.ochre]) expect(green(coat)).toBeGreaterThan(1.1 * green(times(mixColor(GRASS.base, color, HEATH.cover), light.ground)));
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

/** All points that are drawn in the layers of a container. */
const pointsIn = (container: Container) => container.children.filter((child) => child instanceof Mesh).flatMap(({ zIndex, geometry }) => {
  const positions = [...geometry.getBuffer('aPosition').data];
  return positions.flatMap((x, i) => (i % 2 === 0 && positions[i + 1] !== 0 ? [{ x, y: positions[i + 1], zIndex }] : []));
});
const WINTER = { from: 'winter', to: 'winter', t: 0 } as const;

it('takes the skaters off the ice also in a paused game, when the player chooses another season or hour', () => {
  vi.spyOn(Birds.prototype, 'step').mockImplementation(() => {});
  vi.spyOn(Herds.prototype, 'plan').mockImplementation(() => {});
  vi.spyOn(BoatTrips.prototype, 'plan').mockImplementation(() => {});
  const world = new World(24, 24, { regenerate: false });
  for (let y = 8; y <= 17; y++) for (let x = 8; x <= 17; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
  for (let x = 8; x < 17; x++) {
    world.getMap().setTile(x, 5, createTile(x, 5, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [{ x, y: 5 }], anchor: { x, y: 5 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 5, w: 1, h: 1 } });
  }
  const all = { minX: 0, minY: 0, maxX: 23, maxY: 23 };
  const depth = new DepthOrder(), container = new Container(), life = new LifeRenderer(container);
  depth.update(world);
  const drawnAt = (speed: number, now: Parameters<LifeRenderer['render']>[10], zoom = 1) => {
    life.render(world, depth, () => [], { terrain: all, buildings: all }, { left: -800, right: 800, top: 0, bottom: 900, zoom }, 0.1, speed, new Construction(), [], false, now);
    return pointsIn(container).length;
  };
  expect(drawnAt(1, { hour: 12, season: WINTER })).toBeGreaterThan(0);
  expect(drawnAt(0, { hour: 12, season: SUMMER })).toBe(0);
  expect(drawnAt(0, { hour: 12, season: WINTER })).toBeGreaterThan(0);
  expect(drawnAt(0, { hour: 23, season: WINTER })).toBe(0);
  expect(drawnAt(0, { hour: 12, season: WINTER })).toBeGreaterThan(0);
  // Too far out to be seen.
  expect(drawnAt(1, { hour: 12, season: WINTER }, 0.55)).toBe(0);
  life.destroy();
  vi.restoreAllMocks();
});

it('draws two skaters on the great lake of a park, before its ice and behind the tree on its island, from all four sides', () => {
  vi.spyOn(Birds.prototype, 'step').mockImplementation(() => {});
  vi.spyOn(Herds.prototype, 'plan').mockImplementation(() => {});
  vi.spyOn(FootTraffic.prototype, 'step').mockImplementation(() => {});
  const world = new World(24, 24, { regenerate: false });
  for (const tile of footprintCells({ x: 8, y: 8, w: 7, h: 7 })) {
    world.getMap().setTile(tile.x, tile.y, createTile(tile.x, tile.y, TileType.PARK));
    world.getStructureMap().addStructure({ type: 'park', anchor: tile, footprint: [tile] });
  }
  const parks = parksOf(world), lake = [...parks.values()].find(({ look, part }) => look === 'lake' && part?.size === 3 && part.x + part.y === 0)!;
  const all = { minX: 0, minY: 0, maxX: 23, maxY: 23 };
  for (const direction of [0, 1, 2, 3] as const) {
    const turn = new Turn(direction, 24, 24), seen = seenFrom(world, turn), depth = new DepthOrder(), container = new Container();
    depth.update(seen);
    const life = new LifeRenderer(container);
    life.render(seen, depth, () => [], { terrain: all, buildings: all }, { left: -800, right: 800, top: 0, bottom: 900, zoom: 1 }, 0.1, 1, new Construction(), [], false, { hour: 12, season: WINTER }, parks);
    const rect = turn.rect({ x: lake.x, y: lake.y, w: 3, h: 3 });
    const middle = tileToScreenWithHeight({ x: rect.x + 1.5, y: rect.y + 1.5 }, seen.getTerrain().getRenderHeight(rect.x, rect.y));
    const points = pointsIn(container);
    expect(points.length).toBeGreaterThan(0);
    for (const { x, y, zIndex } of points) {
      expect(x).toBeLessThan(middle.x);
      expect(Math.abs(x - middle.x)).toBeLessThan(96);
      expect(Math.abs(y - middle.y)).toBeLessThan(48);
      expect(zIndex).toBeGreaterThan(depth.zIndexAt(rect.x, rect.y + 1));
      expect(zIndex).toBeLessThan(depth.zIndexAt(rect.x + 1, rect.y + 1));
    }
    life.destroy();
  }
  vi.restoreAllMocks();
});
