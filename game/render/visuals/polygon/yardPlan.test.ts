import { describe, expect, it } from 'vitest';
import type { BuildingType } from '@/game/core/Building';
import type { Frontage } from '@/game/core/buildingFootprint';
import { screenToTileRaw, tileToScreen } from '@/game/render/IsoTransform';
import { Turn, type Direction } from '@/game/render/turn';
import type { TileCoord } from '@/game/types/coordinates';
import { PROP_FRAMES, PROP_SCALE, type Prop } from './yardPropFrames';
import { SLACK, frameOf, planYard, shopYardAt, yardSeen, type Beyond, type ShopYard, type YardLot, type YardPlan } from './yardPlan';

const TYPES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];
const FRONTS: readonly Frontage[] = ['N', 'S', 'E', 'W'];
const DIRECTIONS: readonly Direction[] = [0, 1, 2, 3];
const SIZE = 40;
const TURNS = DIRECTIONS.map((direction) => new Turn(direction, SIZE, SIZE));

const lotOf = (type: BuildingType, more: Partial<YardLot> = {}): YardLot => ({ type, level: 4, abandoned: false, ...more });
const isBorder = (prop: string) => /^(hedge|wire)/.test(prop);
const names = ({ things }: YardPlan) => things.map(({ prop }) => prop as string);
const block = (x: number, y: number, w: number, h: number): TileCoord[] => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
const has = (cells: readonly TileCoord[], x: number, y: number) => cells.some((cell) => cell.x === x && cell.y === y);

/** The yard of a lot `wide` tiles along its street with `deep` tiles of building, and the building. */
function yardBehind(x: number, y: number, frontage: Frontage, wide: number, yard: number, deep = 1): { cells: TileCoord[]; built: TileCoord[] } {
  const rect = (from: number, depth: number) => (frontage === 'N' || frontage === 'S' ? block(x, y + from, wide, depth) : block(x + from, y, depth, wide));
  return frontage === 'N' || frontage === 'W' ? { built: rect(0, deep), cells: rect(deep, yard) } : { cells: rect(0, yard), built: rect(yard, deep) };
}

interface Case { own: YardLot; cells: TileCoord[]; beyondAt: (x: number, y: number) => Beyond; label: string }

/** Every use, side, size from 1x1 to 4x3, also with a tile gone, between every kind of neighbour. */
function* everyYard(): Generator<Case> {
  for (const type of TYPES) for (const frontage of FRONTS) for (const [wide, yard] of [[1, 1], [1, 3], [2, 1], [2, 2], [4, 3]]) {
    for (const more of [{ level: 1 }, { level: 5 }, { abandoned: true }]) for (const round of ['built', 'road', 'open', ...TYPES] as const) {
      for (const [place, gone] of [[0, -1], [1, -1], [2, 0], [3, 1], [4, 2]]) {
        const { cells, built } = yardBehind(8 + place * 5, 11 + place * 3, frontage, wide, yard);
        const left = cells.filter((_, i) => cells.length === 1 || i !== gone);
        yield {
          own: lotOf(type, more), cells: left,
          beyondAt: (x, y) => (has(built, x, y) ? 'built' : has(cells, x, y) ? 'open' : round),
          label: `${type} ${frontage} ${wide}x${yard} between ${round}, ${gone} gone, at ${place}`,
        };
      }
    }
  }
}

describe('planYard', () => {
  it('keeps everything on the tiles of the yard, so nothing stands in a building or before its door', () => {
    const outside: string[] = [];
    for (const { own, cells, beyondAt, label } of everyYard()) {
      const { flats, things } = planYard(own, cells, beyondAt);
      const isIn = (x: number, y: number, over: number) => cells.some((cell) => x >= cell.x - over && x <= cell.x + 1 + over && y >= cell.y - over && y <= cell.y + 1 + over);
      for (const { prop, x, y } of things) if (!isIn(x, y, 0)) outside.push(`${prop} ${label}`);
      for (const [x, y] of flats.flatMap(({ points }) => points)) if (!isIn(x, y, 0.03)) outside.push(`flat ${label}`);
    }
    expect(outside).toEqual([]);
  });

  it('lets nothing rise over the ground behind it, from any of the four sides', () => {
    const tooHigh: string[] = [];
    for (const { own, cells, beyondAt, label } of everyYard()) {
      const plan = planYard(own, cells, beyondAt);
      const isYard = (x: number, y: number) => has(cells, x, y) || TYPES.some((type) => type === beyondAt(x, y));
      for (const turn of TURNS) for (const { prop, x, y } of yardSeen(plan, turn).things) {
        if (isBorder(prop)) continue;
        const at = tileToScreen({ x, y });
        const top = at.y + PROP_FRAMES[prop][5] / PROP_SCALE + SLACK + 1;
        // The highest point of a long thing is not right above its middle.
        const isBacked = [-6, -4, -2, 0, 2, 4, 6].some((aside) => {
          const point = turn.corePoint(screenToTileRaw(at.x + aside, top));
          return isYard(Math.floor(point.x), Math.floor(point.y));
        });
        if (!isBacked) tooHigh.push(`${prop} from side ${turn.direction}, ${label}`);
      }
    }
    expect(tooHigh).toEqual([]);
  });

  it('puts one thing to look at on a tile between four houses, whatever goes round it', () => {
    for (const type of TYPES) for (let i = 0; i < 60; i++) {
      const things = names(planYard(lotOf(type), [{ x: 3 + i, y: 9 + (i % 7) }], () => 'built'));
      expect(things.length).toBeGreaterThan(0);
      expect(things.length, things.join()).toBeLessThanOrEqual(5);
      expect(things.filter((name) => !/^(bush|barrels|trough)/.test(name)), `${type} ${i}: ${things.join()}`).not.toEqual([]);
    }
  });

  it('is the same every time, and not the same everywhere', () => {
    const at = (x: number) => names(planYard(lotOf('residential'), [{ x, y: 9 }], () => 'built')).join();
    expect(at(8)).toBe(at(8));
    expect(new Set([8, 9, 10, 11].map(at)).size).toBe(4);
  });

  it('gives each use its own things', () => {
    const all = (type: BuildingType) => new Set(names(planYard(lotOf(type), block(4, 4, 8, 8), () => 'built')));
    const [homes, shops, plants] = TYPES.map((type) => [...all(type)]);
    for (const name of ['pool', 'beds', 'shed', 'swing', 'sandpit']) expect(homes).toContain(name);
    expect(homes.some((name) => name.startsWith('parasol'))).toBe(true);
    expect(shops.filter((name) => name.startsWith('car'))).toHaveLength(5);
    for (const name of ['lorry', 'silo', 'tank', 'crates', 'barrels', 'pipes']) expect(plants).toContain(name);
    expect(homes.some((name) => /^(car|container|lorry|silo)/.test(name))).toBe(false);
    expect(plants.some((name) => /tree|pool|parasol|car-/.test(name))).toBe(false);
  });

  it('keeps the rest of a garden as it was when a tile of it is cut off', () => {
    for (let i = 0; i < 40; i++) {
      const cells = block(5 + (i % 8), 6 + i, 1, 2);
      // A tree needs ground behind it, so it can be another one now. All else stays.
      const inFirst = (left: TileCoord[]) => planYard(lotOf('residential'), left, (x, y) => (has(cells, x, y) ? 'open' : 'built')).things
        .filter(({ prop, y }) => y < cells[1].y && !isBorder(prop) && !/^tree|^bush$/.test(prop));
      expect(inFirst(cells.slice(0, 1))).toEqual(inFirst(cells));
    }
  });

  it('leaves nothing in use behind an abandoned building', () => {
    for (const type of TYPES) {
      const { flats, things } = planYard(lotOf(type, { abandoned: true }), block(4, 4, 4, 4), () => 'open');
      expect(flats.length).toBeGreaterThan(16);
      expect(things.map(({ prop }) => prop).filter((prop) => !/^(weeds|wild-bush|dead-tree|boards|hedge-wild|wire)/.test(prop))).toEqual([]);
    }
  });

  describe('between two yards', () => {
    /** The pieces of hedge and fence between a yard at 8, 9 and one at 9, 9, from both. */
    const between = (left: BuildingType, right: BuildingType) => {
      const use = { 8: left, 9: right } as Record<number, BuildingType>;
      return [8, 9].flatMap((x) => planYard(lotOf(use[x]), [{ x, y: 9 }], (bx, by) => (by === 9 && use[bx]) || 'built').things)
        .filter(({ prop }) => isBorder(prop)).map(({ prop, x }) => [prop, x]);
    };

    it('is one hedge between gardens, and nothing between car parks or works yards', () => {
      expect(between('residential', 'residential')).toEqual([['hedge', 9], ['hedge', 9]]);
      expect(between('commercial', 'commercial')).toEqual([]);
      expect(between('industrial', 'industrial')).toEqual([]);
    });

    it('is closed once between different uses, by the same one whichever comes first', () => {
      for (const [a, b, prop] of [['residential', 'commercial', 'hedge'], ['residential', 'industrial', 'hedge'], ['industrial', 'commercial', 'wire']] as const) {
        expect(between(a, b)).toEqual([[prop, 9], [prop, 9]]);
        expect(between(b, a)).toEqual([[prop, 9], [prop, 9]]);
      }
    });
  });

  it('closes a yard towards open land, and leaves the hedge along a road to the road', () => {
    const borders = (type: BuildingType, beyond: Beyond) => planYard(lotOf(type), [{ x: 8, y: 9 }], () => beyond).things.filter(({ prop }) => isBorder(prop)).length;
    for (const type of TYPES) expect([borders(type, 'open'), borders(type, 'built')], type).toEqual([8, 0]);
    expect(TYPES.map((type) => borders(type, 'road'))).toEqual([0, 0, 8]);
  });

  it('makes one car park of the middle of a block: the lanes meet, the bays lie at the walls', () => {
    let parked = 0;
    for (const { x, y } of patchesOf('cars')) {
      const cells = block(x, y, 2, 2);
      const cars = cells.flatMap((cell) => planYard(lotOf('commercial'), [cell], (bx, by) => (has(cells, bx, by) ? 'commercial' : 'built')).things).filter(({ prop }) => prop.startsWith('car'));
      parked += cars.length;
      const fromMiddle = [cars.map((car) => Math.abs(car.x - x - 1)), cars.map((car) => Math.abs(car.y - y - 1))];
      expect(Math.max(...fromMiddle.map((away) => Math.min(...away)))).toBeGreaterThan(0.6);
    }
    expect(parked).toBeGreaterThan(20);
  });
});

/** The first corner of each patch behind grown shops that is of this kind. */
const patchesOf = (kind: ShopYard): TileCoord[] => block(3, 3, 11, 5).map(({ x, y }) => ({ x: x * 2, y: y * 2 })).filter(({ x, y }) => shopYardAt(x, y, 4) === kind);

describe('the land behind shops', () => {
  const places = block(0, 0, 44, 44);
  const shares = (level: number) => {
    const counts = new Map<ShopYard, number>();
    for (const { x, y } of places) counts.set(shopYardAt(x, y, level), (counts.get(shopYardAt(x, y, level)) ?? 0) + 1 / places.length);
    return [...counts].sort(([, a], [, b]) => b - a);
  };

  it('is a car park more often than anything else behind young shops, and nothing is more than a third of it behind grown ones', () => {
    const [first, second] = shares(1);
    expect(first[0]).toBe('cars');
    expect(first[1]).toBeGreaterThan(second[1] * 1.5);
    const grown = shares(4);
    expect(grown).toHaveLength(7);
    expect(grown[0][1]).toBeLessThan(1 / 3);
  });

  it('is one place on four tiles, and another one on the next four', () => {
    for (const level of [1, 4]) for (const { x, y } of places) {
      expect(shopYardAt(x, y, level)).toBe(shopYardAt(x - (x % 2), y - (y % 2), level));
      for (const [dx, dy] of [[2, 0], [0, 2]]) expect(shopYardAt(x + dx, y + dy, level)).not.toBe(shopYardAt(x, y, level));
    }
  });

  it('shows what it is on every tile, also on one alone between walls', () => {
    const signs: Record<ShopYard, RegExp> = { cars: /^car-/, solar: /^solar/, pond: /^(pond|yew|seat)$/, market: /^stall/, cafe: /^parasol/, square: /^(fountain|flowerbed|tree-seat|seat)$/, nursery: /^pots/ };
    for (const [kind, sign] of Object.entries(signs) as [ShopYard, RegExp][]) for (const { x, y } of patchesOf(kind)) for (const cell of block(x, y, 2, 2)) {
      expect(names(planYard(lotOf('commercial'), [cell], () => 'built')).filter((name) => sign.test(name)), `${kind} at ${cell.x},${cell.y}`).not.toEqual([]);
    }
  });

  it('stays as it was when the tile beside it is cut off or its shop joins another one', () => {
    const kinds = ['market', 'cafe', 'square', 'nursery', 'pond', 'solar'] as const;
    for (const kind of kinds) for (const { x, y } of patchesOf(kind)) {
      const cells = block(x, y, 2, 2);
      // A tree needs ground behind it, and a trough or an island depends on what lies beyond the lane.
      const onTile = (i: number, left: TileCoord[], beyond: Beyond) => planYard(lotOf('commercial'), left, (bx, by) => (has(cells, bx, by) ? beyond : 'built')).things
        .filter((thing) => left[thing.cell] === cells[i] && !isBorder(thing.prop) && !/^(tree|tree-small|bush|trough)$/.test(thing.prop)).map(({ prop, x: tx, y: ty, way }) => ({ prop, x: tx, y: ty, way }));
      for (const i of [0, 1, 2, 3]) for (const beyond of ['open', 'commercial'] as const) expect(onTile(i, [cells[i]], beyond), `${kind}, tile ${i}`).toEqual(onTile(i, cells, 'open'));
    }
  });
});

describe('the flower trough of a car park', () => {
  it.each(['open', 'residential', 'industrial', 'built', 'road'] as const)('stands clear of the hedge towards %s', (round) => {
    let troughs = 0;
    for (let i = 0; i < 40; i++) {
      const cell = { x: 8 + (i % 20), y: 9 + (i % 7) };
      const yards = [planYard(lotOf('commercial'), [cell], () => round)];
      // The next yard can be the one that closes the edge.
      if (round === 'residential' || round === 'industrial') {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          yards.push(planYard(lotOf(round), [{ x: cell.x + dx, y: cell.y + dy }], (x, y) => (x === cell.x && y === cell.y ? 'commercial' : 'built')));
        }
      }
      const things = yards.flatMap((plan) => plan.things);
      for (const { x, y, way } of things.filter(({ prop }) => prop === 'trough')) {
        troughs++;
        const across = things.filter((thing) => isBorder(thing.prop) && thing.way === way).map((thing) => Math.abs(way === 0 ? thing.y - y : thing.x - x));
        // Half of the trough and half of a hedge.
        for (const away of across) expect(away).toBeGreaterThan(0.06 + 0.06);
      }
    }
    expect(troughs).toBeGreaterThan(5);
  });
});

describe('yardSeen', () => {
  const own = lotOf('residential');
  const cells = block(8, 9, 3, 3);

  it('shows each thing at its place in the map, from every side', () => {
    const plan = planYard(own, cells, () => 'open');
    const placesFrom = (turn: Turn) => yardSeen(plan, turn).things.map(({ prop, x, y }) => {
      const onX = prop.endsWith('-x');
      const { x: cx, y: cy } = turn.corePoint(isBorder(prop) ? { x: x + (onX ? 0.25 : 0), y: y + (onX ? 0 : 0.25) } : { x, y });
      return `${prop.replace(/-[xyeswn]$/, '')} ${cx.toFixed(4)},${cy.toFixed(4)}`;
    }).sort();
    const planned = plan.things.map(({ prop, x, y }) => `${prop} ${x.toFixed(4)},${y.toFixed(4)}`).sort();
    for (const turn of TURNS) expect(placesFrom(turn)).toEqual(planned);
  });

  it('draws what is nearer to the viewer later', () => {
    for (const turn of TURNS) {
      const depths = yardSeen(planYard(own, cells, () => 'built'), turn).things.filter(({ prop }) => !isBorder(prop)).map(({ x, y }) => x + y);
      expect(depths).toEqual([...depths].sort((a, b) => a - b));
    }
  });

  it('draws a hedge or fence before all else on its tile where it stands behind it, and after it where it stands in front', () => {
    const wrong = new Set<string>();
    for (const { own, cells, beyondAt, label } of everyYard()) for (const turn of TURNS) {
      const { things } = yardSeen(planYard(own, cells, beyondAt), turn);
      for (const [i, cell] of cells.entries()) {
        const tile = turn.tile(cell);
        const places = things.filter((thing) => thing.cell === i).map(({ prop, x, y }) => {
          if (!isBorder(prop)) return 'inside';
          // Across its edge a border keeps its place, and along it begins at an end.
          const across = prop.endsWith('-x') ? y - tile.y : x - tile.x;
          return across < 0.5 ? 'behind' : 'before';
        });
        const isRight = places.every((place, at) => at === 0 || ['behind', 'inside', 'before'].indexOf(place) >= ['behind', 'inside', 'before'].indexOf(places[at - 1]));
        if (!isRight) wrong.add(`${label}, side ${turn.direction}: ${places.join()}`);
      }
    }
    expect([...wrong]).toEqual([]);
  });

  it('turns the ground too', () => {
    const plan = planYard(lotOf('commercial'), [{ x: 8, y: 9 }], () => 'built');
    for (const turn of TURNS) for (const [x, y] of yardSeen(plan, turn).flats.flatMap(({ points }) => points)) {
      const at = turn.corePoint({ x, y });
      expect(at.x).toBeGreaterThanOrEqual(8 - 1e-9);
      expect(at.y).toBeLessThanOrEqual(10 + 1e-9);
    }
  });
});

describe('frameOf', () => {
  it('knows on which axis a thing lies and which way a car looks after a turn', () => {
    const seen = (prop: Parameters<typeof frameOf>[0], way: 0 | 1 | 2 | 3) => DIRECTIONS.map((quarters) => frameOf(prop, way, quarters));
    expect(seen('tree', 0)).toEqual(['tree', 'tree', 'tree', 'tree'] satisfies Prop[]);
    expect(seen('pool', 0)).toEqual(['pool-x', 'pool-y', 'pool-x', 'pool-y'] satisfies Prop[]);
    expect(seen('lorry', 1)).toEqual(['lorry-s', 'lorry-w', 'lorry-n', 'lorry-e'] satisfies Prop[]);
  });
});
