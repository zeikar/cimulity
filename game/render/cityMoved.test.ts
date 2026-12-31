/**
 * A city keeps its look and its days when new land opens beside it: whatever the game chooses by the place of a tile has to count from
 * `World.getOrigin()`, by `Turn.place` or `Turn.began`. Here the renderers draw a city before and after it moved on the map.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Container, Graphics, Mesh, Sprite, Texture, type Matrix, type Renderer } from 'pixi.js';
import { type BuildingType } from '../core/Building';
import type { Frontage } from '../core/buildingFootprint';
import { METROPOLIS } from '../core/milestones';
import { TileType, createTile } from '../core/Tile';
import { movedCity } from '../core/testMove';
import { World, ZONE_MAX_LEVEL } from '../core/World';
import { footprintCells } from '../core/zoneGrowth';
import { executeDrag } from '../engine/CommandDispatcher';
import { zoneSlopes } from '../engine/zonedSlopes';
import { Tool } from '../tools';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { BridgeRenderer } from './BridgeRenderer';
import { busStopShapes } from './busStopShapes';
import { seenFrom } from './cityView';
import { DecorationRenderer } from './DecorationRenderer';
import { banksOf } from './FogBanks';
import { ISO_CONFIG, screenToTileRaw, tileToScreen } from './IsoTransform';
import { iceMarks } from './IceMarks';
import { JettyRenderer } from './JettyRenderer';
import { BeachRenderer } from './BeachRenderer';
import { Construction } from './life/construction';
import { Herds, grazers } from './life/herds';
import { iceOf, rinksOf, skatersOn } from './life/skaters';
import { MapEdgeRenderer } from './MapEdgeRenderer';
import { HEATH_TEXTURE, MEADOW_TEXTURE } from './meadows';
import { RailRenderer } from './RailRenderer';
import { sightsOf } from './sights';
import { StopRenderer } from './StopRenderer';
import { StructureRenderer } from './StructureRenderer';
import { entranceShapes } from './subwayShapes';
import { TileRenderer, buildPixiAppRegistry } from './TileRenderer';
import { Turn, type Direction } from './turn';
import { DEPTH_FILL, WaterDepth } from './waterDepth';
import { WaterLight } from './WaterLight';
import { mirrorsOf, roadTiles, streetsOf } from './WetStreets';
import { UtilityStatusOverlay } from './overlays/UtilityStatusOverlay';

const named = vi.hoisted(() => {
  const textures = new Map<string, unknown>();
  return (label: string, make: () => unknown) => {
    if (!textures.has(label)) textures.set(label, make());
    return textures.get(label);
  };
});
// Without a canvas there are no pictures, so each has only its name.
vi.mock('./visuals/polygon/faceTexture', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const picture = (name: string) => (...of: unknown[]) => named([name, ...of.map((one) => (one instanceof Texture ? one.label : one))].join(' '), () => new Texture({ label: [name, ...of].join(' ') }));
  return {
    ...Object.fromEntries(Object.entries(original).map(([name, value]) => [name, /^get\w+(Texture|Sprite)$/.test(name) ? picture(name) : value])),
    drawYardProp: (on: Graphics, prop: string, { x, y }: ScreenCoord) => on.rect(x, y, 1, 1).fill({ color: [...prop].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 0xffffff, 7) }),
  };
});
vi.mock('./LitPictures', () => ({ LitPictures: class { get = (name: string) => named(name, () => new Texture({ label: name })); } }));

const SIZE = 64;
const BY = 32;
/** Beside the old edge there is other land now. Only what lies farther in than this has to look the same. */
const MARGIN = 9;
const SIDES = [0, 1, 2, 3] as const;

/** Streets, yards, towers, parks, a railway, a hill, a lake with a long bridge, lots on a slope, and a zone on a rock too steep for them. */
export function town(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  const terrain = world.getTerrain();
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) {
    // The land rises to a hill in one corner, and falls into the lake in another.
    const hill = Math.max(0, 7 - Math.floor(Math.hypot(x - 18, y - 45) / 1.5));
    const lake = Math.hypot(x - 46, y - 44) < 9;
    const rock = Math.hypot(x - 32, y - 50) < 2 ? 4 : 0;
    terrain.unsafeSetVertexHeight(x, y, lake ? 0 : 1 + hill + rock);
  }
  world.earn(90_000_000);
  world.setMilestone(METROPOLIS);
  const build = (tool: Tool, x0: number, y0: number, x1 = x0, y1 = y0) => executeDrag(tool, { x: x0, y: y0 }, { x: x1, y: y1 }, world);
  for (const x of [12, 17, 22, 27, 34, 39, 43, 49]) build(Tool.ROAD, x, 12, x, 33);
  for (const y of [12, 18, 23, 28, 33]) build(Tool.ROAD, 12, y, 49, y);
  build(Tool.ROAD, 43, 33, 43, 55);
  build(Tool.ROAD, 34, 33, 34, 52);
  build(Tool.ROAD, 13, 33, 13, 48);
  build(Tool.POWER_PLANT, 50, 13);
  build(Tool.POWER_PLANT, 50, 15);
  build(Tool.POWER_PLANT, 50, 21);
  for (const [x, y] of [[50, 24], [50, 26], [50, 28], [11, 13], [11, 20], [11, 26]]) build(Tool.WATER_TOWER, x, y);
  build(Tool.PARK, 23, 24, 26, 27);
  build(Tool.PARK, 28, 24, 33, 27);
  for (const [x, y] of [[13, 13], [18, 17], [40, 19], [44, 24], [35, 32]]) build(Tool.PARK, x, y);
  build(Tool.POLICE_STATION, 28, 29);
  build(Tool.FIRE_STATION, 32, 29);
  build(Tool.HOSPITAL, 28, 31);
  build(Tool.SCHOOL, 32, 31);
  build(Tool.CENTRAL_STATION, 24, 19);
  build(Tool.CENTRAL_STATION, 44, 19);
  build(Tool.RAIL, 26, 19, 43, 19);
  for (const [x, y] of [[20, 12], [30, 18], [41, 28], [36, 33]]) build(Tool.BUS_STOP, x, y);
  for (const [x, y] of [[15, 23], [37, 23]]) build(Tool.SUBWAY, x, y);
  const blocks = [[13, 13], [18, 13], [23, 13], [28, 13], [35, 13], [40, 13], [44, 13], [13, 19], [18, 19], [28, 20], [35, 20], [40, 20], [13, 24], [18, 24], [35, 24], [40, 24], [44, 24], [13, 29], [18, 29], [23, 29], [28, 29], [35, 29], [40, 29], [44, 29], [31, 35], [35, 35], [31, 43], [35, 43]];
  const zones = [Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_RESIDENTIAL, Tool.ZONE_INDUSTRIAL, Tool.ZONE_RESIDENTIAL];
  blocks.forEach(([x, y], i) => build(i > 23 ? Tool.ZONE_RESIDENTIAL : zones[i % 5], x, y, x + 5, y + 4));
  // A street up to the hill, too low for a part of the zones on it.
  build(Tool.ROAD, 17, 34, 17, 39);
  for (let i = 0; i < 3; i++) build(Tool.TERRAIN_UP, 16, 42, 18, 42);
  zoneSlopes(world, Tool.ZONE_COMMERCIAL, { x: 14, y: 40 }, { x: 22, y: 48 });
  build(Tool.ZONE_COMMERCIAL, 14, 40, 22, 48);
  for (const { x, y } of footprintCells({ x: 30, y: 48, w: 4, h: 4 })) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_COMMERCIAL));
  const tower = (type: BuildingType, x: number, y: number, w: number, h: number, frontage: Frontage) => {
    const rect = { x, y, w, h };
    for (const cell of footprintCells(rect)) world.getMap().setTile(cell.x, cell.y, createTile(cell.x, cell.y, type === 'commercial' ? TileType.ZONE_COMMERCIAL : TileType.ZONE_RESIDENTIAL));
    if (!world.getMap().getBuildings().addBuilding({ type, footprint: footprintCells(rect), anchor: { x, y }, level: ZONE_MAX_LEVEL, density: 2, age: x + y, abandoned: false, frontage, structureRect: rect })) throw new Error(`no room at ${x},${y}`);
  };
  tower('commercial', 35, 13, 2, 2, 'N');
  tower('commercial', 35, 15, 3, 3, 'S');
  tower('commercial', 40, 13, 3, 3, 'N');
  tower('commercial', 40, 16, 2, 2, 'S');
  tower('commercial', 44, 13, 3, 4, 'N');
  tower('commercial', 47, 13, 2, 2, 'N');
  tower('residential', 13, 24, 2, 2, 'N');
  tower('residential', 15, 24, 2, 2, 'N');
  tower('residential', 13, 26, 2, 2, 'S');
  tower('residential', 18, 24, 3, 3, 'N');
  tower('residential', 35, 24, 3, 3, 'N');
  return world;
}

const old = town();

/**
 * Every file with dice. Those that roll them by a place have to draw something above, so a new one belongs in the right list, and by
 * place into the town as well. The others roll by the number of a building, of a shape, of a vehicle or of a moment.
 */
const DICE = {
  byPlace: [
    'core/growthConstants', 'core/mergePolicy', 'core/zoneGrowth', 'render/FogBanks', 'render/IceMarks', 'render/WaterLight', 'render/WetStreets', 'render/jetties', 'render/life/herds', 'render/life/skaters', 'render/life/waterFrames',
    'render/heath', 'render/mapEdge', 'render/meadows', 'render/structureLook', 'render/towerForms', 'render/waterDepth',
    ...['decorationPlacement', 'parkPlan', 'retainingWall', 'roadDrawing', 'shoreLine', 'slopeShade', 'towerLawn', 'yardPlan', 'zoneBuildings', 'zoneLooks'].map((name) => `render/visuals/polygon/${name}`),
  ],
  byNumber: [
    'core/prng', 'render/StructureRenderer',
    // The ground is made once and then saved.
    'core/terrainGenerator', 'core/valueNoise',
    // Dust on a building site is gone within a second.
    ...['Downfall', 'Rings', 'birds', 'boatTrips', 'carTraffic', 'chimneySmoke', 'construction', 'feast', 'footTraffic', 'shipShape', 'walkerShape'].map((name) => `render/life/${name}`),
    ...['balcony', 'buildingKit', 'coalPlants', 'drawCentralStation', 'faceTexture', 'harbourBuilding', 'homeCharms', 'homeTowers', 'offices', 'recipeParts', 'seasonPictures', 'shopTrades', 'skyscrapers', 'skyscrapersGiant', 'skyscrapersLarge', 'towerParts'].map((name) => `render/visuals/polygon/${name}`),
  ],
};

const looks: Record<string, Item[]>[] = [];
const lookOfOld = (direction: Direction) => (looks[direction] ??= drawn(old, direction, { x: 0, y: 0 }));

/** Where the land opened, and by how much that moved the city. */
const OPENED = [
  { side: 'west', by: { x: BY, y: 0 }, width: SIZE + BY, height: SIZE },
  { side: 'north', by: { x: 0, y: BY }, width: SIZE, height: SIZE + BY },
  { side: 'east', by: { x: 0, y: 0 }, width: SIZE + BY, height: SIZE },
  { side: 'south', by: { x: 0, y: 0 }, width: SIZE, height: SIZE + BY },
] as const;

beforeAll(() => {
  for (let day = 0; day < 700; day++) old.tick();
  // Most of the towers stood empty by then.
  for (const building of old.getMap().getBuildings().getAllBuildings()) if (building.density === 2) building.abandoned = building.id % 4 === 0;
});

const text = (n: number, digits = 2) => (n + 1e-6).toFixed(digits).replace(/^-(0\.0+)$/, '$1');

interface Item { at: ScreenCoord; what: string; digits?: number }

/** All that is in a container, shape by shape, from its first point on: `at` is where that is, and `what` everything else. */
function itemsIn(container: Container, shift: TileCoord, within: ScreenCoord = { x: 0, y: 0 }): Item[] {
  return container.children.flatMap((child): Item[] => {
    if (!child.visible || child.alpha === 0) return [];
    const from = { x: within.x + child.x, y: within.y + child.y };
    const look = [child.scale.x, child.scale.y, child.alpha, child.tint].map((n) => text(n)).join(' ');
    if (child instanceof Sprite) return [{ at: from, what: `${child.texture.label} ${look}` }];
    // One for the whole map: what is painted there is asked for below.
    if (child instanceof Mesh && child.texture === DEPTH_FILL.texture) return [];
    if (child instanceof Mesh) return quadsOf(child).map(({ points, uvs, light }) => shape(from, points, `${look} ${uvs.map((n) => text(n))} ${light}`, 1));
    if (!(child instanceof Graphics)) return itemsIn(child, shift, from);
    return child.context.instructions.flatMap(({ action, data }): Item[] => {
      if (action === 'texture') return [shape(from, [{ x: data.dx, y: data.dy }], `${data.image.label} ${look}`)];
      const style = data.style as { color: number; alpha: number; width?: number; texture: Texture; matrix: Matrix | null };
      return data.path.instructions.filter((part) => part.action !== 'closePath').map((part) => {
        const points = pointsOf(part);
        return shape(from, points, `${action} ${part.action} ${look} ${style.color} ${style.alpha} ${style.width} ${inPicture(style.texture, style.matrix, points, shift)}`);
      });
    });
  });
}

/** `digits`: a mesh holds its points less exactly. */
function shape({ x, y }: ScreenCoord, points: readonly ScreenCoord[], what: string, digits = 2): Item {
  const [first] = points;
  return { at: { x: x + first.x, y: y + first.y }, what: `${what} ${points.map((point) => `${text(point.x - first.x)},${text(point.y - first.y)}`)}`, digits };
}

function pointsOf({ action, data }: { action: string; data: unknown[] }): ScreenCoord[] {
  const numbers = (action === 'poly' ? data[0] : data) as number[];
  // The rest of these is a size, which `shape` would take for a place.
  if (['rect', 'circle', 'ellipse', 'roundRect'].includes(action)) return [{ x: numbers[0], y: numbers[1] }, ...numbers.slice(2).filter(Number.isFinite).map((n) => ({ x: numbers[0] + n, y: numbers[1] }))];
  if (!['poly', 'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo'].includes(action)) throw new Error(`a new kind of shape: ${action}`);
  return Array.from({ length: Math.floor(numbers.length / 2) }, (_, i) => ({ x: numbers[i * 2], y: numbers[i * 2 + 1] }));
}

/** Where in its picture a fill begins, and how that lies on it. */
function inPicture(texture: Texture, matrix: Matrix | null, points: readonly ScreenCoord[], shift: TileCoord): string {
  if (matrix === null) return '';
  if (texture === DEPTH_FILL.texture) return 'depth';
  // Pixels a tile in the pictures of the whole map.
  const dense = texture === MEADOW_TEXTURE || texture === HEATH_TEXTURE ? 2 : 0;
  // A plain colour is one pixel of a picture, blown up so far that the points do not matter.
  if (matrix.a > 1e5) return [matrix.tx, matrix.ty].join();
  return `${texture.label} ${points.slice(0, 3).map((point) => { const uv = matrix.applyInverse(point); return `${text(uv.x - dense * shift.x)},${text(uv.y - dense * shift.y)}`; })}`;
}

function quadsOf(mesh: Mesh): { points: ScreenCoord[]; uvs: number[]; light: string }[] {
  const read = (name: string, size: number) => {
    const attribute = mesh.geometry.attributes[name];
    if (!attribute) return null;
    const [data, stride] = [attribute.buffer.data as Float32Array, (attribute.stride || size * 4) / 4];
    return (i: number) => Array.from({ length: size }, (_, k) => data[i * stride + (attribute.offset ?? 0) / 4 + k]);
  };
  const [position, uv, light] = [read('aPosition', 2)!, read('aUV', 2)!, read('aLight', 3)];
  const quads = mesh.geometry.indexBuffer.data.length / 6;
  return Array.from({ length: quads }, (_, quad) => {
    const corners = [0, 1, 2, 3].map((corner) => quad * 4 + corner);
    return { points: corners.map(position).map(([x, y]) => ({ x, y })), uvs: corners.flatMap(uv), light: light ? light(quad * 4).map((n) => text(n)).join() : '' };
  });
}

/** What the player sees from one side, by who draws it. */
function drawn(world: World, direction: Direction, shift: TileCoord): Record<string, Item[]> {
  const [w, h] = [world.getMap().getWidth(), world.getMap().getHeight()];
  const turn = new Turn(direction, w, h, world.getOrigin());
  const city = seenFrom(world, turn);
  const into = () => new Container();
  const [ground, buildings, structures, plants, rails, jetties, beach, stops, badges, water, bridges] = Array.from({ length: 11 }, into);
  const [registry, construction] = [buildPixiAppRegistry(), new Construction()];
  const tiles = new TileRenderer(ground, buildings, registry, construction);
  const all = { minX: shift.x, maxX: shift.x + SIZE, minY: shift.y, maxY: shift.y + SIZE };
  const bounds = { terrain: all, buildings: all };
  tiles.render(city, bounds, null, false, 1, 'none');
  const depth = tiles.getDepthOrder();
  const structureRenderer = new StructureRenderer(structures, construction);
  structureRenderer.render(city, depth, bounds, 'none', false);
  new DecorationRenderer(plants, {} as Renderer).render(city, depth, bounds, false, 1);
  new RailRenderer(rails).render(city, depth, 'none', false);
  new JettyRenderer(jetties).render(city, depth, false, 0);
  for (const [summer, winter] of [[1, 0], [0, 1]]) new BeachRenderer(beach).render(city, depth, false, { hour: 12, summer, winter, rain: 0 }, []);
  new BridgeRenderer(bridges).render(tiles.getSpans(), turn, depth, false);
  for (const [layer, shapes] of [['getBusStops', busStopShapes], ['getEntrances', entranceShapes]] as const) new StopRenderer(stops, layer, shapes).render(city, depth, false);
  new UtilityStatusOverlay(badges, buildings, registry, structureRenderer, tiles).render(city, depth, bounds, construction, 1);
  new WaterLight(water).render(city, 1, 1);
  const items = Object.fromEntries(Object.entries({ ground, buildings, structures, plants, rails, jetties, beach, stops, badges, water, bridges }).map(([name, container]) => [name, itemsIn(container, shift)]));
  items.fog = banksOf(city, depth, { minX: 0, maxX: turn.width - 1, minY: 0, maxY: turn.height - 1 }).map(({ x, y, size, strength, at }) => ({ at: { x, y }, what: [size, strength, at.x, at.y].map((n) => text(n)).join(' ') }));
  items.puddles = roadTiles(city).map(({ quad, uvs }) => shape({ x: 0, y: 0 }, quad, uvs.flat().map((n) => text(n)).join()));
  items.mirrors = mirrorsOf(city, streetsOf(city)).map(({ quad, down, look, color }) => shape({ x: 0, y: 0 }, quad, [down, look, color].map((n) => text(n)).join(' ')));
  const { x: ox, y: oy } = world.getOrigin(), herds = new Herds();
  herds.plan(world);
  items.herds = herds.herds.flatMap((herd) => grazers(herd, 100).map(({ animal, at, dir }) => ({ at: tileToScreen(turn.point({ x: at.x + ox, y: at.y + oy })), what: [animal, ...Object.values(turn.way(dir)).map((n) => text(n))].join(' ') })));
  items.skaters = rinksOf(world, iceOf(world)).flatMap((rink) => skatersOn(rink, 10, { hour: 12, snow: 1 }).map(({ at, look, phase }) => ({ at: tileToScreen(turn.point(at)), what: [look.top, look.hair, phase, ...Object.values(turn.way(at.dir))].map((n) => text(n)).join(' ') })));
  items.meadows = pixelsOf(MEADOW_TEXTURE, turn, 0);
  new WaterDepth().render(city, 0xffffff, { shore: 0xffcc99, far: 0xff9966, cover: 0.6 });
  items.depth = pixelsOf(DEPTH_FILL.texture, turn, 1);
  new WaterDepth().render(city, 0xffffff, undefined, 1);
  items.ice = pixelsOf(DEPTH_FILL.texture, turn, 1);
  items.iceMarks = iceMarks(city).map(({ kind, points }) => shape({ x: 0, y: 0 }, points, kind));
  return items;
}

/** Two for each tile along a side, in the picture of the whole map, behind so many `rim` pixels. */
function pixelsOf(texture: Texture, { width, height }: Turn, rim: number): Item[] {
  const { resource, width: across } = texture.source;
  const pixels = resource as Uint8Array;
  return Array.from({ length: width * height * 4 }, (_, i) => {
    const [x, y] = [i % (width * 2), Math.floor(i / (width * 2))];
    const n = ((y + rim) * across + x + rim) * 4;
    return { at: tileToScreen({ x: x / 2, y: y / 2 }), what: pixels.slice(n, n + 4).join() };
  });
}

/** Those inside the old map, with their places on it. */
function inside(items: readonly Item[], shift: TileCoord): string[] {
  const { x, y } = tileToScreen(shift);
  return items.map(({ at, ...rest }) => ({ at: { x: at.x - x, y: at.y - y }, ...rest })).filter(({ at }) => {
    const tile = screenToTileRaw(at.x, at.y);
    return Math.min(tile.x, tile.y) >= MARGIN && Math.max(tile.x, tile.y) < SIZE - MARGIN;
  }).map(({ at, what, digits }) => `${text(at.x, digits)} ${text(at.y, digits)} ${what}`).sort();
}

/** All numbers of the cut along both edges of the old map, away from its corners, in the order in which it is drawn. */
function cutOf(world: World, direction: Direction, shift: TileCoord): Record<'south' | 'east', number[]> {
  const turn = new Turn(direction, world.getMap().getWidth(), world.getMap().getHeight(), world.getOrigin());
  const container = new Container();
  new MapEdgeRenderer(container).render(seenFrom(world, turn));
  const [corner, away] = [tileToScreen({ x: turn.width, y: turn.height }).x, tileToScreen(shift)];
  const sides = { south: [] as number[], east: [] as number[] };
  for (const { points: [first, ...others], uvs } of container.children.filter((mesh) => mesh instanceof Mesh && mesh.texture !== DEPTH_FILL.texture).flatMap((mesh) => quadsOf(mesh as Mesh))) {
    const along = Math.abs(first.x - corner) / (ISO_CONFIG.TILE_WIDTH / 2);
    const tile = first.x < corner ? turn.width - along - shift.x : turn.height - along - shift.y;
    if (tile < MARGIN || tile >= SIZE - MARGIN) continue;
    sides[first.x < corner ? 'south' : 'east'].push(first.x - away.x, first.y - away.y, ...others.flatMap(({ x, y }) => [x - first.x, y - first.y]), ...uvs);
  }
  return sides;
}

/** How far the picture of the old map moved in the new one. */
function shiftOf(direction: Direction, by: TileCoord, width: number, height: number): TileCoord {
  const [before, now] = [new Turn(direction, SIZE, SIZE).tile({ x: 0, y: 0 }), new Turn(direction, width, height).tile(by)];
  return { x: now.x - before.x, y: now.y - before.y };
}

describe('a city beside which new land has opened', () => {
  it('is the one these tests need', () => {
    const buildings = old.getMap().getBuildings().getAllBuildings();
    const count = (is: (building: (typeof buildings)[number]) => boolean) => buildings.filter(is).length;
    const seen = { buildings: buildings.length, towers: count(({ density }) => density === 2), joined: count(({ footprint }) => footprint.length > 3), empty: count(({ abandoned }) => abandoned), sights: sightsOf(old).size };
    for (const [what, least] of Object.entries({ buildings: 150, towers: 10, joined: 10, empty: 2, sights: 5 })) expect(seen[what as keyof typeof seen], what).toBeGreaterThanOrEqual(least);
  });

  it.each(OPENED.flatMap((opened) => SIDES.map((direction) => ({ ...opened, direction }))))('looks as before: land in the $side, seen from side $direction', ({ by, width, height, direction }) => {
    const shift = shiftOf(direction, by, width, height);
    const now = drawn(movedCity(old, by, width, height), direction, shift);
    for (const [name, items] of Object.entries(lookOfOld(direction))) {
      const [was, is] = [inside(items, { x: 0, y: 0 }), inside(now[name], shift)];
      const [had, has] = [new Set(was), new Set(is)];
      expect({ name, gone: was.filter((item) => !has.has(item)).slice(0, 3), new: is.filter((item) => !had.has(item)).slice(0, 3), count: is.length }).toEqual({ name, gone: [], new: [], count: was.length });
    }
  });

  it.each(OPENED.flatMap((opened) => SIDES.map((direction) => ({ ...opened, direction }))))('keeps the cut along its edges: land in the $side, seen from side $direction', ({ by, width, height, direction }) => {
    const shift = shiftOf(direction, by, width, height);
    const [was, is] = [cutOf(old, direction, { x: 0, y: 0 }), cutOf(movedCity(old, by, width, height), direction, shift)];
    const turned = new Turn(direction, width, height);
    // The land can have opened before one of the two.
    const stay = (['south', 'east'] as const).filter((side) => (side === 'south' ? shift.y + SIZE === turned.height : shift.x + SIZE === turned.width));
    expect(stay).not.toEqual([]);
    for (const side of stay) {
      expect(was[side].length).toBeGreaterThan(1000);
      expect(is[side].length).toBe(was[side].length);
      expect(Math.max(...was[side].map((n, i) => Math.abs(n - is[side][i])))).toBeLessThan(0.01);
    }
  });

  // No drawing can find a new look that the town does not have, so whoever adds dice has to say here by what they fall.
  it('knows by what every file rolls its dice', () => {
    const game = join(import.meta.dirname, '..');
    const files = readdirSync(game, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$/.test(file));
    const rolling = files.filter((file) => /\b(decoHash|hash01|noise|placeNumber|shuffled|createRng|restOf)\(/.test(readFileSync(join(game, file), 'utf8'))).map((file) => file.replace(/\.tsx?$/, ''));
    expect(rolling.sort()).toEqual([...DICE.byPlace, ...DICE.byNumber].sort());
  });

  it('has shown all of that on some side', () => {
    for (const name of Object.keys(lookOfOld(0))) expect(SIDES.map(lookOfOld).some((look) => inside(look[name], { x: 0, y: 0 }).length > 0), name).toBe(true);
  });
});
