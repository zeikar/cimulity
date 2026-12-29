import { describe, expect, it } from 'vitest';
import { MAP_KINDS, type MapKind } from '../../core/mapKinds';
import { movedCity } from '../../core/testMove';
import { TileType, createTile } from '../../core/Tile';
import { World } from '../../core/World';
import { tileToScreen } from '../IsoTransform';
import { startTile } from '../startTile';
import { landTreesForCell } from '../visuals/polygon/decorationPlacement';
import { Herds, grazers, herdOpacity, type Herd } from './herds';

function landOf(seed: number, kind: MapKind = 'lakes', size = 64): World {
  const world = new World(size, size, { regenerate: false });
  world.regenerateTerrain(seed, kind);
  return world;
}
function herdsOn(world: World): Herds {
  const herds = new Herds();
  herds.plan(world);
  return herds;
}
/** One street, far from most herds. */
function begin(world: World): void {
  world.getMap().setTile(32, 32, createTile(32, 32, TileType.ROAD));
}
const placesOf = ({ herds }: Herds) => herds.map(({ kind, place }) => `${kind} ${place.x},${place.y}`).sort();
const blockOf = ({ place: { x, y } }: Herd) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] as const;

describe('Herds', () => {
  it('are the same on the same land, about eight on a map and more on a large one, of both kinds', () => {
    const counts = { 64: [] as number[], 96: [] as number[] };
    const kinds = new Set<string>();
    for (const size of [64, 96] as const) for (let seed = 1; seed <= 8; seed++) {
      const world = landOf(seed, 'lakes', size);
      const herds = herdsOn(world);
      expect(placesOf(herdsOn(world))).toEqual(placesOf(herds));
      counts[size].push(herds.herds.length);
      for (const { kind } of herds.herds) kinds.add(kind);
    }
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    expect(mean(counts[64])).toBeGreaterThan(5);
    expect(mean(counts[64])).toBeLessThan(11);
    expect(mean(counts[96])).toBeGreaterThan(1.6 * mean(counts[64]));
    expect([...kinds].sort()).toEqual(['deer', 'sheep']);
  });

  it.each(MAP_KINDS)('stands on clear, flat grass and once in the first view of a phone: %s', (kind) => {
    for (let seed = 1; seed <= 20; seed++) {
      const world = landOf(seed, kind);
      const start = startTile(world), middle = tileToScreen({ x: start.x + 0.5, y: start.y + 0.5 });
      const { herds } = herdsOn(world);
      for (const herd of herds) for (const [x, y] of blockOf(herd)) {
        expect(world.getTerrain().isFlatTile(x, y, (wx, wy) => world.isWater(wx, wy))).toBe(true);
        expect(landTreesForCell(x, y, () => false, () => true, () => false, () => false)).toEqual([]);
      }
      // 390 by 844 at zoom 1, less the bars and the card with the next task.
      const seen = herds.filter((herd) => grazers(herd, 0).every(({ at }) => {
        const { x, y } = tileToScreen(at);
        return Math.abs(x - middle.x) < 195 && y > middle.y - 230 && y < middle.y + 280;
      }));
      expect(seen.length, `${kind} ${seed}`).toBeGreaterThan(0);
    }
  });

  it('goes when a street, a zone, a track or a hill comes to its block or beside it, and another one appears in its square', () => {
    const changes: ((world: World, x: number, y: number) => void)[] = [
      (world, x, y) => world.getMap().setTile(x - 1, y, createTile(x - 1, y, TileType.ROAD)),
      (world, x, y) => world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL)),
      (world, x, y) => world.getRails().set(x + 2, y, true),
      (world, x, y) => world.getTerrain().unsafeSetVertexHeight(x + 1, y + 1, world.getTerrain().getVertexHeight(x, y) + 1),
      (world, x, y) => world.getStructureMap().addStructure({ type: 'park', anchor: { x, y }, footprint: [{ x, y }] }),
    ];
    let others = 0;
    for (const change of changes) {
      const world = landOf(3);
      const herds = herdsOn(world);
      const before = [...herds.herds], [lost, ...rest] = before;
      change(world, lost.place.x, lost.place.y);
      herds.plan(world);
      expect(herds.herds.filter(({ leaving }) => leaving > 0)).toEqual([lost]);
      const added = herds.herds.filter((herd) => !before.includes(herd));
      expect(added.every(({ square }) => square === lost.square)).toBe(true);
      others += added.length;
      for (const herd of added) expect(herdOpacity(herd, 0)).toBe(0);
      herds.step(0.5);
      expect(herdOpacity(lost, 0)).toBeCloseTo(0.5, 1);
      expect(rest.every((herd) => herdOpacity(herd, 0) === 1)).toBe(true);
      herds.step(0.6);
      expect(herds.herds).not.toContain(lost);
      expect(herds.herds).toEqual([...rest, ...added]);
    }
    expect(others).toBeGreaterThan(3);
  });

  it('is gone at once from a zone in a paused game', () => {
    const world = landOf(3), herds = herdsOn(world), { x, y } = herds.herds[0].place;
    world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
    herds.plan(world);
    herds.step(0);
    expect(herds.herds.every(({ leaving }) => leaving === 0)).toBe(true);
  });

  it('stays where it is when land opens beside the city, and no other one comes to the old land', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const world = landOf(seed);
      begin(world);
      const before = placesOf(herdsOn(world));
      for (const by of [{ x: 32, y: 0 }, { x: 0, y: 32 }, { x: 0, y: 0 }]) {
        const wider = movedCity(world, by, by.y ? 64 : 96, by.y ? 96 : 64);
        const now = herdsOn(wider);
        const isOld = ({ place: { x, y } }: Herd) => Math.min(x, y) >= 0 && Math.max(x, y) < 64;
        expect(now.herds.filter(isOld).map(({ kind, place }) => `${kind} ${place.x},${place.y}`).sort()).toEqual(before);
        expect(now.herds.length).toBeGreaterThan(before.length);
      }
    }
  });

  it('of a city are the same when it is opened again, also after more was built, but for the one in the first view of empty land', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const world = landOf(seed), played = herdsOn(world);
      const first = played.herds[0].square;
      begin(world);
      for (const { place: { x, y } } of herdsOn(world).herds.slice(0, 3)) {
        played.plan(world);
        world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
      }
      played.plan(world);
      played.step(2);
      const others = ({ herds }: Herds) => herds.filter(({ square }) => square !== first).map(({ kind, place }) => `${kind} ${place.x},${place.y}`).sort();
      expect(others(herdsOn(world))).toEqual(others(played));
      expect(others(played).length).toBeGreaterThan(3);
    }
  });

  it('has no sheep in winter: they go within a few seconds, while there is hardly any snow', () => {
    const herd = (kind: Herd['kind']): Herd => ({ kind, place: { x: 0, y: 0 }, square: '0,0', age: 9, leaving: 0 });
    expect([0, 0.15, 0.18, 1].map((snow) => herdOpacity(herd('sheep'), snow))).toEqual([1, 1, 0, 0]);
    expect(herdOpacity(herd('sheep'), 0.165)).toBeCloseTo(0.5);
    expect(herdOpacity(herd('deer'), 1)).toBe(1);
  });
});

describe('grazers', () => {
  const herds = Array.from({ length: 12 }, (_, i): Herd => ({ kind: i % 2 ? 'deer' : 'sheep', place: { x: i * 7, y: -i * 3 }, square: '', age: 9, leaving: 0 }));

  it('are two or three deer or three to five sheep, one of them young', () => {
    for (const herd of herds) {
      const animals = grazers(herd, 0).map(({ animal }) => animal);
      expect(animals.length).toBeGreaterThanOrEqual(herd.kind === 'deer' ? 2 : 3);
      expect(animals.length).toBeLessThanOrEqual(herd.kind === 'deer' ? 3 : 5);
      expect(animals.filter((animal) => animal === 'fawn' || animal === 'lamb')).toHaveLength(1);
    }
  });

  it('stay on their block and apart, move without a jump, and graze most of the time but also look up and walk', () => {
    const dt = 0.05;
    for (const herd of herds) {
      let before = grazers(herd, 100);
      const time = { down: 0, up: 0, walking: 0 };
      for (let t = 100 + dt; t < 200; t += dt) {
        const now = grazers(herd, t);
        now.forEach(({ at, dir, pose }, i) => {
          expect(Math.min(at.x - herd.place.x, at.y - herd.place.y)).toBeGreaterThan(0.2);
          expect(Math.max(at.x - herd.place.x, at.y - herd.place.y)).toBeLessThan(1.8);
          expect(Math.hypot(at.x - before[i].at.x, at.y - before[i].at.y)).toBeLessThan(0.17 * dt);
          expect(Math.abs(pose.down - before[i].pose.down)).toBeLessThan(0.15);
          expect(Math.hypot(dir.x, dir.y)).toBeCloseTo(1);
          for (const other of now.slice(i + 1)) expect(Math.hypot(at.x - other.at.x, at.y - other.at.y)).toBeGreaterThan(0.25);
          time[pose.phase !== null ? 'walking' : pose.down > 0.5 ? 'down' : 'up'] += dt / now.length;
        });
        before = now;
      }
      expect(time.down).toBeGreaterThan(45);
      expect(time.up).toBeGreaterThan(5);
      expect(time.walking).toBeGreaterThan(5);
    }
  });
});
