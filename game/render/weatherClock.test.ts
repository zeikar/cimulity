import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import { DayClock, HOUR_SECONDS } from './dayClock';
import { SeasonClock, seasonAt } from './seasonClock';
import { WeatherClock, snowShare } from './weatherClock';
import { SEASONS, type SeasonNow } from './visuals/style/seasons';

const standing = (season: SeasonNow['from']): SeasonNow => ({ from: season, to: season, t: 0 });

/** What a city sees in `hours` of the time of day. */
function* city(seed: number, hours: number, { pace = 1, seconds = 0.5, season, hour = 8 }: { pace?: number; seconds?: number; season?: SeasonNow; hour?: number } = {}) {
  const weather = new WeatherClock(createRng(seed));
  const [day, year] = [new DayClock(), new SeasonClock()];
  day.hour = hour;
  for (let t = seconds * pace; t < hours * HOUR_SECONDS; t += seconds * pace) {
    for (const clock of [day, year]) clock.step(seconds, pace);
    const now = season ?? seasonAt(year.year);
    weather.step(seconds, pace, day.hour, now);
    yield { t, hour: day.hour, now, cloud: weather.cloud, falling: weather.falling, wet: weather.wet, fog: weather.fog };
  }
}
/** Ten years of 20 cities. */
const all = Array.from({ length: 20 }, (_, seed) => [...city(seed, 440)]).flat();
const share = (of: (one: (typeof all)[number]) => boolean, among = all) => among.filter(of).length / among.length;

describe('the weather', () => {
  it('is fair for about four fifths of the time', () => {
    const fair = share(({ cloud, fog }) => cloud < 0.1 && fog < 0.1);
    expect(fair).toBeGreaterThan(0.76);
    expect(fair).toBeLessThan(0.86);
  });

  it('brings showers of one or two minutes, half of them after sunset', () => {
    const lengths: number[] = [];
    let dark = 0, since = 0;
    for (let i = 1; i < all.length; i++) {
      if (all[i].cloud > 0 && all[i - 1].cloud === 0) { since = all[i].t; if (all[i].hour > 19.5 || all[i].hour < 4) dark++; }
      if (all[i].cloud === 0 && all[i - 1].cloud > 0 && all[i].t > since) lengths.push(all[i].t - since);
    }
    expect(Math.min(...lengths)).toBeGreaterThan(60);
    expect(Math.max(...lengths)).toBeLessThan(135);
    expect(dark / lengths.length).toBeGreaterThan(0.4);
  });

  it('rains from under a cloud, and leaves the streets wet for a while', () => {
    for (const { falling, cloud } of all) if (falling > 0) expect(cloud).toBeGreaterThan(0);
    const after = share(({ wet, cloud }) => wet > 0.2 && cloud === 0);
    expect(after).toBeGreaterThan(0.02);
  });

  it('never jumps, at any pace', () => {
    let worst = 0;
    for (const pace of [1, 1.6]) for (const seed of [1, 2, 3]) {
      const days = [...city(seed, 200, { pace, seconds: 0.1 })];
      for (const key of ['cloud', 'falling', 'wet', 'fog'] as const) for (let i = 1; i < days.length; i++) worst = Math.max(worst, Math.abs(days[i][key] - days[i - 1][key]));
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('nor when the clock runs to the day through a foggy morning', () => {
    const weather = new WeatherClock(() => 0);
    const autumn = standing('autumn');
    for (let i = 0; i < 700; i++) weather.step(0.1, 1, 2, autumn);
    let last = weather.fog;
    for (let hour = 2; hour < 10.5; hour += 0.4) {
      weather.step(0.1, 1, hour, autumn);
      expect(Math.abs(weather.fog - last)).toBeLessThan(0.02);
      last = weather.fog;
    }
  });

  it('stands still while the game is paused', () => {
    const weather = new WeatherClock(createRng(4));
    for (let i = 0; i < 4000 && weather.falling < 0.3; i++) weather.step(0.5, 1, 12, standing('spring'));
    const before = { ...weather };
    for (let i = 0; i < 100; i++) weather.step(1, 0, 12, standing('spring'));
    expect({ ...weather }).toEqual(before);
  });

  it('is fair for more than a minute after a city was opened, at any hour, season and speed', () => {
    for (const pace of [1, 1.6]) for (const hour of [0, 2.9, 3.3, 5, 8, 19]) for (const season of SEASONS) for (let seed = 0; seed < 10; seed++) {
      for (const { cloud, fog } of city(seed, (60 * pace) / HOUR_SECONDS, { pace, season: standing(season), hour })) expect(cloud + fog).toBe(0);
    }
  });

  it('has fog in the early morning, and most in autumn', () => {
    for (const { fog, hour } of all) if (fog > 0) expect(hour > 3 && hour < 9).toBe(true);
    const foggy = (season: SeasonNow['from']) => share(({ fog }) => fog > 0.1, Array.from({ length: 12 }, (_, seed) => [...city(seed, 240, { season: standing(season) })]).flat());
    for (const season of ['spring', 'summer', 'winter'] as const) expect(foggy('autumn')).toBeGreaterThan(1.5 * foggy(season));
  });

  it('lifts after a while where the player holds the night at an hour of fog', () => {
    const weather = new WeatherClock(() => 0);
    const autumn = standing('autumn');
    for (let hour = -2; hour < 4.4; hour += 0.1 / HOUR_SECONDS) weather.step(0.1, 1, hour, autumn);
    let foggy = 0;
    for (let t = 0; t < 1800; t += 0.1) {
      weather.step(0.1, 1, 4.4, autumn);
      if (weather.fog > 0) foggy += 0.1;
    }
    expect(foggy).toBeGreaterThan(60);
    expect(foggy).toBeLessThan(150);
  });

  it('goes with the morning where the player chooses the day in a paused game', () => {
    const weather = new WeatherClock(() => 0);
    const autumn = standing('autumn');
    for (let hour = -2; hour < 6.4 && (hour < 5 || weather.fog < 0.9); hour += 0.1 / HOUR_SECONDS) weather.step(0.1, 1, hour, autumn);
    expect(weather.fog).toBeGreaterThan(0.5);
    for (let i = 0; i < 150; i++) weather.step(0.1, 0, 10.5, autumn);
    expect(weather.fog).toBe(0);
  });

  it('snows in winter, and the streets stay dry', () => {
    expect([standing('winter'), standing('autumn'), { from: 'autumn', to: 'winter', t: 0.25 } as const].map(snowShare)).toEqual([1, 0, 0.5]);
    const winter = [...city(5, 240, { season: standing('winter') })];
    expect(share(({ falling }) => falling > 0.1, winter)).toBeGreaterThan(0.05);
    expect(share(({ wet }) => wet > 0, winter)).toBe(0);
  });
});
