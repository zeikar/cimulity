import { describe, expect, it } from 'vitest';
import { padOfBuilding } from '../../core/lotGround';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { silhouetteOf, type PickTarget } from '../buildingPick';
import { seenFrom } from '../cityView';
import { DepthOrder } from '../depthOrder';
import { tileToScreenWithHeight } from '../IsoTransform';
import { placeOf } from '../structureLook';
import { Turn } from '../turn';
import { BuildingKit } from '../visuals/polygon/buildingKit';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { drawCivicBuilding } from '../visuals/polygon/civicBuildings';
import { drawZoneBuilding, zoneLookOf } from '../visuals/polygon/zoneBuildings';
import type { View } from './carTraffic';
import { MAX_CHIMNEYS, SMOKE_SWATCHES, drawPuffs, puffsAbove, smokeZIndex, smokingChimneys, type SmokingChimney } from './chimneySmoke';
import { QuadWriter } from './quadWriter';

const EVERYWHERE: View = { left: -10_000, top: -10_000, right: 10_000, bottom: 10_000, zoom: 1 };
const PLANT = { x: 0, y: 0 };

const square = (x: number, y: number) => [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];

function addRoad(world: World, y: number): void {
  for (let x = 0; x < world.getMap().getWidth(); x++) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
}

/** A power plant, a road along y = 2 that carries its power, and at its far end homes with workers for two factories. */
function poweredWorld(size = 30): World {
  const world = new World(size, size);
  addRoad(world, 2);
  world.getStructureMap().addStructure({ type: 'power_plant', anchor: PLANT, footprint: square(PLANT.x, PLANT.y) });
  for (const x of [size - 4, size - 2]) addBuilding(world, x, 3, { type: 'residential' });
  return world;
}

function addBuilding(world: World, x: number, y: number, { h = 2, ...changes }: { type?: 'industrial' | 'commercial' | 'residential'; frontage?: 'N' | 'W'; abandoned?: boolean; w?: number; h?: number } = {}): void {
  const w = changes.w ?? 2;
  const added = world.getMap().getBuildings().addBuilding({
    type: 'industrial',
    level: 5,
    density: 2,
    anchor: { x, y },
    footprint: Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) })),
    frontage: 'N',
    structureRect: { x, y, w, h },
    abandoned: false,
    age: 0,
    ...changes,
  });
  expect(added).not.toBeNull();
}

function orderOf(world: World): DepthOrder {
  const depth = new DepthOrder();
  depth.update(world);
  return depth;
}

function smokeOf(world: World, view = EVERYWHERE): SmokingChimney[] {
  world.getPowerMap().recompute(world.getMap(), world.getStructureMap());
  world.markLaborDirty();
  return smokingChimneys(world, orderOf(world), view);
}

const fromFactories = (chimneys: SmokingChimney[]) => chimneys.filter(({ tile }) => tile.x !== PLANT.x || tile.y !== PLANT.y);

describe('smokingChimneys', () => {
  it('have their mouth where the top of the stack is drawn', () => {
    const kit = new BuildingKit('normal', 0);
    kit.chimney(0.3, 0.7, [[0, 0.4, 0xffffff], [50, 0.2, 0]], 0, 6);
    const top = fracToLocal(0.3, 0.7, 50);
    const rim = kit.shapes.find(({ outline }) => outline)!.points;
    expect(kit.chimneys).toEqual([{ ...top, radius: expect.closeTo(Math.max(...rim.map(({ x }) => x)) - top.x) }]);
  });

  it.each([[2, 2], [1, 2], [2, 1]])('are the stacks of a factory of %i by %i at work, as its look has them, and those of the power plant', (w, h) => {
    const world = poweredWorld();
    addBuilding(world, 6, 3, { w, h });
    const plant = world.getMap().getBuildings().getBuildingAt(6, 3)!;
    const stacks = drawZoneBuilding({ ...zoneLookOf(plant), condition: 'normal' }).chimneys;
    const own = drawCivicBuilding('power_plant', 0, 'away').chimneys;
    expect(stacks.length).toBeGreaterThan(0);
    expect(own).toHaveLength(2);
    const from = (tile: { x: number; y: number }, height: number) => ({ x, y }: { x: number; y: number }) => {
      const origin = tileToScreenWithHeight(tile, height);
      return { x: origin.x + x, y: origin.y + y };
    };
    const terrain = world.getTerrain();
    expect(smokeOf(world).map(({ x, y }) => ({ x, y }))).toEqual([
      ...own.map(from(PLANT, terrain.getRenderHeight(PLANT.x, PLANT.y))),
      // The factory stands on the floor of its lot.
      ...stacks.map(from({ x: 6, y: 3 }, padOfBuilding(plant, (x, y) => terrain.getVertexHeight(x, y)))),
    ]);
  });

  it('are those of the form that a power plant has, whichever way the map is turned', () => {
    const world = poweredWorld();
    for (const x of [6, 12]) world.getStructureMap().addStructure({ type: 'power_plant', anchor: { x, y: 0 }, footprint: square(x, 0) });
    const counts = new Set<number>();
    for (const direction of [0, 1, 2, 3] as const) {
      const view = seenFrom(world, new Turn(direction, 30, 30));
      const depth = new DepthOrder();
      depth.update(view);
      const smoking = smokingChimneys(view, depth, EVERYWHERE);
      const mouths = [...view.getStructureMap().iterStructures()].flatMap((plant) => {
        const { street, form } = placeOf(view, plant);
        const { chimneys } = drawCivicBuilding('power_plant', plant.id, street, undefined, form);
        counts.add(chimneys.length);
        const origin = tileToScreenWithHeight(plant.anchor, view.getTerrain().getRenderHeight(plant.anchor.x, plant.anchor.y));
        return chimneys.map(({ x, y, radius }) => ({ x: origin.x + x, y: origin.y + y, radius }));
      });
      const inOrder = (all: { x: number; y: number; radius: number }[]) => all.map(({ x, y, radius }) => ({ x, y, radius })).sort((a, b) => a.x - b.x || a.y - b.y);
      expect(inOrder(smoking)).toEqual(inOrder(mouths));
    }
    expect([...counts].sort()).toEqual([1, 2]);
  });

  it('are the two outer stacks of a factory with three', () => {
    const world = poweredWorld();
    addBuilding(world, 6, 3, { w: 4, h: 2 });
    const plant = world.getMap().getBuildings().getBuildingAt(6, 3)!;
    const stacks = drawZoneBuilding({ ...zoneLookOf(plant), condition: 'normal' }).chimneys;
    expect(stacks).toHaveLength(3);
    const smoking = fromFactories(smokeOf(world));
    expect(smoking).toHaveLength(2);
    expect(smoking[1].x - smoking[0].x).toBeCloseTo(stacks[2].x - stacks[0].x);
    expect(smoking[1].y - smoking[0].y).toBeCloseTo(stacks[2].y - stacks[0].y);
  });

  it('are never those of an abandoned or a dark factory, or of another building', () => {
    const world = poweredWorld();
    addBuilding(world, 6, 3, { abandoned: true });
    addBuilding(world, 14, 3, { type: 'commercial' });
    // This one has workers, but its road does not come from the plant.
    addRoad(world, 9);
    addBuilding(world, 10, 10);
    addBuilding(world, 14, 10, { type: 'residential' });
    expect(fromFactories(smokeOf(world))).toEqual([]);
    expect(world.getEmployed()).toBeGreaterThan(200);
  });

  it('are never those of a factory where nobody works, until somebody does', () => {
    const world = poweredWorld();
    // The homes at the far end fill the two nearest of these.
    for (const x of [6, 10, 14]) addBuilding(world, x, 3);
    const at = () => [...new Set(fromFactories(smokeOf(world)).map(({ tile }) => tile.x))].sort((a, b) => a - b);
    expect(at()).toEqual([10, 14]);
    addBuilding(world, 2, 3, { type: 'residential' });
    expect(at()).toEqual([6, 10, 14]);
  });

  it('are only those in view, and never more than the cap, which leaves the power plant alone', () => {
    const world = poweredWorld(130);
    for (let y = 3; y < 23; y++) world.getMap().setTile(3, y, createTile(3, y, TileType.ROAD));
    for (const y of [5, 8, 11, 14, 17, 20, 23]) addRoad(world, y);
    for (let x = 4; x < 120; x += 2) {
      for (const y of [3, 6, 9, 12]) addBuilding(world, x, y);
      for (const y of [15, 18, 21, 24]) addBuilding(world, x, y, { type: 'residential' });
    }
    const all = smokeOf(world);
    expect(all).toHaveLength(MAX_CHIMNEYS);
    expect(all.length - fromFactories(all).length).toBe(2);
    expect(smokeOf(world, { left: 5000, top: 0, right: 6000, bottom: 500, zoom: 1 })).toEqual([]);
  });

  it('smoke as long as any of it can be in view', () => {
    const world = poweredWorld();
    addBuilding(world, 12, 3);
    const [stack] = fromFactories(smokeOf(world));
    const puffs = Array.from({ length: 200 }, (_, i) => puffsAbove(stack, i / 10)).flat();
    const [highest, farthest] = [Math.min(...puffs.map(({ y, radius }) => y - radius)), Math.max(...puffs.map(({ x, radius }) => x + radius))];
    const smokes = (view: Partial<View>) => smokeOf(world, { ...EVERYWHERE, ...view }).some(({ seed, x }) => seed === stack.seed && x === stack.x);
    expect([smokes({ bottom: highest }), smokes({ left: farthest })]).toEqual([true, true]);
    expect([smokes({ bottom: stack.y - 200 }), smokes({ left: stack.x + 200 })]).toEqual([false, false]);
  });

  it('come back to front', () => {
    const world = poweredWorld();
    addBuilding(world, 6, 8, { frontage: 'W' });
    addBuilding(world, 6, 3);
    for (let y = 3; y < 9; y++) world.getMap().setTile(5, y, createTile(5, y, TileType.ROAD));
    expect([...new Set(fromFactories(smokeOf(world)).map(({ tile }) => tile.y))]).toEqual([3, 8]);
  });
});

describe('smokeZIndex', () => {
  const world = poweredWorld();
  addBuilding(world, 6, 3);
  addBuilding(world, 6, 5, { type: 'commercial' });
  for (let x = 0; x < 30; x++) world.getMap().setTile(x, 7, createTile(x, 7, TileType.ROAD));
  addBuilding(world, 6, 8, { type: 'commercial' });
  const depth = orderOf(world);
  const [chimney] = fromFactories(smokeOf(world));
  const at = (dx: number) => ({ x: chimney.x + dx, y: chimney.y });
  /** A wall that is drawn over the place `dx` px beside the mouth. */
  const wall = (y: number, dx: number): PickTarget => {
    const points = [{ x: -9, y: -60 }, { x: 9, y: -60 }, { x: 9, y: 9 }, { x: -9, y: 9 }];
    return { silhouette: silhouetteOf([{ points }]), at: at(dx), z: depth.zIndexAt(6, y), tile: { x: 6, y } };
  };

  it('is in front of the block, for the smoke that nothing covers', () => {
    const free = smokeZIndex(chimney, depth, [wall(3, 0), wall(5, -60), wall(8, 0)]);
    expect(free).toBe(depth.roadZIndex(depth.layerAt(6, 3) + 1));
    expect(free).toBeGreaterThan(depth.zIndexAt(6, 5));
    expect(free).toBeLessThan(depth.zIndexAt(6, 8));
  });

  it('is behind a building of the block that covers a part of it, and in front of the factory', () => {
    // The second one stands clear of the mouth, where the smoke drifts to.
    for (const dx of [0, 18]) {
      const covered = smokeZIndex(chimney, depth, [wall(8, 0), wall(5, dx), wall(3, 0)]);
      expect(covered).toBeLessThan(depth.zIndexAt(6, 5));
      expect(covered).toBeGreaterThan(depth.zIndexAt(6, 3));
    }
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
  it.each([false, true])('draws round clouds about their middle, soft: %s', (soft) => {
    const out = new QuadWriter(SMOKE_SWATCHES);
    out.begin();
    drawPuffs(out, [{ x: 50, y: 60, radius: 10, opacity: 1, soft }], 1);
    const points = Array.from({ length: out.length * 4 }, (_, i) => ({ x: out.positions[i * 2], y: out.positions[i * 2 + 1] }));
    expect(points.length).toBeGreaterThan(0);
    for (const { x, y } of points) expect(Math.hypot(x - 50, y - 60)).toBeLessThanOrEqual(10.5);
    // The upper half of the picture of the colours is clear.
    const rim = points.flatMap(({ x, y }, i) => (Math.hypot(x - 50, (y - 60) / 0.9) > 9.9 ? [out.uvs[i * 2 + 1]] : []));
    expect(rim.length).toBeGreaterThan(5);
    expect(new Set(rim)).toEqual(new Set([soft ? 0.25 : 0.75]));
  });

  it('draws the steam of cooling towers soft', () => {
    const world = new World(30, 30);
    world.getStructureMap().addStructure({ type: 'nuclear_plant', anchor: PLANT, footprint: Array.from({ length: 9 }, (_, i) => ({ x: i % 3, y: Math.floor(i / 3) })) });
    const [tower] = smokeOf(world);
    expect(puffsAbove(tower, 5).every(({ soft }) => soft)).toBe(true);
    expect(puffsAbove({ ...tower, radius: 4 }, 5).some(({ soft }) => soft)).toBe(false);
  });
});
