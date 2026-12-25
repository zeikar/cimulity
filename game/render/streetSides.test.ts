import { describe, expect, it } from 'vitest';
import type { Frontage } from '../core/buildingFootprint';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { tileToScreen } from './IsoTransform';
import { SIDES as PICTURE_SIDES, frontOf, streetOf } from './streetSides';
import { Turn, type Direction } from './turn';

const DIRECTIONS: Direction[] = [0, 1, 2, 3];
const SIDES: Frontage[] = ['N', 'E', 'S', 'W'];
/** A house on 2x1 tiles, and a tile beside each side of it. */
const RECT = { x: 4, y: 5, w: 2, h: 1 };
const BESIDE: Record<Frontage, { x: number; y: number }> = { N: { x: 5, y: 4 }, E: { x: 6, y: 5 }, S: { x: 4, y: 6 }, W: { x: 3, y: 5 } };

function street(direction: Direction, roads: Frontage[], frontage?: Frontage) {
  const world = new World(12, 10, { regenerate: false });
  for (const side of roads) world.getMap().setTile(BESIDE[side].x, BESIDE[side].y, createTile(BESIDE[side].x, BESIDE[side].y, TileType.ROAD));
  const turn = new Turn(direction, 12, 10);
  return streetOf(seenFrom(world, turn), turn.rect(RECT), frontage);
}

/** Where a side of the house is on the screen. */
function onScreen(direction: Direction, side: Frontage) {
  const turn = new Turn(direction, 12, 10);
  const middle = { x: RECT.x + RECT.w / 2, y: RECT.y + RECT.h / 2 };
  const way = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[side];
  const [from, to] = [middle, { x: middle.x + way[0], y: middle.y + way[1] }].map((at) => tileToScreen(turn.point(at)));
  return to.y < from.y ? 'away' : to.x < from.x ? 'SW' : 'SE';
}

describe('streetOf', () => {
  it('is the wall at the road from every side, and keeps to it when the road is gone', () => {
    for (const side of SIDES) {
      const seen = DIRECTIONS.map((direction) => {
        expect(street(direction, [side], side)).toBe(onScreen(direction, side));
        expect(street(direction, [], side)).toBe(onScreen(direction, side));
        return onScreen(direction, side);
      });
      // Three drawings are enough for a building on one street.
      expect([...seen].sort()).toEqual(['SE', 'SW', 'away', 'away']);
    }
  });

  it('is both walls on a corner, and one or none of them from the other sides', () => {
    expect(DIRECTIONS.map((direction) => street(direction, ['S', 'E'], 'S')).sort()).toEqual(['SE', 'SW', 'SW+SE', 'away']);
    // A road on two sides that are never seen together.
    expect(DIRECTIONS.map((direction) => street(direction, ['N', 'S'], 'S')).sort()).toEqual(['SE', 'SE', 'SW', 'SW']);
  });

  it('is only where a road is for a building without a frontage, and the south side if there is none', () => {
    for (const direction of DIRECTIONS) {
      expect(street(direction, ['W'])).toBe(onScreen(direction, 'W'));
      expect(street(direction, [])).toBe(onScreen(direction, 'S'));
    }
  });
});

describe('frontOf', () => {
  const fronts = (roads: Frontage[]) => DIRECTIONS.map((direction) => {
    const world = new World(12, 10, { regenerate: false });
    for (const side of roads) world.getMap().setTile(BESIDE[side].x, BESIDE[side].y, createTile(BESIDE[side].x, BESIDE[side].y, TileType.ROAD));
    const turn = new Turn(direction, 12, 10);
    return frontOf(seenFrom(world, turn), turn.rect(RECT));
  });

  it('is one side of the map, that comes to the next side of the picture with every turn', () => {
    for (const side of SIDES) {
      const seen = fronts([side]);
      seen.forEach((front, direction) => expect(['SW', 'SE'].includes(front) ? front : 'away').toBe(onScreen(direction as Direction, side)));
      expect(seen).toEqual(DIRECTIONS.map((direction) => PICTURE_SIDES[(PICTURE_SIDES.indexOf(seen[0]) + direction) % 4]));
    }
  });

  it('is the first of the south, east, north and west with a road, and the south without one', () => {
    expect([[], ['N', 'E', 'S', 'W'], ['N', 'E', 'W'], ['N', 'W']].map((roads) => fronts(roads as Frontage[])[0])).toEqual(['SW', 'SW', 'SE', 'NE']);
  });
});
