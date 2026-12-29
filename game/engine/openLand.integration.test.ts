/** Land opened beside a city that has everything: what stands stays, ships go on coming, and the days go on as they would have. */

import { beforeAll, describe, expect, it } from 'vitest';
import { harbourPlaces, seaLanes, workingHarbours } from '../core/harbour';
import { serializeWorld, worldOfSave } from '../core/mapSerialization';
import { landBeside, openLand, type Side } from '../core/openLand';
import { MILESTONES } from '../core/milestones';
import { World } from '../core/World';
import { Tool } from '../tools';
import { executeClick, executeDrag } from './CommandDispatcher';

const SIZE = 64;
/** The sea lies in the north. */
const LAND = { seed: 23, kind: 'coast' } as const;
/** The streets begin at row TOP and go to the edge of the map. */
const TOP = 21;

function city(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.regenerateTerrain(LAND.seed, LAND.kind);
  world.setMoney(900_000_000);
  world.setMilestone(MILESTONES.length - 1);
  const build = (tool: Tool, x0: number, y0: number, x1 = x0, y1 = y0) => executeDrag(tool, { x: x0, y: y0 }, { x: x1, y: y1 }, world);
  for (const tool of [Tool.HARBOUR, Tool.FERRY_TERMINAL]) {
    const at = harbourPlaces(world, seaLanes(world)).find(({ x, y }) => y < TOP - 4 && (tool === Tool.HARBOUR ? x > 7 && x < 13 : x > 28))!;
    executeClick(tool, at, world);
    // The preview may move it a tile.
    const { anchor } = world.getStructureMap().getAllStructures().at(-1)!;
    build(Tool.ROAD, anchor.x + 3, anchor.y + 1, anchor.x + 3, TOP);
  }
  for (let at = 0; at < SIZE; at += 7) build(Tool.ROAD, at, TOP, at, SIZE - 1);
  for (let at = TOP; at < SIZE; at += 7) build(Tool.ROAD, 0, at, SIZE - 1, at);
  build(Tool.AIRPORT, 22, 14);
  for (let row = 0; row < 6; row++) for (let column = 0; column < 9; column++) {
    const [x, y] = [7 * column + 1, TOP + 1 + 7 * row];
    const kind = (row * 3 + column) % 9;
    if (kind !== 4) build(kind === 8 ? Tool.ZONE_INDUSTRIAL : kind % 3 === 2 ? Tool.ZONE_COMMERCIAL : Tool.ZONE_RESIDENTIAL, x, y, x + 5, y + 5);
    else for (const [i, tool] of [Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL, Tool.POWER_PLANT, Tool.CENTRAL_STATION].entries()) {
      build(tool, x + 2 * (i % 3), y + (i < 3 ? 0 : 4));
      build(Tool.WATER_TOWER, x + 5, y + 2 + (i % 2));
    }
  }
  const [from, to] = [...world.getStructureMap().getAllStructures()].filter(({ type }) => type === 'central_station').map(({ anchor }) => anchor);
  build(Tool.RAIL, from.x + 1, from.y + 1, to.x, to.y);
  for (const x of [7, 21, 35, 49]) executeClick(Tool.BUS_STOP, { x: x + 3, y: 35 }, world);
  for (const x of [14, 42]) executeClick(Tool.SUBWAY, { x: x + 3, y: 42 }, world);
  world.setTaxRates('low', 'high');
  for (let day = 0; day < 200; day++) world.tick();
  return world;
}

/** All that can be seen of the old city, counted from its first tile. */
function seen(world: World): string {
  const { x: ox, y: oy } = world.getOrigin();
  const back = ({ x, y }: { x: number; y: number }) => [x - ox, y - oy];
  const map = world.getMap();
  const tiles = Array.from({ length: SIZE * SIZE }, (_, i) => {
    const [x, y] = [ox + (i % SIZE), oy + Math.floor(i / SIZE)];
    return [map.getTile(x, y)!.type, world.getRails().has(x, y), world.getBusStops().has(x, y), world.getEntrances().has(x, y), world.isBridge(x, y),
      Object.values(world.getTerrain().getTileCornerHeights(x, y)), map.getBuildings().getBuildingAt(x, y)?.id, world.getStructureMap().getStructureAt(x, y)?.id];
  });
  const buildings = map.getBuildings().getAllBuildings().map((b) => ({ ...b, footprint: b.footprint.map(back), anchor: back(b.anchor), structureRect: [...back(b.structureRect), b.structureRect.w, b.structureRect.h] }));
  const structures = world.getStructureMap().getAllStructures().map((s) => ({ ...s, footprint: s.footprint.map(back), anchor: back(s.anchor) }));
  return JSON.stringify([tiles, buildings, structures, world.getMoney(), world.getElapsedDays(), world.getMilestone(), world.getServiceFundingPerMille(), world.getTaxRate(), world.getNextTaxRate(), world.getPopulation()]);
}

describe('land opened beside a city that has everything', () => {
  let start: World;
  beforeAll(() => { start = city(); });

  it('is there to choose on three sides, and the fourth is the sea', () => {
    const structures = new Set(start.getStructureMap().getAllStructures().map(({ type }) => type));
    expect([...structures]).toEqual(expect.arrayContaining(['harbour', 'ferry_terminal', 'airport', 'central_station']));
    expect([start.getRails(), start.getBusStops(), start.getEntrances()].map((layer) => layer.count())).toEqual([expect.any(Number), 4, 2]);
    expect(start.getRails().count()).toBeGreaterThan(5);
    // Over the lake in the south west, up to the edge.
    expect(start.isBridge(0, 63)).toBe(true);
    expect(workingHarbours(start)).toHaveLength(2);
    expect(start.getPopulation()).toBeGreaterThan(3000);
    expect(landBeside(start, LAND).map(({ side, closed }) => [side, closed])).toEqual([['north', 'sea'], ['east', null], ['south', null], ['west', null]]);
  });

  it.each<Side>(['east', 'south', 'west'])('leaves all as it was, for the next 60 days too: %s', (side) => {
    const text = serializeWorld(start);
    const stayed = worldOfSave(text)!;
    const opened = openLand(stayed, side, LAND);
    expect(serializeWorld(stayed)).toBe(text);
    expect(opened.getOrigin()).toEqual({ x: side === 'west' ? 32 : 0, y: 0 });
    expect(seen(opened) === seen(stayed)).toBe(true);
    expect(workingHarbours(opened).map(({ id }) => id)).toEqual(workingHarbours(stayed).map(({ id }) => id));
    const save = serializeWorld(opened);
    expect(serializeWorld(worldOfSave(save)!) === save).toBe(true);
    for (let day = 0; day < 60; day++) {
      stayed.tick();
      opened.tick();
    }
    expect(seen(opened) === seen(stayed)).toBe(true);
  });
});
