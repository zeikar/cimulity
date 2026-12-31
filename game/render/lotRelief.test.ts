import { describe, expect, it } from 'vitest';
import type { Building } from '../core/Building';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { horizonAt } from './horizon';
import { projectTileCornerScreen } from './IsoTransform';
import { lotRelief, type LotRelief } from './lotRelief';
import { Turn, type Direction } from './turn';

const SIZE = 12;
const ZONE = { residential: TileType.ZONE_RESIDENTIAL, commercial: TileType.ZONE_COMMERCIAL, industrial: TileType.ZONE_INDUSTRIAL };
type Lot = Pick<Building, 'frontage'> & { x: number; y: number; w: number; h: number; type?: Building['type'] };

/** Lots on ground of these heights, with a street along y = 5. */
function town(heightAt: (x: number, y: number) => number, lots: readonly Lot[]): { world: World; ids: number[] } {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, heightAt(x, y));
  for (let x = 0; x < SIZE; x++) world.getMap().setTile(x, 5, createTile(x, 5, TileType.ROAD));
  const ids = lots.map(({ x, y, w, h, frontage, type = 'residential' }) => {
    const footprint = Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
    for (const cell of footprint) world.getMap().setTile(cell.x, cell.y, createTile(cell.x, cell.y, ZONE[type]));
    return world.getMap().getBuildings().addBuilding({ type, footprint, anchor: { x, y }, level: 1, density: 0, age: 0, abandoned: false, frontage, structureRect: { x, y, w, h: 1 } })!.id;
  });
  return { world, ids };
}

function reliefOf(world: World, id: number, direction: Direction = 0): LotRelief {
  const city = seenFrom(world, new Turn(direction, SIZE, SIZE));
  return lotRelief(city, city.getMap().getBuildings().getBuilding(id)!);
}

/** Falls to the south from the street on, half a step before the first lot already. */
const fallingSouth = (_: number, y: number) => Math.max(1, Math.min(6, 11 - y));
const BELOW: Lot = { x: 4, y: 6, w: 1, h: 2, frontage: 'N' };

describe('a lot below its street', () => {
  const { world, ids } = town(fallingSouth, [BELOW]);

  it('has walls where the ground beside its floor has another height, and the heights of both ends', () => {
    const { pad, edges } = reliefOf(world, ids[0]);
    // The street side lies at 5.
    expect(pad).toBe(5);
    expect(edges.map(({ side, tile, outer }) => [side.name, tile.y, ...outer])).toEqual([
      ['NW', 6, 4, 5], ['NW', 7, 3, 4], ['SE', 6, 4, 5], ['SE', 7, 3, 4], ['SW', 7, 3, 3],
    ]);
    expect(edges.every(({ beyond }) => beyond === 'open')).toBe(true);
  });

  it('goes on in one line along its long sides', () => {
    const joins = (side: string) => reliefOf(world, ids[0]).edges.filter((edge) => edge.side.name === side).map((edge) => edge.joins);
    // From left to right: of the sun side the nearer tile is left.
    expect(joins('SE')).toEqual([[true, false], [false, true]]);
    expect(joins('SW')).toEqual([[false, false]]);
  });

  it('goes on past the next lot only if both are homes or neither is: only the bank of a home stands out from its lot', () => {
    const joinsOf = (types: readonly ('residential' | 'commercial' | 'industrial')[]) => {
      const row = town(fallingSouth, types.map((type, i) => ({ ...BELOW, x: 3 + i, type })));
      return reliefOf(row.world, row.ids[1]).edges.find(({ side }) => side.name === 'SW')!.joins;
    };
    expect(joinsOf(['residential', 'residential', 'commercial'])).toEqual([true, false]);
    expect(joinsOf(['residential', 'commercial', 'industrial'])).toEqual([false, true]);
  });

  it('is raised only from the two sides from which the lower land is behind it', () => {
    // Between two others of its height only its back is lower.
    const row = town(fallingSouth, [3, 4, 5].map((x) => ({ ...BELOW, x })));
    const seen = ([0, 1, 2, 3] as const).map((direction) => {
      const { edges, isRaised } = reliefOf(row.world, row.ids[1], direction);
      return [...edges.map(({ side }) => side.name), isRaised];
    });
    expect(seen).toEqual([['SW', false], ['NW', true], ['NE', true], ['SE', false]]);
  });
});

describe('the edges between lots', () => {
  it('are walls only between floors of different heights, and name what is beyond', () => {
    const { world, ids } = town((x) => (x < 5 ? 2 : 4), [
      { x: 3, y: 6, w: 1, h: 1, frontage: 'N' }, { x: 5, y: 6, w: 1, h: 1, frontage: 'N', type: 'commercial' }, { x: 6, y: 6, w: 1, h: 1, frontage: 'N', type: 'industrial' },
    ]);
    expect(ids.map((id) => reliefOf(world, id).pad)).toEqual([2, 4, 4]);
    expect(reliefOf(world, ids[1]).edges).toEqual([]);
    expect(reliefOf(world, ids[2]).edges).toEqual([]);
  });

  it('are where two floors meet at different heights, seen from both', () => {
    const { world, ids } = town((x) => (x < 5 ? 2 : 4), [
      { x: 4, y: 6, w: 1, h: 1, frontage: 'N' }, { x: 5, y: 6, w: 1, h: 1, frontage: 'N', type: 'commercial' },
    ]);
    const [low, high] = ids.map((id) => reliefOf(world, id));
    expect([low.pad, high.pad]).toEqual([3, 4]);
    expect(low.edges.find(({ side }) => side.name === 'SE')).toMatchObject({ beyond: 'commercial', outer: [4, 4] });
    expect(high.edges).toEqual([expect.objectContaining({ beyond: 'residential', outer: [3, 3] })]);
    expect(high.edges[0].side.name).toBe('NW');
    expect([low.isRaised, high.isRaised]).toEqual([true, true]);
  });
});

describe('the way to the door', () => {
  it('comes in at the middle of the street side, only where that looks to the front', () => {
    // The street rises along its way, so the floor lies half a step above or below its ends.
    const { world, ids } = town((x) => 1 + Math.min(4, x), [{ x: 2, y: 4, w: 2, h: 1, frontage: 'S' }]);
    const doors = ([0, 1, 2, 3] as const).map((direction) => reliefOf(world, ids[0], direction).edges.filter(({ door }) => door !== null).map(({ side, door }) => [side.name, door]));
    expect(doors).toEqual([[['SW', 0.99]], [], [], [['SE', 0.99]]]);
  });
});

describe('ground that rises before a lot', () => {
  const rising = (_: number, y: number) => Math.max(1, Math.min(8, 2 * (y - 5)));
  const { world, ids } = town(rising, [{ x: 4, y: 6, w: 1, h: 1, frontage: 'N' }]);

  it('hides the front corner of its floor, and is no floor itself', () => {
    const { pad, horizon } = reliefOf(world, ids[0]);
    expect(pad).toBe(2);
    const front = projectTileCornerScreen({ x: 4, y: 6 }, 'bottom', pad), top = projectTileCornerScreen({ x: 4, y: 6 }, 'top', pad);
    expect(horizonAt(horizon!, front.x)).toBeLessThan(front.y);
    expect(horizonAt(horizon!, top.x)).toBeGreaterThan(top.y);
  });

  it('hides only the corner beside it from behind, where the front corner is at the street', () => {
    const { pad, horizon } = reliefOf(world, ids[0], 2);
    const [front, right] = (['bottom', 'right'] as const).map((corner) => projectTileCornerScreen(new Turn(2, SIZE, SIZE).tile({ x: 4, y: 6 }), corner, pad));
    expect(horizonAt(horizon!, front.x)).toBeGreaterThanOrEqual(front.y);
    expect(horizonAt(horizon!, right.x - 1)).toBeLessThan(right.y);
  });

  it('takes the shadow of the house where land beyond the front lies higher as a whole, but not where a bank only begins to rise', () => {
    const lot = { x: 4, y: 6, w: 1, h: 1, frontage: 'N' } as const;
    const left = projectTileCornerScreen(lot, 'left', 1);
    const lineAt = (heightAt: (x: number, y: number) => number) => {
      const { world, ids } = town(heightAt, [lot]);
      const { pad, horizon } = reliefOf(world, ids[0]);
      expect(pad).toBe(1);
      return [20, 32, 48].map((px) => (horizon ? horizonAt(horizon, left.x - px) - left.y : Infinity));
    };
    // A terrace two steps up. Its edge goes on in the line of the front side over one more tile, further than any shadow.
    expect(lineAt((_, y) => (y > 6 ? 3 : 1))).toEqual([-34, -40, -32].map((y) => expect.closeTo(y, 3)));
    // The first row begins to rise at the lot. Only the second one, a step up, takes the shadow.
    expect(lineAt((_, y) => (y > 7 ? 2 : 1))).toEqual([10, 4, -4].map((y) => expect.closeTo(y, 3)));
    // Lower land takes the shadow.
    expect(lineAt((x, y) => (y > 6 && x < 4 ? 0 : 1)).every((y) => y > 40)).toBe(true);
  });

  it('is part of what the lot looks like', () => {
    const before = reliefOf(world, ids[0]).key;
    expect(reliefOf(world, ids[0]).key).toBe(before);
    world.getTerrain().unsafeSetVertexHeight(4, 7, 3);
    expect(reliefOf(world, ids[0]).key).not.toBe(before);
  });
});

it('a lot on level land has no walls', () => {
  const { world, ids } = town(() => 3, [BELOW]);
  expect(reliefOf(world, ids[0])).toMatchObject({ pad: 3, edges: [], isRaised: false, horizon: null });
});
