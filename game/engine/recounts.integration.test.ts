/** The simulation recounts power, water, services, traffic and land value only when something marked them as changed. Whoever forgets to mark an input makes this test fail. */

import { describe, expect, it } from 'vitest';
import { serializeWorld } from '../core/mapSerialization';
import { METROPOLIS } from '../core/milestones';
import { createRng } from '../core/prng';
import { World } from '../core/World';
import { Tool } from '../tools';
import { executeDrag } from './CommandDispatcher';
import { tickUpdate } from './GameSession';
import type { TileCoord } from '../types/coordinates';

const { ROAD, BULLDOZE, PARK, POWER_PLANT, WATER_TOWER, POLICE_STATION, FIRE_STATION, HOSPITAL, SCHOOL, CENTRAL_STATION, RAIL, BUS_STOP, SUBWAY, TERRAIN_UP, TERRAIN_DOWN } = Tool;
const ZONES = [Tool.ZONE_RESIDENTIAL, Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL];
/** What the player goes on doing in the town, the frequent ones more than once. */
const TOOLS = [BULLDOZE, BULLDOZE, BULLDOZE, ROAD, ROAD, ...ZONES, PARK, POWER_PLANT, WATER_TOWER, POLICE_STATION, FIRE_STATION, HOSPITAL, SCHOOL, CENTRAL_STATION, RAIL, BUS_STOP, SUBWAY, TERRAIN_UP, TERRAIN_DOWN];
const SIZE = 32;

/** The zone of each block, by its number in reading order: mixed, or with all the homes on one side and all the work on the other. */
const MIXED = (i: number): Tool => ZONES[[0, 1, 0, 2][i % 4]];
const APART = (i: number): Tool => ZONES[[0, 0, 0, 1, 2][i % 5]];

/** Blocks of 4 by 4 tiles between streets, the services in two in the middle. */
function build(world: World, zoneOf: (i: number) => Tool): void {
  const streets = [0, 1, 2, 3, 4, 5].map((i) => 2 + 5 * i);
  for (const at of streets) executeDrag(ROAD, { x: at, y: 2 }, { x: at, y: 27 }, world);
  for (const at of streets) executeDrag(ROAD, { x: 2, y: at }, { x: 27, y: at }, world);
  const services: Record<number, Tool[]> = { 11: [HOSPITAL, SCHOOL, PARK], 12: [POWER_PLANT, WATER_TOWER, POLICE_STATION, FIRE_STATION] };
  for (let i = 0; i < 25; i++) {
    const [x, y] = [3 + 5 * (i % 5), 3 + 5 * Math.floor(i / 5)];
    if (!services[i]) executeDrag(zoneOf(i), { x, y }, { x: x + 3, y: y + 3 }, world);
    services[i]?.forEach((tool, k) => {
      const at = { x: x + 2 * (k % 2), y: y + 2 * (k >> 1) };
      executeDrag(tool, at, at, world);
    });
  }
}

/** From the homes a bus goes to the subway in one street and to a railway in another, and both of these go on to the work. */
const LINES = [
  ...[7, 22].flatMap((y) => [4, 11].map((x) => ({ tool: BUS_STOP, x, y }))),
  { tool: SUBWAY, x: 12, y: 5 }, { tool: SUBWAY, x: 24, y: 7 }, { tool: CENTRAL_STATION, x: 13, y: 23 }, { tool: CENTRAL_STATION, x: 23, y: 23 }, { tool: RAIL, x: 18, y: 22 },
];

function buildLines(world: World): void {
  for (const { x } of LINES.filter(({ tool }) => tool === CENTRAL_STATION)) executeDrag(BULLDOZE, { x, y: 23 }, { x: x + 1, y: 24 }, world);
  for (const { tool, x, y } of LINES) executeDrag(tool, tool === RAIL ? { x: 14, y } : { x, y }, tool === RAIL ? { x: 23, y } : { x, y }, world);
}

function recountAll(world: World): void {
  world.recomputePower();
  world.recomputeWater();
  world.recomputeService();
  world.recomputeFire();
  world.recomputeHospital();
  world.recomputeSchool();
  world.recomputeTraffic();
  world.recomputeLandValue();
}

/** What is saved, and the land value, which reads the services and the traffic and shows a slip long before a building does. */
const seenOf = (world: World): string => serializeWorld(world) + world.getLandValue().getRaw().join();

/** What the panels show, and who gets on and off where. */
const shownOf = (world: World): string => JSON.stringify([tickUpdate(world), ...[world.getRiders(), world.getSubwayRiders(), world.getBuses()].map(({ byStop }) => [...byStop]), changesOf(world)]);
const changesOf = (world: World) => [...world.getBuses().changers.atStop];

describe('World.tick() recounts what is marked as changed', () => {
  it.each([1, 2, 3, 4])('and a town that is built on, cut and pulled down goes on as if everything was recounted every day (%i)', (seed) => {
    // In two of them people ride to work, and half of what the player does is about that.
    const hasLines = seed > 2;
    const [marked, recounted] = [0, 1].map(() => new World(SIZE, SIZE, { regenerate: false }));
    for (const world of [marked, recounted]) {
      world.setMilestone(hasLines ? METROPOLIS : METROPOLIS - 1);
      world.setMoney(1_000_000);
      build(world, hasLines ? APART : MIXED);
      if (hasLines) buildLines(world);
    }
    const random = createRng(seed);
    const pick = (n: number) => Math.floor(random() * n);
    const act = (tool: Tool, from: TileCoord, to = from) => [marked, recounted].map((world) => executeDrag(tool, from, to, world))[0].changedTiles.length > 0;
    let done = 0;
    const changes = new Set<string>();
    for (let day = 1; day <= 400; day++) {
      if (day > 80 && day % 4 === 0) {
        const [tool, x, y] = [TOOLS[pick(TOOLS.length)], pick(SIZE - 4), pick(SIZE - 4)];
        if (act(tool, { x, y }, { x: x + pick(4), y: y + pick(4) })) done++;
      }
      if (hasLines && day > 80 && day % 4 === 2) {
        // Something goes, or something that is gone comes back.
        const stands = ({ x, y }: { x: number; y: number }) => [marked.getBusStops(), marked.getEntrances(), marked.getRails()].some((layer) => layer.has(x, y)) || marked.getStructureMap().getStructureAt(x, y) !== null;
        const isBack = pick(3) > 0;
        const parts = LINES.filter((part) => stands(part) !== isBack);
        const part = parts[pick(parts.length)];
        if (part) act(isBack ? part.tool : BULLDOZE, part);
      }
      // The services reach farther from then on.
      if (day === 200) for (const world of [marked, recounted]) world.setMilestone(METROPOLIS);
      // What the panels read between two days must not matter either.
      if (day % 3 === 0) {
        marked.getHappiness();
        marked.getDemand();
        marked.getTrafficMap();
      }
      recountAll(recounted);
      marked.tick();
      recounted.tick();
      if (seenOf(marked) !== seenOf(recounted)) throw new Error(`the towns differ from day ${day} on`);
      if (day % 10 > 0) continue;
      if (shownOf(marked) !== shownOf(recounted)) throw new Error(`the panels differ on day ${day}`);
      changes.add(JSON.stringify(changesOf(marked)));
    }
    expect(marked.getPopulation()).toBeGreaterThan(300);
    expect(done).toBeGreaterThan(25);
    if (hasLines) expect(changes.size).toBeGreaterThan(5);
  }, 180_000);
});
