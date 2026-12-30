import { afterEach, describe, expect, it } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { HEATH_TEXTURE, MEADOW_TEXTURE, hasHeath, heathAt, layMeadows, meadowPlants, meadowUv, showMeadows } from './meadows';
import { Turn } from './turn';
import { HEATH, MEADOW } from './visuals/style/groundColors';
import { SUMMER, lookOf } from './visuals/style/seasons';

const [WIDTH, HEIGHT] = [32, 24];
/** Red, green, blue and cover at a corner of the ground of the picture. */
const pixelAt = (vx: number, vy: number, { source } = MEADOW_TEXTURE) => {
  const { u, v } = meadowUv(vx, vy);
  const n = (Math.floor(v) * source.width + Math.floor(u)) * 4;
  return [...(source.resource as Uint8Array).subarray(n, n + 4)];
};
const corners = (width: number, height: number) => Array.from({ length: (width + 1) * (height + 1) }, (_, i) => ({ x: i % (width + 1), y: Math.floor(i / (width + 1)) }));
const openLand = () => new World(WIDTH, HEIGHT, { regenerate: false });

afterEach(() => showMeadows(lookOf(SUMMER)));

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
    showMeadows(lookOf({ from: 'winter', to: 'winter', t: 0 }));
    expect(blue()).toBeGreaterThan(2 * summer);
  });
});

describe('the heath of the heights', () => {
  /** The land rises to the east by a step a tile, up to a plateau from x = 16 on. */
  const hill = () => {
    const world = openLand();
    for (const { x, y } of corners(WIDTH, HEIGHT)) world.getTerrain().unsafeSetVertexHeight(x, y, Math.min(7, Math.max(1, x - 9)));
    return world;
  };
  const coverAt = (x: number, y: number) => pixelAt(x, y, HEATH_TEXTURE)[3] / 255;
  const rows = Array.from({ length: HEIGHT + 1 }, (_, y) => y);

  it('is only a hint, all over the plateau and nowhere on low land', () => {
    layMeadows(hill());
    for (const { x, y } of corners(WIDTH, HEIGHT)) {
      if (x < 10) expect([heathAt(x, y), coverAt(x, y)]).toEqual([0, 0]);
      if (x > 18) expect(heathAt(x, y)).toBe(1);
      if (x > 16) expect(coverAt(x, y)).toBeLessThanOrEqual(HEATH.cover);
    }
    expect(coverAt(20, 10)).toBeCloseTo(HEATH.cover, 1);
    // Less than half of the grass is hidden at any place.
    expect(HEATH.cover).toBeLessThan(0.5);
  });

  it('has the light of its slopes, by the side they are seen from, and leaves the grass to be seen there too', () => {
    const world = hill();
    const greenOn = (direction: 0 | 2) => {
      const turn = new Turn(direction, WIDTH, HEIGHT);
      layMeadows(seenFrom(world, turn));
      return rows.slice(2, -2).map((y) => { const at = turn.point({ x: 15, y }); const [r, g, b, cover] = pixelAt(at.x, at.y, HEATH_TEXTURE); return { light: (r + g + b) / cover, cover: cover / 255 }; });
    };
    // The land falls to the left, away from the light, and from behind to the right.
    const [shade, sun] = [greenOn(0), greenOn(2)];
    shade.forEach(({ light }, i) => expect(light).toBeLessThan(0.85 * sun[i].light));
    for (const { cover } of [...shade, ...sun]) expect(cover).toBeLessThan(0.6);
    // In the colours of the season: a blue shade on snow.
    greenOn(0);
    showMeadows(lookOf({ from: 'winter', to: 'winter', t: 0 }));
    const [r, , b] = pixelAt(15, 10, HEATH_TEXTURE);
    expect(b).toBeGreaterThan(r);
  });

  it('begins slowly and in bays, not along a line of one height', () => {
    layMeadows(hill());
    const from = rows.map((y) => corners(WIDTH, 0).find(({ x }) => heathAt(x, y) > 0)!.x);
    const to = rows.map((y) => corners(WIDTH, 0).find(({ x }) => heathAt(x, y) === 1)!.x);
    expect(rows.reduce((sum, y) => sum + to[y] - from[y], 0) / rows.length).toBeGreaterThan(2);
    const shares = rows.map((y) => heathAt(13.5, y));
    expect(Math.max(...shares) - Math.min(...shares)).toBeGreaterThan(0.25);
  });

  it('leaves no deep green below it, and ends before whatever is built, though its plants stand there too', () => {
    const world = hill();
    world.getMap().setTile(22, 10, createTile(22, 10, TileType.ROAD));
    layMeadows(world);
    for (const { x, y } of corners(WIDTH, HEIGHT)) if (x > 18) expect(pixelAt(x, y)[1], `${x},${y}`).toBeLessThanOrEqual(1.8 * pixelAt(x, y)[0] + 2);
    for (const [x, y] of [[22, 10], [23, 10], [22, 11], [23, 11]]) expect([coverAt(x, y), heathAt(x, y)]).toEqual([0, 1]);
    expect(coverAt(21, 9)).toBeGreaterThan(0.2);
  });

  it.each([1, 2, 3] as const)('is the same at every place after %d quarter turns, but for the light of its slopes', (direction) => {
    const world = hill();
    layMeadows(world);
    const before = new Map(corners(WIDTH, HEIGHT).map(({ x, y }) => [`${x},${y}`, [heathAt(x, y), ...(x > 16 ? pixelAt(x, y, HEATH_TEXTURE) : [])]]));
    const turn = new Turn(direction, WIDTH, HEIGHT);
    layMeadows(seenFrom(world, turn));
    for (const corner of corners(turn.width, turn.height)) {
      const { x, y } = turn.corePoint(corner);
      expect([heathAt(corner.x, corner.y), ...(x > 16 ? pixelAt(corner.x, corner.y, HEATH_TEXTURE) : [])]).toEqual(before.get(`${x},${y}`));
    }
  });

  it('is known to every tile that shows any of it', () => {
    const world = hill(), terrain = world.getTerrain();
    layMeadows(world);
    for (let y = 1; y < HEIGHT - 1; y++) for (let x = 1; x < WIDTH - 1; x++) {
      const isShown = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5], [0.5, 0], [0, 0.5], [1, 0.5], [0.5, 1]].some(([u, v]) => heathAt(x + u, y + v) > 0);
      if (isShown) expect(hasHeath((dx, dy) => terrain.getVertexHeight(Math.min(WIDTH, Math.max(0, x + dx)), Math.min(HEIGHT, Math.max(0, y + dy)))), `${x},${y}`).toBe(true);
    }
    expect(hasHeath(() => 3)).toBe(false);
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
