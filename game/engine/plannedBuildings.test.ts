/** What the map shows before a click must be what stands there after it. So every ghost is compared with the structure of the real click. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Container, Sprite, type Graphics } from 'pixi.js';
import * as landmarks from '../core/landmarks';
import { METROPOLIS } from '../core/milestones';
import { createRng } from '../core/prng';
import { isStructureType } from '../core/StructureMap';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from '../render/cityView';
import { DecorationRenderer } from '../render/DecorationRenderer';
import { DepthOrder } from '../render/depthOrder';
import { GhostRenderer } from '../render/GhostRenderer';
import { tileToScreen } from '../render/IsoTransform';
import { REJECT_COLOR } from '../render/SelectionRenderer';
import { MOST_GHOSTS, drawingKey, ghostsOf, placeOf } from '../render/structureLook';
import { StructureRenderer } from '../render/StructureRenderer';
import { Turn, type Direction } from '../render/turn';
import { times } from '../render/visuals/style/daylight';
import { Tool } from '../tools/Tool';
import { structureFootprint } from '../tools';
import type { TileCoord } from '../types/coordinates';
import { executeDrag, planAction } from './CommandDispatcher';
import { plannedBuildings } from './plannedBuildings';

// A filter asks the page for a canvas.
vi.mock('pixi.js', async (load) => ({ ...(await load<typeof import('pixi.js')>()), AlphaFilter: class {} }));

const SIZE = 24;
/** Without the dam, which needs a river: it has a test of its own. */
const TOOLS = Object.values(Tool).filter((tool) => isStructureType(tool) && tool !== Tool.HYDRO_DAM);
const NO_TILES = { standardTiles: [], rejectedTiles: [], affectedFootprintTiles: [], toWater: [], toLand: [], ground: [], isRoad: false, muted: false, standardColor: 0 };

function rich(size = SIZE): World {
  const world = new World(size, size, { regenerate: false });
  world.setMilestone(METROPOLIS);
  world.setMoney(100_000_000);
  return world;
}

/** Level ground with some hills, streets here and there, and parks. */
function town(random: () => number): World {
  const world = rich();
  const drag = (tool: Tool, from: TileCoord, to: TileCoord) => executeDrag(tool, from, to, world);
  const at = () => ({ x: 1 + Math.floor(random() * (SIZE - 3)), y: 1 + Math.floor(random() * (SIZE - 3)) });
  for (let i = 0; i < 12; i++) drag(random() < 0.7 ? Tool.TERRAIN_UP : Tool.TERRAIN_DOWN, at(), at());
  for (let i = 0; i < 5; i++) {
    const { x, y } = at();
    drag(Tool.ROAD, { x, y }, random() < 0.5 ? { x: Math.min(SIZE - 1, x + 7), y } : { x, y: Math.min(SIZE - 1, y + 7) });
  }
  for (let i = 0; i < 8; i++) drag(Tool.PARK, at(), at());
  // Ids that are free again are not given again.
  for (const { x, y } of [at(), at(), at()]) drag(Tool.BULLDOZE, { x, y }, { x: x + 4, y: y + 4 });
  return world;
}

const looksOf = (world: World, direction: Direction) => {
  const city = seenFrom(world, new Turn(direction, SIZE, SIZE));
  return new Map(Array.from(city.getStructureMap().iterStructures(), (structure) =>
    [structure.id, { id: structure.id, anchor: structure.anchor, look: drawingKey(structure, placeOf(city, structure)) }] as const));
};

afterEach(() => {
  vi.restoreAllMocks();
});

/** These towns have nobody in them. */
const earnLandmarks = () => vi.spyOn(landmarks, 'landmarkReady').mockReturnValue(true);

describe('plannedBuildings', () => {
  it('are those that the click puts up: the same place, look, variant and joins, from every side', () => {
    earnLandmarks();
    const random = createRng(43);
    const seen = new Set<string>();
    let built = 0;
    let joined = 0;
    for (let round = 0; round < 60; round++) {
      const world = town(random);
      for (let i = 0; i < 12; i++) {
        const tool = TOOLS[Math.floor(random() * TOOLS.length)];
        const start = { x: Math.floor(random() * SIZE), y: Math.floor(random() * SIZE) };
        const end = tool === Tool.PARK ? { x: Math.min(SIZE - 1, start.x + Math.floor(random() * 5)), y: Math.min(SIZE - 1, start.y + Math.floor(random() * 5)) } : start;
        const direction = Math.floor(random() * 4) as Direction;
        const plan = planAction(tool, start, end, world);
        const planned = plannedBuildings(plan)!;
        const ghosts = ghostsOf(seenFrom(world, new Turn(direction, SIZE, SIZE)), planned);
        const before = new Set(looksOf(world, direction).keys());
        executeDrag(tool, start, end, world);
        const placed = [...looksOf(world, direction).values()].filter(({ id }) => !before.has(id));
        expect(planned.refused).toBe(placed.length === 0);
        if (planned.refused) continue;
        expect(ghosts.map((ghost) => ({ id: ghost.id, anchor: ghost.anchor, look: drawingKey(ghost, ghost.place) }))).toEqual(placed);
        built += placed.length;
        for (const { look } of placed) seen.add(look);
        joined += ghosts.filter(({ place }) => place.ground?.joins.includes(true)).length;
      }
    }
    expect(built).toBeGreaterThan(200);
    expect(joined).toBeGreaterThan(50);
    // Types, streets and variants in many pairs, and many kinds of parks.
    expect(seen.size).toBeGreaterThan(80);
  });

  it('are the whole dam across a river, at the height of the water, as the click builds it, from every side', () => {
    for (const direction of [0, 1, 2, 3] as const) for (const lies of ['x', 'y'] as const) {
      const world = rich();
      // Five tiles of water, across which the dam lies.
      if (lies === 'x') executeDrag(Tool.TERRAIN_DOWN, { x: 10, y: 0 }, { x: 12, y: SIZE - 1 }, world);
      else executeDrag(Tool.TERRAIN_DOWN, { x: 0, y: 10 }, { x: SIZE - 1, y: 12 }, world);
      const at = { x: 11, y: 11 };
      const plan = planAction(Tool.HYDRO_DAM, at, at, world);
      const city = seenFrom(world, new Turn(direction, SIZE, SIZE));
      const [ghost] = ghostsOf(city, plannedBuildings(plan)!);
      expect(ghost.place.dam).toEqual({ along: (direction % 2 === 0) === (lies === 'x') ? 'x' : 'y', length: 5 });
      const structures = new StructureRenderer(new Container());
      const layer = new Container();
      new GhostRenderer(layer, structures, new DecorationRenderer(new Container())).render(city, { ...NO_TILES, buildings: plannedBuildings(plan) }, 0, false, 0xffffff);
      executeDrag(Tool.HYDRO_DAM, at, at, world);
      const depth = new DepthOrder();
      depth.update(city);
      structures.render(city, depth);
      const [placed] = looksOf(world, direction).values();
      expect({ id: ghost.id, anchor: ghost.anchor, look: drawingKey(ghost, ghost.place) }).toEqual(placed);
      const { x, y } = structures.drawn(placed.id)!.body;
      expect({ x: layer.children[0].x, y: layer.children[0].y }).toEqual({ x, y });
      expect({ x, y }).toEqual(tileToScreen(placed.anchor));
    }
    // Where there are no two banks there is nothing to draw.
    expect(plannedBuildings(planAction(Tool.HYDRO_DAM, { x: 5, y: 5 }, { x: 5, y: 5 }, rich()))).toBeNull();
  });

  it('are drawn where the building will stand, on the ground as it will be', () => {
    earnLandmarks();
    const random = createRng(7);
    let shaped = 0;
    for (let round = 0; round < 80; round++) {
      const world = town(random);
      const tool = TOOLS[round % TOOLS.length];
      const start = { x: Math.floor(random() * SIZE), y: Math.floor(random() * SIZE) };
      const plan = planAction(tool, start, start, world);
      if (plan.reason !== null) continue;
      if (plan.ground.length > 0) shaped++;
      const city = seenFrom(world, new Turn((round % 4) as Direction, SIZE, SIZE));
      const id = world.getStructureMap().getNextId();
      const structures = new StructureRenderer(new Container());
      const layer = new Container();
      const ghosts = new GhostRenderer(layer, structures, new DecorationRenderer(new Container()));
      const preview = { ...NO_TILES, ground: plan.ground, buildings: plannedBuildings(plan) };
      ghosts.render(city, preview, 0, false, 0xffffff);
      const [ghost] = layer.children as Graphics[];
      const at = { x: ghost.x, y: ghost.y };
      ghosts.render(city, preview, 0, false, 0xffffff);
      // Nothing new is made while the pointer rests.
      expect(layer.children[0]).toBe(ghost);
      ghosts.render(city, { ...preview, buildings: null }, 0, false, 0xffffff);
      expect(layer.children).toEqual([]);

      executeDrag(tool, start, start, world);
      const depth = new DepthOrder();
      depth.update(city);
      structures.render(city, depth);
      const { x, y } = structures.drawn(id)!.body;
      expect(at).toEqual({ x, y });
      ghosts.destroy();
      structures.destroy();
    }
    expect(shaped).toBeGreaterThan(5);
  });

  it('are drawn low where buildings are, in red where refused, and parks with their trees', () => {
    const world = rich();
    const structures = new StructureRenderer(new Container());
    const decorations = new DecorationRenderer(new Container());
    // The pictures of trees are not loaded here.
    const parkSprites = vi.spyOn(decorations, 'parkSprites').mockImplementation(() => [new Sprite()]);
    const layer = new Container();
    const ghosts = new GhostRenderer(layer, structures, decorations);
    for (const refused of [false, true]) for (const type of ['hospital', 'park'] as const) {
      const buildings = { type, footprints: [[{ x: 5, y: 5 }]], refused };
      const [ghost] = ghostsOf(world, buildings);
      const preview = { ...NO_TILES, buildings };
      // Of the same preview, as when L is pressed while the pointer rests.
      for (const low of [false, true]) {
        ghosts.render(world, preview, 0, low, 0x808080);
        expect((layer.children[0] as Graphics).context).toBe(structures.ghostFaces(ghost, low, refused));
        expect(layer.children).toHaveLength(type === 'park' ? 2 : 1);
      }
      if (type === 'park') expect(parkSprites.mock.lastCall![3]).toBe(refused ? times(REJECT_COLOR, 0x808080) : null);
    }
    ghosts.destroy();
    structures.destroy();
  });

  it('are none for a tool that puts up no building, and none beyond the edge of the map', () => {
    const world = rich();
    const at = { x: 5, y: 5 };
    for (const tool of Object.values(Tool)) {
      if (tool === Tool.SELECT) continue;
      expect([tool, plannedBuildings(planAction(tool, at, at, world)) !== null]).toEqual([tool, isStructureType(tool) && tool !== Tool.HYDRO_DAM]);
      expect(plannedBuildings(planAction(tool, { x: -3, y: 5 }, { x: -3, y: 5 }, world))).toBeNull();
    }
  });

  it('show a landmark, refused, as it would stand: with the front at the road, and dark without power', () => {
    const world = rich();
    const at = { x: 5, y: 5 };
    const planned = plannedBuildings(planAction(Tool.SKY_TOWER, at, at, world));
    expect(planned).toEqual({ type: 'sky_tower', footprints: [structureFootprint(at, 'sky_tower')], refused: true });
    executeDrag(Tool.ROAD, { x: 8, y: 0 }, { x: 8, y: 9 }, world);
    expect(ghostsOf(world, planned!).map((ghost) => placeOf(world, ghost).landmark)).toEqual([{ front: 'SE', dark: true }]);
    executeDrag(Tool.POWER_PLANT, { x: 9, y: 0 }, { x: 9, y: 0 }, world);
    expect(ghostsOf(world, planned!).map((ghost) => placeOf(world, ghost).landmark)).toEqual([{ front: 'SE', dark: false }]);
  });

  it('are refused where nothing can stand and without the money, and still say what and where', () => {
    const world = rich();
    const at = { x: 5, y: 5 };
    const hospital = () => plannedBuildings(planAction(Tool.HOSPITAL, at, at, world));
    expect(hospital()).toEqual({ type: 'hospital', footprints: [structureFootprint(at, 'hospital')], refused: false });
    world.setMoney(1);
    expect(hospital()).toEqual({ type: 'hospital', footprints: [structureFootprint(at, 'hospital')], refused: true });
    world.setMoney(100_000);
    world.getMap().setTile(6, 6, createTile(6, 6, TileType.ROAD));
    expect(hospital()).toEqual({ type: 'hospital', footprints: [structureFootprint(at, 'hospital')], refused: true });
  });

  it('are parks on every tile that a drag does not go round, also without the money', () => {
    const world = rich();
    for (let y = 0; y < SIZE; y++) world.getMap().setTile(6, y, createTile(6, y, TileType.ROAD));
    const parks = (from: TileCoord, to: TileCoord) => plannedBuildings(planAction(Tool.PARK, from, to, world))!;
    const free = [{ x: 5, y: 5 }, { x: 7, y: 5 }];
    expect(parks({ x: 5, y: 5 }, { x: 7, y: 5 })).toEqual({ type: 'park', footprints: free.map((tile) => [tile]), refused: false });
    world.setMoney(1);
    expect(parks({ x: 5, y: 5 }, { x: 7, y: 5 })).toEqual({ type: 'park', footprints: free.map((tile) => [tile]), refused: true });
    expect(parks({ x: 6, y: 5 }, { x: 6, y: 5 })).toEqual({ type: 'park', footprints: [[{ x: 6, y: 5 }]], refused: true });
  });

  it('are all shown or, of a drag with too many parks, none', () => {
    const world = rich(30);
    const shown = (width: number, height: number) =>
      ghostsOf(world, plannedBuildings(planAction(Tool.PARK, { x: 0, y: 0 }, { x: width - 1, y: height - 1 }, world))!).length;
    expect(shown(20, MOST_GHOSTS / 20)).toBe(MOST_GHOSTS);
    expect(shown(21, MOST_GHOSTS / 20)).toBe(0);
  });
});
