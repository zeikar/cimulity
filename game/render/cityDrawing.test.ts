/** The renderers of the city together, on the real drawings: what is redrawn piece by piece must equal a city drawn anew, from every side. */

import { describe, expect, it, vi } from 'vitest';
import { Container, Graphics, Sprite, Texture, type GraphicsContext } from 'pixi.js';
import { TileType, createTile } from '../core/Tile';
import { WALL_MAX_STEPS } from '../core/lotGround';
import { METROPOLIS } from '../core/milestones';
import { World } from '../core/World';
import { createRng } from '../core/prng';
import { executeDrag } from '../engine/CommandDispatcher';
import { Tool } from '../tools';
import type { TileCoord } from '../types/coordinates';
import { busStopShapes } from './busStopShapes';
import { seenFrom } from './cityView';
import { LOW_VIEWS, type DataView } from './dataView';
import { DecorationRenderer } from './DecorationRenderer';
import { tileToScreenWithHeight } from './IsoTransform';
import { Construction } from './life/construction';
import { lotRelief } from './lotRelief';
import { UtilityStatusOverlay } from './overlays/UtilityStatusOverlay';
import { StopRenderer } from './StopRenderer';
import { StructureRenderer } from './StructureRenderer';
import { entranceShapes } from './subwayShapes';
import { TileRenderer, buildPixiAppRegistry, frontAt, slopeMarkAt } from './TileRenderer';
import { TunnelRenderer } from './TunnelRenderer';
import { Turn, addTurns, type Direction } from './turn';
import type { TileVisualInput } from './visuals/TileVisual';
import { isShore } from './visuals/polygon/shoreLine';
import { slopeTufts } from './visuals/polygon/slopeShade';
import { groundPaint } from './visuals/polygon/lightPicture';
import { TUFT } from './visuals/style/groundColors';

vi.mock('./visuals/polygon/faceTexture', async (importOriginal) => {
  const textures = new Map<string, Texture>();
  const named = (label: string) => {
    if (!textures.has(label)) textures.set(label, new Texture({ label }));
    return textures.get(label)!;
  };
  return {
    ...await importOriginal<object>(),
    getTreeTexture: (variant: number) => named(`tree-${variant}`), getGroundSprite: named, getBenchTexture: () => named('bench'),
    getGlowTexture: () => named('glow'), getGreyTexture: (texture: Texture) => named(`grey-${texture.label}`),
    drawYardProp: (on: GraphicsContext, prop: string, { x, y }: { x: number; y: number }) => on.rect(x, y, prop.length, 1).fill({ color: 0x00ff01 }),
  };
});

const SIZE = 20;
const ZONES = [Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL] as const;
const VIEWS: readonly DataView[] = ['none', 'traffic', 'jobs', 'land', 'subway'];
const SIDES = [0, 1, 2, 3] as const;

/** What a player would do, or the city itself, as the renderers are told of it. */
class Town {
  readonly world = new World(SIZE, SIZE, { regenerate: false });
  private changedTiles: TileCoord[] = [];
  private changedBuildings: number[] = [];

  constructor(isHilly = false) {
    if (isHilly) for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) this.world.getTerrain().unsafeSetVertexHeight(x, y, 1 + Math.floor(y / 4) + (x > 13 && y > 5 ? 1 : 0) + (y > 14 && x < 6 ? 1 : 0));
    this.world.earn(9_000_000);
    this.world.setMilestone(METROPOLIS);
    for (const line of [3, 8, 13]) {
      this.use(Tool.ROAD, 0, line, SIZE - 1, line);
      this.use(Tool.ROAD, line, 0, line, SIZE - 1);
    }
    this.use(Tool.POWER_PLANT, 9, 9);
    this.use(Tool.WATER_TOWER, 12, 12);
    this.use(Tool.PARK, 9, 12, 10, 12);
    // On a street, a crossing and the end of a road.
    for (const [x, y] of [[5, 8], [13, 6], [8, 13], [3, 0]]) this.use(Tool.BUS_STOP, x, y);
    for (const [x, y] of [[3, 6], [15, 8], [13, 13], [8, 0]]) this.use(Tool.SUBWAY, x, y);
    [[4, 4], [9, 4], [14, 9], [4, 9], [14, 4]].forEach(([x, y], i) => this.use(ZONES[i % 3], x, y, x + 3, y + 3));
  }

  use(tool: Tool, x0: number, y0: number, x1 = x0, y1 = y0): void {
    const { changedTiles, affectedTiles, removedBuildingIds, cutBuildingIds } = executeDrag(tool, { x: x0, y: y0 }, { x: x1, y: y1 }, this.world);
    this.changedTiles.push(...changedTiles, ...affectedTiles);
    this.changedBuildings.push(...removedBuildingIds, ...cutBuildingIds);
  }

  tick(times: number): void {
    for (let i = 0; i < times; i++) {
      const { changedTiles, changedBuildingIds } = this.world.tick();
      this.changedTiles.push(...changedTiles);
      this.changedBuildings.push(...changedBuildingIds);
    }
  }

  /** As the abandonment sweep does. */
  flip(below: (n: number) => number): void {
    const buildings = [...this.world.getMap().getBuildings().iterBuildings()];
    if (buildings.length === 0) return;
    const building = buildings[below(buildings.length)];
    building.abandoned = !building.abandoned;
    this.changedBuildings.push(building.id);
  }

  takeChanges() {
    const changes = { tiles: this.changedTiles, buildings: this.changedBuildings };
    [this.changedTiles, this.changedBuildings] = [[], []];
    return changes;
  }
}

interface Look {
  direction: Direction;
  zoom: number;
  view: DataView;
  /** The player asked for low blocks. */
  low?: boolean;
  /** First and last tile in view, each way. */
  from: number;
  to: number;
}

class Picture {
  readonly ground = new Container();
  readonly buildings = new Container();
  readonly badges = new Container();
  readonly map = new Container();
  private readonly registry = buildPixiAppRegistry();
  private readonly construction = new Construction();
  readonly tiles = new TileRenderer(this.ground, this.buildings, this.registry, this.construction);
  readonly structures = new StructureRenderer(this.buildings, this.construction);
  private readonly decorations = new DecorationRenderer(this.buildings);
  private readonly stops = [new StopRenderer(this.buildings, 'getBusStops', busStopShapes), new StopRenderer(this.buildings, 'getEntrances', entranceShapes)];
  private readonly tunnels = new TunnelRenderer(this.map.addChild(new Container()));
  private readonly overlay = new UtilityStatusOverlay(this.badges, this.buildings, this.registry, this.structures, this.tiles);
  private turn = new Turn(0, SIZE, SIZE);

  constructor(private readonly world: World) {}

  draw({ direction, zoom, view, low: asked = false, from, to }: Look, changes?: ReturnType<Town['takeChanges']>): void {
    if (direction !== this.turn.direction) {
      const before = this.turn;
      this.turn = new Turn(direction, SIZE, SIZE);
      this.tiles.turned(before, this.turn);
    }
    const city = seenFrom(this.world, this.turn);
    const changed = (changes?.tiles ?? []).map((tile) => this.turn.tile(tile));
    this.tiles.markTilesChanged(changed);
    this.tiles.markBuildingsChanged(changes?.buildings ?? []);
    this.structures.markTilesChanged(changed);
    const part = { minX: from, maxX: to, minY: from, maxY: to };
    const [bounds, low] = [{ terrain: part, buildings: part }, asked || LOW_VIEWS.has(view)];
    this.tiles.render(city, bounds, null, low, zoom, view);
    const depth = this.tiles.getDepthOrder();
    this.structures.render(city, depth, bounds, view, low);
    for (const stops of this.stops) stops.render(city, depth, view !== 'none');
    this.decorations.render(city, depth, bounds, view !== 'none', zoom);
    this.tunnels.render(city, view === 'subway', low, 1 / Math.min(1, zoom), 0);
    this.overlay.render(city, depth, bounds, this.construction, zoom);
  }

  /** All that is to be seen, in an order of its own: things at one depth may have been added in any. */
  content(): string[] {
    const ofContext = ({ instructions }: GraphicsContext) => instructions.map(({ action, data }) => {
      if (action === 'texture') return data.image.label;
      const { color, alpha, width } = data.style as { color: number; alpha: number; width?: number };
      return JSON.stringify([action, color, alpha, width, data.path.instructions]);
    }).join();
    const seenIn = ({ children }: Container, within: string): string[] => children.flatMap((child) => {
      if (!child.visible || child.alpha === 0) return [];
      const { position: { x, y }, scale, zIndex, alpha, tint } = child;
      const at = [within, x, y, scale.x, scale.y, zIndex, alpha, tint].join(' ');
      if (!(child instanceof Sprite || child instanceof Graphics)) return seenIn(child, at);
      const what = child instanceof Sprite ? child.texture.label : ofContext(child.context);
      return what === '' ? [] : [`${at} ${what}`];
    });
    return [this.ground, this.buildings, this.badges, this.map].flatMap((layer, i) => seenIn(layer, `${i}`)).sort();
  }

  destroy(): void {
    this.tiles.destroy();
    this.structures.destroy();
    for (const stops of this.stops) stops.destroy();
    this.decorations.destroy();
    this.overlay.destroy();
    this.tunnels.destroy();
  }
}

function expectSame(old: Picture, world: World, look: Look, step: string): void {
  const fresh = new Picture(world);
  fresh.draw(look);
  const [is, should] = [old.content(), fresh.content()];
  fresh.destroy();
  const [left, missing] = [new Set(should), new Set(is)];
  expect({ step, tooMuch: is.filter((item) => !left.has(item)).slice(0, 3), missing: should.filter((item) => !missing.has(item)).slice(0, 3), count: is.length })
    .toEqual({ step, tooMuch: [], missing: [], count: should.length });
}

describe('a city drawn piece by piece', () => {
  it.each([[1, false], [2, false], [3, true], [4, true]])('looks like one drawn anew after every change, turn, zoom, view and move (seed %i, on hills: %s)', (seed, isHilly) => {
    const town = new Town(isHilly);
    const picture = new Picture(town.world);
    const random = createRng(seed);
    const below = (n: number) => Math.floor(random() * n);
    let look: Look = { direction: 0, zoom: 1, view: 'none', from: 0, to: SIZE };
    picture.draw(look);
    town.takeChanges();
    const tools = [Tool.ROAD, Tool.BULLDOZE, Tool.BULLDOZE, Tool.PARK, Tool.BUS_STOP, Tool.SUBWAY, Tool.POLICE_STATION, Tool.TERRAIN_UP, Tool.TERRAIN_DOWN, ...ZONES];
    for (let step = 0; step < 45; step++) {
      const kind = below(9);
      let name = `${step} tick`;
      if (kind === 0) {
        name = `${step} left or taken again`;
        town.flip(below);
      } else if (kind < 4) town.tick(1 + below(12));
      else if (kind < 7) {
        const [tool, x, y] = [tools[below(tools.length)], below(SIZE), below(SIZE)];
        name = `${step} ${tool} ${x},${y}`;
        town.use(tool, x, y, Math.min(SIZE - 1, x + below(4)), Math.min(SIZE - 1, y + below(2)));
      } else {
        look = [
          { ...look, direction: addTurns(look.direction, 1) }, { ...look, zoom: [0.4, 0.6, 1][below(3)] },
          { ...look, view: VIEWS[below(VIEWS.length)] }, { ...look, from: below(5), to: SIZE - below(5) }, { ...look, low: !look.low },
        ][below(5)];
        name = `${step} look ${JSON.stringify(look)}`;
      }
      picture.draw(look, town.takeChanges());
      expectSame(picture, town.world, look, name);
    }
    const standing = [...seenFrom(town.world, new Turn(0, SIZE, SIZE)).getMap().getBuildings().iterBuildings()];
    expect(standing.length).toBeGreaterThan(3);
    if (isHilly) expect(standing.filter((building) => lotRelief(seenFrom(town.world, new Turn(0, SIZE, SIZE)), building).edges.length > 0).length).toBeGreaterThan(3);
    picture.destroy();
  });

  it('looks like one drawn anew from one data view to the next, with low blocks or without', () => {
    const town = new Town();
    town.tick(200);
    const picture = new Picture(town.world);
    for (const low of [false, true, false]) for (const view of [...VIEWS, 'traffic', 'none', 'land', 'jobs', 'none'] as const) {
      const look: Look = { direction: 1, zoom: 1, view, low, from: 0, to: SIZE };
      picture.draw(look);
      expectSame(picture, town.world, look, `${view} ${low}`);
    }
    picture.destroy();
  });

  it('looks like one drawn anew when a single tile changes far from any other', () => {
    // Pavement ends, goes on or turns to open road by what stands up to three tiles away.
    const world = new World(SIZE, SIZE, { regenerate: false });
    const map = world.getMap();
    // Slopes with tufts, which a road or a zone takes away.
    for (let y = 0; y <= SIZE; y++) for (let x = 14; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 1 + Math.min(4, x - 14));
    const picture = new Picture(world);
    const look: Look = { direction: 0, zoom: 1, view: 'none', from: 0, to: SIZE };
    const random = createRng(3);
    const below = (n: number) => Math.floor(random() * n);
    for (let i = 0; i < SIZE * 6; i++) map.setTile(i % 20, 1 + 3 * Math.floor(i / 20), createTile(i % 20, 1 + 3 * Math.floor(i / 20), TileType.ROAD));
    picture.draw(look);
    for (let step = 0; step < 120; step++) {
      const tile = { x: below(SIZE), y: below(SIZE) };
      const type = map.getTile(tile.x, tile.y)!.type === TileType.GRASS ? [TileType.ROAD, TileType.ZONE_COMMERCIAL][below(2)] : TileType.GRASS;
      map.setTile(tile.x, tile.y, createTile(tile.x, tile.y, type));
      picture.draw(look, { tiles: [tile], buildings: [] });
      expectSame(picture, world, look, `${step} ${type} ${tile.x},${tile.y}`);
    }
    picture.destroy();
  });

  it('has the marks of steep zones where they belong as streets and buildings come and go up to four tiles away', () => {
    // A bank between two streets. Zones on it stand by the upper one, and the lower one is too far below them.
    const world = new World(SIZE, SIZE, { regenerate: false }), map = world.getMap(), buildings = map.getBuildings();
    for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, y <= 5 ? 5 : 2);
    const row = (y: number, type: TileType) => Array.from({ length: 10 }, (_, i) => {
      map.setTile(i + 4, y, createTile(i + 4, y, type));
      return { x: i + 4, y };
    });
    for (const y of [2, 3, 4, 5]) row(y, TileType.ZONE_RESIDENTIAL);
    for (const y of [1, 6]) row(y, TileType.ROAD);
    const picture = new Picture(world);
    const marks = () => Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) })).filter((tile) => slopeMarkAt(world, tile)).length;
    const look: Look = { direction: 0, zoom: 1, view: 'none', from: 0, to: SIZE };
    picture.draw(look);
    const counts = [marks()];
    const check = (tiles: TileCoord[], changed: number[], step: string) => {
      picture.draw(look, { tiles, buildings: changed });
      expectSame(picture, world, look, step);
      counts.push(marks());
    };
    check(row(1, TileType.GRASS), [], 'the upper street goes');
    check(row(1, TileType.ROAD), [], 'the upper street comes');
    // One that faces the lower street ends the way from the upper one.
    const at = { x: 8, y: 3 };
    const { id } = buildings.addBuilding({ type: 'residential', footprint: [at], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { ...at, w: 1, h: 1 } })!;
    check([], [id], 'a building comes');
    buildings.removeBuilding(id);
    check([], [id], 'a building goes');
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[3]).toBeGreaterThan(counts[2]);
    expect([counts[2], counts[4]]).toEqual([counts[0], counts[0]]);
    picture.destroy();
  });

  it('has bare yards under a data view', () => {
    const town = new Town();
    town.tick(200);
    /** Shapes of what lies and stands in the yards: a little above the ground of their tiles, or in a layer of their own. */
    const shapes = (ground: Container) => ground.children
      .flatMap((child) => (child instanceof Graphics ? (child.zIndex % 1 > 0.55 ? [child] : []) : child.children as Graphics[]))
      .reduce((sum, { context }) => sum + context.instructions.length, 0);
    const things = (view: DataView, low = false) => {
      const picture = new Picture(town.world);
      picture.draw({ direction: 0, zoom: 1, view, low, from: 0, to: SIZE });
      const count = shapes(picture.ground);
      picture.destroy();
      return count;
    };
    const all = things('none');
    expect(all).toBeGreaterThan(5);
    expect(things('none', true)).toBe(all);
    expect([things('jobs'), things('traffic'), things('land')]).toEqual([0, 0, 0]);
  });

  it('holds on to no drawing that outlives it', () => {
    const town = new Town();
    town.tick(60);
    const picture = new Picture(town.world);
    const look: Look = { direction: 0, zoom: 1, view: 'none', from: 0, to: SIZE };
    picture.draw(look);
    const contextsIn = ({ children }: Container): GraphicsContext[] => children.flatMap((child) => (child instanceof Graphics ? [child.context] : contextsIn(child)));
    const contexts = [...contextsIn(picture.ground), ...contextsIn(picture.buildings)];
    const users = () => contexts.reduce((sum, context) => sum + (context.destroyed ? 0 : context.listenerCount('update')), 0);
    expect(users()).toBeGreaterThan(100);
    // One of two that share a drawing goes, and the other stays.
    const structures = town.world.getStructureMap();
    const parkIds = [...structures.iterStructures()].filter(({ type }) => type === 'park').map(({ id }) => id);
    const shared = (picture.structures.drawn(parkIds[0])!.body as Graphics).context;
    const before = shared.listenerCount('update');
    structures.removeStructure(parkIds[0]);
    picture.draw(look);
    expect(shared.listenerCount('update')).toBe(before - 1);
    picture.destroy();
    expect(users()).toBe(0);
  });
});

describe('what stands on the ground', () => {
  it.each(SIDES)('belongs to its tile in core, seen from side %i: greens of streets, crossings and slope marks', (direction) => {
    const town = new Town();
    town.tick(60);
    const { world } = town;
    // Away from its streets the zone rises too steeply for their lots.
    for (let y = 15; y <= SIZE; y++) for (let x = 15; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 1 + 3 * Math.min(2, Math.min(x, y) - 15));
    for (let y = 14; y < SIZE; y++) for (let x = 14; x < SIZE; x++) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
    const registry = buildPixiAppRegistry();
    const inputs: TileVisualInput[] = [];
    for (const type of [TileType.ROAD, TileType.ZONE_RESIDENTIAL]) {
      const visual = registry.getTerrain(type);
      registry.registerTerrain(type, { ...visual, mount: (input, parent) => { inputs.push(input); return visual.mount(input, parent); } });
    }
    const turn = new Turn(direction, SIZE, SIZE);
    new TileRenderer(new Container(), new Container(), registry).render(seenFrom(world, turn));
    const seen = { fronts: 0, marks: 0 };
    for (const { x, y, type, turn: given, fronts, slopeMark } of inputs) {
      const core = turn.coreTile({ x, y });
      expect(given!.coreTile({ x, y })).toEqual(core);
      if (type === TileType.ROAD) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const front = fronts!(dx, dy);
        expect(front).toBe(frontAt(world.getMap(), turn.coreTile({ x: x + dx, y: y + dy })));
        if (front !== null) seen.fronts++;
      } else {
        expect(slopeMark).toBe(slopeMarkAt(world, core));
        if (slopeMark) seen.marks++;
      }
    }
    expect(seen.fronts).toBeGreaterThan(20);
    expect(seen.marks).toBeGreaterThan(2);
    // The colours of a data view lie on the streets.
    inputs.length = 0;
    new TileRenderer(new Container(), new Container(), registry).render(seenFrom(world, turn), undefined, null, false, 1, 'jobs');
    expect(inputs.filter(({ type }) => type === TileType.ROAD).map(({ fronts }) => fronts).filter(Boolean)).toEqual([]);
  });

  it.each(SIDES)('has its tufts at the same places in core, seen from side %i', (direction) => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    const terrain = world.getTerrain();
    // A ramp that rises by one step a tile, up to a terrace.
    const heightOf = (x: number) => 1 + Math.max(0, Math.min(5, x - 4));
    for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) terrain.unsafeSetVertexHeight(x, y, heightOf(x));
    const ground = new Container();
    const turn = new Turn(direction, SIZE, SIZE);
    new TileRenderer(ground, new Container()).render(seenFrom(world, turn));
    const place = ({ x, y }: { x: number; y: number }) => `${(x + 1e-6).toFixed(2)} ${(y + 1e-6).toFixed(2)}`;
    const tuft = groundPaint(TUFT.color) as { matrix?: unknown };
    const drawn = ground.children.flatMap((child) => (child instanceof Graphics ? child.context.instructions : [])).flatMap(({ action, data }) => {
      if (action !== 'fill' || data.style.matrix !== tuft.matrix) return [];
      return data.path.instructions.filter((part) => part.action === 'poly').map(({ data: [points] }) => place({ x: points[0] - TUFT.shape[0][0], y: points[1] - TUFT.shape[0][1] }));
    });
    const expected = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) })).flatMap(({ x, y }) =>
      (isShore((dx) => heightOf(x + dx)) ? [] : slopeTufts(x, y, (dx) => heightOf(x + dx))).map(([u, v]) =>
        place(tileToScreenWithHeight(turn.point({ x: x + u, y: y + v }), heightOf(x) * (1 - u) + heightOf(x + 1) * u))));
    expect(expected.length).toBeGreaterThan(20);
    expect(drawn.sort()).toEqual(expected.sort());
  });
});

describe('an empty zone', () => {
  it('has a slope sign above everything built, and no other sign over the mark of a steep tile from any side', () => {
    const hills = [7, 8, 9].flatMap((x) => [7, 8, 9].map((y) => ({ x, y })));
    for (const hill of hills) for (const direction of SIDES) {
      const world = new World(SIZE, SIZE, { regenerate: false });
      // A step more than the highest wall, and a street that is near enough on each side of it.
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) world.getTerrain().unsafeSetVertexHeight(hill.x + dx, hill.y + dy, 1 + WALL_MAX_STEPS + 1);
      for (const [x, y] of [[hill.x, 4], [hill.x, 12], [4, hill.y], [12, hill.y]]) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
      for (let y = 2; y < 15; y++) for (let x = 2; x < 15; x++) if (world.getMap().getTile(x, y)!.type === TileType.GRASS) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_COMMERCIAL));
      // The hilltop is level: a lone tile with marks all round.
      world.getMap().setTile(hill.x, hill.y, createTile(hill.x, hill.y, TileType.GRASS));
      const picture = new Picture(world);
      picture.draw({ direction, zoom: 0.4, view: 'none', from: 0, to: SIZE });
      expect(picture.badges.children.filter(({ visible }) => visible).length).toBeGreaterThan(0);
      picture.draw({ direction, zoom: 1, view: 'none', from: 0, to: SIZE });
      // Every tile here that is not at the edge of the map is flat outside the zone, so all signs among the buildings lack a road or power.
      const turn = new Turn(direction, SIZE, SIZE);
      const marks = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) })).filter((tile) => slopeMarkAt(world, tile))
        .map((tile) => {
          const { x, y } = turn.tile(tile);
          const { topH, rightH, bottomH, leftH } = seenFrom(world, turn).getTerrain().getTileCornerHeights(x, y);
          return tileToScreenWithHeight({ x: x + 0.79, y: y + 0.79 }, 0.044 * topH + 0.166 * (rightH + leftH) + 0.624 * bottomH);
        });
      const signs = picture.buildings.children.filter((child) => child instanceof Graphics);
      expect(marks.length).toBeGreaterThan(2);
      expect(signs.length).toBeGreaterThan(1);
      // A plate of 15 by 11 px, and a mark that is a diamond of 24 by 12.
      const gap = (sign: Container, mark: { x: number; y: number }) => Math.max(0, Math.abs(sign.x - mark.x) - 7.5) / 2 + Math.max(0, Math.abs(sign.y - mark.y) - 5.5) - 5.9;
      expect(Math.min(...signs.flatMap((sign) => marks.map((mark) => gap(sign, mark)))), JSON.stringify({ hill, direction })).toBeGreaterThan(0);
      picture.destroy();
    }
  });
});
