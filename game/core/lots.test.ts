import { describe, expect, it, vi } from 'vitest';
import { World, ZONE_GROWTH_INTERVAL } from './World';
import { TileType, createTile } from './Tile';
import type { Building, BuildingType } from './Building';
import type { Frontage, Rect } from './buildingFootprint';
import { lotBboxOf } from './buildingFootprint';
import { buildingCapacity } from './buildingCapacity';
import { DENSITY_DEMAND_BAR } from './Demand';
import { GROWTH_COOLDOWN_INTERVALS, HOME_TURNS, ZONE_MAX_LEVEL } from './growthConstants';
import { maxDensityForLot } from './landAllowance';
import { classifyEmptyZoneSpawnBlock, footprintCells, lotOf, structureDepth } from './zoneGrowth';
import { executeClick, executeDrag, planAction } from '../engine/CommandDispatcher';
import { inspectTile } from '../engine/inspectTile';
import { Tool } from '../tools/Tool';
import { deserializeWorldInto, serializeWorld } from './mapSerialization';

// `serve` gives power without a plant that makes it.
vi.mock('./powerPlants', async (load) => ({ ...(await load<typeof import('./powerPlants')>()), isShort: () => false }));

const TILES: Record<string, TileType> = {
  '#': TileType.ROAD, r: TileType.ZONE_RESIDENTIAL, c: TileType.ZONE_COMMERCIAL, i: TileType.ZONE_INDUSTRIAL,
};
const FULL_DEMAND = { residential: 1, commercial: 1, industrial: 1 };

/** Flat land drawn as rows of characters: # road, r homes, c shops, i industry, anything else grass. */
function draw(rows: string[], size = 24): World {
  const world = new World(size, size, { regenerate: false });
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c in TILES) world.getMap().setTile(x, y, createTile(x, y, TILES[c])); }));
  return world;
}

function putBuilding(world: World, lot: Rect, frontage: Frontage, opts: Partial<Building> = {}): Building {
  const built = opts.structureRect ?? lot;
  const b = world.getMap().getBuildings().addBuilding({
    type: 'residential', footprint: footprintCells(lot), anchor: { x: lot.x, y: lot.y }, level: 1, density: 0, age: 0,
    abandoned: false, frontage, structureRect: built, ...opts,
  });
  expect(b).not.toBeNull();
  return world.getMap().getBuildings().getBuildingAt(built.x, built.y)!;
}

const buildingsOf = (world: World) => [...world.getMap().getBuildings().iterBuildings()];
const buildingAt = (world: World, x: number, y: number) => world.getMap().getBuildings().getBuildingAt(x, y);

/** Power and water everywhere and demand for everything, so that only the rules about land decide. */
function serve(world: World): void {
  vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
  vi.spyOn(world.getWaterMap(), 'isWatered').mockReturnValue(true);
  vi.spyOn(world, 'getDemand').mockReturnValue(FULL_DEMAND);
}

/** Everything a building needs for the last level, everywhere. */
function serveFully(world: World): void {
  serve(world);
  world.setMoney(100_000_000);
  for (const map of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) {
    vi.spyOn(map, 'getCoverage').mockReturnValue(255);
  }
  vi.spyOn(world.getLandValue(), 'getValue').mockReturnValue(1);
  vi.spyOn(world.getLandValue(), 'getValueBeforeLosses').mockReturnValue(1);
}

function passes(world: World, n: number): void {
  for (let i = 0; i < n * ZONE_GROWTH_INTERVAL; i++) world.tick();
}

const touchesRoad = (world: World, x: number, y: number) =>
  [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dx, dy]) => world.getMap().getTile(x + dx, y + dy)?.type === TileType.ROAD);

/** Every yard tile beside a road. */
function yardsAtTheStreet(world: World) {
  return buildingsOf(world).flatMap((b) => b.footprint.filter(({ x, y }) => {
    const { x: x0, y: y0, w, h } = b.structureRect;
    return !(x >= x0 && x < x0 + w && y >= y0 && y < y0 + h) && touchesRoad(world, x, y);
  }));
}

describe('lotOf', () => {
  const lotAt = (world: World, x: number, y: number, side: Frontage, type = TileType.ZONE_RESIDENTIAL) => lotOf({ x, y, w: 1, h: 1 }, side, type, world);
  /** One column of tiles from north to south. */
  const column = (tiles: string) => draw([...tiles]);

  it('is at most 4 tiles deep', () => {
    expect(lotAt(column('.rrrrrr#'), 0, 6, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 4 });
  });

  it('leaves land to a nearer street', () => {
    const world = column('#rrrrr#');
    expect(lotAt(world, 0, 5, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 3 });
    expect(lotAt(world, 0, 1, 'N')).toEqual({ x: 0, y: 1, w: 1, h: 3 });
    // The middle is as near to both, so the first one to be built has it.
    putBuilding(world, { x: 0, y: 3, w: 1, h: 3 }, 'S');
    expect(lotAt(world, 0, 1, 'N')).toEqual({ x: 0, y: 1, w: 1, h: 2 });
  });

  it('gives land as near to a street round the corner to the longer side of the block', () => {
    const long = draw(['########', '#rrrrrr#', '#rrrrrr#', '#rrrrrr#', '########']);
    expect(lotAt(long, 2, 1, 'N')).toEqual({ x: 2, y: 1, w: 1, h: 2 });
    expect(lotAt(long, 1, 2, 'W')).toEqual({ x: 1, y: 2, w: 1, h: 1 });
    const turned = draw(['#####', ...Array(6).fill('#rrr#'), '#####']);
    expect(lotAt(turned, 1, 2, 'W')).toEqual({ x: 1, y: 2, w: 2, h: 1 });
    expect(lotAt(turned, 2, 1, 'N')).toEqual({ x: 2, y: 1, w: 1, h: 1 });
  });

  it('decides a square block as a whole', () => {
    const block = ['######', '#rrrr#', '#rrrr#', '#rrrr#', '#rrrr#', '######'];
    const alongX = new Set<boolean>();
    for (let shift = 0; shift < 8; shift++) {
      const world = draw(block.map((row) => '.'.repeat(shift) + row));
      const x0 = shift + 1;
      const rows = [lotAt(world, x0 + 1, 1, 'N'), lotAt(world, x0 + 2, 1, 'N'), lotAt(world, x0 + 1, 4, 'S'), lotAt(world, x0 + 2, 4, 'S')].map(({ h }) => h);
      const columns = [lotAt(world, x0, 2, 'W'), lotAt(world, x0, 3, 'W'), lotAt(world, x0 + 3, 2, 'E'), lotAt(world, x0 + 3, 3, 'E')].map(({ w }) => w);
      expect([rows, columns]).toEqual(rows[0] === 2 ? [[2, 2, 2, 2], [1, 1, 1, 1]] : [[1, 1, 1, 1], [2, 2, 2, 2]]);
      alongX.add(rows[0] === 2);
    }
    expect(alongX.size).toBe(2);
  });

  it('takes land from a nearer street that no lot can reach from there', () => {
    const open = column('#rrrr#');
    expect(lotAt(open, 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });

    const otherZone = column('#crrr#');
    expect(lotAt(otherZone, 0, 4, 'S')).toEqual({ x: 0, y: 2, w: 1, h: 3 });

    const slope = column('#rrrr#');
    // The pad of the street to the north is halfway up its side, so from there a wall holds two steps and not three.
    slope.getTerrain().unsafeSetVertexHeight(0, 1, 3);
    expect(lotAt(slope, 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });
    slope.getTerrain().unsafeSetVertexHeight(0, 1, 6);
    expect(lotAt(slope, 0, 4, 'S')).toEqual({ x: 0, y: 2, w: 1, h: 3 });

    // A building there takes it only if it faces that street.
    putBuilding(open, { x: 0, y: 1, w: 1, h: 1 }, 'N');
    expect(lotAt(open, 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });
    const facesAway = column('#rrrr#');
    putBuilding(facesAway, { x: 0, y: 1, w: 1, h: 1 }, 'E');
    expect(lotAt(facesAway, 0, 4, 'S')).toEqual({ x: 0, y: 2, w: 1, h: 3 });
  });

  it('keeps land from a building at another street that cannot take the whole row', () => {
    // The street to the east has the longer side, so the land behind this house is its land.
    const block = ['####', '.rr#', '.rr#', '.rr#'];
    const narrow = draw(block);
    putBuilding(narrow, { x: 2, y: 2, w: 1, h: 1 }, 'E');
    expect(lotAt(narrow, 1, 1, 'N')).toEqual({ x: 1, y: 1, w: 1, h: 1 });

    // Two tiles wide it would need the ground of the house too.
    const wide = draw(block);
    serve(wide);
    const house = putBuilding(wide, { x: 1, y: 1, w: 1, h: 1 }, 'N');
    putBuilding(wide, { x: 2, y: 1, w: 1, h: 2 }, 'E');
    for (let pass = 0; pass < 2; pass++) {
      passes(wide, 1);
      expect(lotBboxOf(house.footprint)).toEqual({ x: 1, y: 1, w: 1, h: 2 });
    }

    // A row nearer to it that is half built stops it as well.
    const behind = draw(['....#', '.rrr#', '.rrr#', '.rrr#', '.rrr#', '#####']);
    putBuilding(behind, { x: 3, y: 1, w: 1, h: 2 }, 'E');
    expect(lotAt(behind, 1, 4, 'S')).toEqual({ x: 1, y: 3, w: 1, h: 2 });
    putBuilding(behind, { x: 2, y: 1, w: 1, h: 1 }, 'N');
    expect(lotAt(behind, 1, 4, 'S')).toEqual({ x: 1, y: 1, w: 1, h: 4 });

    // So does a row that is not all zoned.
    const gap = draw(['....#', '.r.r#', '.rrr#', '.rrr#', '.rrr#', '#####']);
    putBuilding(gap, { x: 3, y: 1, w: 1, h: 2 }, 'E');
    expect(lotAt(gap, 1, 4, 'S')).toEqual({ x: 1, y: 1, w: 1, h: 4 });
  });

  it('ends at a slope whose highest corner is as high as the lot', () => {
    const world = column('.rrrr#');
    for (const x of [0, 1]) world.getTerrain().unsafeSetVertexHeight(x, 2, 0);
    expect(world.getTerrain().getRenderHeight(0, 2)).toBe(world.getTerrain().getRenderHeight(0, 4));
    expect(lotAt(world, 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });
  });

  it('ends where the ground is too far above or below its street side, at another zone and at another building', () => {
    const step = column('.rrrr#');
    const back = (height: number) => { for (const [x, y] of [[0, 1], [1, 1], [0, 2], [1, 2], [0, 3], [1, 3]]) step.getTerrain().unsafeSetVertexHeight(x, y, height); };
    back(3);
    expect(lotAt(step, 0, 4, 'S')).toEqual({ x: 0, y: 1, w: 1, h: 4 });
    back(4);
    expect(lotAt(step, 0, 4, 'S')).toEqual({ x: 0, y: 4, w: 1, h: 1 });
    // Only the last corner is one step too high.
    back(3);
    step.getTerrain().unsafeSetVertexHeight(1, 2, 4);
    expect(lotAt(step, 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });
    expect(lotAt(column('.rcrr#'), 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });
    const taken = column('.rrrr#');
    putBuilding(taken, { x: 0, y: 2, w: 1, h: 1 }, 'S');
    expect(lotAt(taken, 0, 4, 'S')).toEqual({ x: 0, y: 3, w: 1, h: 2 });
  });
});

describe('blocks with a road all round', () => {
  /** A block of `w` by `h` tiles of one zone. */
  const block = (w: number, h: number, zone: string, size: number) =>
    draw(['#'.repeat(w + 2), ...Array(h).fill(`#${zone.repeat(w)}#`), '#'.repeat(w + 2)], size);

  it.each(['r', 'c'])('are built at every street and as full when turned (%s)', (zone) => {
    for (let w = 1; w <= 8; w++) {
      for (let h = 1; h <= w; h++) {
        const counts = [[w, h], [h, w]].map(([bw, bh]) => {
          const world = block(bw, bh, zone, 10);
          serve(world);
          passes(world, zone === 'r' ? HOME_TURNS : 1);
          for (const { x, y } of footprintCells({ x: 1, y: 1, w: bw, h: bh })) {
            if (touchesRoad(world, x, y)) expect(buildingAt(world, x, y), `${bw}x${bh} at ${x},${y}`).not.toBeNull();
          }
          expect(yardsAtTheStreet(world), `${bw}x${bh}`).toEqual([]);
          return buildingsOf(world).length;
        });
        expect(counts[0], `${w}x${h}`).toBe(counts[1]);
      }
    }
  });
});

describe('lots are measured again at every growth pass', () => {
  /** A house on a lot 1 wide and 4 deep, facing the road to the south at y = 5. */
  function house(built = 2): { world: World; id: number } {
    const world = draw(['....', '.r..', '.r..', '.r..', '.r..', '####']);
    serve(world);
    const { id } = putBuilding(world, { x: 1, y: 1, w: 1, h: 4 }, 'S', { structureRect: { x: 1, y: 5 - built, w: 1, h: built } });
    return { world, id };
  }
  const lotOfId = (world: World, id: number) => lotBboxOf(world.getMap().getBuildings().getBuilding(id)!.footprint);

  it('a new road behind frees the yard, which then gets its own building', () => {
    const { world, id } = house();
    for (let x = 0; x < 4; x++) world.getMap().setTile(x, 0, createTile(x, 0, TileType.ROAD));
    const changed = new Set<string>();
    for (let i = 0; i < ZONE_GROWTH_INTERVAL; i++) {
      const result = world.tick();
      if (result.changedBuildingIds.includes(id)) for (const { x, y } of result.changedTiles) changed.add(`${x},${y}`);
    }
    // The row in the middle follows once a house faces the new road: until then nobody else would take it.
    expect(lotOfId(world, id)).toEqual({ x: 1, y: 2, w: 1, h: 3 });
    expect([...changed]).toEqual(expect.arrayContaining(['1,1', '1,2', '1,3', '1,4']));
    passes(world, HOME_TURNS);
    expect(lotOfId(world, id)).toEqual({ x: 1, y: 3, w: 1, h: 2 });
    expect(buildingAt(world, 1, 1)?.frontage).toBe('N');
    expect(buildingAt(world, 1, 2)).toBe(buildingAt(world, 1, 1));
  });

  it('reports the tiles that a lot gives up and nobody takes', () => {
    const { world, id } = house();
    vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0, commercial: 0, industrial: 0 });
    for (let x = 0; x < 4; x++) world.getMap().setTile(x, 0, createTile(x, 0, TileType.ROAD));
    let result = world.tick();
    while (result.changedBuildingIds.length === 0) result = world.tick();
    expect(result.changedBuildingIds).toEqual([id]);
    expect(buildingAt(world, 1, 1)).toBeNull();
    expect(result.changedTiles).toContainEqual({ x: 1, y: 1 });
  });

  it('what is built never shrinks', () => {
    const { world, id } = house(4);
    for (let x = 0; x < 4; x++) world.getMap().setTile(x, 0, createTile(x, 0, TileType.ROAD));
    passes(world, 1);
    expect(lotOfId(world, id)).toEqual({ x: 1, y: 1, w: 1, h: 4 });
    expect(world.getMap().getBuildings().getBuilding(id)!.structureRect).toEqual({ x: 1, y: 1, w: 1, h: 4 });
  });

  it('land zoned later is taken, and shows no road mark before', () => {
    const world = draw(['....', '....', '....', '....', '.rr.', '####']);
    serve(world);
    const [first, second] = [putBuilding(world, { x: 1, y: 4, w: 1, h: 1 }, 'S'), putBuilding(world, { x: 2, y: 4, w: 1, h: 1 }, 'S')];
    for (let y = 0; y < 4; y++) world.getMap().setTile(1, y, createTile(1, y, TileType.ZONE_RESIDENTIAL));
    const mark = (y: number) => classifyEmptyZoneSpawnBlock({ x: 1, y }, world, () => true);
    expect([0, 1, 2, 3].map(mark)).toEqual(['road', null, null, null]);
    passes(world, 1);
    expect(lotOfId(world, first.id)).toEqual({ x: 1, y: 1, w: 1, h: 4 });
    // Neither the number of a building nor the order in which they are walked changes.
    expect(buildingsOf(world).map(({ id }) => id)).toEqual([first.id, second.id]);
    expect(lotOfId(world, second.id)).toEqual({ x: 2, y: 4, w: 1, h: 1 });
  });

  it('a building of 4 by 3 tiles takes no land behind it, or it would grow to 4 by 4, and that land asks for a road', () => {
    const world = draw(['cccc.ccc', 'cccc.ccc', 'cccc.ccc', 'cccc.ccc', '########']);
    serveFully(world);
    const skyscraper = { type: 'commercial', level: ZONE_MAX_LEVEL, density: 2 } as const;
    const giant = putBuilding(world, { x: 0, y: 1, w: 4, h: 3 }, 'S', skyscraper);
    const other = putBuilding(world, { x: 5, y: 1, w: 3, h: 3 }, 'S', skyscraper);
    expect(classifyEmptyZoneSpawnBlock({ x: 1, y: 0 }, world, () => true)).toBe('road');
    passes(world, 40);
    expect(giant).toMatchObject({ structureRect: { x: 0, y: 1, w: 4, h: 3 } });
    expect(lotOfId(world, giant.id)).toEqual({ x: 0, y: 1, w: 4, h: 3 });
    expect(lotOfId(world, other.id)).toEqual({ x: 5, y: 0, w: 3, h: 4 });
  });
});

describe.each(['N', 'S', 'W', 'E'] as const)('bulldozing or rezoning behind a house that faces %s', (side) => {
  /** The tile `along` the road and `away` from it, 0 beside it. */
  const at = (along: number, away: number) =>
    ({ N: { x: along, y: 2 + away }, S: { x: along, y: 8 - away }, W: { x: 2 + away, y: along }, E: { x: 8 - away, y: along } })[side];
  /** `wide` tiles from `along`, `deep` from the road. */
  const rect = (along: number, wide: number, deep: number) =>
    lotBboxOf(Array.from({ length: wide * deep }, (_, i) => at(along + (i % wide), Math.floor(i / wide))));

  /** A house two wide and one deep beside one that is one wide and two deep, both on lots 4 deep. */
  function row() {
    const world = new World(12, 12, { regenerate: false });
    for (let along = 3; along <= 5; along++) {
      for (let away = -1; away < 4; away++) {
        const { x, y } = at(along, away);
        world.getMap().setTile(x, y, createTile(x, y, away < 0 ? TileType.ROAD : TileType.ZONE_RESIDENTIAL));
      }
    }
    serve(world);
    const flat = putBuilding(world, rect(3, 2, 4), side, { structureRect: rect(3, 2, 1) });
    const deep = putBuilding(world, rect(5, 1, 4), side, { structureRect: rect(5, 1, 2) });
    return { world, flat, deep };
  }
  const standing = (world: World) => buildingsOf(world).map(({ id }) => id);

  describe.each([Tool.BULLDOZE, Tool.ZONE_COMMERCIAL])('%s', (tool) => {
    it('leaves the house and the rows in front of the tile', () => {
      const { world, flat, deep } = row();
      expect(planAction(tool, at(4, 2), at(4, 2), world)).toMatchObject({ reason: null, removes: [] });
      const result = executeClick(tool, at(4, 2), world);
      expect(result).toMatchObject({ removedBuildingIds: [], cutBuildingIds: [flat.id], affectedTiles: [] });
      expect(standing(world)).toEqual([flat.id, deep.id]);
      const kept = () => [flat, deep].map(({ footprint, structureRect }) => [lotBboxOf(footprint), structureRect]);
      const expected = [[rect(3, 2, 2), rect(3, 2, 1)], [rect(5, 1, 4), rect(5, 1, 2)]];
      expect(kept()).toEqual(expected);
      expect(buildingAt(world, at(3, 3).x, at(3, 3).y)).toBeNull();

      const loaded = new World(12, 12, { regenerate: false });
      expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
      expect(buildingsOf(loaded)).toEqual(buildingsOf(world));

      passes(world, 1);
      expect(kept()).toEqual(expected);
    });

    it('takes a house that stands on the tile', () => {
      const { world, flat, deep } = row();
      expect([...planAction(tool, at(5, 1), at(5, 1), world).preview.affectedBuildingIds]).toEqual([deep.id]);
      expect(executeClick(tool, at(5, 1), world)).toMatchObject({ removedBuildingIds: [deep.id], cutBuildingIds: [] });
      expect(standing(world)).toEqual([flat.id]);
    });

    it.each([[[3, 3], [5, 1]], [[5, 1], [3, 3]]])('dragged from %j to %j takes only the houses the preview names', ([a0, a1], [b0, b1]) => {
      const { world, flat, deep } = row();
      const drag = [tool, at(a0, a1), at(b0, b1), world] as const;
      expect([...planAction(...drag).preview.affectedBuildingIds]).toEqual([deep.id]);
      const { removedBuildingIds, cutBuildingIds } = executeDrag(...drag);
      expect(removedBuildingIds).toEqual([deep.id]);
      expect(cutBuildingIds).toContain(flat.id);
      expect(standing(world)).toEqual([flat.id]);
      expect(lotBboxOf(flat.footprint)).toEqual(rect(3, 2, 1));
    });
  });
});

describe('density', () => {
  it.each([[1, 1, 1], [1, 4, 1], [2, 1, 1], [3, 1, 1], [2, 2, 1], [2, 3, 2], [3, 2, 2], [3, 3, 2]])('on land %i wide and %i deep grows to tier %i and no further', (w, h, tier) => {
    const world = draw([...Array(h).fill('.' + 'r'.repeat(w)), '#'.repeat(w + 2)]);
    serveFully(world);
    const home = putBuilding(world, { x: 1, y: 0, w, h }, 'S', { level: ZONE_MAX_LEVEL });
    passes(world, 100);
    expect(home.footprint).toHaveLength(w * h);
    expect(home.density).toBe(tier);
  });
});

describe('joining', () => {
  const READY = { level: ZONE_MAX_LEVEL, density: 1, age: GROWTH_COOLDOWN_INTERVALS + 6 } as const;

  /** Lets one growth pass join two fully grown houses and returns the buildings left. */
  function join(rows: string[], a: [Rect, Frontage, Partial<Building>?], b: [Rect, Frontage, Partial<Building>?]) {
    const world = draw(rows);
    serveFully(world);
    for (const [lot, side, opts] of [a, b]) putBuilding(world, lot, side, { ...READY, ...opts });
    const before = buildingsOf(world).reduce((sum, one) => sum + buildingCapacity(one), 0);
    return { world, before };
  }
  const BLOCK = ['####', '#rr#', '#rr#', '####'];

  it.each([
    ['back to back', [{ x: 1, y: 1, w: 1, h: 1 }, 'N'], [{ x: 1, y: 2, w: 1, h: 1 }, 'S'], { x: 1, y: 1, w: 1, h: 2 }],
    ['round a corner', [{ x: 1, y: 1, w: 1, h: 1 }, 'W'], [{ x: 2, y: 1, w: 1, h: 1 }, 'N'], { x: 1, y: 1, w: 2, h: 1 }],
  ] as const)('two %s become one that lasts and loads again', (_, a, b, lot) => {
    const { world, before } = join(BLOCK, [...a], [...b]);
    passes(world, 1);
    const [merged] = buildingsOf(world).filter(({ footprint }) => footprint.length === 2);
    expect(merged).toMatchObject({ structureRect: lot, level: ZONE_MAX_LEVEL, abandoned: false });
    expect(buildingCapacity(merged)).toBeGreaterThanOrEqual(before);
    expect(merged.density).toBeLessThanOrEqual(maxDensityForLot(lot, merged.frontage));

    const loaded = new World(24, 24, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(buildingsOf(loaded).find(({ id }) => id === merged.id)).toEqual(merged);

    passes(world, 1);
    expect(world.getMap().getBuildings().getBuilding(merged.id)).toMatchObject({ level: ZONE_MAX_LEVEL, abandoned: false });
  });

  it('leaves two back to back that would be longer than 3', () => {
    const { world } = join(['###', ...Array(4).fill('.r.'), '###'], [{ x: 1, y: 1, w: 1, h: 2 }, 'N'], [{ x: 1, y: 3, w: 1, h: 2 }, 'S']);
    passes(world, 1);
    expect(buildingsOf(world)).toHaveLength(2);
  });

  it('builds over a yard only where a building could get denser, and without one on any demand', () => {
    /** Two homes side by side on 3 by 2 tiles: how many there are after one pass. */
    const left = (yard: boolean, demand: number, station: boolean) => {
      const { world } = join(['#####', '.rrr.', '.rrr.'],
        [{ x: 1, y: 1, w: 1, h: 2 }, 'N', yard ? { structureRect: { x: 1, y: 1, w: 1, h: 1 } } : {}], [{ x: 2, y: 1, w: 2, h: 2 }, 'N']);
      if (station) world.getStructureMap().addStructure({ type: 'central_station', anchor: { x: 8, y: 1 }, footprint: footprintCells({ x: 8, y: 1, w: 2, h: 2 }) });
      vi.spyOn(world, 'getDemand').mockReturnValue({ residential: demand, commercial: 0, industrial: 0 });
      passes(world, 1);
      return buildingsOf(world).length;
    };
    const bar = DENSITY_DEMAND_BAR.residential;
    expect([left(true, bar, false), left(true, bar - 0.01, false), left(true, 0.01, true), left(true, 0, true)]).toEqual([1, 2, 1, 2]);
    expect([left(false, 0.01, false), left(false, 0, false)]).toEqual([1, 2]);
  });

  it('gives the same city whatever the order of the buildings, and takes the largest land first', () => {
    // A corner of a block: 4 on 3 by 2 tiles, or as pairs first E below A and B beside C.
    const lots: [Rect, Frontage, Rect][] = [
      [{ x: 1, y: 1, w: 1, h: 1 }, 'N', { x: 1, y: 1, w: 1, h: 1 }], [{ x: 2, y: 1, w: 1, h: 2 }, 'N', { x: 2, y: 1, w: 1, h: 1 }],
      [{ x: 3, y: 1, w: 1, h: 2 }, 'N', { x: 3, y: 1, w: 1, h: 1 }], [{ x: 1, y: 2, w: 1, h: 1 }, 'W', { x: 1, y: 2, w: 1, h: 1 }],
    ];
    for (const order of [lots, [...lots].reverse(), [lots[1], lots[3], lots[0], lots[2]]]) {
      const world = draw(['#####', '#rrr.', '#rrr.', '#....']);
      serveFully(world);
      for (const [lot, side, structureRect] of order) putBuilding(world, lot, side, { ...READY, structureRect });
      passes(world, 1);
      expect(buildingsOf(world)).toMatchObject([{ frontage: 'N', structureRect: { x: 1, y: 1, w: 3, h: 2 } }]);
      // Nothing more in the same pass, and a tower before anything else.
      expect(buildingsOf(world)[0]).toMatchObject({ age: 0, density: 1 });
      passes(world, 24);
      expect(buildingsOf(world)[0].density).toBe(2);
    }
  });

  it.each([['r', 4], ['r', 5], ['c', 5]])('gets to 3 by 2 tiles in a block %s of %i each way that fills by itself, loses nobody and is not all 3 by 3', (use, side) => {
    const world = draw(['#'.repeat(side + 2), ...Array(side).fill(`#${use.repeat(side)}#`), '#'.repeat(side + 2)]);
    serveFully(world);
    let people = 0;
    for (let pass = 0; pass < 150; pass++) {
      passes(world, 1);
      const now = buildingsOf(world).reduce((sum, b) => sum + buildingCapacity(b), 0);
      expect(now).toBeGreaterThanOrEqual(people);
      people = now;
    }
    const sizes = buildingsOf(world).map(({ structureRect: { w, h } }) => w * h);
    expect(buildingsOf(world).filter(({ density }) => density === 2).length).toBeGreaterThan(0);
    expect(Math.max(...sizes)).toBeGreaterThanOrEqual(6);
    expect(Math.min(...sizes)).toBeLessThanOrEqual(4);
    expect(deserializeWorldInto(new World(24, 24, { regenerate: false }), serializeWorld(world))).toBe(true);
  });

  it.each([
    ['N', ['##.', 'rr#'], [{ x: 0, y: 1, w: 1, h: 1 }, 'N'], [{ x: 1, y: 1, w: 1, h: 1 }, 'E']],
    ['E', ['#.', 'r#', 'r#'], [{ x: 0, y: 1, w: 1, h: 1 }, 'N'], [{ x: 0, y: 2, w: 1, h: 1 }, 'E']],
    ['W', ['.#', '#r', '#r'], [{ x: 1, y: 1, w: 1, h: 1 }, 'N'], [{ x: 1, y: 2, w: 1, h: 1 }, 'W']],
  ] as const)('two round a corner face the side with most road afterwards (%s)', (side, rows, a, b) => {
    const { world } = join([...rows], [...a], [...b]);
    passes(world, 1);
    expect(buildingsOf(world).map(({ frontage }) => frontage)).toEqual([side]);
  });

  it('leaves two alone when the joined lot would be too narrow along its street for their density', () => {
    // Only one road tile is left in front of the shop two wide, and the street round the corner has as many.
    const world = draw(['#...', 'ccc#', '...#']);
    serveFully(world);
    putBuilding(world, { x: 0, y: 1, w: 2, h: 1 }, 'N', { ...READY, type: 'commercial', density: 2 });
    putBuilding(world, { x: 2, y: 1, w: 1, h: 1 }, 'E', { ...READY, type: 'commercial' });
    passes(world, 1);
    expect(buildingsOf(world)).toHaveLength(2);
    expect(deserializeWorldInto(new World(24, 24, { regenerate: false }), serializeWorld(world))).toBe(true);
  });

  it('leaves two alone when the land at their common street corner is too weak for the last level', () => {
    const houses = [[{ x: 1, y: 1, w: 1, h: 1 }, 'W'], [{ x: 2, y: 1, w: 1, h: 1 }, 'N']] as const;
    for (const [value, left] of [[1, 1], [0.5, 2]] as const) {
      const { world } = join(BLOCK, [...houses[0]], [...houses[1]]);
      // The abandonment sweep asks first, once for each of the two; whatever is asked afterwards is about the new one.
      const swept = new Set(['1,1', '2,1']);
      vi.spyOn(world.getLandValue(), 'getValueBeforeLosses').mockImplementation((x, y) => swept.delete(`${x},${y}`) ? 1 : value);
      passes(world, 1);
      const last = buildingsOf(world).filter(({ level }) => level === ZONE_MAX_LEVEL);
      expect(last).toHaveLength(left);
      expect(last.every(({ abandoned }) => !abandoned)).toBe(true);
    }
  });
});

describe('a row on one road', () => {
  /** Six lots `depth` deep along a road, turned to one of the four sides. */
  function row(side: Frontage, depth: number, type: BuildingType): World {
    const world = new World(12, 12, { regenerate: false });
    const zone = { residential: TileType.ZONE_RESIDENTIAL, commercial: TileType.ZONE_COMMERCIAL, industrial: TileType.ZONE_INDUSTRIAL }[type];
    for (let along = 0; along < 12; along++) {
      for (let away = 0; away <= depth; away++) {
        if (away > 0 && (along < 3 || along > 8)) continue;
        const [x, y] = { N: [along, 2 + away], S: [along, 9 - away], W: [2 + away, along], E: [9 - away, along] }[side];
        world.getMap().setTile(x, y, createTile(x, y, away === 0 ? TileType.ROAD : zone));
      }
    }
    serveFully(world);
    return world;
  }

  it.each([1, 2, 3, 4])('reaches the same level and size on all four sides, %i deep', (depth) => {
    const results = (['N', 'S', 'W', 'E'] as const).map((side) => {
      const world = row(side, depth, 'residential');
      // Demand ends once every home is at the last level: they get neither denser nor join.
      vi.spyOn(world, 'getDemand').mockImplementation(() => (
        buildingsOf(world).some(({ level }) => level < ZONE_MAX_LEVEL) || buildingsOf(world).length < 6 ? { residential: 0.1, commercial: 0, industrial: 0 } : { residential: 0, commercial: 0, industrial: 0 }));
      passes(world, 120);
      return buildingsOf(world).map((b) => [b.frontage === side, b.footprint.length, b.level, structureDepth(b.structureRect, side)].join());
    });
    for (const result of results) expect(result).toEqual(Array(6).fill([true, depth, ZONE_MAX_LEVEL, depth > 2 ? 2 : 1].join()));
  });
});

describe('a saved city with lots of the old kind', () => {
  it('loads, loses nobody and has no yard at a street after one pass', () => {
    const world = draw([
      '##########', ...Array(4).fill('#rrrrrrrr#'), '##########',
    ]);
    const four = { level: 3, structureRect: { x: 4, y: 1, w: 4, h: 4 } };
    putBuilding(world, { x: 1, y: 1, w: 1, h: 4 }, 'S', { level: 3, structureRect: { x: 1, y: 3, w: 1, h: 2 } });
    putBuilding(world, { x: 2, y: 1, w: 1, h: 4 }, 'S', { level: 2, structureRect: { x: 2, y: 4, w: 1, h: 1 } });
    putBuilding(world, { x: 3, y: 1, w: 1, h: 4 }, 'S', { level: 3, structureRect: { x: 3, y: 1, w: 1, h: 4 } });
    putBuilding(world, { x: 4, y: 1, w: 4, h: 4 }, 'S', four);

    const loaded = new World(24, 24, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(buildingsOf(loaded)).toEqual(buildingsOf(world));
    serveFully(loaded);
    expect(yardsAtTheStreet(loaded).length).toBeGreaterThan(0);

    let people = buildingsOf(loaded).reduce((sum, b) => sum + buildingCapacity(b), 0);
    for (let tick = 1; tick <= 240; tick++) {
      loaded.tick();
      const now = buildingsOf(loaded).reduce((sum, b) => sum + buildingCapacity(b), 0);
      expect(now, `tick ${tick}`).toBeGreaterThanOrEqual(people);
      people = now;
      if (tick >= ZONE_GROWTH_INTERVAL) expect(yardsAtTheStreet(loaded), `tick ${tick}`).toEqual([]);
    }
    const again = new World(24, 24, { regenerate: false });
    expect(deserializeWorldInto(again, serializeWorld(loaded))).toBe(true);
    expect(serializeWorld(again)).toEqual(serializeWorld(loaded));
  });
});

describe('a saved city with skyscrapers on land that is now too small for them', () => {
  it('keeps them, and they still join into larger ones without losing anyone', () => {
    const saved = draw(['..ccccccc', '..#######']);
    for (const [x, w, density] of [[2, 1, 1], [3, 2, 2], [5, 2, 2], [7, 1, 1], [8, 1, 0]] as const) {
      putBuilding(saved, { x, y: 0, w, h: 1 }, 'S', { type: 'commercial', level: ZONE_MAX_LEVEL, density });
    }
    const world = new World(24, 24, { regenerate: false });
    expect(deserializeWorldInto(world, serializeWorld(saved))).toBe(true);
    expect(buildingsOf(world)).toEqual(buildingsOf(saved));

    serveFully(world);
    const people = () => buildingsOf(world).reduce((sum, b) => sum + buildingCapacity(b), 0);
    let before = people();
    for (let i = 0; i < 80; i++) {
      passes(world, 1);
      expect(people()).toBeGreaterThanOrEqual(before);
      before = people();
    }
    // Seven tiles in a row make no fewer than three buildings of at most three tiles.
    expect(buildingsOf(world).map(({ footprint }) => footprint.length).sort()).toEqual([2, 2, 3]);
    expect(deserializeWorldInto(new World(24, 24, { regenerate: false }), serializeWorld(world))).toBe(true);
  });
});

describe('when a lot is built', () => {
  it('homes start within three passes, every third of them in each, and shops in one', () => {
    const world = draw(['.'.repeat(24), 'r'.repeat(12) + 'c'.repeat(12), '#'.repeat(24), 'r'.repeat(12) + 'i'.repeat(12)]);
    serve(world);
    const counts = [1, 2, 3].map(() => {
      passes(world, 1);
      return [buildingsOf(world).filter(({ type }) => type === 'residential').length, buildingsOf(world).filter(({ type }) => type !== 'residential').length];
    });
    expect(counts.map(([, work]) => work)).toEqual([24, 24, 24]);
    expect(counts[2][0]).toBe(24);
    expect(counts[0][0]).toBeGreaterThan(0);
    expect(counts[1][0]).toBeGreaterThan(counts[0][0]);
    expect(counts[2][0]).toBeGreaterThan(counts[1][0]);
  });

  it.each(['flat', 'hills'] as const)('a tile marked "soon" is built within three passes (%s)', (land) => {
    const size = 48;
    const world = new World(size, size, { regenerate: false });
    if (land === 'hills') world.regenerateTerrain(0xC15A1E11);
    const map = world.getMap();
    const isWater = (x: number, y: number) => world.isWater(x, y);
    // Blocks of many sizes, some against the edge of the land and some without a road on one side.
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (isWater(x, y)) continue;
        const road = y % 13 === 0 || y % 13 === 5 || (x % 17 === 0 && y % 26 < 13) || x % 17 === 6;
        map.setTile(x, y, createTile(x, y, road ? TileType.ROAD : x % 17 < 12 ? TileType.ZONE_RESIDENTIAL : TileType.ZONE_COMMERCIAL));
      }
    }
    serve(world);
    const soon = () => [...map.iterateTiles()].filter((tile) => inspectTile(world, tile)!.emptyZone === 'soon');
    const promised = soon();
    expect(promised.length).toBeGreaterThan(400);
    let always = promised;
    for (let pass = 1; pass <= HOME_TURNS; pass++) {
      passes(world, 1);
      const now = new Set(soon().map(({ x, y }) => `${x},${y}`));
      always = always.filter(({ x, y }) => now.has(`${x},${y}`));
    }
    expect(always).toEqual([]);
    // On broken ground a neighbour that came first can leave a tile out of reach; it then has the road or the slope mark.
    const built = promised.filter(({ x, y }) => buildingAt(world, x, y) !== null);
    expect(built.length / promised.length).toBeGreaterThan(land === 'flat' ? 0.999 : 0.99);
  });
});
