import { Container, type Mesh } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { World } from '../core/World';
import { TileType } from '../core/Tile';
import { seenFrom } from './cityView';
import { DepthOrder } from './depthOrder';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { COVER, FogBanks, awayFrom, banksOf, sliceOf } from './FogBanks';
import { tileToScreen } from './IsoTransform';
import { Turn } from './turn';

const depth = { layerAt: (x: number, y: number) => x + y };
const all = { minX: 0, maxX: 32, minY: 0, maxY: 32 };

describe('fog', () => {
  it('draws no layer later than its own, in few groups that only the size of the whole city decides', () => {
    for (const count of [1, 3, 8, 9, 16, 17, 30]) {
      const slices = Array.from({ length: count }, (_, layer) => sliceOf(layer, count));
      expect(new Set(slices).size).toBeLessThanOrEqual(8);
      expect(new Set(slices).size).toBeGreaterThanOrEqual(Math.min(count, 5));
      slices.forEach((slice, layer) => expect(slice).toBeLessThanOrEqual(layer));
    }
  });

  const zoned = () => {
    const world = new World(32, 32, { regenerate: false });
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) world.getMap().setTile(x, y, { x, y, type: TileType.ZONE_RESIDENTIAL, level: 0 });
    return world;
  };

  it('lies on open ground, thinly on water and never at the edge', () => {
    const banks = banksOf(new World(32, 32, { regenerate: false }), depth, all);
    expect(banks.length).toBeGreaterThan(400);
    for (const { at, strength } of banks) {
      expect(strength).toBeGreaterThan(0);
      expect(Math.min(at.x, at.y, 31 - at.x, 31 - at.y)).toBeGreaterThan(0);
    }
  });

  it('leaves the colours of empty zones as they are, so that the limits of contrast.test.ts hold there', () => {
    const world = zoned();
    const banks = banksOf(world, depth, all);
    /** What a picture loses there where all banks are at their thickest, and have drifted as far as they go. */
    const veil = (x: number, y: number) => {
      const at = tileToScreen({ x, y });
      const lift = world.getTerrain().getRenderHeight(Math.min(31, Math.floor(x)), Math.min(31, Math.floor(y))) * ELEVATION_HEIGHT;
      return Math.max(...[-10, 0, 10].map((drift) => 1 - banks.reduce((clear, bank) => clear * (1 - COVER * bank.strength * Math.max(0, 1 - awayFrom(bank, at.x - bank.x - drift, at.y - lift - bank.y) ** 2) ** 2), 1)));
    };
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) for (const [u, v] of [[0.5, 0.5], [0.01, 0.01], [0.99, 0.01], [0.01, 0.99], [0.99, 0.99]]) expect(veil(x + u, y + v)).toBeLessThan(0.02);
    expect(Math.max(...Array.from({ length: 32 }, (_, i) => veil(i, 5)))).toBeGreaterThan(0.4);
  });

  it('is the same wherever the window is, or banks would change while the map is dragged', () => {
    const world = zoned();
    const known = new Map(banksOf(world, depth, all).map((bank) => [`${bank.at.x},${bank.at.y}`, bank]));
    const part = { minX: 4, maxX: 24, minY: 4, maxY: 24, minColumn: -6, maxColumn: 6, minRow: 12, maxRow: 36 };
    const seen = banksOf(world, depth, part);
    expect(seen.length).toBeLessThan(known.size / 2);
    for (const bank of seen) expect(bank).toEqual(known.get(`${bank.at.x},${bank.at.y}`));
    // A wide one reaches into the window from beside it.
    expect(seen.some(({ at }) => Math.abs(at.x - at.y) > 6)).toBe(true);
  });

  it('stays at its places when the map is turned', () => {
    const world = new World(32, 32, { regenerate: false });
    const places = (turn: 0 | 1 | 2 | 3) => banksOf(seenFrom(world, new Turn(turn, 32, 32)), depth, all).map(({ at }) => `${at.x},${at.y}`).sort();
    for (const turn of [1, 2, 3] as const) expect(places(turn)).toEqual(places(0));
  });

  it('is a few meshes while there is fog, laid again only for other tiles or another city, and none in clear air', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const world = new World(32, 32, { regenerate: false });
    // Every street begins a layer to lie in.
    for (let y = 4; y < 30; y += 5) for (let x = 0; x < 32; x++) world.getMap().setTile(x, y, { x, y, type: TileType.ROAD, level: 0 });
    const order = new DepthOrder();
    order.update(world);
    const parent = new Container();
    const fog = new FogBanks(parent);
    const pointsOf = () => (parent.children as Mesh[]).map(({ geometry }) => geometry.getBuffer('aPosition').data);
    fog.render(world, order, all, 0, 0.1, 0xffffff);
    expect(parent.children).toEqual([]);

    fog.render(world, order, all, 1, 0.1, 0xffeedd);
    const first = pointsOf();
    expect([first.length > 1, first.length <= 8]).toEqual([true, true]);
    expect(parent.children.every((mesh) => (mesh as Mesh).tint === 0xffeedd)).toBe(true);
    fog.render(world, order, all, 0.5, 0.1, 0xffffff);
    expect(pointsOf().every((points, i) => points === first[i])).toBe(true);

    fog.render(world, order, { minX: 0, maxX: 4, minY: 0, maxY: 3 }, 1, 0.1, 0xffffff);
    const count = (all: ArrayLike<number>[]) => all.reduce((sum, { length }) => sum + length, 0);
    expect(count(pointsOf())).toBeLessThan(count(first) / 10);
    expect(parent.children.length).toBeLessThan(9);
    fog.render(world, order, all, 0, 0.1, 0xffffff);
    expect(parent.children).toEqual([]);
    fog.render(world, order, all, 1, 0.1, 0xffffff);
    fog.destroy();
    expect(parent.children).toEqual([]);
    vi.unstubAllGlobals();
  });
});
