import { Container, type Mesh, type MeshGeometry } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { SEA_LEVEL } from '../../core/Terrain';
import { TileType, createTile } from '../../core/Tile';
import { World } from '../../core/World';
import { tileToScreen } from '../IsoTransform';
import { Downfall, RAIN, SNOW } from './Downfall';
import { Rings, isWater } from './Rings';

const VIEW = { left: 0, top: 0, right: 800, bottom: 600, zoom: 1 };

/** Every quad that has a size: its middle, and the vector from its upper to its lower end. */
function quads(parent: Container) {
  const { geometry, alpha } = parent.children[0] as Mesh<MeshGeometry>;
  const p = geometry.positions;
  if (alpha === 0) return [];
  return Array.from({ length: p.length / 8 }, (_, i) => p.subarray(i * 8, i * 8 + 8))
    .filter((q) => Math.hypot(q[4] - q[0], q[5] - q[1]) > 0)
    .map((q) => ({ x: (q[0] + q[4]) / 2, y: (q[1] + q[5]) / 2, along: { x: q[6] - q[0], y: q[7] - q[1] } }));
}

describe.each([['rain', RAIN], ['snow', SNOW]])('falling %s', (_, kind) => {
  it('is spread over the window, more of it in hard weather, and none of it in fair weather', () => {
    const parent = new Container();
    const fall = new Downfall(parent, kind);
    const count = (strength: number) => { fall.render(strength, VIEW, 0.05, 0xffffff); return quads(parent).length; };
    expect(count(0)).toBe(0);
    const [light, hard] = [count(0.3), count(1)];
    expect([light > 20, hard > 2 * light]).toEqual([true, true]);
    for (const { x, y } of quads(parent)) expect([x > -25 && x < 825, y > -25 && y < 625]).toEqual([true, true]);
    expect(count(0)).toBe(0);
    fall.destroy();
    expect(parent.children).toEqual([]);
  });

  it('stays over the same land while the map is dragged, and still while no time passes', () => {
    const parent = new Container();
    const fall = new Downfall(parent, kind);
    fall.render(1, VIEW, 0.05, 0xffffff);
    const before = quads(parent);
    fall.render(1, { ...VIEW, left: 7, right: 807 }, 0, 0xffffff);
    const after = quads(parent);
    const same = after.filter(({ x, y }, i) => Math.hypot(x - before[i].x, y - before[i].y) < 0.01);
    expect(same.length).toBeGreaterThan(after.length * 0.97);
  });
});

it('lays each stroke of rain along its way', () => {
  const parent = new Container();
  const rain = new Downfall(parent, RAIN);
  rain.render(1, VIEW, 0, 0xffffff);
  const before = quads(parent);
  rain.render(1, VIEW, 0.01, 0xffffff);
  quads(parent).slice(0, 50).forEach(({ x, y, along }, i) => {
    const [dx, dy] = [x - before[i].x, y - before[i].y];
    if (Math.abs(dy) > 50) return; // It came in again at the top.
    expect(dy).toBeGreaterThan(0);
    expect(dx / dy).toBeCloseTo(along.x / along.y, 1);
  });
});

describe('rings of rain', () => {
  /** A lake on 12x12 tiles with a bridge through it. */
  const lake = () => {
    const world = new World(24, 24, { regenerate: false });
    for (let y = 0; y <= 24; y++) for (let x = 0; x <= 24; x++) world.getTerrain().unsafeSetVertexHeight(x, y, x >= 6 && x <= 18 && y >= 6 && y <= 18 ? SEA_LEVEL : SEA_LEVEL + 1);
    for (let x = 0; x < 24; x++) world.getMap().setTile(x, 12, createTile(x, 12, TileType.ROAD));
    return world;
  };
  const at = (x: number, y: number) => { const p = tileToScreen({ x, y }); return [p.x, p.y] as const; };

  it('know water from its shore, from a deck and from what lies outside the map', () => {
    const world = lake();
    expect([[9.5, 9.5], [5.5, 9.5], [2, 2], [9.5, 12.5], [-3, 4], [30, 9]].map(([x, y]) => isWater(world, ...at(x, y)))).toEqual([true, false, false, false, false, false]);
  });

  it('lie on water only, and only while it rains', () => {
    const [world, parent] = [lake(), new Container()];
    const rings = new Rings(parent);
    const [x, y] = at(12, 12);
    const view = { left: x - 500, right: x + 500, top: y - 300, bottom: y + 300, zoom: 1 };
    rings.render(world, 0, view, 0.1, 0xffffff);
    expect(quads(parent)).toEqual([]);
    for (let i = 0; i < 10; i++) rings.render(world, 1, view, 0.1, 0xffffff);
    const found = quads(parent);
    expect(found.length).toBeGreaterThan(20);
    for (const ring of found) expect(isWater(world, ring.x, ring.y)).toBe(true);
    rings.destroy();
    expect(parent.children).toEqual([]);
  });
});
