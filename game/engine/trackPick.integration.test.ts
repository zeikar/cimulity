/** A deck is drawn almost one tile above its own, so pointing at a track must not mean the ground, or the building, behind it. */

import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import { frontmostAt } from '../render/buildingPick';
import type { DataView } from '../render/dataView';
import { screenToTileWithTerrain } from '../render/IsoTransform';
import { RailRenderer } from '../render/RailRenderer';
import { StructureRenderer } from '../render/StructureRenderer';
import { TileRenderer } from '../render/TileRenderer';
import { fracToLocal } from '../render/visuals/polygon/massingGeometry';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { Tool } from '../tools/Tool';
import type { ScreenCoord } from '../types/coordinates';
import { executeClick, executeDrag } from './CommandDispatcher';
import { DeckHold, meantByDrawn } from './GameSession';
import { CITY, place } from './happinessTestTown';

const SIZE = 16;

function setup() {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.setMilestone(CITY);
  world.setMoney(1_000_000);
  const built = new Container();
  const tiles = new TileRenderer(new Container(), built);
  const structures = new StructureRenderer(built);
  const rails = new RailRenderer(built);
  const render = (view: DataView = 'none') => {
    tiles.markDirty();
    tiles.render(world);
    structures.render(world, tiles.getDepthOrder(), undefined, view);
    rails.render(world, tiles.getDepthOrder(), view);
  };
  /** The tile that a tool acts on, as PixiApp, GameSession and PointerHandler find it together. */
  const target = (tool: Tool, point: ScreenCoord, hold = new DeckHold(), zoom = 1) => {
    const drawn = frontmostAt(point, [...tiles.pickTargets(world), ...structures.pickTargets(world), ...rails.pickTargets(world)]);
    return hold.pick(tool, meantByDrawn(tool, drawn, world), point, zoom, world) ?? screenToTileWithTerrain(point, world.getTerrain(), SIZE, SIZE);
  };
  /** Point `lift` px above ground point (x, y), which is in tiles. */
  const above = (x: number, y: number, lift: number) => fracToLocal(x, y, lift + world.getTerrain().getRenderHeight(0, 0) * ELEVATION_HEIGHT);
  return { world, render, target, above };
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
  });
});
