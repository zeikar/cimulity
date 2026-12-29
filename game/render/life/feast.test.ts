import { describe, expect, it } from 'vitest';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { TOWN } from '../../core/milestones';
import { FEAST_SECONDS, FEAST_SWATCHES, HEIGHT, LIFE, drawBalloon, drawRocket, feastFor, isNewYearFeast, launchesOf, placeOf, streetsOf, type Feast } from './feast';
import { QuadWriter } from './quadWriter';

const FEASTS: readonly Feast[] = ['tier', 'people', 'last', 'year'];
type Draw = typeof drawBalloon;
const drawnBy = (draw: (out: QuadWriter) => void) => {
  const out = new QuadWriter(FEAST_SWATCHES);
  draw(out);
  const { positions, uvs } = out.stamp();
  const every = (from: ArrayLike<number>, first: number) => Array.from({ length: from.length / 2 }, (_, i) => from[i * 2 + first]);
  return { quads: out.length, xs: every(positions, 0), ys: every(positions, 1), us: every(uvs, 0), vs: every(uvs, 1) };
};
const fireworks: Draw = (out, n, age, x, y, scale) => drawRocket(out, n, age, x, y, scale, 1);
const middle = (values: readonly number[]) => (Math.min(...values) + Math.max(...values)) / 2;

describe('launchesOf', () => {
  const kindsOf = (feast: Feast, isDay: boolean) => [...new Set(launchesOf(feast, isDay).map(({ kind }) => kind))];

  it('has balloons by day, fireworks at night, and for the last number of people and the new year both by day', () => {
    expect(FEASTS.map((feast) => kindsOf(feast, true))).toEqual([['balloon'], ['balloon'], ['balloon', 'rocket'], ['balloon', 'rocket']]);
    expect(FEASTS.map((feast) => kindsOf(feast, false))).toEqual([['rocket'], ['rocket'], ['rocket'], ['rocket']]);
  });

  it('has 15 to 25 balloons or 8 to 12 rockets for a new tier, one after the other', () => {
    const balloons = launchesOf('tier', true), rockets = launchesOf('tier', false);
    expect(balloons.length).toBeGreaterThanOrEqual(15);
    expect(balloons.length).toBeLessThanOrEqual(25);
    expect(rockets.length).toBeGreaterThanOrEqual(8);
    expect(rockets.length).toBeLessThanOrEqual(12);
    for (const launches of [balloons, rockets]) for (let i = 1; i < launches.length; i++) expect(launches[i].at).toBeGreaterThan(launches[i - 1].at);
  });

  it('lasts about as long as it should', () => {
    for (const feast of FEASTS) for (const isDay of [true, false]) {
      const end = Math.max(...launchesOf(feast, isDay).map(({ kind, at }) => at + LIFE[kind]));
      expect(Math.abs(end - FEAST_SECONDS[feast])).toBeLessThan(2.5);
    }
  });

  it('takes a number of people above a tier, and knows the last one of each map', () => {
    expect([feastFor(null, 64 * 64), feastFor(16_000, 64 * 64), feastFor(40_000, 64 * 64), feastFor(40_000, 96 * 96), feastFor(75_000, 96 * 96)]).toEqual(['tier', 'people', 'last', 'people', 'last']);
  });
});

describe('isNewYearFeast', () => {
  /** Seconds of play at which a city that is opened on `day` has one, in 40 minutes at `speed` days a second. `counted`: the share of them that the frames count. */
  const feasts = (speed: number, day = 0, milestone = TOWN, counted = 1): number[] => {
    const at: number[] = [];
    for (let tick = 1; tick <= 40 * 60 * speed; tick++) {
      const now = tick / speed;
      if (isNewYearFeast(day + tick - 1, day + tick, milestone, (now - (at.at(-1) ?? 0)) * counted, false)) at.push(now);
    }
    return at;
  };

  it('comes at the turn of every year at the first two speeds, and of every second one at the last', () => {
    expect(feasts(1)).toEqual([360, 720, 1080, 1440, 1800, 2160]);
    expect(feasts(2).slice(0, 3)).toEqual([180, 360, 540]);
    expect(feasts(3).slice(0, 3)).toEqual([240, 480, 720]);
  });

  it('misses no year for frames that count a tenth too little', () => {
    for (const speed of [1, 2, 3]) expect(feasts(speed, 0, TOWN, 0.9)).toEqual(feasts(speed));
  });

  it('does not come up when a city is opened just before the new year, nor on opening one just after it', () => {
    expect(feasts(1, 359)[0]).toBe(361);
    expect(feasts(3, 359)[0]).toBeGreaterThan(180);
    expect(feasts(1, 360)[0]).toBe(360);
  });

  it('is for towns only', () => {
    expect(feasts(1, 0, TOWN - 1)).toEqual([]);
    expect(feasts(1, 0, TOWN + 3)).toHaveLength(6);
  });

  it('is not for a city in a blackout', () => {
    expect([true, false].map((blackout) => isNewYearFeast(359, 360, TOWN, 300, blackout))).toEqual([false, true]);
  });

  it('needs only one tick that begins the year, also when a slow frame takes several days at once', () => {
    expect(isNewYearFeast(358, 363, TOWN, 300, false)).toBe(true);
    expect(isNewYearFeast(360, 363, TOWN, 300, false)).toBe(false);
  });
});

it('goes up from the roads that something stands beside', () => {
  const world = new World(12, 12, { regenerate: false });
  for (let x = 0; x < 12; x++) world.getMap().setTile(x, 4, createTile(x, 4, TileType.ROAD));
  expect(streetsOf(world)).toEqual([]);
  world.getStructureMap().addStructure({ type: 'park', anchor: { x: 3, y: 5 }, footprint: [{ x: 3, y: 5 }] });
  world.getStructureMap().addStructure({ type: 'park', anchor: { x: 8, y: 3 }, footprint: [{ x: 8, y: 3 }] });
  expect(streetsOf(world)).toEqual([{ x: 3, y: 4 }, { x: 8, y: 4 }]);
});

describe('placeOf', () => {
  const size = { width: 1440, height: 900 };
  /** A city of streets, 60 px apart. */
  const city = (left: number, top: number, wide = 20, high = 20) => Array.from({ length: wide * high }, (_, i) => ({ x: left + (i % wide) * 60, y: top + Math.floor(i / wide) * 60 }));
  const placesIn = (streets: ReturnType<typeof city>, window = size) => Array.from({ length: 20 }, (_, n) => placeOf(n, streets, window, 0)).map((i) => (i === null ? null : streets[i]));

  it('spreads the feast over the middle of a city that is in the window', () => {
    const at = placesIn(city(150, -100)).map((place) => place!);
    expect(new Set(at.map(({ x, y }) => `${x},${y}`)).size).toBeGreaterThan(15);
    expect(Math.abs(middle(at.map(({ x }) => x)) - 720)).toBeLessThan(120);
    expect(Math.abs(middle(at.map(({ y }) => y)) - 470)).toBeLessThan(100);
  });

  it('stays in the window while the middle of the city is out of it, also on a phone', () => {
    for (const window of [size, { width: 390, height: 844 }]) for (const streets of [city(-1000, -1000), city(window.width - 100, 200), city(-3000, 300, 60, 5)]) {
      for (const place of placesIn(streets, window)) {
        expect(place!.x).toBeGreaterThanOrEqual(0);
        expect(place!.x).toBeLessThanOrEqual(window.width);
        expect(place!.y).toBeGreaterThanOrEqual(0);
        expect(place!.y).toBeLessThanOrEqual(window.height);
      }
    }
  });

  it('is in the middle of a phone, where a burst has little room, though the city has its own at the edge', () => {
    const at = placesIn(city(-540, -100), { width: 390, height: 844 }).map((place) => place!.x);
    expect(Math.abs(middle(at) - 195)).toBeLessThanOrEqual(60);
  });

  it('has no place while nothing of the city is in the window, or there is none', () => {
    expect(placeOf(0, city(2000, 0), size, 0)).toBeNull();
    expect(placeOf(0, [], size, 0)).toBeNull();
  });
});

describe('a balloon and a rocket', () => {
  it('have only colours that their mesh knows', () => {
    // The middle of the first pixel of a colour is where one that is not in the list would be read from, half a pixel before the picture.
    for (const [draw, life] of [[drawBalloon, LIFE.balloon], [fireworks, LIFE.rocket]] as const) for (let n = 0; n < 12; n++) for (let age = 0.1; age < life; age += 0.4) {
      expect(Math.min(...drawnBy((out) => draw(out, n, age, 0, 0, 1)).us)).toBeGreaterThan(0);
    }
  });

  it('a balloon comes out of its street, rises all the time and is gone at the end', () => {
    for (let n = 0; n < 6; n++) {
      const heights = [0.2, 1, 2, 4, 6, 6.9].map((age) => middle(drawnBy((out) => drawBalloon(out, n, age, 500, 300, 1)).ys));
      for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeLessThan(heights[i - 1]);
      expect(heights[0]).toBeGreaterThan(260);
      expect(drawnBy((out) => drawBalloon(out, n, LIFE.balloon, 500, 300, 1)).quads).toBe(0);
    }
  });

  it('a rocket goes up and bursts into 24 to 40 sparks, round and in two colours, that sink and go out', () => {
    for (let n = 0; n < 12; n++) {
      const at = (age: number) => drawnBy((out) => drawRocket(out, n, age, 0, 0, 1, 0));
      expect(middle(at(0.6).ys)).toBeLessThan(middle(at(0.2).ys));
      const burst = at(1.5);
      // Two quads for a spark and two for its line.
      expect(burst.quads / 4).toBeGreaterThanOrEqual(24);
      expect(burst.quads / 4).toBeLessThanOrEqual(40);
      expect(new Set(burst.us).size).toBe(3);
      const [wide, high] = [burst.xs, burst.ys].map((values) => Math.max(...values) - Math.min(...values));
      expect(Math.abs(wide / high - 1)).toBeLessThan(0.05);
      expect(-middle(burst.ys)).toBeGreaterThan(0.8 * HEIGHT);
      expect(middle(at(2).ys)).toBeGreaterThan(middle(at(1.2).ys));
      expect(at(2.45).quads).toBeLessThan(burst.quads);
      expect(at(LIFE.rocket).quads).toBe(0);
    }
  });

  it('lights the air at night only', () => {
    const quads = (glow: number) => drawnBy((out) => drawRocket(out, 1, 1.2, 0, 0, 1, glow)).quads;
    expect(quads(1)).toBeGreaterThan(quads(0));
  });

  it('are larger on a city that is far away', () => {
    for (const draw of [drawBalloon, fireworks]) {
      const [near, far] = [1, 2].map((scale) => { const { xs } = drawnBy((out) => draw(out, 2, 1.3, 0, 0, scale)); return Math.max(...xs) - Math.min(...xs); });
      expect(far).toBeCloseTo(2 * near, 1);
    }
  });

  it('take at most about 600 quads at any moment', () => {
    for (const feast of FEASTS) for (const isDay of [true, false]) {
      const launches = launchesOf(feast, isDay);
      for (let now = 0; now < FEAST_SECONDS[feast]; now += 0.25) {
        const { quads } = drawnBy((out) => {
          for (const { kind, n, at } of launches) if (now >= at) (kind === 'balloon' ? drawBalloon : fireworks)(out, n, now - at, 0, 0, 1);
        });
        expect(quads).toBeLessThan(620);
      }
    }
  });
});
