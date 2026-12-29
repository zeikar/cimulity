/** Shared by the tests of what land value holds back. Not a test file itself. */

import { vi } from 'vitest';
import { executeClick, executeDrag } from '../engine/CommandDispatcher';
import { Tool } from '../tools/Tool';
import { World } from './World';

/** Four blocks wide and three deep, with one group of services at the north side, so land is worth less to the south. */
export function town(): World {
  const world = new World(48, 48, { regenerate: false });
  world.setMilestone(3);
  world.setMoney(1_000_000);
  for (const y of [10, 15, 20, 25]) executeDrag(Tool.ROAD, { x: 8, y }, { x: 28, y }, world);
  for (const x of [8, 13, 18, 23, 28]) executeDrag(Tool.ROAD, { x, y: 10 }, { x, y: 25 }, world);
  for (const [tool, x, y] of [[Tool.POWER_PLANT, 8, 8], [Tool.POWER_PLANT, 10, 8], [Tool.WATER_TOWER, 22, 9], [Tool.POLICE_STATION, 14, 8], [Tool.FIRE_STATION, 16, 8], [Tool.HOSPITAL, 18, 8], [Tool.SCHOOL, 20, 8]] as const) executeClick(tool, { x, y }, world);
  for (const [tool, x] of [[Tool.ZONE_RESIDENTIAL, 9], [Tool.ZONE_COMMERCIAL, 14], [Tool.ZONE_RESIDENTIAL, 19], [Tool.ZONE_INDUSTRIAL, 24]] as const) executeDrag(tool, { x, y: 11 }, { x: x + 3, y: 24 }, world);
  for (let i = 0; i < 800; i++) world.tick();
  world.getHappiness();
  vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 1, commercial: 1, industrial: 1 });
  return world;
}
