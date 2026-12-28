import { describe, expect, it } from 'vitest';
import type { Building } from '../core/Building';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { districtPixels, farAt, passing } from './districtPixels';
import { Turn } from './turn';

const [WIDTH, HEIGHT] = [40, 24];
const STREET = 12;
const ZONES = { residential: TileType.ZONE_RESIDENTIAL, commercial: TileType.ZONE_COMMERCIAL, industrial: TileType.ZONE_INDUSTRIAL } as const;
const empty = (): World => new World(WIDTH, HEIGHT, { regenerate: false });

function build(world: World, type: Building['type'], x: number, y: number, { size = 1, level = 1, density = 0 }: { size?: number; level?: number; density?: 0 | 1 | 2 } = {}): void {
  const footprint = Array.from({ length: size * size }, (_, i) => ({ x: x + (i % size), y: y + Math.floor(i / size) }));
  for (const lot of footprint) world.getMap().setTile(lot.x, lot.y, createTile(lot.x, lot.y, ZONES[type]));
  world.getMap().getBuildings().addBuilding({ type, footprint, anchor: footprint[0], level, density, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y, w: size, h: size } });
}

/** Two streets with a gap at x = 24, a power plant on the left one, a tower with homes round it, a factory, and homes far away. */
function city(): World {
  const world = empty();
  for (let x = 0; x < WIDTH; x++) if (x !== 24) world.getMap().setTile(x, STREET, createTile(x, STREET, TileType.ROAD));
  const footprint = [10, 11].flatMap((y) => [0, 1].map((x) => ({ x, y })));
  for (const { x, y } of footprint) world.getMap().setTile(x, y, createTile(x, y, TileType.POWER_PLANT));
  world.getStructureMap().addStructure({ type: 'power_plant', footprint, anchor: footprint[0] });
  build(world, 'commercial', 10, 10, { size: 2, level: 5, density: 2 });
  for (const x of [9, 20, 30]) build(world, 'residential', x, STREET - 1);
  build(world, 'industrial', 5, STREET - 1);
  build(world, 'commercial', 34, STREET - 1);
  world.recomputePower();
  return world;
}

/** [homes, plants, downtown, light] of a tile. */
const reader = (world: World) => {
  const pixels = districtPixels(world);
  return (x: number, y: number) => [...pixels.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 4)];
};

describe('the parts of a city seen from afar', () => {
  it('has its downtown round the tallest tower, where a home is no longer one of the homes', () => {
    const at = reader(city());
    expect(at(10, 10)[2]).toBe(255);
    expect(at(9, STREET - 1)[0]).toBeLessThan(at(20, STREET - 1)[0]);
    expect(at(20, STREET - 1)).toEqual([expect.any(Number), 0, 0, 0]);
    expect(at(20, STREET - 1)[0]).toBeGreaterThan(0);
  });

  it('keeps a quarter of towers bright when higher ones rise elsewhere', () => {
    const towers = (x: number, count: number, density: 1 | 2, world: World) => { for (let i = 0; i < count; i++) build(world, 'commercial', x + 2 * (i % 3), 4 + 2 * Math.floor(i / 3), { size: 2, level: 5, density }); };
    const world = empty();
    towers(6, 6, 1, world);
    const alone = reader(world)(8, 6)[2];
    towers(28, 9, 2, world);
    expect(alone).toBe(255);
    expect(reader(world)(8, 6)[2]).toBeGreaterThan(0.9 * alone);
  });

  it('spares the lawns between the houses', () => {
    const world = empty();
    build(world, 'commercial', 10, 10, { size: 2, level: 5, density: 2 });
    for (let x = 14; x < 18; x++) build(world, 'residential', x, 10, { size: 1 });
    const at = reader(world);
    expect(at(12, 13)[2]).toBeLessThan(0.1 * at(10, 10)[2]);
    expect(at(16, 12)[0]).toBeLessThan(0.1 * at(16, 10)[0]);
  });

  it('has no downtown in a village', () => {
    const world = empty();
    for (const x of [4, 5, 6, 8]) build(world, 'residential', x, 5);
    expect(districtPixels(world).filter((_, i) => i % 4 === 2).every((share) => share === 0)).toBe(true);
  });

  it('knows factories and power plants, and shops as neither homes nor plants', () => {
    const at = reader(city());
    for (const [x, y] of [[5, STREET - 1], [0, 10]]) expect(at(x, y)).toEqual([0, expect.any(Number), 0, expect.any(Number)]);
    expect([at(5, STREET - 1)[1] > 0, at(0, 10)[1] > at(5, STREET - 1)[1]]).toEqual([true, true]);
    expect(at(35, STREET - 1).slice(0, 2)).toEqual([0, 0]);
  });

  it('shines at night downtown and on busy streets, where there is power and no water', () => {
    const world = city();
    // Before the far homes on the left street, and before those on the right one, which has no power.
    const quiet = reader(world)(20, STREET);
    expect(reader(world)(10, STREET)[3]).toBeGreaterThan(200);
    const busy = Object.assign(Object.create(world.getTrafficMap()), { getCongestion: () => 100 });
    world.getTrafficMap = () => busy;
    const at = reader(world);
    expect(quiet[3]).toBe(0);
    expect(at(20, STREET)[3]).toBeGreaterThan(200);
    expect(at(20, STREET - 1)[3]).toBe(0);
    expect(at(30, STREET)[3]).toBe(0);
    const shore = city();
    const lit = reader(shore)(12, STREET + 1)[3];
    for (const [x, y] of [[12, STREET + 1], [13, STREET + 1], [12, STREET + 2], [13, STREET + 2]]) shore.getTerrain().unsafeSetVertexHeight(x, y, 0);
    expect(shore.isWater(12, STREET + 1)).toBe(true);
    expect([lit > 0, reader(shore)(12, STREET + 1)[3]]).toEqual([true, 0]);
  });

  it.each([1, 2, 3] as const)('is on the same tiles after %d quarter turns', (direction) => {
    const turn = new Turn(direction, WIDTH, HEIGHT);
    const [at, turned] = [reader(city()), districtPixels(seenFrom(city(), turn))];
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      const { x, y } = turn.coreTile({ x: i % turn.width, y: Math.floor(i / turn.width) });
      // The blur adds up in another order.
      at(x, y).forEach((share, k) => expect(Math.abs(turned[i * 4 + k] - share)).toBeLessThanOrEqual(1));
    }
  });
});

it('begins below zoom 1 and never falls on the way out', () => {
  expect([3, 1, 0.5, 0.25, 0.1].map(farAt)).toEqual([0, 0, 1, 1.5, 1.5]);
  for (let step = 22; step > 1; step--) expect(farAt((step - 1) / 20)).toBeGreaterThanOrEqual(farAt(step / 20));
});

it('passes from one picture into the next', () => {
  const [from, to] = [Uint8Array.of(0, 200, 7), Uint8Array.of(100, 0, 7)];
  expect([0, 0.25, 1].map((share) => [...passing(from, to, share)])).toEqual([[0, 200, 7], [25, 150, 7], [100, 0, 7]]);
});
