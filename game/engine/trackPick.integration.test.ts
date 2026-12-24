/** A deck is drawn almost one tile above its own, so pointing at a track must not mean the ground, or the building, behind it. */

import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { TileType } from '../core/Tile';
import { World } from '../core/World';
import { frontmostAt } from '../render/buildingPick';
import type { DataView } from '../render/dataView';
import { groundAt, seenFrom } from '../render/cityView';
import { screenToTileWithTerrain } from '../render/IsoTransform';
import { RailRenderer } from '../render/RailRenderer';
import { SeeThrough, pointsToSee } from '../render/seeThrough';
import { StructureRenderer } from '../render/StructureRenderer';
import { TileRenderer } from '../render/TileRenderer';
import { NOT_TURNED, Turn, type Direction } from '../render/turn';
import { fracToLocal } from '../render/visuals/polygon/massingGeometry';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { Tool } from '../tools/Tool';
import type { ScreenCoord } from '../types/coordinates';
import { executeClick, executeDrag } from './CommandDispatcher';
import { DeckHold, meantByDrawn } from './GameSession';
import { CITY, place } from './happinessTestTown';

const SIZE = 16;

function setup(direction: Direction = 0) {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.setMilestone(CITY);
  world.setMoney(1_000_000);
  const turn = direction === 0 ? NOT_TURNED : new Turn(direction, SIZE, SIZE);
  const city = seenFrom(world, turn);
  const built = new Container();
  const tiles = new TileRenderer(new Container(), built);
  const structures = new StructureRenderer(built);
  const rails = new RailRenderer(built);
  const render = (view: DataView = 'none', low?: boolean) => {
    tiles.markDirty();
    tiles.render(city);
    structures.render(city, tiles.getDepthOrder(), undefined, view, low);
    rails.render(city, tiles.getDepthOrder(), view, low);
  };
  /** The tile that a tool acts on, as PixiApp, GameSession and PointerHandler find it together. */
  const target = (tool: Tool, point: ScreenCoord, hold = new DeckHold(), zoom = 1, see = new SeeThrough()) => {
    const solid = [...tiles.pickTargets(city), ...structures.pickTargets(city)].filter((building) => !see.isFaded(building));
    const drawn = frontmostAt(point, [...solid, ...rails.pickTargets(city)]);
    const meant = meantByDrawn(tool, drawn && turn.coreTile(drawn), world);
    return hold.pick(tool, meant, point, zoom, world) ?? groundAt(point, city)!;
  };
  /** The same once the pointer has rested there for some frames, each of which picks again and then fades what hides that tile. */
  const settled = (tool: Tool, point: ScreenCoord) => {
    const [see, hold] = [new SeeThrough(), new DeckHold()];
    const built = () => [...tiles.pickTargets(world), ...structures.pickTargets(world)];
    const frames = Array.from({ length: 6 }, () => {
      const tile = target(tool, point, hold, 1, see);
      const own = world.getMap().getBuildings().getBuildingAt(tile.x, tile.y)?.structureRect ?? world.getStructureMap().getStructureAt(tile.x, tile.y)?.anchor;
      see.render(built, pointsToSee(tile, point, world), own ?? null);
      return { tile, faded: built().some((building) => see.isFaded(building)) };
    });
    expect(frames[5], `flickers at ${point.x}, ${point.y}`).toEqual(frames[4]);
    return frames[5];
  };
  /** Point `lift` px above ground point (x, y), which is in tiles. */
  const above = (x: number, y: number, lift: number) => fracToLocal(x, y, lift + world.getTerrain().getRenderHeight(0, 0) * ELEVATION_HEIGHT);
  return { world, turn, rails, render, target, settled, above };
}

const DECK = 26;
const at = (x: number, y: number) => ({ x, y });

describe('pointing at a drawn track', () => {
  it('means its tile for Bulldoze, Rail and Select, and the ground for all other tools', () => {
    const { world, render, target, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    for (const x of [4, 5, 6, 7, 8]) {
      const point = above(x + 0.5, 8.5, DECK);
      for (const tool of [Tool.BULLDOZE, Tool.RAIL, Tool.SELECT]) expect(target(tool, point), `${tool} ${x}`).toEqual(at(x, 8));
      for (const tool of [Tool.ROAD, Tool.PARK, Tool.TERRAIN_UP]) expect(target(tool, point), `${tool} ${x}`).toEqual(at(x - 1, 7));
    }
    // The ground below the track, and beside the deck, is what it was.
    expect(target(Tool.BULLDOZE, above(6.9, 8.9, 0))).toEqual(at(6, 8));
    expect(target(Tool.BULLDOZE, above(6.5, 9, DECK))).not.toEqual(at(6, 8));

    // In a data view the deck is plainer, and just as much in the way.
    render('traffic');
    expect(target(Tool.BULLDOZE, above(6.5, 8.5, DECK))).toEqual(at(6, 8));

    // Before the next frame a bulldozed track is still on the screen.
    executeClick(Tool.BULLDOZE, at(6, 8), world);
    expect(target(Tool.BULLDOZE, above(6.5, 8.5, DECK))).toEqual(at(5, 7));
  });

  it('means the same tile of the city from every side, and the ground behind the deck as seen from there', () => {
    for (const direction of [0, 1, 2, 3] as const) {
      const { world, turn, render, target, above } = setup(direction);
      executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
      render();
      for (const x of [4, 5, 6, 7, 8]) {
        const seen = turn.tile(at(x, 8));
        const point = above(seen.x + 0.5, seen.y + 0.5, DECK);
        for (const tool of [Tool.BULLDOZE, Tool.RAIL, Tool.SELECT]) expect(target(tool, point), `${tool} ${x}, side ${direction}`).toEqual(at(x, 8));
        const behind = turn.coreTile(at(seen.x - 1, seen.y - 1));
        for (const tool of [Tool.ROAD, Tool.PARK, Tool.TERRAIN_UP]) expect(target(tool, point), `${tool} ${x}, side ${direction}`).toEqual(behind);
      }
    }
  });

  it('bulldozes the track and not the station behind it', () => {
    const { world, render, target, above } = setup();
    place(world, Tool.CENTRAL_STATION, 5, 6);
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const point = above(6.5, 8.5, DECK);
    expect(target(Tool.SELECT, point)).toEqual(at(6, 8));
    executeClick(Tool.BULLDOZE, target(Tool.BULLDOZE, point), world);
    expect(world.getRails().has(6, 8)).toBe(false);
    expect(world.getStructureMap().getStructureAt(6, 7)).not.toBeNull();
  });

  it('takes nothing behind the track when the same place is clicked again', () => {
    const { world, render, target, above } = setup();
    place(world, Tool.CENTRAL_STATION, 5, 6);
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const hold = new DeckHold();
    const point = above(6.5, 8.5, DECK);
    const near = (dx: number) => ({ x: point.x + dx, y: point.y });
    executeClick(Tool.BULLDOZE, target(Tool.BULLDOZE, point, hold), world);
    render();
    // A second click, or a second tap a little beside the first.
    expect(target(Tool.BULLDOZE, point, hold)).toEqual(at(6, 8));
    expect(target(Tool.BULLDOZE, near(12), hold)).toEqual(at(6, 8));
    expect(executeClick(Tool.BULLDOZE, target(Tool.BULLDOZE, point, hold), world).changedTiles).toEqual([]);
    expect(world.getStructureMap().getStructureAt(6, 7)).not.toBeNull();
    // Another tool goes by its own rule, and so does Bulldoze once the pointer has been elsewhere. Far out, the same step on the map is a small one.
    expect(target(Tool.ROAD, point, hold)).toEqual(at(5, 7));
    expect(target(Tool.BULLDOZE, point, hold)).toEqual(at(6, 8));
    expect(target(Tool.BULLDOZE, near(40), hold, 0.5)).toEqual(at(6, 8));
    expect(target(Tool.BULLDOZE, near(40), hold)).not.toEqual(at(6, 8));
    expect(target(Tool.BULLDOZE, point, hold)).toEqual(at(5, 7));
  });

  it('means the ground at that place again once the map was turned', () => {
    const { world, render, target, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const hold = new DeckHold();
    const point = above(6.5, 8.5, DECK);
    executeClick(Tool.BULLDOZE, target(Tool.BULLDOZE, point, hold), world);
    render();
    expect(target(Tool.BULLDOZE, point, hold)).toEqual(at(6, 8));
    hold.forget();
    expect(target(Tool.BULLDOZE, point, hold)).toEqual(at(5, 7));
  });

  it('goes on from the loose end that the player sees, its buffer included', () => {
    const { world, render, target, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const start = target(Tool.RAIL, above(8.62, 8.5, DECK + 5));
    expect(start).toEqual(at(8, 8));
    expect(executeDrag(Tool.RAIL, start, at(11, 8), world).changedTiles).toHaveLength(3);
  });

  it('means what stands in front of the deck where that hides it', () => {
    const { world, render, target, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    place(world, Tool.CENTRAL_STATION, 6, 9);
    render();
    // The deck over 5, 8 runs behind the tower.
    const hidden = above(5.4, 8.52, DECK);
    expect(target(Tool.SELECT, hidden)).toEqual(at(6, 9));
    expect(target(Tool.RAIL, hidden)).toEqual(at(6, 9));
    // Bulldoze goes by the ground wherever it does not see a track.
    expect(target(Tool.BULLDOZE, hidden)).toEqual(screenToTileWithTerrain(hidden, world.getTerrain(), SIZE, SIZE));
    // Low, the tower uncovers it: a pointer that rests there means another thing now, so GameSession picks again (onLow).
    render('none', true);
    for (const tool of [Tool.SELECT, Tool.RAIL, Tool.BULLDOZE]) expect(target(tool, hidden), tool).toEqual(at(5, 8));
  });

  it('bulldozes the track that shows through a tower, and does not flicker', () => {
    const { world, rails, render, target, settled, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    place(world, Tool.CENTRAL_STATION, 6, 9);
    render();
    const covered = [];
    for (let x = 4.05; x < 9; x += 0.1) for (let y = 8.15; y < 8.9; y += 0.1) {
      const point = above(x, y, DECK);
      const deck = frontmostAt(point, rails.pickTargets(world));
      if (deck !== null && target(Tool.SELECT, point).y === 9) covered.push({ point, deck });
    }
    const through = covered.map(({ point, deck }) => ({ ...settled(Tool.BULLDOZE, point), deck })).filter(({ faded }) => faded);
    expect(through.length).toBeGreaterThan(covered.length / 2);
    for (const { tile, deck } of through) expect(tile).toEqual(deck);
    // Rail goes on from the station itself, which stays solid.
    for (const { point } of covered) expect(settled(Tool.RAIL, point)).toEqual({ tile: at(6, 9), faded: false });
  });

  it('takes the station that shows through a tower for Rail, and does not flicker', () => {
    for (const [x, y] of [[6, 7], [7, 7], [7, 6], [5, 7]]) {
      const { world, render, target, settled } = setup();
      place(world, Tool.CENTRAL_STATION, 5, 5);
      const footprint = [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)];
      world.getMap().getBuildings().addBuilding({
        type: 'commercial', level: 5, density: 2, age: 0, abandoned: false, frontage: 'S', anchor: at(x, y), footprint, structureRect: { x, y, w: 2, h: 2 },
      });
      render();
      let through = 0;
      for (let px = -100; px <= 100; px += 5) for (let py = 60; py <= 260; py += 5) {
        const point = at(px, py);
        const { tile, faded } = settled(Tool.RAIL, point);
        if (faded && world.getMap().getTile(tile.x, tile.y)?.type === TileType.CENTRAL_STATION && target(Tool.SELECT, point).x === x) through++;
      }
      expect(through, `tower at ${x}, ${y}`).toBeGreaterThan(0);
    }
  });

  it('means the station at a gatehouse, which covers the end of the deck', () => {
    const { world, render, target, above } = setup();
    place(world, Tool.CENTRAL_STATION, 3, 8);
    place(world, Tool.CENTRAL_STATION, 10, 8);
    executeDrag(Tool.RAIL, at(3, 8), at(10, 8), world);
    render();
    // The roof of the gatehouse on the east side of the first station.
    const roof = above(4.8, 8.5, DECK + 17);
    const stationFor = (tool: Tool) => {
      const { x, y } = target(tool, roof);
      return world.getStructureMap().getStructureAt(x, y)?.anchor;
    };
    for (const tool of [Tool.SELECT, Tool.RAIL]) expect(stationFor(tool), tool).toEqual(at(3, 8));

    // It goes with the towers of its station: over a low block there is none.
    render('jobs');
    expect(stationFor(Tool.SELECT)).toEqual(at(3, 8));
    for (const view of ['traffic', 'land'] as const) {
      render(view);
      expect(stationFor(Tool.SELECT), view).toBeUndefined();
    }
    // Low on request, with nothing else changed.
    render('none');
    expect(stationFor(Tool.SELECT)).toEqual(at(3, 8));
    render('none', true);
    expect(stationFor(Tool.SELECT)).toBeUndefined();
  });
});
