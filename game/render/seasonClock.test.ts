import { describe, expect, it } from 'vitest';
import { HOUR_SECONDS, START_HOUR } from './dayClock';
import { PACE } from './life/LifeRenderer';
import { SEASON_HOURS, SeasonClock, seasonAt } from './seasonClock';
import { SEASONS } from './visuals/style/seasons';

const still = (season: string) => ({ from: season, to: season, t: 0 });

describe('seasonAt', () => {
  it('stands for two thirds of a season and is on its way for the rest', () => {
    SEASONS.forEach((season, i) => {
      for (const part of [0, 0.3, 0.66]) expect(seasonAt(i + part)).toEqual(still(season));
      const half = seasonAt(i + 5 / 6);
      expect(half).toMatchObject({ from: season, to: SEASONS[(i + 1) % 4] });
      expect(half.t).toBeCloseTo(0.5);
      // It ends where the next season begins.
      expect(seasonAt(i + 1 - 1e-9).t).toBeCloseTo(1);
      expect(seasonAt(i + 1)).toEqual(still(SEASONS[(i + 1) % 4]));
    });
  });
});

describe('SeasonClock', () => {
  it('opens in the season of the month: a new city in spring', () => {
    expect(Array.from({ length: 12 }, (_, i) => seasonAt(SeasonClock.ofMonth(i + 1)))).toEqual(SEASONS.flatMap((season) => Array(3).fill(still(season))));
  });

  it('takes 18:20 a year at 1x and 11:28 at 3x, and stands while paused', () => {
    for (const [speed, seconds] of [[1, 1100], [3, 687.5]]) {
      const clock = new SeasonClock();
      clock.year = 1.2;
      for (let i = 0; i < seconds * 10; i++) clock.step(0.1, PACE[speed]);
      expect(clock.year).toBeCloseTo(1.2, 4);
      clock.step(seconds / 4, PACE[speed]);
      expect(clock.year).toBeCloseTo(2.2, 4);
      clock.step(100, PACE[0]);
      expect(clock.year).toBeCloseTo(2.2, 4);
    }
  });

  it('shows a new city its first autumn by day, and its first winter in the evening', () => {
    const at = (year: number) => { const hours = (year - SeasonClock.ofMonth(1)) * SEASON_HOURS; return [(START_HOUR + hours) % 24, hours * HOUR_SECONDS]; };
    const [autumn, snow, white, thaw] = [2, 3 - 1 / 3, 3, 4 - 1 / 3].map(at);
    expect(autumn[0]).toBeCloseTo(6);
    expect(snow[0]).toBeCloseTo(13.33, 1);
    expect(snow[1]).toBeCloseTo(733, 0);
    expect(white[0]).toBeCloseTo(17);
    expect(thaw[0]).toBeCloseTo(0.33, 1);
  });

  it('runs to a choice in 2 s from everywhere, also while paused, the shorter way and in small steps, and stays', () => {
    for (let from = 0; from < 4; from += 0.23) for (const choice of SEASONS) {
      const clock = new SeasonClock();
      clock.year = from;
      const turned = () => Math.floor(clock.year) + seasonAt(clock.year).t;
      let before = turned();
      clock.choose(choice);
      let way = 0;
      for (let i = 0; i < 121; i++) {
        clock.step(1 / 60, 0);
        const step = Math.abs(turned() - before);
        before = turned();
        // At most two passages in 120 frames, and never a jump.
        expect(Math.min(step, 4 - step)).toBeLessThanOrEqual(2 / 120 + 1e-6);
        way += Math.min(step, 4 - step);
      }
      expect(seasonAt(clock.year)).toEqual(still(choice));
      expect(way).toBeLessThanOrEqual(2 + 1e-6);
      const there = clock.year;
      clock.step(1000, 1);
      expect(clock.year).toBe(there);
    }
  });

  it('knows on the way that it runs back', () => {
    const clock = new SeasonClock();
    clock.year = 3;
    for (const [choice, isBack] of [['autumn', true], ['winter', false], ['spring', false]] as const) {
      clock.choose(choice);
      clock.step(1, 0);
      expect(clock.isBack).toBe(isBack);
      clock.step(1.1, 0);
      expect(clock.isBack).toBe(false);
    }
  });

  it('is there at once if asked, and goes on from the held season', () => {
    const clock = new SeasonClock();
    clock.choose('winter', true);
    expect(seasonAt(clock.year)).toEqual(still('winter'));
    clock.choose('passes');
    clock.step(SEASON_HOURS * HOUR_SECONDS, 1);
    expect(seasonAt(clock.year)).toEqual(still('spring'));
  });
});
