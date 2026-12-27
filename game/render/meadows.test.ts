import { afterEach, describe, expect, it } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { MEADOW_TEXTURE, layMeadows, meadowPlants, meadowUv, showMeadows } from './meadows';
import { Turn } from './turn';
import { MEADOW } from './visuals/style/groundColors';
import { SUMMER, lookOf } from './visuals/style/seasons';

const [WIDTH, HEIGHT] = [32, 24];
const { source } = MEADOW_TEXTURE;
/** Red, green, blue and cover at a corner of the ground of the picture. */
const pixelAt = (vx: number, vy: number) => {
  const { u, v } = meadowUv(vx, vy);
  const n = (Math.floor(v) * source.width + Math.floor(u)) * 4;
  return [...(source.resource as Uint8Array).subarray(n, n + 4)];
};
const corners = (width: number, height: number) => Array.from({ length: (width + 1) * (height + 1) }, (_, i) => ({ x: i % (width + 1), y: Math.floor(i / (width + 1)) }));
const openLand = () => new World(WIDTH, HEIGHT, { regenerate: false });

afterEach(() => showMeadows(lookOf(SUMMER).flat));

describe('the greens of open land', () => {
  it('are golden in some places, deep green in others, and never hide the grass', () => {
    layMeadows(openLand());
    const pixels = corners(WIDTH, HEIGHT).map(({ x, y }) => pixelAt(x, y));
    const colored = pixels.filter(([, , , cover]) => cover > 40);
    expect(colored.some(([r, g]) => r > g)).toBe(true);
    expect(colored.some(([r, g]) => g > 1.8 * r)).toBe(true);
    expect(Math.max(...pixels.map(([, , , cover]) => cover)) / 255).toBeLessThan(0.55);
  });

  it('end one tile before whatever is built, and before the beach', () => {
    const world = openLand();
    layMeadows(world);
    const before = corners(WIDTH, HEIGHT).map(({ x, y }) => pixelAt(x, y));
    world.getMap().setTile(10, 10, createTile(10, 10, TileType.ZONE_RESIDENTIAL));
    world.getStructureMap().addStructure({ type: 'park', footprint: [{ x: 20, y: 5 }], anchor: { x: 20, y: 5 } });
    world.getTerrain().unsafeSetVertexHeight(5, 18, 0);
    layMeadows(world);
    const isNear = (x: number, y: number) => (x >= 10 && x <= 11 && y >= 10 && y <= 11) || (x >= 20 && x <= 21 && y >= 5 && y <= 6) || Math.max(Math.abs(x - 5), Math.abs(y - 18)) < 2;
    corners(WIDTH, HEIGHT).forEach(({ x, y }, i) => {
      if (isNear(x, y)) expect(pixelAt(x, y), `${x},${y}`).toEqual([0, 0, 0, 0]);
      else if (Math.max(Math.abs(x - 5), Math.abs(y - 18)) > 2) expect(pixelAt(x, y), `${x},${y}`).toEqual(before[i]);
    });
  });

  it.each([1, 2, 3] as const)('are the same at every place after %d quarter turns', (direction) => {
    const world = openLand();
    layMeadows(world);
    const before = new Map(corners(WIDTH, HEIGHT).map(({ x, y }) => [`${x},${y}`, pixelAt(x, y)]));
    const turn = new Turn(direction, WIDTH, HEIGHT);
    layMeadows(seenFrom(world, turn));
    for (const corner of corners(turn.width, turn.height)) {
      const { x, y } = turn.corePoint(corner);
      expect(pixelAt(corner.x, corner.y)).toEqual(before.get(`${x},${y}`));
    }
  });

  it('take the colours of the season without another look at the city', () => {
    layMeadows(openLand());
    const blue = () => corners(WIDTH, HEIGHT).reduce((sum, { x, y }) => sum + pixelAt(x, y)[2], 0);
    const summer = blue();
    showMeadows(lookOf({ from: 'winter', to: 'winter', t: 0 }).flat);
    expect(blue()).toBeGreaterThan(2 * summer);
  });
});

describe('what grows on open land', () => {
  const tiles = Array.from({ length: 64 * 64 }, (_, i) => meadowPlants(i % 64, Math.floor(i / 64)));

  it('is nothing on most tiles, and a few drifts of every colour', () => {
    expect(tiles.filter((plants) => plants.length === 0).length).toBeGreaterThan(tiles.length / 2);
    const all = tiles.flat();
    expect(all.length / tiles.length).toBeLessThan(4);
    for (const color of [...MEADOW.flowers, MEADOW.tall, MEADOW.gold]) expect(all.filter((plant) => plant.color === color).length, color.toString(16)).toBeGreaterThan(50);
    for (const { at } of all) for (const part of at) expect(part >= 0 && part < 1).toBe(true);
  });

  it('is mostly of one colour in the middle of a drift', () => {
    const full = tiles.map((plants) => plants.filter(({ color }) => (MEADOW.flowers as readonly number[]).includes(color))).filter((flowers) => flowers.length > 12);
    expect(full.length).toBeGreaterThan(10);
    const shares = full.map((flowers) => Math.max(...MEADOW.flowers.map((color) => flowers.filter((flower) => flower.color === color).length)) / flowers.length);
    expect(shares.reduce((sum, share) => sum + share, 0) / shares.length).toBeGreaterThan(0.65);
  });
});
