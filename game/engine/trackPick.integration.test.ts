/** A deck is drawn almost one tile above its own, and a shelter or an entrance of the subway over the land behind its road: pointing at them must not mean what is behind. */

import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { TileType } from '../core/Tile';
import { World } from '../core/World';
import { busStopShapes } from '../render/busStopShapes';
import { frontmostAt } from '../render/buildingPick';
import type { DataView } from '../render/dataView';
import { groundAt, seenFrom } from '../render/cityView';
import { screenToTileWithTerrain } from '../render/IsoTransform';
import { RailRenderer } from '../render/RailRenderer';
import { SeeThrough, pointsToSee } from '../render/seeThrough';
import { StopRenderer } from '../render/StopRenderer';
import { StructureRenderer } from '../render/StructureRenderer';
import { entranceShapes } from '../render/subwayShapes';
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
  const stops = [new StopRenderer(built, 'getBusStops', busStopShapes), new StopRenderer(built, 'getEntrances', entranceShapes)];
  const render = (view: DataView = 'none', low?: boolean) => {
    tiles.markDirty();
    tiles.render(city);
    structures.render(city, tiles.getDepthOrder(), undefined, view, low);
    rails.render(city, tiles.getDepthOrder(), view, low);
    for (const layer of stops) layer.render(city, tiles.getDepthOrder(), view !== 'none');
  };
  /** The tile that a tool acts on, as PixiApp, GameSession and PointerHandler find it together. */
  const target = (tool: Tool, point: ScreenCoord, hold = new DeckHold(), zoom = 1, see = new SeeThrough()) => {
    const solid = [...tiles.pickTargets(city), ...structures.pickTargets(city)].filter((building) => !see.isFaded(building));
    const drawn = frontmostAt(point, [...solid, ...rails.pickTargets(city), ...stops.flatMap((layer) => [...layer.pickTargets(city)])]);
    const meant = meantByDrawn(tool, drawn && turn.coreTile(drawn), world);
    return hold.pick(tool, meant, point, zoom) ?? groundAt(point, city)!;
  };
  /** One click or drag of Bulldoze from where it is pointed to, as GameSession does it, and the next frame. */
  const bulldoze = (from: ScreenCoord, to: ScreenCoord, hold: DeckHold, zoom = 1) => {
    const start = target(Tool.BULLDOZE, from, hold, zoom);
    hold.press();
    const end = target(Tool.BULLDOZE, to, hold, zoom);
    const result = from === to ? executeClick(Tool.BULLDOZE, start, world) : executeDrag(Tool.BULLDOZE, start, end, world);
    hold.keep([...rails.goneDecks(city), ...stops.flatMap((layer) => layer.goneStops(city))].map((deck) => ({ ...deck, tile: turn.coreTile(deck.tile) })));
    render();
    return result.changedTiles.length;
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
  return { world, turn, rails, render, target, bulldoze, settled, above };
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
    const { world, render, target, bulldoze, above } = setup();
    place(world, Tool.CENTRAL_STATION, 5, 6);
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const hold = new DeckHold();
    const point = above(6.5, 8.5, DECK);
    const near = (dx: number) => ({ x: point.x + dx, y: point.y });
    bulldoze(point, point, hold);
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

  it('takes nothing behind a platform when its far rim is clicked again, however large it is shown', () => {
    const { world, render, target, bulldoze, above } = setup();
    place(world, Tool.CENTRAL_STATION, 5, 6);
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const rim = Array.from({ length: 41 }, (_, i) => above(5.5, 7.6 + i * 0.02, DECK)).find((point) => target(Tool.BULLDOZE, point).y === 8)!;
    const hold = new DeckHold();
    expect(bulldoze(rim, rim, hold, 2)).toBe(1);
    // Two taps are up to 24 px of the screen apart, which are 12 px of the map here.
    for (const [dx, dy] of [[0, 0], [8, 0], [0, -8]]) expect(target(Tool.BULLDOZE, at(rim.x + dx, rim.y + dy), hold, 2).y).toBe(8);
  });

  it('takes nothing behind a platform when a drag from its far rim is done again a little beside it', () => {
    const { world, render, target, bulldoze, above } = setup();
    place(world, Tool.CENTRAL_STATION, 5, 6);
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const rim = Array.from({ length: 41 }, (_, i) => above(5.5, 7.6 + i * 0.02, DECK)).find((point) => target(Tool.BULLDOZE, point).y === 8)!;
    const hold = new DeckHold();
    expect(bulldoze(rim, above(8.5, 8.5, DECK), hold, 2)).toBe(4);
    expect(bulldoze(at(rim.x, rim.y - 2), above(8.5, 8.5, DECK), hold, 2)).toBe(0);
    // Nor when the button was let go beside it: the pointer is there now.
    target(Tool.BULLDOZE, at(rim.x, rim.y - 4), hold, 2);
    expect(target(Tool.BULLDOZE, rim, hold, 2).y).toBe(8);
  });

  it('takes no building behind a cleared track when the same drag is done again, from any side and zoom', () => {
    for (const direction of [0, 1, 2, 3] as const) for (const zoom of [0.5, 1, 2]) {
      const { world, turn, render, target, bulldoze, above } = setup(direction);
      for (const x of [3, 5, 7]) place(world, Tool.POLICE_STATION, x, 6);
      executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
      render();
      const hold = new DeckHold();
      const over = (x: number) => {
        const seen = turn.tile(at(x, 8));
        return above(seen.x + 0.5, seen.y + 0.5, DECK);
      };
      expect(bulldoze(over(4), over(8), hold, zoom)).toBe(5);
      for (const x of [4, 6, 8]) expect(target(Tool.BULLDOZE, over(x), hold, zoom), `${x}, side ${direction}, zoom ${zoom}`).toEqual(at(x, 8));
      expect(bulldoze(over(4), over(8), hold, zoom)).toBe(0);
      // Half way, and back from the other end.
      expect(bulldoze(over(8), over(6), hold, zoom)).toBe(0);
      expect([...world.getStructureMap().iterStructures()]).toHaveLength(3);
      // Once the pointer has been elsewhere the place means the ground behind.
      target(Tool.BULLDOZE, above(1, 1, 0), hold, zoom);
      const seen = turn.tile(at(6, 8));
      expect(target(Tool.BULLDOZE, over(6), hold, zoom)).toEqual(turn.coreTile(at(seen.x - 1, seen.y - 1)));
    }
  });

  it('goes on along the rest of a track while a part of it is held', () => {
    const { world, render, target, bulldoze, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const hold = new DeckHold();
    bulldoze(above(6.5, 8.5, DECK), above(8.5, 8.5, DECK), hold);
    // The rest of the track stands, and its deck is what one points at.
    expect(target(Tool.BULLDOZE, above(5.5, 8.5, DECK), hold)).toEqual(at(5, 8));
    expect(bulldoze(above(4.5, 8.5, DECK), above(5.5, 8.5, DECK), hold)).toBe(2);
    expect(target(Tool.BULLDOZE, above(4.5, 8.5, DECK), hold)).toEqual(at(4, 8));
  });

  it('means the ground at that place again once the map was turned', () => {
    const { world, render, target, bulldoze, above } = setup();
    executeDrag(Tool.RAIL, at(4, 8), at(8, 8), world);
    render();
    const hold = new DeckHold();
    const point = above(6.5, 8.5, DECK);
    bulldoze(point, point, hold);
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

describe.each(['getBusStops', 'getEntrances'] as const)('pointing at what stands on a pavement, by %s', (layer) => {
  /** A road from (3, 8) to (9, 8) with one on (6, 8), and stations on the land to both sides. */
  const street = (direction: Direction = 0) => {
    const town = setup(direction);
    executeDrag(Tool.ROAD, at(3, 8), at(9, 8), town.world);
    for (const y of [6, 9]) place(town.world, Tool.CENTRAL_STATION, 5, y);
    town.world[layer]().set(6, 8, true);
    town.render();
    return town;
  };

  it('means its road for Bulldoze and Select from every side, and the land behind it for all other tools', () => {
    for (const direction of [0, 1, 2, 3] as const) {
      const { turn, target, above } = street(direction);
      const seen = turn.tile(at(6, 8));
      // The far one, seen over the land behind the road.
      const point = above(seen.x + (seen.x === 6 || seen.x === 9 ? 0.5 : 0.08), seen.y + (seen.x === 6 || seen.x === 9 ? 0.08 : 0.5), 9);
      for (const tool of [Tool.BULLDOZE, Tool.SELECT]) expect(target(tool, point), `${tool}, side ${direction}`).toEqual(at(6, 8));
      for (const tool of [Tool.ROAD, Tool.RAIL, Tool.PARK]) expect(target(tool, point), `${tool}, side ${direction}`).not.toEqual(at(6, 8));
    }
  });

  it('takes that first, and nothing behind it when the same place is clicked again', () => {
    const { world, target, bulldoze, above } = street();
    const point = above(6.5, 8.08, 9);
    const hold = new DeckHold();
    expect(target(Tool.ROAD, point)).toEqual(at(6, 7));
    expect(bulldoze(point, point, hold)).toBe(1);
    expect(world[layer]().has(6, 8)).toBe(false);
    expect(target(Tool.BULLDOZE, point, hold)).toEqual(at(6, 8));
    expect(world.getStructureMap().getStructureAt(6, 7)).not.toBeNull();
  });
});
