/** The harbour as the player meets it: the clicks that build it, what may no longer be done around it, and what it brings. */

import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import { TileType } from '../core/Tile';
import { isNear, quays, workingHarbours } from '../core/harbour';
import { coast } from '../core/testCoast';
import { MILESTONES, isValidMilestone, requiredMilestone } from '../core/milestones';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { HARBOUR_COST, HARBOUR_UPKEEP, World } from '../core/World';
import type { MapKind } from '../core/mapKinds';
import { harbourSites } from '../tools';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag, planAction } from './CommandDispatcher';
import { inspectTile } from './inspectTile';
import { plannedReach } from './reach';

const SIZE = 24;
const SHORE = 14;
const AT = { x: 10, y: SHORE - 3 };

function shore(world = coast(SIZE, SHORE)): World {
  world.setMilestone(requiredMilestone('harbour'));
  world.setMoney(1_000_000);
  return world;
}
const plan = (tool: Tool, world: World, start = AT, end = start) => planAction(tool, start, end, world);
const harbours = (world: World) => world.getStructureMap().getAllStructures().filter(({ type }) => type === 'harbour');

describe('building a harbour', () => {
  it('costs its price and its upkeep, and is one of the City', () => {
    const world = shore();
    world.setMilestone(requiredMilestone('harbour') - 1);
    expect(plan(Tool.HARBOUR, world).reason).toBe('locked');
    world.setMilestone(3);
    expect(isValidMilestone(3) && MILESTONES[3].name).toBe('City');
    const upkeep = world.monthlyUpkeep();
    expect(plan(Tool.HARBOUR, world)).toMatchObject({ reason: null, cost: HARBOUR_COST });
    expect(executeClick(Tool.HARBOUR, AT, world).changedTiles).toHaveLength(9);
    expect(1_000_000 - world.getMoney()).toBe(HARBOUR_COST);
    expect(world.monthlyUpkeep() - upkeep).toBe(HARBOUR_UPKEEP);
  });

  it('takes the place at the shore that is next to the pointer, from the land and from the water', () => {
    for (const y of [AT.y - 2, AT.y, AT.y + 1, SHORE, SHORE + 1]) {
      const world = shore();
      executeClick(Tool.HARBOUR, { x: 11, y }, world);
      expect(harbours(world).map(({ anchor }) => anchor), `row ${y}`).toEqual([AT]);
    }
  });

  it('is built once by a double click, wherever near the shore that is', () => {
    for (const y of [AT.y, AT.y + 1, SHORE, SHORE + 1]) for (const x of [10, 11, 12]) {
      const world = shore();
      executeClick(Tool.HARBOUR, { x, y }, world);
      expect(plan(Tool.HARBOUR, world, { x, y }).reason).toBe('building');
      expect(executeClick(Tool.HARBOUR, { x, y }, world).changedTiles).toEqual([]);
      expect(harbours(world)).toHaveLength(1);
    }
  });

  it('says what stands in the way at the shore, and far from it that it needs a shore, whatever stands there', () => {
    const world = shore();
    executeDrag(Tool.ROAD, { x: 0, y: 3 }, { x: 23, y: 3 }, world);
    executeDrag(Tool.ROAD, { x: 0, y: SHORE - 1 }, { x: 23, y: SHORE - 1 }, world);
    for (const y of [AT.y, AT.y + 1, SHORE - 1, SHORE]) expect(plan(Tool.HARBOUR, world, { x: 11, y }).reason, `row ${y}`).toBe('road');
    for (const at of [{ x: 10, y: 3 }, { x: 23, y: 1 }, { x: 10, y: 1 }]) expect(plan(Tool.HARBOUR, world, at).reason).toBe('shore');
  });

  it('is refused away from the shore, and then all its places are shown', () => {
    const world = shore();
    const refused = plan(Tool.HARBOUR, world, { x: 10, y: 3 });
    expect(refused.reason).toBe('shore');
    const reach = plannedReach(world, refused, [AT, AT])!;
    expect(reach.harms).toBe(false);
    const rows = new Set(reach.gains.map(({ y }) => y));
    expect(rows).toEqual(new Set([AT.y, AT.y + 1, AT.y + 2]));
    expect(executeClick(Tool.HARBOUR, { x: 10, y: 3 }, world).changedTiles).toEqual([]);
    // No place at all on dry land.
    const inland = shore(new World(SIZE, SIZE, { regenerate: false }));
    expect(plannedReach(inland, plan(Tool.HARBOUR, inland), [AT, AT])?.gains).toEqual([]);
  });

  it('has a place on real maps, and there the levelled ground still has its shore', () => {
    let built = 0;
    for (const kind of ['lakes', 'river', 'coast'] as MapKind[]) for (let seed = 1; seed <= 4; seed++) {
      const world = new World(64, 64, { regenerate: false });
      world.regenerateTerrain(seed, kind);
      shore(world);
      for (let sites = harbourSites(world, 'harbour'), i = 0; sites.length > 0 && i < 6; i++, sites = harbourSites(world, 'harbour')) {
        const site = sites[Math.floor(sites.length / 2)];
        expect(executeClick(Tool.HARBOUR, site, world).changedTiles.length, `${kind} ${seed} ${site.x},${site.y}`).toBeGreaterThan(0);
        expect(inspectTile(world, site)!.structure).toMatchObject({ type: 'harbour', ships: true });
        built++;
      }
      // Each has a quay of its own, with nothing on it.
      const all = quays(world).map(({ x, y }) => `${x},${y}`);
      expect(new Set(all).size).toBe(3 * harbours(world).length);
      for (const { x, y } of quays(world)) expect(world.getStructureMap().getStructureAt(x, y)).toBeNull();
    }
    expect(built).toBeGreaterThan(20);
  });
});

describe('around a harbour', () => {
  it('nothing goes on its quay: no road, no track, no zone and no terrain tool', () => {
    const world = shore();
    executeClick(Tool.HARBOUR, AT, world);
    const [quay] = quays(world);
    for (const tool of [Tool.ROAD, Tool.PARK, Tool.ZONE_INDUSTRIAL, Tool.TERRAIN_UP, Tool.TERRAIN_DOWN, Tool.TERRAIN_LEVEL]) expect(plan(tool, world, quay).changes, tool).toBe(0);
    const [from, to] = [{ x: 6, y: SHORE }, { x: 16, y: SHORE }];
    for (const tool of [Tool.ROAD, Tool.RAIL]) executeDrag(tool, from, to, world);
    for (const { x, y } of quays(world)) {
      expect(world.getMap().getTile(x, y)?.type).toBe(TileType.GRASS);
      expect(world.getRails().has(x, y)).toBe(false);
    }
  });

  it('it stops where a bridge closes the way of its ships, says so, and goes on when that is gone', () => {
    const world = shore();
    executeClick(Tool.HARBOUR, AT, world);
    expect(inspectTile(world, AT)!.structure).toMatchObject({ connected: false, ships: true });
    executeDrag(Tool.ROAD, { x: 4, y: AT.y - 1 }, { x: 18, y: AT.y - 1 }, world);
    expect(inspectTile(world, AT)!.structure).toMatchObject({ connected: true, ships: true });
    expect(workingHarbours(world)).toHaveLength(1);
    // Right before the quay, in the water where they turn.
    executeClick(Tool.TERRAIN_UP, { x: 11, y: SHORE + 4 }, world);
    expect(inspectTile(world, AT)!.structure).toMatchObject({ connected: true, ships: false });
    expect(workingHarbours(world)).toEqual([]);
    executeClick(Tool.TERRAIN_DOWN, { x: 11, y: SHORE + 4 }, world);
    expect(workingHarbours(world)).toHaveLength(1);
  });

  it('never turns round, neither for a pond on its other side nor for a bridge where it has two shores', () => {
    const cape = shore();
    // Sea in the east, too.
    for (let y = 0; y <= SIZE; y++) for (let x = 14; x <= SIZE; x++) cape.getTerrain().unsafeSetVertexHeight(x, y, 0);
    executeClick(Tool.HARBOUR, AT, cape);
    const [{ way }] = harbours(cape);
    const before = quays(cape);
    executeDrag(Tool.ROAD, { x: 0, y: SHORE + 2 }, { x: SIZE - 1, y: SHORE + 2 }, cape);
    expect(harbours(cape)[0].way).toEqual(way);
    expect(quays(cape)).toEqual(before);
    expect(plan(Tool.TERRAIN_UP, cape, before[1]).changes).toBe(0);

    const north = new World(SIZE, SIZE, { regenerate: false });
    for (let y = 0; y <= 8; y++) for (let x = 0; x <= SIZE; x++) north.getTerrain().unsafeSetVertexHeight(x, y, 0);
    shore(north);
    executeClick(Tool.HARBOUR, { x: 10, y: 9 }, north);
    expect(harbours(north)[0].way).toEqual({ x: 0, y: -1 });
    const quay = quays(north);
    executeDrag(Tool.TERRAIN_DOWN, { x: 6, y: 14 }, { x: 16, y: 20 }, north);
    expect(north.isWater(11, 17)).toBe(true);
    expect(quays(north)).toEqual(quay);
    expect(inspectTile(north, { x: 10, y: 9 })!.structure!.ships).toBe(true);
  });

  it('is refused from a save that puts its quay on land or names no side', () => {
    const world = shore();
    executeClick(Tool.HARBOUR, AT, world);
    const saved = JSON.parse(serializeWorld(world)) as { s: { way?: unknown }[] };
    const opens = (way: unknown) => deserializeWorldInto(new World(SIZE, SIZE, { regenerate: false }), JSON.stringify({ ...saved, s: [{ ...saved.s[0], way }] }));
    expect(saved.s[0].way).toEqual([0, 1]);
    expect(opens([0, 1])).toBe(true);
    for (const way of [[0, -1], [1, 1], undefined, 'S']) expect(opens(way)).toBe(false);
  });

  it('is saved and loaded', () => {
    const world = shore();
    executeClick(Tool.HARBOUR, AT, world);
    const loaded = new World(SIZE, SIZE, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(harbours(loaded)).toEqual(harbours(world));
    expect(quays(loaded)).toEqual(quays(world));
  });

  it('every plan is what then happens, and a harbour never loses its shore, over 1,200 random clicks and drags', () => {
    let world = shore();
    const next = createRng(5);
    const pick = (n: number) => Math.floor(next() * n);
    const tools = [Tool.HARBOUR, Tool.HARBOUR, Tool.ROAD, Tool.RAIL, Tool.BULLDOZE, Tool.BULLDOZE, Tool.BULLDOZE, Tool.BULLDOZE, Tool.TERRAIN_UP, Tool.TERRAIN_DOWN, Tool.TERRAIN_LEVEL, Tool.PARK, Tool.ZONE_INDUSTRIAL];
    const seen = { built: 0, refused: 0, closed: 0 };
    for (let i = 0; i < 1200; i++) {
      // Before long too little of the shore is left.
      if (i % 40 === 0) world = shore();
      const tool = tools[pick(tools.length)];
      const start = { x: pick(SIZE), y: SHORE - 6 + pick(SIZE - SHORE + 6) };
      const end = tool === Tool.HARBOUR || i % 3 !== 0 ? start : { x: Math.min(SIZE - 1, start.x + pick(5)), y: Math.min(SIZE - 1, start.y + pick(4)) };
      world.setMoney(1_000_000);
      const { reason, cost } = planAction(tool, start, end, world);
      const result = executeDrag(tool, start, end, world);
      expect(result.changedTiles.length > 0, `${i} ${tool} ${reason}`).toBe(reason === null);
      expect(1_000_000 - world.getMoney(), `${i} ${tool}`).toBe(reason === null ? cost : 0);
      if (tool === Tool.HARBOUR) seen[reason === null ? 'built' : 'refused']++;
      const all = harbours(world);
      const lying = quays(world);
      expect(new Set(lying.map(({ x, y }) => y * SIZE + x)).size, `${i} ${tool}`).toBe(3 * all.length);
      for (const { x, y } of lying) expect(world.isWater(x, y) && !world.isBridge(x, y) && !world.getRails().has(x, y), `${i} ${tool} at ${x},${y}`).toBe(true);
      if (all.some(({ anchor }) => !inspectTile(world, anchor)!.structure!.ships)) seen.closed++;
      if (i % 20 === 0) world.tick();
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(10);
  });
});

it('shows as its reach what then lies near a harbour that works', () => {
  const world = shore();
  executeDrag(Tool.ROAD, { x: 4, y: AT.y - 1 }, { x: 18, y: AT.y - 1 }, world);
  const { gains } = plannedReach(world, plan(Tool.HARBOUR, world), [AT, AT])!;
  executeClick(Tool.HARBOUR, AT, world);
  const near = [...world.getMap().iterateTiles()].filter(({ x, y }) => !world.isWater(x, y) && isNear(workingHarbours(world), x, y)).map(({ x, y }) => `${x},${y}`).sort();
  expect(gains.map(({ x, y }) => `${x},${y}`).sort()).toEqual(near);
});
