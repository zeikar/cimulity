import { describe, expect, it } from 'vitest';
import { heathObject, heathPlants } from './heath';
import type { VertexHeight } from './visuals/polygon/shoreLine';
import { HEATH } from './visuals/style/groundColors';

const cells = Array.from({ length: 2500 }, (_, i) => ({ x: i % 50, y: Math.floor(i / 50) }));

describe('heathPlants', () => {
  const tiles = cells.map(heathPlants);

  it('has a little of everything, the same each time, and leaves tiles bare', () => {
    const colors = new Set(tiles.flat().map(({ color }) => color));
    for (const color of [HEATH.gravel, HEATH.stone, HEATH.cushion, HEATH.heather, HEATH.stalk, HEATH.tuft, HEATH.gentian]) expect(colors.has(color), color.toString(16)).toBe(true);
    expect(tiles.filter((plants) => plants.length === 0).length).toBeGreaterThan(0.05 * tiles.length);
    expect(cells.map((at) => heathPlants({ ...at }))).toEqual(tiles);
    for (const { at, from } of tiles.flat()) expect(at.every((part) => part >= 0 && part < 1) && from > 0 && from <= 1).toBe(true);
  });

  it('shares its few shapes between all tiles, or they would fill the memory', () => {
    expect(new Set(tiles.flat().map(({ shape }) => shape)).size).toBeLessThan(120);
  });

  it('has bare earth only here and there, and heather in groups', () => {
    const share = (color: number) => tiles.filter((plants) => plants.some((plant) => plant.color === color)).length / tiles.length;
    expect(share(HEATH.gravel)).toBeLessThan(0.2);
    const isHeather = tiles.map((plants) => plants.some(({ color }) => color === HEATH.heather));
    const beside = cells.filter(({ x }, i) => x < 49 && isHeather[i]).map(({ x, y }) => isHeather[y * 50 + x + 1]);
    expect(beside.filter(Boolean).length / beside.length).toBeGreaterThan(1.8 * share(HEATH.heather));
  });
});

describe('heathObject', () => {
  const free = () => false;
  const on = (height: VertexHeight, isBuilt = free) => cells.map(({ x, y }) => heathObject(x, y, isBuilt, height));
  const shareOf = (found: ReturnType<typeof on>, ...kinds: string[]) => found.filter((it) => it !== null && kinds.includes(it.kind)).length / found.length;
  /** One tile of a slope that goes on, by so many steps a tile. */
  const slope = (steps: number, top = 7): VertexHeight => (dx) => top - steps * dx;

  const ROCKS = ['outcrop', 'crag', 'boulders'];
  /** Level land that breaks off there by two steps a tile. */
  const cliff: VertexHeight = (dx) => 7 - 2 * Math.max(0, dx);

  it('lets a few rocks of three kinds break through on steep slopes, most and the largest at the top of them', () => {
    const [steep, top] = [on(slope(2)), on(cliff)];
    expect(shareOf(steep, ...ROCKS)).toBeGreaterThan(0.03);
    expect(shareOf(top, ...ROCKS)).toBeGreaterThan(1.3 * shareOf(steep, ...ROCKS));
    expect(shareOf(top, ...ROCKS)).toBeLessThan(0.12);
    for (const kind of ROCKS) expect(shareOf(steep, kind), kind).toBeGreaterThan(0.005);
    const sizes = [steep, top].map((found) => found.flatMap((it) => (it === null ? [] : [it.scale])));
    expect(Math.max(...sizes[0])).toBeLessThanOrEqual(Math.min(...sizes[1]));
    expect(Math.max(...sizes[1])).toBeGreaterThan(2 * Math.min(...sizes[0]));
    expect(on(slope(2))).toEqual(steep);
    for (const it of steep) if (it !== null) expect(Math.min(it.u, it.v, 1 - it.u, 1 - it.v)).toBeGreaterThan(0.2);
  });

  it('never has two side by side, which would look like a stamp', () => {
    const found = on(cliff);
    const isThere = (x: number, y: number) => x >= 0 && x < 50 && y >= 0 && y < 50 && found[y * 50 + x] !== null;
    for (const { x, y } of cells) if (isThere(x, y)) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) expect(isThere(x + dx, y + dy), `${x},${y}`).toBe(false);
  });

  it('has some at a gentle brink of the highest ground around too, and hardly any where the land goes on rising', () => {
    const brink = on((dx) => (dx > 0 ? 5 : 6));
    // Two tiles on the land is higher.
    const below = on((dx) => (dx < -1 ? 7 : dx > 0 ? 5 : 6));
    expect(shareOf(brink, 'outcrop', 'crag')).toBeGreaterThan(0.04);
    expect(shareOf(brink, ...ROCKS)).toBeLessThan(0.12);
    expect(shareOf(below, 'outcrop', 'crag')).toBe(0);
    expect(shareOf(below, 'boulders', 'dwarf-pine')).toBeLessThan(0.12);
  });

  it('comes and goes with the height of the land: none on level or low ground, nor on a wall', () => {
    expect(on(() => 7).every((it) => it === null)).toBe(true);
    expect(on(slope(6)).every((it) => it === null)).toBe(true);
    expect(on(slope(2, 4)).every((it) => it === null)).toBe(true);
  });

  it('lies nowhere beside what is built', () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const { x, y } of cells) {
      expect(heathObject(x, y, (bx, by) => bx === x + dx && by === y + dy, slope(2))).toBeNull();
    }
  });
});
