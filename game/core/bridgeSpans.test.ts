import { describe, expect, it } from 'vitest';
import { bridgeSpans } from './bridgeSpans';
import { TileType, createTile } from './Tile';
import { World } from './World';

/** A lake from x = 5 to `5 + wide`, across the whole map. */
function lake(wide: number): World {
  const world = new World(40, 40, { regenerate: false });
  // One vertex more is wet than tiles lie between: a tile with one wet corner is water.
  for (let y = 0; y <= 40; y++) for (let x = 6; x < 5 + wide; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
  return world;
}
const road = (world: World, ...tiles: [number, number][]) => tiles.forEach(([x, y]) => world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD)));
const row = (from: number, to: number, y: number) => Array.from({ length: to - from + 1 }, (_, i): [number, number] => [from + i, y]);
const kinds = (world: World) => bridgeSpans(world).map(({ kind, tiles }) => [kind, tiles.length]);

describe('bridgeSpans', () => {
  it.each([[3, []], [4, [['truss', 4]]], [7, [['truss', 7]]], [8, [['cable-stayed', 8]]], [12, [['cable-stayed', 12]]], [13, [['suspension', 13]]], [25, [['suspension', 25]]]])(
    'makes the kind of a bridge follow from its length: %i tiles', (wide, expected) => {
      const world = lake(wide as number);
      road(world, ...row(0, 35, 10));
      expect(kinds(world)).toEqual(expected);
    });

  it('leads from shore to shore along the middle of the road, on both axes', () => {
    const world = lake(6);
    road(world, ...row(0, 20, 10));
    expect(bridgeSpans(world)[0]).toMatchObject({ from: { x: 5, y: 10.5 }, to: { x: 11, y: 10.5 }, tiles: row(5, 10, 10).map(([x, y]) => ({ x, y })) });
    const along = lake(3);
    road(along, ...row(4, 13, 6).map(([y, x]): [number, number] => [x, y]));
    expect(bridgeSpans(along)[0]).toMatchObject({ kind: 'cable-stayed', from: { x: 6.5, y: 5 }, to: { x: 6.5, y: 13 } });
  });

  it('crosses in a straight line where the road is a staircase, and measures that line', () => {
    const world = lake(20);
    road(world, ...Array.from({ length: 30 }, (_, i): [number, number][] => [[i, i], [i + 1, i]]).flat());
    const [span, ...others] = bridgeSpans(world);
    expect(others).toEqual([]);
    const { from, to, tiles } = span;
    expect(to.x - from.x).toBe(to.y - from.y);
    expect(to.x - from.x).toBe(tiles.length / 2);
    // 40 tiles of road, but only 28 long.
    expect(tiles).toHaveLength(40);
    expect(span.kind).toBe('suspension');
    // 16 tiles of a staircase are less than 13 long.
    const short = lake(8);
    road(short, ...Array.from({ length: 20 }, (_, i): [number, number][] => [[i, 20 - i], [i + 1, 20 - i]]).flat());
    expect(kinds(short)).toEqual([['cable-stayed', 16]]);
  });

  it('ends at a junction, a bend, a ramp and a track', () => {
    const world = lake(20);
    road(world, ...row(0, 35, 10));
    road(world, [12, 11]);
    expect(kinds(world)).toEqual([['truss', 7], ['cable-stayed', 12]]);
    world.getRails().set(20, 10, true);
    expect(kinds(world)).toEqual([['truss', 7], ['truss', 7], ['truss', 4]]);
    const bent = lake(20);
    road(bent, ...row(0, 12, 10), ...row(10, 16, 12).map(([y, x]): [number, number] => [x, y]));
    expect(kinds(bent)).toEqual([['truss', 7], ['truss', 5]]);
    const climbing = lake(5);
    road(climbing, ...row(0, 20, 10));
    climbing.getTerrain().unsafeSetVertexHeight(5, 10, 2);
    expect(kinds(climbing)).toEqual([['truss', 4]]);
  });

  it.each([9, 11])('ends where a track runs along it, in row %i, and not beside one that crosses it', (y) => {
    const world = lake(20);
    road(world, ...row(0, 35, 10));
    for (const [x] of row(12, 40, y)) world.getRails().set(x, y, true);
    expect(kinds(world)).toEqual([['truss', 7]]);
    const crossed = lake(20);
    road(crossed, ...row(0, 35, 10));
    for (const [across] of row(0, 39, 0)) crossed.getRails().set(12, across, true);
    expect(kinds(crossed)).toEqual([['truss', 7], ['cable-stayed', 12]]);
  });

  it('leaves a road two tiles wide as it is, which no tower could straddle', () => {
    const world = lake(10);
    road(world, ...row(0, 20, 10), ...row(0, 20, 11));
    expect(kinds(world)).toEqual([]);
  });
});
