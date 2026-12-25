import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import { TileType, isZoneType } from '../core/Tile';
import { tileVertices } from '../core/Terrain';
import { World } from '../core/World';
import { executeClick, executeDrag, planAction } from '../engine/CommandDispatcher';
import { zoneSlopes } from '../engine/zonedSlopes';
import type { TileCoord } from '../types/coordinates';
import { levelHold } from './groundHold';
import { structureFootprint } from './ToolActions';
import { Tool } from './Tool';

const { ROAD, BULLDOZE, TERRAIN_UP, TERRAIN_DOWN, TERRAIN_LEVEL: LEVEL, ZONE_RESIDENTIAL: HOMES, WATER_TOWER } = Tool;

function plain(size: number): World {
  const world = new World(size, size, { regenerate: false });
  world.setMilestone(3);
  world.setMoney(1e9);
  return world;
}

const planAt = (world: World, tool: Tool, at: TileCoord) => planAction(tool, at, at, world);
const heights = (world: World, { x, y }: TileCoord) => tileVertices(x, y).map(([vx, vy]) => world.getTerrain().getVertexHeight(vx, vy));

function kindAt(world: World, { x, y }: TileCoord): string | null {
  const type = world.getMap().getTile(x, y)?.type;
  if (type === undefined || type === TileType.GRASS || type === TileType.DIRT) return null;
  return type === TileType.ROAD ? 'road' : isZoneType(type) ? 'zone' : 'building';
}

/** Does once what the hold of `tile` says; the tiles around it are all that a player sees. */
function obey(world: World, tile: TileCoord): void {
  const { by, side, from, click } = planAt(world, ROAD, tile).hold!;
  if (click) {
    executeClick(click, tile, world);
    expect(planAt(world, ROAD, tile).reason, JSON.stringify({ tile, click })).toBeNull();
    return;
  }
  if (by === null && from === null) {
    const corner = { x: tile.x - 2, y: tile.y - 2 };
    executeDrag(LEVEL, tile, corner, world);
    executeDrag(LEVEL, corner, { x: tile.x + 2, y: tile.y + 2 }, world);
    return;
  }
  const around = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy]) => ({ x: tile.x + dx, y: tile.y + dy }));
  const corners = tileVertices(tile.x, tile.y).map(String);
  const shared = (at: TileCoord) => tileVertices(at.x, at.y).filter((v) => corners.includes(String(v))).map(([vx, vy]) => world.getTerrain().getVertexHeight(vx, vy));
  const starts = around.filter((at) => from !== null && kindAt(world, at) === from && shared(at).every((h) => h === Math.min(...heights(world, at))));
  // Of two roads, the other one than the higher or the lower.
  const wanted = (at: TileCoord) => side === null ? 0 : (side === 'higher' ? 1 : -1) * Math.min(...heights(world, at));
  const start = starts.sort((a, b) => wanted(a) - wanted(b))[0];
  if (from !== null) expect(start, JSON.stringify({ tile, by, side, from })).toBeDefined();
  if (by !== null) {
    const level = start && Math.min(...heights(world, start));
    const part = around.filter((at) => kindAt(world, at) === by && (!start || shared(at).some((h) => h !== level)));
    expect(part.length, JSON.stringify({ tile, by, side, from })).toBeGreaterThan(0);
    for (const at of part) executeClick(BULLDOZE, at, world);
  }
  if (start) executeDrag(LEVEL, start, tile, world);
  else executeClick(LEVEL, tile, world);
}

describe('ground that is held', () => {
  const gap = { x: 5, y: 5 };
  /** A road at y 4, another at y 6 and the gap between; corners of the gap and of the second road from the north, clockwise. The three towns of the evidence in which nothing but a bulldozer helped. */
  it.each([
    ['8F3A21C0', [2, 2, 2, 1], [1, 2, 2, 1], 'lower'],
    ['00C0FFEE', [2, 2, 4, 2], [2, 4, 4, 2], 'higher'],
    ['5EED0007', [3, 3, 1, 2], [2, 1, 1, 2], 'lower'],
  ] as const)('as on map %s, corners %j: Road and Level say the same, and doing it joins the roads', (_, corners, next, side) => {
    const world = plain(12);
    const [north] = corners;
    for (let vx = 0; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vy <= 5 ? north : vx <= 5 ? next[0] : next[1]);
    expect(heights(world, gap)).toEqual(corners);
    for (const y of [4, 6]) expect(executeDrag(ROAD, { x: 3, y }, { x: 7, y }, world).changedTiles).toHaveLength(5);

    for (const tool of [ROAD, LEVEL]) expect(planAt(world, tool, gap)).toMatchObject({ reason: tool === ROAD ? 'slope' : 'ground', hold: { by: 'road', side, from: 'road' } });
    obey(world, gap);
    expect(executeClick(ROAD, gap, world).changedTiles).toEqual([gap]);
    // The bulldozed part is a gap of its own now, and what it says works again.
    const end = { x: 5, y: 6 };
    for (let i = 0; i < 4 && planAt(world, ROAD, end).reason === 'slope'; i++) {
      if (planAt(world, ROAD, end).hold === null) executeClick(LEVEL, end, world);
      else obey(world, end);
    }
    expect(executeClick(ROAD, end, world).changedTiles).toEqual([end]);
  });

  it('needs no bulldozer where all that is built stands at one height', () => {
    const world = plain(12);
    for (let vx = 0; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vx === 5 && vy === 6 ? 1 : 2);
    executeClick(ROAD, { x: 5, y: 4 }, world);
    executeClick(HOMES, { x: 6, y: 5 }, world);
    // A click takes the height of the one low corner, to which the others cannot go.
    expect(planAt(world, ROAD, gap).hold).toEqual({ by: null, side: null, from: 'road', at: gap });
    obey(world, gap);
    expect(heights(world, gap)).toEqual([2, 2, 2, 2]);
  });

  it('names a building or zoned land, and is nothing where a click with Level is enough or the ground is level', () => {
    const world = plain(12);
    expect(planAt(world, LEVEL, gap)).toMatchObject({ reason: 'ground', hold: null });
    world.getTerrain().unsafeSetVertexHeight(6, 6, 2);
    expect(planAt(world, ROAD, gap)).toMatchObject({ reason: 'slope', hold: null });
    for (const vx of [6, 7]) for (const vy of [6, 7]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    executeClick(ROAD, { x: 5, y: 4 }, world);
    executeClick(WATER_TOWER, { x: 6, y: 6 }, world);
    expect(planAt(world, ROAD, gap).hold).toMatchObject({ by: 'building', side: 'higher', from: 'road' });
    // A drag says it of the first tile in its way, not of the last, which something else holds.
    const last = { x: 7, y: 5 };
    expect(planAt(world, ROAD, last).hold).toMatchObject({ by: null, from: 'building' });
    expect(planAction(ROAD, gap, last, world).hold).toEqual(planAt(world, ROAD, gap).hold);
    executeClick(BULLDOZE, { x: 6, y: 6 }, world);
    executeClick(HOMES, { x: 6, y: 6 }, world);
    expect(planAt(world, ROAD, gap).hold).toMatchObject({ by: 'zone', side: 'higher', from: 'road' });
  });

  it.each([
    ['Raise, beside a terrace', TERRAIN_UP, [2, 2, 2, 3], [{ x: 5, y: 4 }], { x: 4, y: 6 }],
    ['Lower, across from a mound', TERRAIN_DOWN, [3, 2, 2, 2], [{ x: 6, y: 4 }, { x: 4, y: 6 }], { x: 4, y: 4 }],
  ] as const)('needs no bulldozer where one click gives an even slope: %s', (_, click, corners, roads, tower) => {
    const world = plain(12);
    const [top, right, bottom, left] = corners;
    for (let vx = 0; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vy <= 5 ? (vx <= 5 ? top : right) : vx <= 5 ? left : bottom);
    for (const at of roads) executeClick(ROAD, at, world);
    executeClick(WATER_TOWER, tower, world);
    for (const tool of [ROAD, LEVEL]) expect(planAt(world, tool, gap).hold).toMatchObject({ by: expect.any(String), click });
    executeClick(click, gap, world);
    expect(executeClick(ROAD, gap, world).changedTiles).toEqual([gap]);
    for (const at of [...roads, tower]) expect(kindAt(world, at)).not.toBeNull();
  });

  it('is nothing where a drag of Level finds its free ground at the height it began at, whatever stands on a slope further on', () => {
    const world = plain(12);
    for (let vx = 6; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    const start = { x: 3, y: 5 };
    const end = { x: 6, y: 5 };
    for (const at of [start, end]) executeClick(ROAD, at, world);
    zoneSlopes(world, HOMES, gap);
    expect(kindAt(world, gap)).toBe('zone');
    expect(planAction(LEVEL, start, end, world)).toMatchObject({ reason: 'ground', hold: null });
  });

  it('is said also of level ground that a drag cannot move to another height, and of ground too steep to move', () => {
    const world = plain(12);
    for (const x of [4, 5, 6]) for (const y of [4, 5, 6]) if (x !== 5 || y !== 5) executeClick(ROAD, { x, y }, world);
    for (const vx of [10, 11]) for (const vy of [5, 6]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    expect(levelHold(world, [gap], { x: 10, y: 5 })).toEqual({ by: 'road', side: null, from: null });

    const steep = plain(12);
    for (let vx = 0; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) steep.getTerrain().unsafeSetVertexHeight(vx, vy, 1 + 3 * Math.min(2, Math.max(0, vx - 5)));
    expect(planAt(steep, LEVEL, gap)).toMatchObject({ reason: 'ground', hold: { by: null, from: null } });
  });

  it('does not send Road to Level, nor Level to a road, where a cliff beside the tile keeps Level from moving it', () => {
    const world = plain(12);
    world.getTerrain().unsafeSetVertexHeight(6, 5, 2);
    world.getTerrain().unsafeSetVertexHeight(7, 4, 5);
    for (const road of [null, { x: 4, y: 5 }]) {
      if (road) executeClick(ROAD, road, world);
      expect(planAt(world, LEVEL, gap)).toMatchObject({ reason: 'ground', hold: { by: null, from: null } });
      expect(planAt(world, ROAD, gap)).toMatchObject({ reason: 'slope', hold: { by: null, from: null } });
    }
    // Takes the cliff away, and now "Use Level first" is true.
    obey(world, gap);
    expect(planAt(world, ROAD, gap)).toMatchObject({ reason: 'slope', hold: null });
    executeClick(LEVEL, gap, world);
    expect(planAt(world, ROAD, gap).reason).toBeNull();
  });

  it('names what holds a later tile of a street, and is nothing where one drag of Level makes the whole street fit', () => {
    const world = plain(12);
    // Free hills at x 2 and 3, and past them a terrace with a tower beside the street.
    world.getTerrain().unsafeSetVertexHeight(3, 5, 2);
    for (let vx = 8; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vy > 5 ? 2 : 1);
    const [start, end] = [{ x: 0, y: 5 }, { x: 10, y: 5 }];
    expect(planAction(ROAD, start, end, world)).toMatchObject({ reason: 'slope', hold: null });
    executeClick(WATER_TOWER, { x: 8, y: 6 }, world);
    const { hold, preview } = planAction(ROAD, start, end, world);
    expect(preview.rejected[0]).toEqual({ x: 2, y: 5 });
    expect(hold).toMatchObject({ from: 'building', at: { x: 7, y: 5 } });
    executeClick(BULLDOZE, { x: 8, y: 6 }, world);
    executeDrag(LEVEL, start, end, world);
    expect(planAction(ROAD, start, end, world).reason).toBeNull();
  });

  it('speaks of a red tile of a street, not of one before it that fits now and that Level would spoil', () => {
    const world = plain(12);
    // The street climbs sideways, which a road can, but for the dip beside the homes.
    for (let vx = 0; vx <= 12; vx++) for (let vy = 6; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    executeClick(WATER_TOWER, { x: 2, y: 6 }, world);
    executeClick(HOMES, { x: 9, y: 6 }, world);
    world.getTerrain().unsafeSetVertexHeight(8, 6, 1);
    const { hold, preview } = planAction(ROAD, { x: 0, y: 5 }, { x: 10, y: 5 }, world);
    expect(preview.rejected.map(({ x }) => x)).toEqual([7, 8]);
    expect(hold).toMatchObject({ from: 'zone', at: { x: 8, y: 5 } });
  });

  it('names what holds a street also where a cliff holds it first', () => {
    const world = plain(14);
    world.getTerrain().unsafeSetVertexHeight(4, 5, 2);
    world.getTerrain().unsafeSetVertexHeight(5, 4, 5);
    for (let vx = 10; vx <= 14; vx++) for (let vy = 6; vy <= 14; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    executeClick(WATER_TOWER, { x: 10, y: 6 }, world);
    const start = { x: 0, y: 5 };
    expect(planAction(ROAD, start, { x: 7, y: 5 }, world).hold).toMatchObject({ by: null, from: null });
    expect(planAction(ROAD, start, { x: 12, y: 5 }, world).hold).toMatchObject({ from: 'building', at: { x: 9, y: 5 } });
  });

  it('is true of whole streets on new maps: one drag of Level is enough on open land, and beside zones what holds them is named', () => {
    const next = createRng(37);
    const pick = (n: number) => Math.floor(next() * n);
    const seen: Record<string, number> = {};
    const see = (key: string) => { seen[key] = (seen[key] ?? 0) + 1; };
    for (let i = 0; i < 30; i++) {
      const [x, y] = [10 + pick(20), 10 + pick(20)];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) {
        const world = plain(40);
        world.reset({ regenerate: true, seed: i });
        world.setMoney(1e9);
        const [start, end] = [{ x, y }, { x: x + 9 * dx, y: y + 9 * dy }];
        const zoned = dx === 0 || dy === 0;
        if (zoned && i % 2 === 0) executeDrag(HOMES, { x: x + Math.abs(dy), y: y + Math.abs(dx) }, { x: end.x + Math.abs(dy), y: end.y + Math.abs(dx) }, world);
        const { reason, hold } = planAction(ROAD, start, end, world);
        if (reason !== 'slope') continue;
        executeDrag(LEVEL, start, end, world);
        const label = `${i} ${dx},${dy} ${JSON.stringify(hold)}`;
        // Water further on can still be in the way.
        if (hold === null) expect(planAction(ROAD, start, end, world).reason, label).not.toBe('slope');
        else expect(planAction(ROAD, start, end, world).reason, label).toBe('slope');
        see(hold === null ? 'free' : String(hold.by ?? hold.from));
      }
    }
    expect(seen.free).toBeGreaterThan(30);
    expect(seen.zone).toBeGreaterThan(10);
  });

  it('sends nobody to a bulldozer for a tile that is not red: Level begins further on, or the street goes another way', () => {
    const next = createRng(41);
    const pick = (n: number) => Math.floor(next() * n);
    const seen = { here: 0, nowhere: 0 };
    for (let seed = 0; seed < 60; seed++) {
      const world = plain(40);
      world.reset({ regenerate: true, seed });
      for (let i = 0; i < 12; i++) {
        world.setMoney(1e9);
        const start = { x: 8 + pick(24), y: 8 + pick(24) };
        const [dx, dy] = [[1, 0], [0, 1], [1, 1], [-1, 1]][pick(4)];
        // A short road on level ground, from which the street sets out.
        executeDrag(ROAD, start, { x: start.x + 3 * dy, y: start.y + 3 * dx }, world);
        const end = { x: start.x + 7 * dx, y: start.y + 7 * dy };
        const { reason, hold, preview } = planAction(ROAD, start, end, world);
        if (reason !== 'slope' || hold === null) continue;
        const red = preview.rejected.some(({ x, y }) => x === hold.at!.x && y === hold.at!.y);
        const label = `${seed} ${JSON.stringify({ start, end, hold })}`;
        if (hold.by !== null || hold.from !== null) expect(red, label).toBe(true);
        if (!hold.level) continue;
        seen[hold.level]++;
        expect(hold, label).toMatchObject({ by: null, from: null });
        if (hold.level === 'nowhere') expect(red, label).toBe(true);
        else {
          executeDrag(LEVEL, hold.at!, end, world);
          expect(planAction(ROAD, start, end, world).reason, label).not.toBe('slope');
        }
      }
    }
    expect(seen.here).toBeGreaterThan(3);
    expect(seen.nowhere).toBeGreaterThan(0);
  });

  it('zones and buildings are sent to Level only where it makes flat ground of theirs', () => {
    const next = createRng(43);
    const pick = (n: number) => Math.floor(next() * n);
    const seen: Record<string, number> = {};
    for (let seed = 0; seed < 40; seed++) {
      const world = plain(32);
      world.reset({ regenerate: true, seed });
      world.setMilestone(3);
      for (let i = 0; i < 60; i++) {
        world.setMoney(1e9);
        const at = { x: 3 + pick(24), y: 3 + pick(24) };
        if (i % 3 === 0) executeDrag([ROAD, HOMES][pick(2)], at, { x: at.x + pick(6), y: at.y }, world);
        const tool = [HOMES, Tool.PARK, Tool.POLICE_STATION][pick(3)];
        const to = tool === Tool.POLICE_STATION ? at : { x: at.x + pick(3), y: at.y + pick(3) };
        const plan = planAction(tool, at, to, world);
        if (plan.reason !== 'slope') continue;
        const { x, y } = tool === Tool.POLICE_STATION ? structureFootprint(at, tool).at(-1)! : to;
        executeDrag(LEVEL, at, { x, y }, world);
        const after = planAction(tool, at, to, world);
        const label = JSON.stringify({ seed, i, tool, at, to, levels: plan.levels });
        if (plan.levels) expect(['slope', 'water'], label).not.toContain(after.reason);
        else expect(after.reason, label).not.toBeNull();
        seen[`${tool} ${plan.levels}`] = (seen[`${tool} ${plan.levels}`] ?? 0) + 1;
      }
    }
    for (const tool of [HOMES, Tool.PARK, Tool.POLICE_STATION]) for (const levels of [true, false]) expect(seen[`${tool} ${levels}`], `${tool} ${levels}`).toBeGreaterThan(0);
  });

  it('is always a way out: on real hills with random roads, zones and towers, doing what it says makes every tile fit for a road', () => {
    const next = createRng(21);
    const pick = (n: number) => Math.floor(next() * n);
    const seen: Record<string, number> = {};
    for (const seed of [0x8F3A21C0, 0x00C0FFEE, 0x5EED0007]) {
      const world = plain(32);
      world.reset({ regenerate: true, seed });
      world.setMilestone(3);
      for (let i = 0; i < 3000; i++) {
        world.setMoney(1e9);
        const at = { x: pick(32), y: pick(32) };
        const to = { x: Math.min(31, at.x + pick(5)), y: Math.min(31, at.y + pick(5)) };
        if (i % 2 === 0) executeDrag([ROAD, ROAD, HOMES, WATER_TOWER, LEVEL, BULLDOZE][pick(6)], at, pick(2) ? { x: to.x, y: at.y } : { x: at.x, y: to.y }, world);
        const tile = { x: Math.min(30, Math.max(1, at.x + pick(5) - 2)), y: Math.min(30, Math.max(1, at.y + pick(5) - 2)) };
        for (let round = 0; planAt(world, ROAD, tile).reason === 'slope'; round++) {
          expect(round, `${seed} ${JSON.stringify(tile)} ${heights(world, tile)}`).toBeLessThan(3);
          const { hold } = planAt(world, ROAD, tile);
          const key = hold ? hold.click ?? `${hold.by} ${hold.from}` : 'level';
          seen[key] = (seen[key] ?? 0) + 1;
          if (hold) obey(world, tile);
          else executeClick(LEVEL, tile, world);
        }
      }
    }
    for (const key of ['level', 'road road', 'road null', 'null road', TERRAIN_UP, TERRAIN_DOWN]) expect(seen[key], key).toBeGreaterThan(0);
  });
});
