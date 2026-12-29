/** The ferry terminal as the player meets it: what its visitors bring, what is promised before the click, and what is saved. */

import { describe, expect, it, vi } from 'vitest';
import { buildingCapacity } from '../core/buildingCapacity';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { TileType, createTile } from '../core/Tile';
import { coast } from '../core/testCoast';
import { VISITOR_SPENDING } from '../core/visitors';
import { DAYS_PER_MONTH, FERRY_TERMINAL_COST, FERRY_TERMINAL_UPKEEP, World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag, planAction } from './CommandDispatcher';
import { inspectTile } from './inspectTile';

const SIZE = 40;
const SHORE = 14;
const AT = { x: 10, y: SHORE - 3 };
const FAR = { x: 30, y: SHORE - 3 };

/** A road along the shore with power, and shops at `at` on the row above it. */
function city(...at: number[]): World {
  const world = coast(SIZE, SHORE);
  world.setMilestone(3);
  world.setMoney(1_000_000);
  executeDrag(Tool.ROAD, { x: 0, y: AT.y - 1 }, { x: SIZE - 1, y: AT.y - 1 }, world);
  executeClick(Tool.POWER_PLANT, { x: 0, y: AT.y - 3 }, world);
  for (const x of at) {
    world.getMap().setTile(x, AT.y - 2, createTile(x, AT.y - 2, TileType.ZONE_COMMERCIAL));
    const cell = { x, y: AT.y - 2 };
    world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [cell], anchor: cell, structureRect: { ...cell, w: 1, h: 1 }, frontage: 'S', level: 1, density: 0, age: 0, abandoned: false });
  }
  world.markPowerDirty();
  return world;
}
const jobs = (world: World) => [...world.getMap().getBuildings().iterBuildings()].map((b) => buildingCapacity(b));
const build = (world: World, at = AT) => executeClick(Tool.FERRY_TERMINAL, at, world);

describe('a ferry terminal', () => {
  it('costs its price and upkeep, and brings the money that the line above the toolbar promised', () => {
    const world = city(12, 14);
    const plan = planAction(Tool.FERRY_TERMINAL, AT, AT, world);
    const expected = VISITOR_SPENDING * jobs(world).reduce((a, b) => a + b, 0);
    expect(expected).toBeGreaterThan(0);
    expect(plan).toMatchObject({ reason: null, cost: FERRY_TERMINAL_COST, visitors: expected });
    const [money, upkeep] = [world.getMoney(), world.monthlyUpkeep()];
    expect(world.monthlyVisitorIncome()).toBe(0);
    expect(build(world).changedTiles).toHaveLength(9);
    expect(money - world.getMoney()).toBe(FERRY_TERMINAL_COST);
    expect(world.monthlyUpkeep() - upkeep).toBe(FERRY_TERMINAL_UPKEEP);
    expect(world.monthlyVisitorIncome()).toBe(expected);
    expect(inspectTile(world, AT)!.structure).toMatchObject({ type: 'ferry_terminal', connected: true, ships: true, visitors: expected });
    // No other tool promises any, and none is promised where none can stand.
    expect(planAction(Tool.HARBOUR, FAR, FAR, world).visitors).toBeNull();
    expect(planAction(Tool.FERRY_TERMINAL, { x: 20, y: 2 }, { x: 20, y: 2 }, world)).toMatchObject({ reason: 'shore', visitors: null });
  });

  it('is no warning in a city that can only just live, where its visitors pay for it', () => {
    const world = city(...Array.from({ length: 16 }, (_, i) => 4 + i));
    const { visitors } = planAction(Tool.FERRY_TERMINAL, AT, AT, world);
    // Shops alone pay no tax without people.
    vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(world.monthlyUpkeep() + FERRY_TERMINAL_UPKEEP - visitors! + 1);
    world.setMoney(FERRY_TERMINAL_COST);
    expect(planAction(Tool.FERRY_TERMINAL, AT, AT, world).leaves).toBeNull();
    vi.spyOn(world, 'monthlyTaxIncome').mockReturnValue(world.monthlyUpkeep() + FERRY_TERMINAL_UPKEEP - visitors! - 1);
    expect(planAction(Tool.FERRY_TERMINAL, AT, AT, world).leaves).toBe(0);
  });

  it('sends its visitors to every shop near one of them, once, and to none far away, empty or dark', () => {
    const world = city(8, 20, 38);
    build(world);
    build(world, { x: 16, y: AT.y });
    const [a, b] = jobs(world);
    expect(world.monthlyVisitorIncome()).toBe(VISITOR_SPENDING * (a + b));
    expect(planAction(Tool.FERRY_TERMINAL, FAR, FAR, world).visitors).toBe(VISITOR_SPENDING * jobs(world)[2]);
    [...world.getMap().getBuildings().iterBuildings()][0].abandoned = true;
    expect(world.monthlyVisitorIncome()).toBe(VISITOR_SPENDING * b);
    executeClick(Tool.BULLDOZE, { x: 0, y: AT.y - 3 }, world);
    expect(world.monthlyVisitorIncome()).toBe(0);
  });

  it('gets no visitors without a road or where no ship can come', () => {
    const closed = city(12);
    build(closed);
    for (let x = 0; x < SIZE; x++) closed.getMap().setTile(x, SHORE + 2, createTile(x, SHORE + 2, TileType.ROAD));
    expect(closed.monthlyVisitorIncome()).toBe(0);
    expect(inspectTile(closed, AT)!.structure).toMatchObject({ ships: false, visitors: null });
    const cut = city(12);
    build(cut);
    executeDrag(Tool.BULLDOZE, { x: 9, y: AT.y - 1 }, { x: 13, y: AT.y - 1 }, cut);
    expect(cut.monthlyVisitorIncome()).toBe(0);
  });

  it('is known to have lost the sea once all of it before the quay is filled in, not sooner', () => {
    const world = city(12);
    build(world);
    const ships = () => inspectTile(world, AT)!.structure!.ships;
    expect(ships()).toBe(true);
    // Before one of its three tiles, then before the others. The shore under the quay stays, and slopes up from there.
    executeDrag(Tool.TERRAIN_UP, { x: 0, y: SHORE + 2 }, { x: AT.x - 1, y: SIZE - 1 }, world);
    expect(ships()).toBe(false);
    executeDrag(Tool.TERRAIN_UP, { x: AT.x + 1, y: SHORE + 2 }, { x: SIZE - 1, y: SIZE - 1 }, world);
    expect(ships()).toBe('dry');
  });

  it('pays with the month, and again after the city is saved and opened', () => {
    const world = city(12);
    build(world);
    const saved = serializeWorld(world);
    const copy = new World(SIZE, SIZE, { regenerate: false });
    expect(deserializeWorldInto(copy, saved)).toBe(true);
    expect(serializeWorld(copy)).toBe(saved);
    for (const each of [world, copy]) {
      while (each.getTick() % DAYS_PER_MONTH !== DAYS_PER_MONTH - 1) each.tick();
      const [money, net] = [each.getMoney(), each.monthlyTaxIncome() + each.monthlyFees() - each.monthlyUpkeep()];
      expect(each.monthlyFees()).toBe(each.monthlyVisitorIncome());
      expect(each.monthlyVisitorIncome()).toBeGreaterThan(0);
      each.tick();
      expect(each.getMoney()).toBe(money + net);
    }
  });
});
