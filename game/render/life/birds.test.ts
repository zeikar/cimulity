import { describe, expect, it } from 'vitest';
import { tileToScreen } from '../IsoTransform';
import { Turn, type Direction } from '../turn';
import { SUMMER, type Season, type SeasonNow } from '../visuals/style/seasons';
import { Birds, OUTSIDE, flying, type Flock } from './birds';

const VIEW = { left: -400, right: 400, top: 500, bottom: 1100, zoom: 1 };
const held = (season: Season): SeasonNow => ({ from: season, to: season, t: 0 });
const turnTo = (direction: Direction) => new Turn(direction, 64, 64);

/** Every flock of ten minutes, with the way it took over the screen. */
function watch({ season = SUMMER, hour = 12, direction = 0 as Direction, view = VIEW } = {}) {
  const birds = new Birds(), turn = turnTo(direction), dt = 0.1;
  const flocks: { flock: Flock; from: number; way: { x: number; y: number }[] }[] = [];
  for (let t = 0; t < 600; t += dt) {
    birds.step(dt, view, turn, { hour, season });
    const { flock } = birds;
    if (flock === null) continue;
    if (flocks.at(-1)?.flock !== flock) flocks.push({ flock, from: t, way: [] });
    flocks.at(-1)!.way.push(tileToScreen(turn.point(flock.at)));
  }
  return flocks;
}

describe('Birds', () => {
  it('come after a few seconds and then now and again, and fly straight across the window from one edge to another', () => {
    for (const direction of [0, 1, 2, 3] as const) for (const season of ['summer', 'autumn'] as const) {
      const flocks = watch({ direction, season: held(season) });
      expect(flocks[0].from).toBeLessThan(6);
      expect(flocks.length).toBeGreaterThan(6);
      expect(flocks.length).toBeLessThan(25);
      for (const { way } of flocks.slice(0, -1)) {
        const isIn = ({ x, y }: { x: number; y: number }, more = 0) => x > VIEW.left - more && x < VIEW.right + more && y > VIEW.top - more && y < VIEW.bottom + more;
        expect(isIn(way[0])).toBe(false);
        expect(isIn(way[0], OUTSIDE + 10)).toBe(true);
        expect(isIn(way.at(-1)!)).toBe(false);
        // Most of the time in sight.
        expect(way.filter((at) => isIn(at)).length).toBeGreaterThan(way.length * 0.4);
        const middle = Math.min(...way.map(({ x, y }) => Math.hypot(x, y - 800)));
        expect(middle).toBeLessThan(170);
      }
    }
  });

  it('are geese in autumn, all with one way, crows in winter and else gulls', () => {
    const kinds = (season: Season) => [...new Set(watch({ season: held(season) }).map(({ flock }) => flock.kind))];
    expect(['spring', 'summer', 'autumn', 'winter'].map((season) => kinds(season as Season))).toEqual([['gull'], ['gull'], ['goose'], ['crow']]);
    expect(new Set(watch({ season: held('autumn') }).map(({ flock }) => JSON.stringify(flock.dir))).size).toBe(1);
  });

  it('sleep at night and wait while the game is paused', () => {
    expect(watch({ hour: 23 })).toEqual([]);
    expect(watch({ hour: 3 })).toEqual([]);
    const birds = new Birds(), step = (seconds: number) => birds.step(seconds, VIEW, turnTo(0), { hour: 12, season: SUMMER });
    step(6);
    const at = birds.flock!.at;
    step(0);
    expect(birds.flock!.at).toEqual(at);
  });

  it('are gone when the player looks elsewhere', () => {
    const birds = new Birds(), turn = turnTo(0);
    birds.step(6, VIEW, turn, { hour: 12, season: SUMMER });
    const { dir } = birds.flock!, way = tileToScreen(dir);
    const back = { x: -4000 * Math.sign(way.x), y: -4000 * Math.sign(way.y) };
    birds.step(0.1, { left: VIEW.left + back.x, right: VIEW.right + back.x, top: VIEW.top + back.y, bottom: VIEW.bottom + back.y, zoom: 1 }, turn, { hour: 12, season: SUMMER });
    expect(birds.flock).toBeNull();
  });

  it('keep apart, geese in a V, and beat their wings', () => {
    for (const season of ['summer', 'autumn', 'winter'] as const) for (const { flock } of watch({ season: held(season) })) {
      const beats = new Set<number>();
      for (let age = 0; age < 20; age += 0.1) {
        const places = flying({ ...flock, age });
        places.forEach((a, i) => {
          expect(Math.abs(a.beat)).toBeLessThanOrEqual(1);
          for (const b of places.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.2);
        });
        beats.add(Math.round(places[0].beat * 2));
      }
      expect(beats.size).toBeGreaterThanOrEqual(4);
      if (flock.kind !== 'goose') continue;
      const [first, ...others] = flock.birds;
      expect(others.every(({ along }) => along < first.along)).toBe(true);
      // Farther back is farther out.
      for (const side of [1, -1]) {
        const arm = others.filter(({ right }) => Math.sign(right) === side);
        expect(arm.length).toBeGreaterThanOrEqual(3);
        expect(arm.map(({ along }) => along)).toEqual(arm.map(({ along }) => along).sort((a, b) => b - a));
        expect(arm.map(({ right }) => Math.abs(right))).toEqual(arm.map(({ right }) => Math.abs(right)).sort((a, b) => a - b));
      }
    }
  });
});
