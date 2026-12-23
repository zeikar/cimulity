import { describe, expect, it } from 'vitest';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { tileToScreenWithHeight } from '../IsoTransform';
import { drawCivicBuilding } from '../visuals/polygon/civicBuildings';
import { drawZoneBuilding } from '../visuals/polygon/zoneBuildings';
import type { View } from './carTraffic';
import { MAX_CHIMNEYS, SMOKE_SWATCHES, drawPuffs, puffsAbove, smokingChimneys, type SmokingChimney } from './chimneySmoke';
import { QuadWriter } from './quadWriter';

const EVERYWHERE: View = { left: -10_000, top: -10_000, right: 10_000, bottom: 10_000, zoom: 1 };
const PLANT = { x: 0, y: 0 };

const square = (x: number, y: number) => [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];

/** A power plant and a road along y = 2 that carries its power. */
function poweredWorld(size = 30): World {
  const world = new World(size, size);
  for (let x = 0; x < size; x++) world.getMap().setTile(x, 2, createTile(x, 2, TileType.ROAD));
  world.getStructureMap().addStructure({ type: 'power_plant', anchor: PLANT, footprint: square(PLANT.x, PLANT.y) });
  return world;
}

function addBuilding(world: World, x: number, y: number, changes: { type?: 'industrial' | 'commercial'; level?: number; abandoned?: boolean } = {}): void {
  const added = world.getMap().getBuildings().addBuilding({
    type: 'industrial',
    level: 5,
    density: 2,
    anchor: { x, y },
    footprint: square(x, y),
    frontage: 'N',
    structureRect: { x, y, w: 2, h: 2 },
    abandoned: false,
    age: 0,
    ...changes,
  });
  expect(added).not.toBeNull();
}

function smokeOf(world: World, view = EVERYWHERE): SmokingChimney[] {
  world.getPowerMap().recompute(world.getMap(), world.getStructureMap());
  return smokingChimneys(world, view);
}

const fromFactories = (chimneys: SmokingChimney[]) => chimneys.filter(({ tile }) => tile.x !== PLANT.x || tile.y !== PLANT.y);

describe('smokingChimneys', () => {
  it('are the stacks of a factory at work and the towers of the power plant, where they are drawn', () => {
    const world = poweredWorld();
    addBuilding(world, 6, 3);
    const stacks = drawZoneBuilding({ type: 'industrial', level: 5, density: 2, w: 2, h: 2, variant: 0, condition: 'normal' }).chimneys;
    const towers = drawCivicBuilding('power_plant', 0).chimneys;
    expect(stacks.length).toBeGreaterThan(0);
    expect(towers).toHaveLength(2);
    const at = (tile: { x: number; y: number }, { x, y }: { x: number; y: number }) => {
      const origin = tileToScreenWithHeight(tile, world.getTerrain().getRenderHeight(tile.x, tile.y));
      return { x: origin.x + x, y: origin.y + y };
    };
    expect(smokeOf(world).map(({ x, y }) => ({ x, y }))).toEqual([
      ...towers.map((tower) => at(PLANT, tower)),
      ...stacks.map((stack) => at({ x: 6, y: 3 }, stack)),
    ]);
  });

  it('are never those of an abandoned or a dark factory, or of another building', () => {
    const world = poweredWorld();
    addBuilding(world, 6, 3, { abandoned: true });
    addBuilding(world, 10, 10);
    addBuilding(world, 14, 3, { type: 'commercial' });
    expect(fromFactories(smokeOf(world))).toEqual([]);
  });

  it('are only those in view, and never more than the cap, which leaves the power plant alone', () => {
    const world = poweredWorld(130);
    const road = (x: number, y: number) => world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    for (let y = 3; y < 8; y++) road(3, y);
    for (let x = 3; x < 130; x++) road(x, 8);
    for (let x = 4; x < 128; x += 2) for (const y of [0, 3, 6, 9]) addBuilding(world, x, y);
    const all = smokeOf(world);
    expect(all).toHaveLength(MAX_CHIMNEYS);
    expect(all.length - fromFactories(all).length).toBe(2);
    expect(smokeOf(world, { left: 5000, top: 0, right: 6000, bottom: 500, zoom: 1 })).toEqual([]);
  });
});

describe('puffsAbove', () => {
  const chimney: SmokingChimney = { x: 100, y: 200, radius: 4, tile: { x: 1, y: 1 }, seed: 9 };

  it('stand still while the clock does', () => {
    expect(puffsAbove(chimney, 12.3)).toEqual(puffsAbove(chimney, 12.3));
  });

  it('rise from the mouth, drift to the right, and come and go without a jump', () => {
    const FRAME = 1 / 60;
    let [farthest, sharpest] = [0, 0];
    for (let t = 0; t < 20; t += FRAME) {
      const [now, next] = [puffsAbove(chimney, t), puffsAbove(chimney, t + FRAME)];
      const [oldest, newest] = [now[0], now[now.length - 1]];
      expect(oldest.y).toBeLessThan(newest.y);
      expect(oldest.x).toBeGreaterThan(newest.x);
      expect(newest.y).toBeLessThanOrEqual(chimney.y);
      // The oldest is dropped when a new one starts; both must be invisible then.
      const started = next[next.length - 1].y > newest.y;
      if (started) sharpest = Math.max(sharpest, oldest.opacity, next[next.length - 1].opacity);
      (started ? now.slice(1) : now).forEach((puff, i) => {
        farthest = Math.max(farthest, Math.hypot(next[i].x - puff.x, next[i].y - puff.y));
        sharpest = Math.max(sharpest, Math.abs(next[i].opacity - puff.opacity));
      });
    }
    expect(farthest).toBeLessThan(0.6);
    expect(sharpest).toBeLessThan(0.05);
  });

  it('of two chimneys are not in step', () => {
    expect(puffsAbove({ ...chimney, seed: 10 }, 5)[0].y).not.toBeCloseTo(puffsAbove(chimney, 5)[0].y, 1);
  });
});

describe('drawPuffs', () => {
  it('draws round clouds about their middle', () => {
    const out = new QuadWriter(SMOKE_SWATCHES);
    out.begin();
    drawPuffs(out, [{ x: 50, y: 60, radius: 10, opacity: 1 }], 1);
    const points = Array.from({ length: out.length * 4 }, (_, i) => ({ x: out.positions[i * 2], y: out.positions[i * 2 + 1] }));
    expect(points.length).toBeGreaterThan(0);
    for (const { x, y } of points) expect(Math.hypot(x - 50, y - 60)).toBeLessThanOrEqual(10.5);
  });
});
