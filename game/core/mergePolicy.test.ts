import { describe, it, expect } from 'vitest';
import { isGiantNear, isGrownToJoin, joinOn, mayJoin, plotsOf, whoseTurn, type Joined } from './mergePolicy';
import type { Building } from './Building';
import type { Frontage, Rect } from './buildingFootprint';
import { isStructureRectInLot } from './buildingFootprint';
import { buildingCapacity } from './buildingCapacity';
import { MIGRATION_PRESSURE, WORKPLACE_PRESSURE } from './Demand';
import { GIANT_RADIUS, GROWTH_COOLDOWN_INTERVALS, stagger, ZONE_MAX_LEVEL } from './growthConstants';
import { World } from './World';
import { TileType, createTile } from './Tile';
import { footprintCells } from './zoneGrowth';

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

type Lot = readonly [lot: Rect, frontage: Frontage, opts?: Partial<Building>];

/** Buildings of the last level that fill their lots, on open ground with road where `rows` has a #. */
function town(rows: string[], lots: readonly Lot[]): { world: World; ready: Set<Building> } {
  const world = new World(12, 12, { regenerate: false });
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD)); }));
  const ready = lots.map(([lot, frontage, opts]) => {
    const building = world.getMap().getBuildings().addBuilding({
      type: 'residential', footprint: footprintCells(lot), anchor: { x: lot.x, y: lot.y }, level: ZONE_MAX_LEVEL, density: 1, age: 100,
      abandoned: false, frontage, structureRect: lot, ...opts,
    });
    expect(building).not.toBeNull();
    return building!;
  });
  return { world, ready: new Set(ready) };
}

const people = (group: Iterable<Building>) => [...group].reduce((sum, one) => sum + buildingCapacity(one), 0);

describe('mayJoin', () => {
  const FLOOR_DEMAND = { residential: MIGRATION_PRESSURE, commercial: WORKPLACE_PRESSURE, industrial: WORKPLACE_PRESSURE };
  /** By default a house 2 deep on a lot 1 wide and 4 deep, which is as large as it gets there. */
  const home = (opts: Partial<Building> = {}, lot = rect(0, 0, 1, 4)): Building => ({
    id: 0, type: 'residential', footprint: footprintCells(lot), anchor: { x: lot.x, y: lot.y }, level: ZONE_MAX_LEVEL, density: 1, age: 100,
    abandoned: false, frontage: 'S', structureRect: rect(0, 2, 1, 2), ...opts,
  });

  it('takes a fully grown building on the demand of a balanced city, whatever its density', () => {
    for (const density of [0, 1] as const) expect(mayJoin(home({ density }), FLOOR_DEMAND)).toBe(true);
  });

  it.each([
    ['below the last level', { level: ZONE_MAX_LEVEL - 1 }],
    ['with room to grow deeper', { structureRect: rect(0, 3, 1, 1) }],
    ['that has not waited', { age: GROWTH_COOLDOWN_INTERVALS + stagger(0) - 1 }],
  ])('refuses one %s', (_, opts) => {
    expect(mayJoin(home(opts), FLOOR_DEMAND)).toBe(false);
    // What the tile panel says does not change with the wait.
    expect(isGrownToJoin(home(opts))).toBe('age' in opts);
  });

  it('refuses one of a use that nobody asks for', () => {
    expect(mayJoin(home(), { residential: 0, commercial: 1, industrial: 1 })).toBe(false);
  });

  it('waits for High where the land allows it, and takes High on less land as it is', () => {
    const on = (lot: Rect, density: Building['density']) => mayJoin(home({ density, structureRect: lot }, lot), FLOOR_DEMAND);
    for (const lot of [rect(0, 0, 3, 2), rect(0, 0, 2, 3)]) expect([0, 1, 2].map((density) => on(lot, density as Building['density']))).toEqual([false, false, true]);
    for (const lot of [rect(0, 0, 2, 2), rect(0, 0, 3, 1)]) expect([0, 1, 2].map((density) => on(lot, density as Building['density']))).toEqual([true, true, true]);
  });
});

describe('plotsOf', () => {
  it('gives the largest land first, of equal ones the narrower, and does not depend on the order of the buildings', () => {
    const { ready } = town([], [[rect(4, 5, 1, 1), 'S'], [rect(2, 5, 1, 1), 'S'], [rect(3, 1, 1, 2), 'S']]);
    const plots = [...plotsOf(ready)];
    const areas = plots.map(({ w, h }) => w * h);
    expect(areas).toEqual([...areas].sort((a, b) => b - a));
    expect(areas.at(-1)).toBe(2);
    expect(plots.slice(0, 3)).toEqual([rect(3, 1, 4, 4), rect(2, 5, 4, 4), rect(4, 5, 4, 4)]);
    expect(plots.filter(({ w, h }) => w * h === 6).map(({ w }) => w)).toEqual([2, 2, 2, 3, 3, 3]);
    expect([...plotsOf([...ready].reverse())]).toEqual(plots);
  });
});

describe('joinOn', () => {
  const join = (rows: string[], lots: readonly Lot[], plot: Rect) => {
    const { world, ready } = town(rows, lots);
    return joinOn(plot, ready, world);
  };

  it.each([
    ['N', ['##'], rect(0, 1, 1, 2), rect(1, 1, 1, 2)],
    ['S', ['', '', '', '##'], rect(0, 1, 1, 2), rect(1, 1, 1, 2)],
    ['W', ['', '#', '#'], rect(1, 1, 2, 1), rect(1, 2, 2, 1)],
    ['E', ['', '...#', '...#'], rect(1, 1, 2, 1), rect(1, 2, 2, 1)],
  ] as const)('makes one of a pair in a row on the %s side and starts its age anew', (side, rows, a, b) => {
    const plot = rect(a.x, a.y, 2, 2);
    const joined = join([...rows], [[a, side], [b, side]], plot)!;
    expect(joined.shape).toEqual({
      type: 'residential', footprint: footprintCells(plot), anchor: { x: plot.x, y: plot.y }, level: ZONE_MAX_LEVEL, density: 1,
      age: 0, abandoned: false, frontage: side, structureRect: plot,
    });
    expect(joined.group).toHaveLength(2);
    expect(joined.addsFloor).toBe(false);
  });

  it('refuses land that is too far above or below the pad of the whole, halfway between those of its parts', () => {
    const { world, ready } = town(['###'], [[rect(0, 1, 1, 2), 'N'], [rect(1, 1, 1, 2), 'N']]);
    const rise = (steps: number) => {
      for (let vy = 1; vy <= 3; vy++) world.getTerrain().unsafeSetVertexHeight(2, vy, 1 + steps);
      return joinOn(rect(0, 1, 2, 2), ready, world);
    };
    expect(rise(4)).not.toBeNull();
    expect(rise(5)).toBeNull();
  });

  it('asks for lots of one use that fill the land exactly, two or more, all of them ready', () => {
    const lots: Lot[] = [[rect(0, 1, 1, 2), 'N'], [rect(1, 1, 1, 2), 'N'], [rect(2, 1, 1, 1), 'N']];
    const at = (plot: Rect, over: readonly Lot[] = lots) => join(['####'], over, plot);
    expect(at(rect(0, 1, 2, 2))).not.toBeNull();
    expect(at(rect(0, 1, 1, 2)), 'one alone').toBeNull();
    expect(at(rect(0, 1, 3, 2)), 'a gap').toBeNull();
    expect(at(rect(0, 1, 3, 1)), 'lots that reach out of it').toBeNull();
    expect(at(rect(0, 1, 2, 2), [lots[0], [lots[1][0], 'N', { type: 'commercial' }]]), 'two uses').toBeNull();
    const { world, ready } = town(['####'], lots);
    ready.delete([...ready][1]);
    expect(joinOn(rect(0, 1, 2, 2), ready, world), 'one not ready').toBeNull();
  });

  // The block of the example in docs/architecture.md: the streets share it like a picture frame, so lots side by side differ in depth.
  const CORNER: Lot[] = [
    [rect(1, 1, 1, 1), 'N', { density: 0 }], [rect(2, 1, 1, 2), 'N', { structureRect: rect(2, 1, 1, 1) }], [rect(3, 1, 1, 2), 'N', { structureRect: rect(3, 1, 1, 1) }],
    [rect(1, 2, 1, 1), 'W', { density: 0 }],
  ];
  const FRAME = ['######', '#....#', '#....#', '#....#', '#....#', '######'];

  it('joins four round the corner of a block and builds over the yards between them', () => {
    const plot = rect(1, 1, 3, 2);
    const { group, shape, addsFloor } = join(FRAME, CORNER, plot)!;
    expect(group).toHaveLength(4);
    expect(shape).toMatchObject({ frontage: 'N', structureRect: plot, density: 1 });
    expect(addsFloor).toBe(true);
    expect(buildingCapacity({ ...shape, id: 0 })).toBeGreaterThan(people(group));
  });

  it('leaves the yards behind a row, and builds as deep as the deepest of it', () => {
    const deep = (x: number, w: number, h: number): Lot => [rect(x, 1, w, 4), 'N', { structureRect: rect(x, 1, w, h) }];
    const even = join(['###'], [deep(0, 1, 2), deep(1, 2, 2)], rect(0, 1, 3, 4))!;
    expect(even).toMatchObject({ shape: { structureRect: rect(0, 1, 3, 2) }, addsFloor: false });
    const uneven = join(['###'], [deep(0, 1, 2), deep(1, 2, 3)], rect(0, 1, 3, 4))!;
    expect(uneven).toMatchObject({ shape: { structureRect: rect(0, 1, 3, 3) }, addsFloor: true });
  });

  it('builds over the yards of small land too, but not over those that no old building closes in', () => {
    expect(join(FRAME, CORNER, rect(1, 1, 2, 2))).toMatchObject({ shape: { structureRect: rect(1, 1, 2, 2) }, addsFloor: true });
    expect(join(FRAME, CORNER, rect(2, 1, 2, 2))).toMatchObject({ shape: { structureRect: rect(2, 1, 2, 1) }, addsFloor: false });
    const backToBack: Lot[] = [[rect(0, 1, 1, 1), 'N'], [rect(0, 2, 1, 2), 'S', { structureRect: rect(0, 3, 1, 1) }]];
    expect(join(['#', '', '', '', '#'], backToBack, rect(0, 1, 1, 3))).toMatchObject({ shape: { structureRect: rect(0, 1, 1, 3) }, addsFloor: true });
  });

  it.each([
    ['N', ['.###']], ['S', ['', '', '', '', '.###']], ['W', ['', '#', '#', '#']], ['E', ['', '....#', '....#', '....#']],
  ] as const)('touches its new street in the %s over the whole width, also where only yards did', (side, street) => {
    // Two that look away from that street, with their yards at it, and one that stands beside it.
    const away = ({ N: 'S', S: 'N', W: 'E', E: 'W' } as const)[side];
    const plot = rect(1, 1, 3, 3);
    const edge = { N: rect(1, 3, 3, 1), S: rect(1, 1, 3, 1), W: rect(3, 1, 1, 3), E: rect(1, 1, 1, 3) }[side];
    const lots: Lot[] = side === 'N' || side === 'S'
      ? [[rect(1, 1, 2, 3), away, { structureRect: { ...edge, w: 2 } }], [rect(3, 1, 1, 3), side, { structureRect: rect(3, side === 'N' ? 1 : 3, 1, 1) }]]
      : [[rect(1, 1, 3, 2), away, { structureRect: { ...edge, h: 2 } }], [rect(1, 3, 3, 1), side, { structureRect: rect(side === 'W' ? 1 : 3, 3, 1, 1) }]];
    const { shape, addsFloor } = join([...street], lots, plot)!;
    expect(shape).toMatchObject({ frontage: side, structureRect: plot });
    expect(isStructureRectInLot(shape.structureRect, plot, side)).toBe(true);
    expect(addsFloor).toBe(true);
  });

  it('refuses more than 3 built tiles in either direction, however deep the land is', () => {
    const row = (depth: number): Lot[] => [0, 1].map((x) => [rect(x, 1, 1, 4), 'N', { structureRect: rect(x, 1, 1, depth) }]);
    expect(join(['##'], row(2), rect(0, 1, 2, 4))).not.toBeNull();
    expect(join(['##'], row(4), rect(0, 1, 2, 4))).toBeNull();
    expect(join(['####'], [[rect(0, 1, 2, 2), 'N'], [rect(2, 1, 2, 2), 'N']], rect(0, 1, 4, 2))).toBeNull();
  });

  describe('a giant of 3 by 4 tiles', () => {
    const SKYSCRAPER = { type: 'commercial', density: 2 } as const;
    const backToBack = (a: Partial<Building> = SKYSCRAPER, b: Partial<Building> = SKYSCRAPER): Lot[] => [[rect(0, 1, 3, 2), 'N', a], [rect(0, 3, 3, 2), 'S', b]];
    const STREETS = ['###', '', '', '', '', '###'];

    it('comes of skyscrapers, either way round, and nobody is lost', () => {
      const { group, shape, addsFloor } = join(STREETS, backToBack(), rect(0, 1, 3, 4))!;
      expect(shape).toMatchObject({ structureRect: rect(0, 1, 3, 4), density: 2, type: 'commercial' });
      expect(addsFloor).toBe(false);
      expect(buildingCapacity({ ...shape, id: 0 })).toBe(people(group));
      expect(join(['####'], [[rect(0, 1, 2, 3), 'N', SKYSCRAPER], [rect(2, 1, 2, 3), 'N', SKYSCRAPER]], rect(0, 1, 4, 3))).toMatchObject({ shape: { frontage: 'N', structureRect: rect(0, 1, 4, 3) } });
    });

    it('comes of nothing else', () => {
      for (const type of ['residential', 'industrial'] as const) expect(join(STREETS, backToBack({ type, density: 2 }, { type, density: 2 }), rect(0, 1, 3, 4)), type).toBeNull();
      expect(join(STREETS, backToBack(SKYSCRAPER, { type: 'commercial', density: 1 }), rect(0, 1, 3, 4)), 'one that is no skyscraper yet').toBeNull();
    });

    it('is the largest there is, and leaves no yard on which it would grow', () => {
      const two = (lot: [number, number], depth: number): Lot[] => [0, 1].map((i) => [rect(i * lot[0], 1, ...lot), 'N', { ...SKYSCRAPER, structureRect: rect(i * lot[0], 1, lot[0], depth) }]);
      expect(join(['####'], two([2, 4], 4), rect(0, 1, 4, 4)), '4 by 4').toBeNull();
      expect(join(['####'], two([2, 4], 3), rect(0, 1, 4, 4)), '4 by 3 with a yard').toBeNull();
      expect(join(['####'], two([2, 3], 2), rect(0, 1, 4, 3)), '4 by 2 with a yard').toBeNull();
      expect(join(['####'], two([2, 2], 2), rect(0, 1, 4, 2)), '4 by 2').toBeNull();
    });

    it('is near another one within 8 tiles, from edge to edge, on every side and corner', () => {
      expect(GIANT_RADIUS).toBe(8);
      const at = rect(20, 20, 3, 4);
      const near = (x: number, y: number) => isGiantNear(at, [rect(x, y, 4, 3)]);
      // To the east, west, south and north, and beyond two corners.
      expect([[30, 20], [9, 20], [20, 31], [20, 10], [30, 31], [9, 10]].map(([x, y]) => near(x, y))).toEqual(Array(6).fill(true));
      expect([[31, 20], [8, 20], [20, 32], [20, 9], [31, 31], [8, 10]].map(([x, y]) => near(x, y))).toEqual(Array(6).fill(false));
    });
  });

  it('takes the highest density of the group, so that nobody is lost', () => {
    const lots = ([[0, 0], [1, 2], [2, 1]] as const).map(([x, density]): Lot => [rect(x, 1, 1, 2), 'N', { density }]);
    const { group, shape } = join(['###'], lots, rect(0, 1, 3, 2))!;
    expect(shape.density).toBe(2);
    expect(buildingCapacity({ ...shape, id: 0 })).toBeGreaterThan(people(group));
    const same = join(['##'], [[rect(0, 1, 1, 2), 'N'], [rect(1, 1, 1, 2), 'N']], rect(0, 1, 2, 2))!;
    expect(buildingCapacity({ ...same.shape, id: 0 })).toBe(people(same.group));
  });

  it('keeps High on land too small for it, but makes none that is one tile wide', () => {
    const lots: Lot[] = [[rect(0, 1, 2, 1), 'N', { density: 2 }], [rect(2, 1, 1, 1), 'E']];
    expect(join(['##', '...#'], lots, rect(0, 1, 3, 1))).toMatchObject({ shape: { frontage: 'N', density: 2 } });
    expect(join(['#', '...#'], lots, rect(0, 1, 3, 1))).toBeNull();
  });
});

describe('whoseTurn', () => {
  /** 60 pairs in 6 rows. */
  const lots = Array.from({ length: 60 }, (_, i): Lot => [rect(i % 10, 2 * Math.floor(i / 10), 1, 1), 'N']);
  const { ready } = town([], lots);
  const planned = [...ready].map((one) => ({ group: [one], addsFloor: false, shape: one }));

  it.each([[1, 3], [300, 3], [301, 4], [1000, 10], [10_000, 60]])('in a city of %i buildings lets %i of 60 join', (buildings, turns) => {
    expect(whoseTurn(planned, buildings)).toHaveLength(turns);
  });

  it('gives the largest land the first turns, wherever it is', () => {
    const { ready: large } = town([], [[rect(0, 1, 2, 1), 'N'], [rect(4, 5, 2, 1), 'N'], [rect(8, 11, 2, 1), 'N'], [rect(11, 9, 1, 3), 'E']]);
    const larger = [...large].map((one) => ({ group: [one], addsFloor: false, shape: one }));
    expect(whoseTurn([...planned, ...larger], 300).map(({ shape }) => shape.footprint.length).sort()).toEqual([2, 2, 3]);
  });

  it('chooses among equals by the place alone, and lets who waits have the next turn', () => {
    const first = whoseTurn(planned, 300);
    expect(new Set(whoseTurn([...planned].reverse(), 300))).toEqual(new Set(first));
    expect(new Set([...first, ...whoseTurn(planned.filter((one) => !first.includes(one)), 300)])).toEqual(new Set(whoseTurn(planned, 600)));
  });

  it('counts the place from where the city began', () => {
    const moved = planned.map((one) => ({ ...one, shape: { ...one.shape, anchor: { x: one.shape.anchor.x + 32, y: one.shape.anchor.y } } }));
    const chosen = (of: readonly Joined[], all: readonly Joined[]) => of.map((one) => all.indexOf(one));
    expect(chosen(whoseTurn(moved, 300, { x: 32, y: 0 }), moved)).toEqual(chosen(whoseTurn(planned, 300), planned));
  });

  it('leaves the few of an ordinary pass in their order', () => {
    expect(whoseTurn(planned.slice(0, 3), 1)).toEqual(planned.slice(0, 3));
  });
});
