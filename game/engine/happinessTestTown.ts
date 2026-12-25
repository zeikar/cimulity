/**
 * Shared fixture of the happiness integration tests. Not a test file itself: the tests are split
 * over several files so that vitest runs them in parallel.
 *
 * Importing it lets a test force the city's happiness where World writes it. So the tests cover
 * any rule that reads happiness, not only migrationPace, and scores these towns never reach.
 */

import { afterEach, expect } from 'vitest';
import { World } from '../core/World';
import type { Building } from '../core/Building';
import type { Rect } from '../core/buildingFootprint';
import { NEUTRAL_HAPPINESS } from '../core/migrationPace';
import { CITY, METROPOLIS } from '../core/milestones';
import { createTile, type TileType } from '../core/Tile';
import { footprintCells } from '../core/zoneGrowth';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag } from './CommandDispatcher';

export type Forced = (() => number) | null;

/** `happiness` replaces the score World computes; null keeps the real one. */
export const pin: { happiness: Forced } = { happiness: null };
const realRecompute = World.prototype['recomputeHappiness'];
World.prototype['recomputeHappiness'] = function (this: World) {
  realRecompute.call(this);
  this['happiness'] = pin.happiness?.() ?? this['happiness'];
};
afterEach(() => {
  pin.happiness = null;
});

export const neutral = () => NEUTRAL_HAPPINESS;
export const lowest = () => 0;

export { CITY };
export const STATIONS: readonly (readonly [Tool, number, number])[] = [
  [Tool.WATER_TOWER, 22, 9],
  [Tool.POLICE_STATION, 7, 7],
  [Tool.FIRE_STATION, 9, 7],
  [Tool.HOSPITAL, 7, 9],
  [Tool.SCHOOL, 9, 9],
];
/** A 4x4 grid of 4x4-tile blocks. S holds the four 2x2 services, so they reach every block. */
export const BLOCKS = 'RCRIRSICRRCRIRRC';
const ZONES: Record<string, Tool> = { R: Tool.ZONE_RESIDENTIAL, C: Tool.ZONE_COMMERCIAL, I: Tool.ZONE_INDUSTRIAL };

export function flatWorld(): World {
  return new World(26, 26, { regenerate: false });
}

export function run(world: World, ticks: number, afterTick?: (world: World) => void): void {
  for (let i = 0; i < ticks; i++) {
    world.tick();
    afterTick?.(world);
  }
}

export function buildings(world: World): Building[] {
  return [...world.getMap().getBuildings().iterBuildings()];
}

export function derelicts(world: World): number {
  return buildings(world).filter((b) => b.abandoned).length;
}

export function size(b: Building): number {
  return b.level * b.structureRect.w * b.structureRect.h;
}

export function place(world: World, tool: Tool, x: number, y: number): void {
  expect(executeClick(tool, { x, y }, world).changedTiles.length).toBeGreaterThan(0);
}

export function streets(world: World): void {
  for (let at = 1; at <= 21; at += 5) {
    executeDrag(Tool.ROAD, { x: 1, y: at }, { x: 21, y: at }, world);
    executeDrag(Tool.ROAD, { x: at, y: 1 }, { x: at, y: 21 }, world);
  }
  place(world, Tool.POWER_PLANT, 22, 10);
}

export function zoneBlock(world: World, i: number): void {
  if (BLOCKS[i] === 'S') return;
  const x = 2 + 5 * (i % 4);
  const y = 2 + 5 * Math.floor(i / 4);
  executeDrag(ZONES[BLOCKS[i]], { x, y }, { x: x + 3, y: y + 3 }, world);
}

/** 2,000 people near a park and 400 jobs in skyscrapers, just enough for both landmarks, on 14x6 tiles of open ground from `x`, `y`. */
export function earnLandmarks(world: World, x: number, y: number): void {
  world.setMilestone(METROPOLIS);
  const add = (type: Building['type'], rect: Rect) => {
    const footprint = footprintCells(rect);
    for (const cell of footprint) world.getMap().setTile(cell.x, cell.y, createTile(cell.x, cell.y, `zone_${type}` as TileType));
    expect(world.getMap().getBuildings().addBuilding({ type, footprint, anchor: { x: rect.x, y: rect.y }, level: 5, density: 2, age: 0, abandoned: false, frontage: 'S', structureRect: rect })).not.toBeNull();
  };
  for (const row of [y, y + 4]) for (let i = 0; i < 5; i++) add('residential', { x: x + 2 * i, y: row, w: 2, h: 2 });
  for (const i of [10, 12]) add('commercial', { x: x + i, y, w: 2, h: 2 });
  place(world, Tool.PARK, x + 4, y + 3);
}

/** Everything unlocked and paid for: streets, all services, and the first `blocks` blocks zoned. */
export function servicedTown(world: World, blocks: number): void {
  world.setMilestone(CITY);
  world.setMoney(200_000);
  streets(world);
  for (const [tool, x, y] of STATIONS) place(world, tool, x, y);
  for (let i = 0; i < blocks; i++) zoneBlock(world, i);
}
