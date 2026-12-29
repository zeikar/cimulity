import { describe, expect, it } from 'vitest';
import { World } from '../core/World';
import { daylightAt, sheenOf } from './visuals/style/daylight';
import { LAKE_ICE, WATER } from './visuals/style/groundColors';
import { seenFrom } from './cityView';
import { tileToScreen } from './IsoTransform';
import { Turn } from './turn';
import { FREEZE } from './frozenLakes';
import { DEEPEST, DEPTH_FILL, WaterDepth, depthColor, depthUv, iceBegins, waterDepth } from './waterDepth';

const [WIDTH, HEIGHT] = [32, 24];

/** Dry land with water on the tiles from `x0`, `y0` up to `x1`, `y1`. */
function lake(x0: number, y0: number, x1: number, y1: number): World {
  const world = new World(WIDTH, HEIGHT, { regenerate: false });
  for (let vy = y0; vy <= y1; vy++) for (let vx = x0; vx <= x1; vx++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
  return world;
}

/** At a point of the map as it is not turned. */
const depthAt = (world: World, x: number, y: number) => {
  const depth = waterDepth(world);
  const dense = Math.sqrt(depth.length / (WIDTH * HEIGHT));
  return depth[Math.floor(y * dense) * WIDTH * dense + Math.floor(x * dense)];
};

describe('the depth of water', () => {
  it('is none on land, little in a pond, and grows to the middle of a lake', () => {
    const wide = lake(6, 5, 20, 19);
    expect(depthAt(wide, 3, 12)).toBe(0);
    expect(depthAt(lake(6, 5, 8, 7), 7, 6)).toBeLessThan(1.5);
    const across = [6, 8, 10, 13].map((x) => depthAt(wide, x, 12));
    expect(across[0]).toBeLessThan(1);
    expect(across).toEqual([...across].sort((a, b) => a - b));
    expect(across[3]).toBeGreaterThan(DEEPEST - 0.5);
  });

  it('goes on beyond the edge of the map, which is no shore', () => {
    const sea = lake(0, 0, 12, HEIGHT);
    for (const [x, y] of [[0, 0], [0, 12], [0, HEIGHT - 1]]) expect(depthAt(sea, x, y)).toBeGreaterThan(DEEPEST - 0.5);
  });

  it.each([1, 2, 3] as const)('is the same at every place after %d quarter turns', (direction) => {
    const world = lake(6, 5, 20, 19);
    const turn = new Turn(direction, WIDTH, HEIGHT);
    const [depth, turned] = [waterDepth(world), waterDepth(seenFrom(world, turn))];
    const dense = Math.sqrt(depth.length / (WIDTH * HEIGHT));
    turned.forEach((value, i) => {
      const across = turn.width * dense;
      const { x, y } = turn.corePoint({ x: ((i % across) + 0.5) / dense, y: (Math.floor(i / across) + 0.5) / dense });
      expect(value).toBeCloseTo(depth[Math.floor(y * dense) * WIDTH * dense + Math.floor(x * dense)], 5);
    });
  });

  it('is pale at the shore, clear further out and dark in the middle', () => {
    const [shore, , deep] = [0, 1.6, DEEPEST].map((away) => depthColor(away, 0xffffff));
    const green = (color: number) => (color >> 8) & 255;
    expect(green(shore.color)).toBeGreaterThan(green(deep.color) + 80);
    expect(depthColor(1.6, 0xffffff).cover).toBeLessThan(Math.min(shore.cover, deep.cover) / 2);
  });

  it('is darker and less green in winter, at the shore and far out', () => {
    for (const away of [0, 1.6, DEEPEST]) {
      const seen = (winter: number) => {
        const { color, cover } = depthColor(away, 0xffffff, undefined, winter);
        return [16, 8, 0].map((shift) => ((color >> shift) & 255) * cover + ((WATER.base >> shift) & 255) * (1 - cover));
      };
      const [summer, half, winter] = [0, 0.5, 1].map(seen);
      expect(winter[1]).toBeLessThan(summer[1] - 15);
      expect(half[1]).toBeLessThan(summer[1]);
      expect(half[1]).toBeGreaterThan(winter[1]);
    }
  });

  it('gives back the low sun, far out more than at the shore, and nothing of it at noon or at night', () => {
    const covers = (hour: number) => {
      const { water } = daylightAt(hour);
      return [0, 1.6, DEEPEST].map((away) => depthColor(away, water, sheenOf(daylightAt(hour))).cover - depthColor(away, water).cover);
    };
    expect([covers(12), covers(0)]).toEqual([[0, 0, 0], [0, 0, 0]]);
    const [shore, clear] = covers(19.5);
    expect(shore).toBeGreaterThan(0.1);
    expect(clear).toBeGreaterThan(shore);
    const red = (away: number) => depthColor(away, 0xffffff, sheenOf(daylightAt(19.5))).color >> 16;
    expect(red(DEEPEST)).toBeGreaterThan((depthColor(DEEPEST, 0xffffff).color >> 16) + 80);
  });
});

describe('the picture of the depth', () => {
  const { source } = DEPTH_FILL.texture;
  /** Red, green, blue and cover at a point of the map. */
  const pixelAt = (x: number, y: number) => {
    const [i, j] = depthUv({ x, y }).map((part) => Math.floor(part * source.width));
    return [...(source.resource as Uint8Array).subarray((j * source.width + i) * 4, (j * source.width + i + 1) * 4)];
  };

  it('lies at the same place for a tile and for the edge of the map', () => {
    for (const [x, y] of [[0, 0], [WIDTH, 0], [5.5, HEIGHT], [96, 96]]) {
      const inPicture = DEPTH_FILL.matrix.applyInverse(tileToScreen({ x, y }));
      const [u, v] = depthUv({ x, y });
      expect(inPicture.x / source.width).toBeCloseTo(u, 9);
      expect(inPicture.y / source.height).toBeCloseTo(v, 9);
    }
  });

  it('is painted again for new land or a new light only', () => {
    const world = lake(6, 5, 20, 19);
    const depth = new WaterDepth();
    let painted = 0;
    source.on('update', () => { painted++; });
    depth.render(world, 0xffffff);
    depth.render(world, 0xffffff);
    expect(painted).toBe(1);
    const [shore, middle] = [pixelAt(6.2, 12.2), pixelAt(13.2, 12.2)];
    expect(shore[1]).toBeGreaterThan(middle[1]);

    depth.render(world, 0xc8c0a8);
    expect(painted).toBe(2);
    expect(pixelAt(13.2, 12.2)[1]).toBeLessThan(middle[1]);

    world.getTerrain().unsafeSetVertexHeight(13, 12, 1);
    depth.render(world, 0xffffff);
    expect(painted).toBe(3);
    expect(pixelAt(13.2, 12.2)).not.toEqual(middle);
  });

  it('has the low sun in streaks', () => {
    const depth = new WaterDepth();
    const world = lake(0, 0, WIDTH, HEIGHT);
    /** What shows of the water along a line far out. */
    const open = () => Array.from({ length: WIDTH - 12 }, (_, i) => 255 - pixelAt(6 + i, 12)[3]);
    depth.render(world, 0xffffff);
    const plain = open();
    depth.render(world, 0xffffff, sheenOf(daylightAt(19.5)));
    const left = open().map((now, i) => now / plain[i]);
    expect(Math.max(...left)).toBeLessThan(0.8);
    expect(Math.max(...left) - Math.min(...left)).toBeGreaterThan(0.1);
  });

  it('freezes a lake from its shore to its middle in the course of the winter, and leaves the sea open', () => {
    const inland = lake(6, 5, 20, 19), sea = lake(0, 0, 14, HEIGHT);
    const begins = (world: World) => {
      const at = iceBegins(world, waterDepth(world)), dense = Math.sqrt(at.length / (WIDTH * HEIGHT));
      return (x: number, y: number) => at[Math.floor(y * dense) * WIDTH * dense + Math.floor(x * dense)];
    };
    const [shore, off, middle] = [[6.2, 12.2], [8.2, 12.2], [13.2, 12.2]].map(([x, y]) => begins(inland)(x, y));
    expect(shore).toBeGreaterThanOrEqual(FREEZE.from);
    expect(off).toBeGreaterThan(shore);
    expect(middle).toBeGreaterThan(off);
    // Beside the shore line too, for it runs through the pixels.
    expect(begins(inland)(5.6, 12.2)).toBe(Math.fround(FREEZE.from));
    expect(begins(sea)(6.2, 12.2)).toBeGreaterThan(1);

    const depth = new WaterDepth();
    /** How much of the ice covers a place. */
    const iceAt = (world: World, winter: number, x: number, y: number) => {
      depth.render(world, 0xffffff, undefined, winter);
      return pixelAt(x, y)[3] / 255 / LAKE_ICE.cover;
    };
    expect(iceAt(inland, 0.5, 6.2, 12.2)).toBeGreaterThan(0.99);
    expect(iceAt(inland, 0.5, 13.2, 12.2)).toBeLessThan(0.9);
    // Thick everywhere when the winter is there, but for the clear water below it.
    for (const x of [6.2, 9.2, 13.2, 19.2]) expect(iceAt(inland, FREEZE.to, x, 12.2)).toBeGreaterThan(0.99);
    const [red, , blue] = pixelAt(13.2, 12.2);
    expect(red).toBeGreaterThan(150);
    expect(blue).toBeGreaterThan(red);
    expect(iceAt(sea, 1, 6.2, 12.2)).toBeLessThan(0.9);
  });

  it('lays no ice on open water beside a lake that only a beach parts from it', () => {
    const world = lake(0, 0, 12, HEIGHT);
    const set = (x: number, y: number, height: number) => world.getTerrain().unsafeSetVertexHeight(x, y, height);
    // One tile of beach, with a row of wet corners across it, and then the lake.
    for (let y = 6; y <= 18; y++) for (let x = 13; x <= 20; x++) set(x, y, 0);
    for (let y = 6; y <= 18; y++) if (y !== 12) set(13, y, 1);
    const at = iceBegins(world, waterDepth(world)), dense = Math.sqrt(at.length / (WIDTH * HEIGHT));
    for (let y = 0; y < HEIGHT * dense; y++) for (let x = 0; x < WIDTH * dense; x++) {
      const begins = at[y * WIDTH * dense + x], [tx, ty] = [(x + 0.5) / dense, (y + 0.5) / dense];
      // Half a tile of beach has none, too, because the picture is soft.
      if (tx < 12.5) expect(begins, `${tx},${ty}`).toBe(2);
      if (tx > 14 && tx < 20 && ty > 6 && ty < 18) expect(begins, `${tx},${ty}`).toBeLessThan(FREEZE.to);
    }
  });
});
