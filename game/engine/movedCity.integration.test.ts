/** New land beside a city changes nothing in its days: whose turn it is counts from where the city began. */

import { describe, expect, it } from 'vitest';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { METROPOLIS } from '../core/milestones';
import { movedCity } from '../core/testMove';
import { World, ZONE_MAX_LEVEL } from '../core/World';
import { Tool } from '../tools';
import { executeDrag } from './CommandDispatcher';

const SIZE = 64;
const DAYS = 200;

function town(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.earn(90_000_000);
  world.setMilestone(METROPOLIS);
  const build = (tool: Tool, x0: number, y0: number, x1 = x0, y1 = y0) => executeDrag(tool, { x: x0, y: y0 }, { x: x1, y: y1 }, world);
  // Square blocks, on which a coin decides to which street the middle belongs.
  for (let at = 10; at <= 52; at += 7) {
    build(Tool.ROAD, at, 10, at, 52);
    build(Tool.ROAD, 10, at, 52, at);
  }
  for (const y of [11, 14, 18, 21]) build(Tool.POWER_PLANT, 54, y);
  for (let y = 11; y < 52; y += 3) build(Tool.WATER_TOWER, 9, y);
  build(Tool.ROAD, 52, 10, 53, 10);
  build(Tool.ROAD, 53, 10, 53, 24);
  for (const block of [11, 32]) for (const [i, tool] of [Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL].entries()) build(tool, block + (i % 2) * 4, 25 + 4 * Math.floor(i / 2));
  // Homes and shops in turn round a few parks, and industry far from both.
  for (let row = 0; row < 6; row++) for (let column = 0; column < 6; column++) {
    const [x, y] = [11 + 7 * column, 11 + 7 * row];
    build(row === 5 ? Tool.ZONE_INDUSTRIAL : (row + column) % 3 === 0 ? Tool.ZONE_COMMERCIAL : Tool.ZONE_RESIDENTIAL, x, y, x + 5, y + 5);
    if (row < 5 && (row + column) % 2 === 0) for (const [px, py] of [[2, 2], [2, 3], [3, 2], [3, 3]]) build(Tool.PARK, x + px, y + py);
  }
  return world;
}

describe('a city beside which new land has opened', () => {
  const start = town();
  for (let day = 0; day < 100; day++) start.tick();
  // More of them want to join at once than have their turn in one pass.
  for (const building of start.getMap().getBuildings().getAllBuildings()) building.level = ZONE_MAX_LEVEL;
  executeDrag(Tool.BULLDOZE, { x: 11, y: 11 }, { x: 23, y: 16 }, start);
  executeDrag(Tool.ZONE_RESIDENTIAL, { x: 11, y: 11 }, { x: 16, y: 16 }, start);

  it.each([
    { side: 'west', by: { x: 32, y: 0 }, width: SIZE + 32, height: SIZE },
    { side: 'north', by: { x: 0, y: 32 }, width: SIZE, height: SIZE + 32 },
  ])('has the same days as before: land in the $side', ({ by, width, height }) => {
    // Both begin with a save, because it does not hold the days since the last change.
    const stayed = new World(SIZE, SIZE, { regenerate: false });
    expect(deserializeWorldInto(stayed, serializeWorld(start))).toBe(true);
    const moved = movedCity(start, by, width, height);
    for (let day = 1; day <= DAYS; day++) {
      stayed.tick();
      moved.tick();
      if (day % 10 === 0) expect(serializeWorld(moved) === serializeWorld(movedCity(stayed, by, width, height)), `day ${day}`).toBe(true);
    }
    const buildings = stayed.getMap().getBuildings().getAllBuildings();
    expect(buildings.filter(({ footprint }) => footprint.length > 1).length).toBeGreaterThan(20);
    expect(stayed.getPopulation()).toBeGreaterThan(1000);
  });
});
