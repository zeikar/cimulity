import { describe, expect, it } from 'vitest';
import { screenToTileRaw } from './IsoTransform';
import { SHELTER, busStopShapes, type StopDrawing } from './busStopShapes';
import { roadAutoTile } from './roadAutoTile';
import { Turn, type Direction } from './turn';
import { LAMPLIGHT } from './visuals/style/daylight';

const AT = { x: 6, y: 9 };
const FLAT = () => 0;
type Step = readonly [number, number];
const [N, E, S, W]: Step[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const road = (roads: readonly Step[]) => roadAutoTile((dx, dy) => roads.some(([x, y]) => x === dx && y === dy));
const stop = (roads: readonly Step[], hasPower = false, lift: Parameters<typeof busStopShapes>[2] = FLAT) => busStopShapes(road(roads), AT, lift, hasPower);
/** Where the far and the near shelter stand, by their slabs, which are drawn first. */
const slabs = ({ far, near }: StopDrawing) => [far, near].map((shapes) => shapes.slice(0, 1)
  .map(({ points }) => points.map((point) => screenToTileRaw(point.x, point.y)).map(({ x, y }) => ({ u: x - AT.x, v: y - AT.y }))));

describe('busStopShapes', () => {
  it('has a shelter on both pavements of a straight road', () => {
    for (const roads of [[N, S], [E, W]]) {
      const drawing = stop(roads);
      expect(drawing.far.length).toBeGreaterThan(8);
      expect(drawing.near).toHaveLength(drawing.far.length);
      expect(drawing.shadow).toHaveLength(2);
    }
  });

  it('has one on the closed side of a tee', () => {
    for (const [roads, closed] of [[[E, S, W], 'far'], [[N, E, S], 'far'], [[N, E, W], 'near'], [[N, S, W], 'near']] as const) {
      const drawing = stop(roads);
      expect(drawing[closed].length).toBeGreaterThan(8);
      expect(drawing[closed === 'far' ? 'near' : 'far']).toEqual([]);
      expect(drawing.shadow).toHaveLength(1);
    }
  });

  it('has only a sign, at the back, where no pavement is long enough', () => {
    const shelter = stop([N, S]).far.length;
    for (const roads of [[N, E, S, W], [N, E], [E, S], [S, W], [N, W], [N], [E], [S], [W], []]) {
      const drawing = stop(roads);
      expect(drawing.far.length).toBeGreaterThan(0);
      expect(drawing.far.length).toBeLessThan(shelter);
      expect([drawing.near, drawing.shadow]).toEqual([[], []]);
      const foot = drawing.far[0].points[0];
      const { x, y } = screenToTileRaw(foot.x, foot.y);
      for (const inTile of [x - AT.x, y - AT.y]) expect(inTile).toBeGreaterThan(0.03);
      for (const inTile of [x - AT.x, y - AT.y]) expect(inTile).toBeLessThan(0.14);
    }
  });

  it('keeps to the edge of its pavement, where nobody walks', () => {
    expect(SHELTER.front).toBeLessThan(0.148);
    for (const roads of [[N, S], [E, W]]) {
      const across = roads[0] === N ? 'u' : 'v';
      const [far, near] = slabs(stop(roads));
      for (const corner of far.flat()) expect(corner[across]).toBeLessThan(0.148);
      for (const corner of near.flat()) expect(corner[across]).toBeGreaterThan(1 - 0.148);
      for (const corner of [...far, ...near].flat()) for (const part of [corner.u, corner.v]) expect(Math.abs(part - 0.5)).toBeLessThanOrEqual(0.5);
    }
  });

  it('stands on the same pavements from every side', () => {
    const seen = ([0, 1, 2, 3] as const).map((direction: Direction) => {
      const turn = new Turn(direction, 24, 24);
      const at = turn.tile(AT);
      const isRoad = (dx: number, dy: number) => { const { x, y } = turn.coreTile({ x: at.x + dx, y: at.y + dy }); return y === AT.y && x < AT.x + 2 && x > AT.x - 2 || (x === AT.x && y === AT.y + 1); };
      const { far, near } = busStopShapes(roadAutoTile(isRoad), at, FLAT, false);
      const slab = [...far, ...near][0].points.map((point) => screenToTileRaw(point.x, point.y));
      const middle = turn.corePoint({ x: slab.reduce((sum, { x }) => sum + x, 0) / 4, y: slab.reduce((sum, { y }) => sum + y, 0) / 4 });
      return middle.y;
    });
    // The road leaves to the south, so it is always the northern one.
    for (const y of seen) expect(y).toBeCloseTo(AT.y + 0.0735, 3);
  });

  it('follows the ground', () => {
    const flat = stop([E, W]);
    const up = stop([E, W], false, ({ x }) => 16 * x);
    flat.far.forEach(({ points }, i) => points.forEach((point, j) => {
      expect(up.far[i].points[j].y).toBeLessThan(point.y);
      expect(up.far[i].points[j].x).toBe(point.x);
    }));
    const lifts = flat.far[0].points.map((point, j) => point.y - up.far[0].points[j].y);
    expect(Math.max(...lifts) - Math.min(...lifts)).toBeCloseTo(16 * (0.87 - 0.24));
  });

  it('is lit only with power', () => {
    const lights = ({ far, near }: StopDrawing) => [...far, ...near].filter(({ lit, lamp }) => lit === true || lamp !== undefined);
    expect(lights(stop([N, S]))).toEqual([]);
    expect(lights(stop([N, S], true)).filter(({ color }) => color === LAMPLIGHT)).toHaveLength(2);
    expect(lights(stop([N, S], true)).filter(({ lit }) => lit === true)).toHaveLength(2);
    expect(lights(stop([N, E, S, W], true))).toHaveLength(1);
  });
});
