import { describe, expect, it } from 'vitest';
import { NOISE_RADIUS, workingAirports } from './airport';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';
import { TileType, createTile } from './Tile';
import { AIRPORT_COST, AIRPORT_UPKEEP, World } from './World';
import { executeClick, planAction } from '../engine/CommandDispatcher';
import { inspectTile } from '../engine/inspectTile';
import { plannedReach } from '../engine/reach';
import { reachOfStructure } from './reach';
import { Tool } from '../tools/Tool';

const SIZE = 40;
const AT = { x: 17, y: 17 };

/** Flat land with an airport on 17..21 both ways. */
function field(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  world.setMilestone(4);
  world.setMoney(1_000_000);
  executeClick(Tool.AIRPORT, AT, world);
  return world;
}
const road = (world: World) => executeClick(Tool.ROAD, { x: 19, y: 22 }, world);

describe('an airport', () => {
  it('takes 5 by 5 tiles for its price and upkeep, from Metropolis on, and nobody waits for it', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    world.setMilestone(3);
    world.setMoney(1_000_000);
    expect(planAction(Tool.AIRPORT, AT, AT, world).reason).toBe('locked');
    world.setMilestone(4);
    const upkeep = world.monthlyUpkeep();
    expect(executeClick(Tool.AIRPORT, AT, world).changedTiles).toHaveLength(25);
    expect(1_000_000 - world.getMoney()).toBe(AIRPORT_COST);
    expect(world.monthlyUpkeep() - upkeep).toBe(AIRPORT_UPKEEP);
  });

  it('works once a road touches it', () => {
    const world = field();
    expect(workingAirports(world)).toEqual([]);
    expect(inspectTile(world, AT)!.structure!.connected).toBe(false);
    road(world);
    expect(workingAirports(world)).toHaveLength(1);
  });

  it('is saved and opened again, though it is larger than any other building', () => {
    const world = field(), again = new World(SIZE, SIZE, { regenerate: false });
    expect(deserializeWorldInto(again, serializeWorld(world))).toBe(true);
    expect([...again.getStructureMap().iterStructures()]).toEqual([...world.getStructureMap().iterStructures()]);
  });

  it('takes land value from homes nearby, most right beside it, also without a road, but not from shops', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    // Land with a road has a value to lose.
    for (let x = 0; x < SIZE; x++) world.getMap().setTile(x, 23, createTile(x, 23, TileType.ROAD));
    world.getMap().setTile(23, 22, createTile(23, 22, TileType.ZONE_COMMERCIAL));
    world.setMilestone(4);
    world.setMoney(1_000_000);
    const loss = (x: number) => { world.recomputeLandValueIfDirty(); return world.getLandValue().getAirportLoss(x, 22); };
    world.recomputeLandValue();
    const value = world.getLandValue().getValue(22, 22);
    executeClick(Tool.AIRPORT, AT, world);
    expect(loss(22)).toBeGreaterThan(0);
    expect(value - world.getLandValue().getValue(22, 22)).toBeCloseTo(loss(22), 5);
    expect(loss(23)).toBe(0);
    expect(loss(24)).toBeLessThan(loss(22));
    expect(loss(21 + NOISE_RADIUS)).toBeGreaterThan(0);
    expect(loss(22 + NOISE_RADIUS)).toBe(0);
    expect(world.getLandValue().getAirportLoss(-1, 0)).toBe(0);
    expect(inspectTile(world, { x: 22, y: 22 })!.airportLoss).toBeCloseTo(loss(22), 5);
  });

  it('shows before the click which shops gain, wherever they are, and where the noise ends, and that a second one gives them nothing', () => {
    const world = new World(60, 60, { regenerate: false });
    const [shop, home] = (['commercial', 'residential'] as const).map((type, x) => world.getMap().getBuildings().addBuilding({
      type, footprint: [{ x, y: 0 }], anchor: { x, y: 0 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 0, w: 1, h: 1 },
    })!);
    world.setMilestone(4);
    world.setMoney(1_000_000);
    const at = { x: 27, y: 27 };
    const planned = (tile = at) => plannedReach(world, planAction(Tool.AIRPORT, tile, tile, world), [tile])!;
    const { gains, harmed, buildings } = planned();
    const wide = (tiles: readonly { x: number }[]) => Math.max(...tiles.map(({ x }) => x)) - Math.min(...tiles.map(({ x }) => x)) + 1;
    expect(gains).toEqual([]);
    expect(buildings.has(shop.id)).toBe(true);
    expect(buildings.has(home.id)).toBe(false);
    expect(wide(harmed!)).toBe(5 + 2 * NOISE_RADIUS);
    executeClick(Tool.AIRPORT, at, world);
    expect(planned({ x: 40, y: 40 }).buildings.has(shop.id), 'the first has no road yet').toBe(true);
    executeClick(Tool.ROAD, { x: 29, y: 32 }, world);
    expect(planned({ x: 40, y: 40 })).toMatchObject({ buildings: new Set(), served: new Set([shop.id]) });
    expect(reachOfStructure(world, world.getStructureMap().getAllStructures()[0])!.buildings, 'of the one that stands').toEqual(new Set([shop.id]));
  });
});
