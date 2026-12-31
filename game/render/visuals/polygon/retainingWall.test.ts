import { describe, expect, it } from 'vitest';
import { ELEVATION_HEIGHT } from '@/game/core/Terrain';
import type { BuildingType } from '@/game/core/Building';
import { horizonAt } from '@/game/render/horizon';
import { ISO_CONFIG, polygonContains, tileToScreenWithHeight } from '@/game/render/IsoTransform';
import { LOT_SIDES, type LotEdge, type LotSide } from '@/game/render/lotRelief';
import { BANK, WALL_STONE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import type { Point } from './massingGeometry';
import { lotWalls, type LotWalls } from './retainingWall';

const TILE = { x: 5, y: 5 };
const side = (name: LotSide['name']) => LOT_SIDES.find((one) => one.name === name)!;
const edge = (name: LotSide['name'], outer: [number, number], more: Partial<LotEdge> = {}): LotEdge =>
  ({ tile: TILE, side: side(name), outer, beyond: 'open', joins: [false, false], door: null, ...more });
/** Walls of a lot of one tile with its floor at 5. */
const walls = (type: BuildingType, edges: LotEdge[], ground = 3, horizon: Point[] | null = null): LotWalls =>
  lotWalls({ pad: 5, edges, horizon }, type, () => ground, () => true, (tile) => tile);
const shapesOf = ({ parts }: LotWalls) => parts.flatMap(({ shapes }) => shapes);
const pointsOf = (drawn: LotWalls) => shapesOf(drawn).flatMap(({ points }) => points);
const plantsOf = ({ parts }: LotWalls) => parts.flatMap(({ plants }) => plants);
const corner = (x: number, y: number, height: number) => tileToScreenWithHeight({ x, y }, height);
const near = ({ x, y }: Point) => ({ x: expect.closeTo(x, 3), y: expect.closeTo(y, 3) });

const TYPES = ['residential', 'commercial', 'industrial'] as const;
const GREENS: readonly number[] = [BANK.sun, BANK.shade];

describe('the wall below a floor', () => {
  it.each(TYPES)('closes the whole gap down to the ground, sloping or not (%s)', (type) => {
    for (const beyond of ['open', 'street'] as const) {
      const faces = shapesOf(lotWalls({ pad: 5, edges: [edge('SW', [3, 4], { beyond })], horizon: null }, type, (vx) => vx - 2, () => true, (tile) => tile)).filter(({ line }) => line === undefined);
      // In the bank of a home on open land the ends look out from its stones.
      if (type !== 'residential' || beyond === 'street') expect(faces[0].points).toEqual([corner(5, 6, 5), corner(6, 6, 5), corner(6, 6, 4), corner(5, 6, 3)].map(near));
      for (let t = 0.02; t < 1; t += 0.06) for (let up = 0.03; up < 1; up += 0.05) {
        const place = corner(5 + t, 6, 3 + t + up * (2 - t));
        expect(faces.some(({ points }) => polygonContains(points, place)), `${beyond} ${t} ${up}`).toBe(true);
      }
    }
  });

  it('leaves the stones of the next bank in sight, over which it can be drawn', () => {
    const joined = shapesOf(walls('residential', [edge('SW', [3, 3], { joins: [true, true] })])).filter(({ line }) => line === undefined);
    // Its foot stands out 0.408 tiles, and its stones are 1.2 steps high.
    for (const x of [6.05, 6.2, 6.35]) for (const height of [3.2, 3.7, 4.2]) expect(joined.some(({ points }) => polygonContains(points, corner(x, 6.408, height))), `${x} ${height}`).toBe(false);
  });

  it('has a green bank below homes, and only light-topped stone below shops and plants', () => {
    const colors = (type: BuildingType) => new Set(shapesOf(walls(type, [edge('SW', [3, 3])])).map(({ color }) => color));
    expect(GREENS.some((green) => colors('residential').has(green))).toBe(true);
    for (const type of ['commercial', 'industrial'] as const) {
      expect(GREENS.some((green) => colors(type).has(green))).toBe(false);
      expect(colors(type)).toContain(WALL_STONE.cap);
    }
  });

  it('has a line down a bank where it ends or turns, and none where it goes on', () => {
    const upright = (joins: LotEdge['joins']) => shapesOf(walls('residential', [edge('SW', [3, 3], { beyond: 'street', joins })]))
      .filter(({ line, points: [a, b] }) => line !== undefined && Math.abs(a.x - b.x) < 10).map(({ points: [a, b] }) => ({ x: Math.round(a.x - corner(5, 6, 3).x), long: Math.abs(a.y - b.y) }));
    /** Px at each end: along the stone, and on along the grass up to the floor. */
    const long = (joins: LotEdge['joins'], x: number) => upright(joins).filter((one) => one.x === x).reduce((sum, one) => sum + one.long, 0);
    expect(upright([true, true])).toEqual([]);
    expect(new Set(upright([true, false]).map(({ x }) => x))).toEqual(new Set([32]));
    expect(new Set(upright([false, false]).map(({ x }) => x))).toEqual(new Set([0, 32]));
    for (const x of [0, 32]) expect(Math.abs(long([false, false], x) - 2 * ELEVATION_HEIGHT)).toBeLessThan(2.5);
  });

  it('is of stone up to 60 percent of a bank, at its end too, and of none where that is half a step high', () => {
    const FACE = inShade(WALL_STONE.base, 0.82), END = inShade(WALL_STONE.base, LIGHT.right);
    /** Px on the screen from the foot up, of the face and of the end that looks to the right. */
    const stone = (ground: number, beyond: LotEdge['beyond']) => [FACE, END].map((tone) => {
      const stones = shapesOf(walls('residential', [edge('SW', [ground, ground], { beyond })], ground)).filter(({ color, line }) => line === undefined && color === tone);
      return Math.max(0, ...stones.map(({ points: [a, , , b] }) => b.y - a.y));
    });
    for (const beyond of ['open', 'street'] as const) {
      expect(stone(4.5, beyond)).toEqual([0, 0]);
      const [face, end] = stone(3, beyond);
      expect(Math.abs(face - 0.6 * 2 * ELEVATION_HEIGHT)).toBeLessThan(1);
      // At a street it lies on the edge of the lot and has none.
      expect(Math.abs(end - (beyond === 'open' ? 0.6 * 2 * ELEVATION_HEIGHT : 0))).toBeLessThan(1);
    }
  });

  it('is never bare below shops and plants from a step and a half on', () => {
    const green: number[] = [BANK.leaf, BANK.leafLight];
    for (const type of ['commercial', 'industrial'] as const) for (const beyond of ['street', 'open', 'commercial'] as const) for (let x = 0; x < 20; x++) {
      const drawn = lotWalls({ pad: 5, edges: [edge('SW', [3.5, 3.5], { beyond })], horizon: null }, type, () => 3.5, () => true, () => ({ x, y: 0 }));
      expect(shapesOf(drawn).some(({ color }) => green.includes(color)), `${type} ${beyond} ${x}`).toBe(true);
    }
    // And bushes at its foot where no one walks.
    const planted = (beyond: LotEdge['beyond']) => [0, 1, 2, 3].flatMap((x) => plantsOf(lotWalls({ pad: 5, edges: [edge('SW', [3, 3], { beyond })], horizon: null }, 'industrial', () => 3, () => true, () => ({ x, y: 0 }))));
    expect(planted('open').length).toBeGreaterThan(3);
    expect(planted('street')).toEqual([]);
  });

  it('leaves its lot only as a bank of homes on open land', () => {
    /** Lowest place that is drawn, against the foot of the wall on the edge of the lot itself. */
    const beyond = (type: BuildingType, next: LotEdge['beyond']) =>
      Math.max(...pointsOf(walls(type, [edge('SW', [3, 3], { beyond: next })])).map(({ x, y }) => y - (corner(5, 6, 3).y + (x - corner(5, 6, 3).x) / 2)));
    expect(beyond('residential', 'open')).toBeGreaterThan(5);
    for (const [type, next] of [['residential', 'street'], ['residential', 'commercial'], ['residential', 'other'], ['commercial', 'open'], ['industrial', 'open']] as const) expect(beyond(type, next)).toBeLessThan(1);
  });

  it('stops where the ground reaches the floor half way along', () => {
    const middle = corner(5.5, 6, 5).x;
    const xs = (outer: [number, number]) => pointsOf(walls('commercial', [edge('SW', outer)])).map(({ x }) => x);
    // The stones along its top are 1.6 px deep on the screen.
    expect(Math.max(...xs([3, 7]))).toBeLessThan(middle + 2);
    expect(Math.min(...xs([7, 3]))).toBeCloseTo(middle, 3);
  });

  it('is not drawn on a side that looks away, but for the stones along its top', () => {
    // In the middle of a longer wall: the end of a bank looks out from behind its lot.
    expect(shapesOf(walls('residential', [edge('NW', [3, 3], { joins: [true, true] }), edge('NE', [3, 3], { joins: [true, true] })]))).toEqual([]);
    const [top, ...more] = shapesOf(walls('commercial', [edge('NE', [3, 3])]));
    expect(top.color).toBe(WALL_STONE.cap);
    expect(more).toEqual([]);
  });

  it('casts a shadow to the left on the lower ground, as long as it is high', () => {
    const shadow = (name: LotSide['name'], height: number) => walls('commercial', [edge(name, [height, height])]).shadows;
    expect(shadow('SE', 3)).toEqual([]);
    const wide = ([points]: Point[][]) => Math.max(...points.map(({ x }) => x)) - Math.min(...points.map(({ x }) => x));
    expect(wide(shadow('SW', 3)) - 32).toBeCloseTo(2 * (wide(shadow('SW', 4)) - 32), 5);
  });

  it('goes round a corner between two banks, where that is open too', () => {
    const covers = (names: LotSide['name'][], isOpen: boolean) => {
      const drawn = lotWalls({ pad: 5, edges: names.map((name) => edge(name, [3, 3])), horizon: null }, 'residential', () => 3, () => isOpen, (tile) => tile);
      // On the ground straight before the corner.
      return shapesOf(drawn).some(({ points, line }) => line === undefined && polygonContains(points, corner(6.1, 6.1, 3)));
    };
    expect([covers(['SW'], true), covers(['SE'], true), covers(['SW', 'SE'], true), covers(['SW', 'SE'], false)]).toEqual([false, false, true, false]);
  });
});

describe('the end of a bank', () => {
  const CORNERS = [corner(5, 5, 5), corner(6, 5, 5), corner(6, 6, 5), corner(5, 6, 5)];
  const at = (point: Point, end: Point) => Math.hypot(point.x - end.x, point.y - end.y) < 0.01;
  /** Colours of the grass that goes out from each corner of the floor, and not along a side. */
  const fans = (...names: LotSide['name'][]) => {
    const grass = shapesOf(walls('residential', names.map((name) => edge(name, [3, 3])))).filter(({ color, line }) => line === undefined && GREENS.includes(color));
    return CORNERS.map((end) => grass.filter(({ points }) => at(points[0], end) && CORNERS.filter((other) => points.some((point) => at(point, other))).length === 1).map(({ color }) => color));
  };

  it('is seen only where it looks to the front, in the light of the side to which it looks', () => {
    expect(fans('SW')).toEqual([[], [], [BANK.sun], []]);
    expect(fans('SE')).toEqual([[], [], [BANK.shade], []]);
  });

  it('is in the sun all round the right corner of the lot, and in the shade round the left one', () => {
    expect(fans('SE', 'NE')[1]).toEqual([BANK.sun, BANK.sun]);
    expect(fans('SW', 'NW')[3]).toEqual([BANK.shade, BANK.shade]);
    expect(new Set(fans('SW', 'SE')[2])).toEqual(new Set([BANK.sun, BANK.shade]));
  });
});

describe('the wall above a floor', () => {
  it('holds back open ground, but the wall below the next lot is drawn by that one', () => {
    for (const type of TYPES) {
      expect(shapesOf(walls(type, [edge('NW', [6, 6])])).length).toBeGreaterThan(1);
      expect(shapesOf(walls(type, [edge('NW', [6, 6], { beyond: 'residential' })]))).toEqual([]);
    }
  });

  it('casts a shadow to the left on the floor only on the side the light comes from, and none where the hill is no higher', () => {
    const shadow = (name: LotSide['name'], outer: [number, number]) => walls('commercial', [edge(name, outer)]).shadows;
    expect(shadow('NW', [7, 7])).toEqual([]);
    const [points] = shadow('NE', [5, 7]);
    // Along the edge on the floor, and away from it only at the end where the hill rises.
    expect(points.slice(0, 2)).toEqual([corner(5, 5, 5), corner(6, 5, 5)].map(near));
    expect(points[3]).toEqual(near(points[0]));
    expect(points[2].x).toBeLessThan(points[1].x);
  });

  it('does not hang down over the floor where the ground beyond falls below it half way along', () => {
    const [from, to] = [corner(5, 5, 5), corner(6, 5, 5)];
    const below = ({ x, y }: Point) => y - from.y - ((x - from.x) / (to.x - from.x)) * (to.y - from.y);
    // A bank leans that far into its lot. The fall itself is 24 px.
    for (const type of TYPES) expect(Math.max(...pointsOf(walls(type, [edge('NE', [3, 7], { beyond: 'street' })])).map(below)), type).toBeLessThan(6);
  });

  it('is hidden on a front side, where the rise itself is seen', () => {
    expect(walls('commercial', [edge('SE', [6, 6])]).parts.flatMap(({ shapes }) => shapes)).toEqual([]);
  });
});

describe('a high wall', () => {
  // Floors two steps above and below their street back to back.
  const between = (type: BuildingType, below: BuildingType, height: number) => walls(type, [edge('SW', [5 - height, 5 - height], { beyond: below })]);
  /** Px above the foot on the left. */
  const ledges = (drawn: LotWalls, height: number) => new Set(plantsOf(drawn).map(({ at: { x, y } }) => {
    // A ledge stands out a little, which is down on the screen, too.
    const foot = corner(5, 6, 5 - height);
    return Math.round((foot.y + (x - foot.x) / 2 - y) / ELEVATION_HEIGHT);
  }));

  it.each(TYPES)('has bushes on a ledge half way from three steps on (%s)', (type) => {
    // Bushes are strewn, so over a few places.
    const planted = (height: number) => [0, 1, 2, 3, 4, 5].flatMap((x) => {
      const drawn = lotWalls({ pad: 5, horizon: null, edges: [edge('SW', [5 - height, 5 - height], { beyond: 'commercial' })] }, type, () => 5 - height, () => true, () => ({ x, y: 0 }));
      return [...ledges(drawn, height)];
    });
    expect(planted(2)).toEqual([]);
    expect(planted(4).length).toBeGreaterThan(3);
    expect(planted(4).every((step) => step === 2)).toBe(true);
  });

  it.each(['SE', 'SW'] as const)('stands out over the lower lot below its ledge, and only there, so that the floor is as large as its tile (%s)', (name) => {
    const [a, b] = name === 'SE' ? [corner(6, 6, 1), corner(6, 5, 1)] : [corner(5, 6, 1), corner(6, 6, 1)];
    /** Px on the screen above the foot of the wall on the edge of the lot itself. */
    const up = ({ x, y }: Point) => a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) - y;
    const all = shapesOf(walls('commercial', [edge(name, [1, 1], { beyond: 'commercial' })])).map(({ points }) => points);
    const [lower, upper] = [(points: Point[]) => points.every((p) => up(p) < 1.9 * ELEVATION_HEIGHT), (points: Point[]) => points.every((p) => up(p) > 1.9 * ELEVATION_HEIGHT)].map((is) => all.filter(is).flat());
    // By an eighth of a tile, and not past the ends of the edge.
    expect(Math.min(...lower.map(up))).toBeCloseTo(-0.13 * ISO_CONFIG.TILE_HEIGHT - 0.6, 5);
    expect(Math.min(...lower.map(({ x }) => x))).toBeCloseTo(a.x, 5);
    expect(Math.max(...lower.map(({ x }) => x))).toBeCloseTo(b.x, 5);
    // The upper wall goes up to the edge of the floor all along.
    for (const end of [a, b]) expect(upper.some((p) => Math.abs(p.x - end.x) < 1e-6 && up(p) > 4 * ELEVATION_HEIGHT && up(p) < 4 * ELEVATION_HEIGHT + 2)).toBe(true);
  });

  it('is of stone below the ledge where a shop is the lower one, and green above it for homes', () => {
    /** Px above the foot of the wall of the highest place of each face of grass, but for its leaves. */
    const grass = (below: BuildingType) => shapesOf(between('residential', below, 4)).filter(({ points, color, line }) => points.length === 4 && color === BANK.shade && line === undefined).map(({ points }) =>
      Math.max(...points.map(({ x, y }) => corner(5, 6, 1).y + (x - corner(5, 6, 1).x) / 2 - y)));
    const [ledge, floor] = [2 * ELEVATION_HEIGHT, 4 * ELEVATION_HEIGHT];
    const [lower, upper] = [(up: number) => up < ledge + 6, (up: number) => up > floor - 1];
    for (const below of ['commercial', 'residential'] as const) expect(grass(below).filter(upper).length).toBeGreaterThan(0);
    expect(grass('commercial').every(upper)).toBe(true);
    expect(grass('residential').filter(lower)).toHaveLength(1);
  });
});

describe('the steps to a door', () => {
  const steps = (street: number) => {
    const edges = (door: number | null) => [edge('SW', [street, street], { beyond: 'street', door })];
    return shapesOf(walls('commercial', edges(0.5), street)).length - shapesOf(walls('commercial', edges(null), street)).length;
  };

  it('are there only where there is a drop, a tread and a riser for each 4 px of it', () => {
    expect(steps(5)).toBe(0);
    expect(steps(4.5)).toBe(2 * 2);
    expect(steps(4)).toBe(2 * 3);
    expect(steps(3)).toBe(2 * 6);
  });

  it('start on the street and end on the floor', () => {
    const drawn = shapesOf(walls('commercial', [edge('SW', [4, 4], { beyond: 'street', door: 0.5 })], 4)).slice(-6).flatMap(({ points }) => points);
    const heights = drawn.map(({ x, y }) => { const foot = corner(5, 6, 4); return (foot.y + (x - foot.x) / 2 - y); });
    expect(Math.min(...heights)).toBeCloseTo(-0.8, 3);
    // Three steps of 4 px, each 0.05 of a tile further in.
    expect(Math.max(...heights)).toBeCloseTo(12 + 3 * 0.05 * 32, 3);
  });
});

describe('a rise before a floor', () => {
  // From the left end of the front side up to a step above the floor at its right end.
  const [left, right] = [corner(5, 6, 6), corner(6, 6, 6)];
  const RISE = [{ x: left.x, y: left.y }, { x: right.x, y: right.y }];

  it('hides what is behind it', () => {
    const drawn = walls('commercial', [edge('NW', [7, 7]), edge('SW', [6, 6])], 6, RISE);
    expect(pointsOf(drawn).length).toBeGreaterThan(0);
    for (const { x, y } of pointsOf(drawn)) expect(y).toBeLessThanOrEqual(horizonAt(RISE, x) + 0.1);
  });

  it('ends in a line and bushes on open land, but not where a pavement runs along', () => {
    const { rim } = walls('residential', [edge('SW', [6, 6])], 6, RISE);
    expect(rim.shapes.every(({ line }) => line !== undefined)).toBe(true);
    expect(rim.shapes.length).toBeGreaterThan(0);
    const planted = [0, 1, 2, 3].flatMap((x) => lotWalls({ pad: 5, edges: [edge('SW', [6, 6])], horizon: RISE }, 'residential', () => 6, () => true, () => ({ x, y: 1 })).rim.plants);
    expect(planted.length).toBeGreaterThan(4);
    expect(walls('residential', [edge('SW', [6, 6], { beyond: 'street' })], 6, RISE).rim).toEqual({ shapes: [], plants: [] });
    expect(walls('residential', [edge('SW', [6, 6])], 6).rim).toEqual({ shapes: [], plants: [] });
  });
});

it('stones and bushes are chosen by the place that is given, not by the tile of the picture', () => {
  const at = (tile: Point, seed: Point) => lotWalls({ pad: 5, edges: [{ ...edge('SW', [1, 1], { beyond: 'industrial' }), tile }], horizon: null }, 'commercial', () => 1, () => true, () => seed);
  const moved = (drawn: LotWalls, by: number) => pointsOf(drawn).map(({ x, y }) => near({ x: x + 32 * by, y: y + 16 * by }));
  expect(pointsOf(at({ x: 6, y: 5 }, TILE))).toEqual(moved(at(TILE, TILE), 1));
  expect(pointsOf(at(TILE, { x: 9, y: 2 }))).not.toEqual(moved(at(TILE, TILE), 0));
});
