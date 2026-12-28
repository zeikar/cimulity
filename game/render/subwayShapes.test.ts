import { describe, expect, it } from 'vitest';
import { screenToTileRaw } from './IsoTransform';
import type { StopDrawing } from './busStopShapes';
import { roadAutoTile } from './roadAutoTile';
import { dashes, entranceShapes, trainAt } from './subwayShapes';
import { Turn } from './turn';
import { SUBWAY } from './visuals/style/buildingColors';
import { LAMPLIGHT } from './visuals/style/daylight';

const AT = { x: 6, y: 9 };
type Step = readonly [number, number];
const [N, E, S, W]: Step[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

describe('entranceShapes', () => {
  const entrance = (roads: readonly Step[], hasPower = false) =>
    entranceShapes(roadAutoTile((dx, dy) => roads.some(([x, y]) => x === dx && y === dy)), AT, () => 0, hasPower);
  const signs = ({ far, near }: StopDrawing) => [...far, ...near].filter(({ color, points, lit }) => color === SUBWAY.line && points.length === 4 && !lit
    && points[0].y === points[1].y).length;

  it('is a stair with a sign on both pavements of a street, one on the closed side of a tee, and else only the sign', () => {
    for (const roads of [[N, S], [E, W]]) {
      const drawing = entrance(roads);
      expect([signs(drawing), drawing.near.length, drawing.shadow.length]).toEqual([2, drawing.far.length, 2]);
    }
    for (const [roads, closed] of [[[E, S, W], 'far'], [[N, E, S], 'far'], [[N, E, W], 'near'], [[N, S, W], 'near']] as const) {
      const drawing = entrance(roads);
      expect([signs(drawing), drawing[closed === 'far' ? 'near' : 'far'], drawing.shadow.length]).toEqual([1, [], 1]);
    }
    const stair = entrance([N, S]).far.length;
    for (const roads of [[N, E, S, W], [N, E], [E, S], [S, W], [N, W], [N], []]) {
      const drawing = entrance(roads);
      expect([signs(drawing), drawing.near, drawing.shadow]).toEqual([1, [], []]);
      expect(drawing.far.length).toBeLessThan(stair);
    }
  });

  it('stands on the same pavement from every side', () => {
    for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, 24, 24);
      const at = turn.tile(AT);
      const isRoad = (dx: number, dy: number) => { const { x, y } = turn.coreTile({ x: at.x + dx, y: at.y + dy }); return (y === AT.y && Math.abs(x - AT.x) < 2) || (x === AT.x && y === AT.y + 1); };
      const { far, near } = entranceShapes(roadAutoTile(isRoad), at, () => 0, false);
      const slab = [...far, ...near][0].points.map(({ x, y }) => turn.corePoint(screenToTileRaw(x, y)));
      // The road leaves to the south, so it is always the northern one.
      for (const { y } of slab) expect(y - AT.y).toBeLessThan(0.148);
    }
  });

  it('has snow on every roof in winter', () => {
    const { far, near } = entrance([N, S]);
    expect([far, near].map((shapes) => shapes.filter(({ snow }) => snow !== undefined).length)).toEqual([1, 1]);
  });

  it('shines only with power', () => {
    const lights = ({ far, near }: StopDrawing) => [...far, ...near].filter(({ lit, lamp }) => lit === true || lamp !== undefined);
    expect(lights(entrance([N, S]))).toEqual([]);
    expect(lights(entrance([N, S], true)).filter(({ color }) => color === LAMPLIGHT).length).toBeGreaterThanOrEqual(2);
    expect(lights(entrance([N, E, S, W], true)).length).toBeGreaterThan(0);
  });
});

describe('trainAt', () => {
  it('waits at the first end, goes to the other, waits there and comes back', () => {
    // 6 tiles take 2 seconds, and each halt 1.
    expect([0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 5, 6, 6.5].map((seconds) => trainAt(6, seconds))).toEqual([0, 0, 0, 1.5, 3, 6, 6, 6, 3, 0, 0]);
  });

  it('never leaves its tunnel, however short, and never jumps', () => {
    for (const tiles of [1, 5, 40]) {
      let last = trainAt(tiles, 0);
      for (let seconds = 0; seconds < 60; seconds += 0.05) {
        const at = trainAt(tiles, seconds);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(at).toBeLessThanOrEqual(tiles);
        expect(Math.abs(at - last)).toBeLessThan(0.151);
        last = at;
      }
    }
  });
});

describe('dashes', () => {
  const lengthOf = (points: { x: number; y: number }[]) => points.slice(1).reduce((sum, { x, y }, i) => sum + Math.hypot(x - points[i].x, y - points[i].y), 0);

  it('begins with a dash and leaves gaps as long as the dashes', () => {
    expect(dashes([{ x: 0, y: 0 }, { x: 25, y: 0 }], 5)).toEqual([[{ x: 0, y: 0 }, { x: 5, y: 0 }], [{ x: 10, y: 0 }, { x: 15, y: 0 }], [{ x: 20, y: 0 }, { x: 25, y: 0 }]]);
    expect(dashes([{ x: 0, y: 0 }, { x: 18, y: 0 }], 5)).toHaveLength(2);
  });

  it('goes round corners', () => {
    const round = dashes([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 20 }], 6);
    expect(round).toEqual([[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }], [{ x: 4, y: 8 }, { x: 4, y: 14 }]]);
    for (const dash of round) expect(lengthOf(dash)).toBe(6);
  });

  it('is nothing on a way without length', () => {
    expect(dashes([{ x: 1, y: 1 }], 5)).toEqual([]);
  });
});
