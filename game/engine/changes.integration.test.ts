/** People who change between the bus and the subway or a train, in a whole city and by real clicks. */

import { describe, expect, it } from 'vitest';
import type { Building } from '../core/Building';
import type { Rect } from '../core/buildingFootprint';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { METROPOLIS } from '../core/milestones';
import { createRng } from '../core/prng';
import { TileType, createTile } from '../core/Tile';
import { FARE, World } from '../core/World';
import { footprintCells } from '../core/zoneGrowth';
import { Tool } from '../tools/Tool';
import { executeDrag, lineRidersNow, planAction } from './CommandDispatcher';
import { place } from './happinessTestTown';
import { inspectTile } from './inspectTile';

const [W, H] = [50, 26];

/** Quarters along two long streets: homes in the west, a mix in the middle, shops in the east. */
function longCity(): World {
  const world = new World(W, H, { regenerate: false });
  world.setMilestone(METROPOLIS);
  world.setMoney(50_000_000);
  for (const y of [6, 17]) executeDrag(Tool.ROAD, { x: 1, y }, { x: 48, y }, world);
  for (const x of [1, 24, 48]) executeDrag(Tool.ROAD, { x, y: 6 }, { x, y: 17 }, world);
  const add = (type: Building['type'], rect: Rect) => {
    const footprint = footprintCells(rect);
    for (const { x, y } of footprint) world.getMap().setTile(x, y, createTile(x, y, `zone_${type}` as TileType));
    world.getMap().getBuildings().addBuilding({ type, footprint, anchor: { x: rect.x, y: rect.y }, level: 5, density: 1, age: 0, abandoned: false, frontage: 'S', structureRect: rect });
  };
  for (const y of [4, 15]) {
    for (let x = 2; x < 12; x += 2) add('residential', { x, y, w: 2, h: 2 });
    for (const x of [18, 20, 26]) add('residential', { x, y, w: 2, h: 2 });
    add('commercial', { x: 28, y, w: 2, h: 2 });
    for (let x = 36; x < 44; x += 2) add('commercial', { x, y, w: 2, h: 2 });
  }
  world.recomputeTraffic();
  return world;
}

const build = (world: World, tool: Tool, ...cells: (readonly [number, number])[]) => {
  for (const [x, y] of cells) place(world, tool, x, y);
};
const rows = (world: World) => ({ ...lineRidersNow(world), bus: world.getBuses().riders });
const together = (world: World) => world.getRiders().riders + world.getSubwayRiders().riders + world.getBuses().riders;
const driving = (world: World) => world.getBuses().drivers.reduce((sum, { count }) => sum + count, 0);

describe('people who change', () => {
  it('come by bus from the far quarter once a stop stands beside the entrance, pay once, and go when it goes', () => {
    const world = longCity();
    build(world, Tool.SUBWAY, [20, 6], [40, 6]);
    build(world, Tool.BUS_STOP, [6, 6]);
    const before = { ...rows(world), fares: world.monthlyFares(), roads: [...world.getTrafficMap().getRaw()] };
    const { bus } = planAction(Tool.BUS_STOP, { x: 18, y: 6 }, { x: 18, y: 6 }, world);
    expect(bus!.joins).toMatchObject({ line: 'subway', at: { x: 20, y: 6 } });
    build(world, Tool.BUS_STOP, [18, 6]);
    const { changers } = world.getBuses(), now = rows(world);
    expect(changers.subway).toBeGreaterThan(50);
    expect(bus!.more).toBe(now.bus - before.bus);
    // In the rows of both, but one fare.
    expect(now.subway - before.subway).toBe(changers.subway);
    expect(world.monthlyFares()).toBe(together(world) * FARE);
    expect(together(world) + driving(world)).toBe(world.getEmployed());

    expect(inspectTile(world, { x: 18, y: 6 })!.busStop).toMatchObject({ joined: 1, usable: true, joins: { line: 'subway', changes: changers.subway } });
    // They change at the other one, which its buses go to.
    expect(inspectTile(world, { x: 6, y: 6 })!.busStop!.joins).toEqual({ line: 'subway', changes: null });
    const at = (x: number) => inspectTile(world, { x, y: 6 })!.entrance!;
    expect([at(20).bus, at(40).bus]).toEqual([{ stops: 1, changes: changers.subway }, { stops: 0, changes: 0 }]);
    expect(at(40).riders).toBe(now.subway);

    place(world, Tool.BULLDOZE, 18, 6);
    expect(world.getMap().getTile(18, 6)!.type).toBe(TileType.ROAD);
    expect({ ...rows(world), fares: world.monthlyFares(), roads: [...world.getTrafficMap().getRaw()] }).toEqual(before);
  });

  it('change to a train as well, which the two stations show', () => {
    const world = longCity();
    build(world, Tool.CENTRAL_STATION, [20, 7], [40, 7]);
    build(world, Tool.BUS_STOP, [6, 6], [18, 6]);
    const station = (x: number) => inspectTile(world, { x, y: 7 })!.structure!;
    expect([rows(world).train, station(20).bus, inspectTile(world, { x: 18, y: 6 })!.busStop!.joins]).toEqual([0, null, null]);
    const [start, end] = [{ x: 22, y: 7 }, { x: 39, y: 7 }];
    const { rail } = planAction(Tool.RAIL, start, end, world);
    executeDrag(Tool.RAIL, start, end, world);
    const { changers } = world.getBuses(), { train } = rows(world);
    expect(changers.train).toBeGreaterThan(50);
    expect(rail!.more).toBe(train);
    expect(world.getRiders().riders + changers.train).toBe(train);
    expect([station(20).bus, station(40).bus]).toEqual([{ stops: 1, changes: changers.train }, { stops: 0, changes: 0 }]);
    expect(station(40).rail!.riders).toBe(train);
    expect(inspectTile(world, { x: 18, y: 6 })!.busStop!.joins).toEqual({ line: 'railway', changes: changers.train });
    expect(world.monthlyFares()).toBe(together(world) * FARE);
  });

  it('are no reason for a stop too near another one, nor for one more beside the same entrance that brings nobody', () => {
    const world = longCity();
    build(world, Tool.SUBWAY, [20, 6], [40, 6]);
    const joins = (x: number) => planAction(Tool.BUS_STOP, { x, y: 6 }, { x, y: 6 }, world).bus;
    build(world, Tool.BUS_STOP, [14, 6]);
    expect(joins(18)).toEqual({ kind: 'near', more: 0, joins: null });
    build(world, Tool.BUS_STOP, [30, 6]);
    // Nobody comes from out there yet, but it is the first one here.
    expect(joins(18)).toMatchObject({ kind: 'joined', more: 0, joins: { line: 'subway' } });
    build(world, Tool.BUS_STOP, [18, 6]);
    expect(joins(19)).toEqual({ kind: 'joined', more: 0, joins: null });
  });

  it('are the same after a save and a load, and the save knows nothing of them', () => {
    const world = longCity();
    build(world, Tool.SUBWAY, [20, 6], [40, 6]);
    build(world, Tool.BUS_STOP, [6, 6], [18, 6]);
    const text = serializeWorld(world);
    expect(JSON.parse(text).v).toBe(21);
    const copy = new World(W, H, { regenerate: false });
    expect(deserializeWorldInto(copy, text)).toBe(true);
    expect(copy.getBuses()).toEqual(world.getBuses());
    expect(copy.getBuses().changers.subway).toBeGreaterThan(0);
  });
});

describe('what a click brings', () => {
  it('is what its plan says, for stops, entrances and tracks in turn, and nobody goes back to the car', () => {
    let forecast = 0;
    for (const seed of [1, 2, 3]) {
      const rand = createRng(seed);
      const world = longCity();
      build(world, Tool.CENTRAL_STATION, [14, 7], [31, 7], [44, 15]);
      const streets = [...world.getMap().iterateTiles()].filter(({ type }) => type === TileType.ROAD);
      let changed = 0;
      for (let i = 0; i < 45; i++) {
        const [riders, index, before] = [together(world), world.getTrafficMap().getCongestionIndex(), rows(world)];
        const ends = i === 12 ? [{ x: 16, y: 7 }, { x: 30, y: 7 }] : i === 28 ? [{ x: 33, y: 7 }, { x: 44, y: 14 }] : null;
        if (ends !== null) {
          const { rail } = planAction(Tool.RAIL, ends[0], ends[1], world);
          expect(executeDrag(Tool.RAIL, ends[0], ends[1], world).changedTiles.length).toBeGreaterThan(0);
          expect(rail).toEqual({ joins: true, more: rows(world).train - before.train });
          expect(rail!.more).toBeGreaterThan(0);
        } else {
          const tool = i % 3 === 0 ? Tool.SUBWAY : Tool.BUS_STOP, line = tool === Tool.SUBWAY ? 'subway' : 'bus';
          const [tile] = streets.splice(Math.floor(rand() * streets.length), 1);
          const plan = planAction(tool, tile, tile, world);
          build(world, tool, [tile.x, tile.y]);
          expect(plan[line]!.more).toBe(rows(world)[line] - before[line]);
          expect(plan[line]!.more).toBeGreaterThanOrEqual(0);
          if (plan[line]!.more > 0) forecast++;
        }
        expect(together(world)).toBeGreaterThanOrEqual(riders);
        expect(together(world) + driving(world)).toBe(world.getEmployed());
        expect(world.getTrafficMap().getCongestionIndex()).toBeLessThanOrEqual(index);
        const { changers } = world.getBuses();
        changed += changers.train + changers.subway;
      }
      expect(changed).toBeGreaterThan(0);
    }
    expect(forecast).toBeGreaterThan(20);
  });
});
