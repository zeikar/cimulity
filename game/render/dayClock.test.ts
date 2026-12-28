import { describe, expect, it } from 'vitest';
import { DayClock, START_HOUR } from './dayClock';
import { NOON, daylightAt, type Daylight } from './visuals/style/daylight';

const at = (hour: number) => Object.assign(new DayClock(), { hour });
const channels = (color: number) => [16, 8, 0].map((shift) => (color >> shift) & 255);
/** The largest step of a colour, and how many groups of windows change. */
const change = (a: Daylight, b: Daylight) => [
  Math.max(...(['built', 'shade', 'ground', 'water', 'sky'] as const).flatMap((key) => channels(a[key]).map((c, i) => Math.abs(c - channels(b[key])[i])))),
  a.lamps.filter((on, i) => on !== b.lamps[i]).length,
];

describe('the clock of the day', () => {
  it.each([[1, 600], [1.3, 600 / 1.3], [1.6, 375]])('at a pace of %d takes %d s from one morning to the next', (pace, seconds) => {
    const clock = new DayClock();
    expect(clock.hour).toBe(START_HOUR);
    for (let i = 0; i < 100; i++) clock.step(seconds / 100, pace);
    expect(clock.hour).toBeCloseTo(START_HOUR);
    clock.step(60, 0);
    expect(clock.hour).toBeCloseTo(START_HOUR);
  });

  it.each([
    [10, ['night', 'day', 'passes']], [19.8, ['night', 'day', 'passes']], [6.3, ['night', 'day', 'passes']], [6.5, ['night', 'day', 'passes']], [8, ['night', 'day', 'passes']],
    [21.5, ['day', 'night', 'passes']], [22.4, ['day', 'night', 'passes']], [23.3, ['day', 'night', 'passes']], [23.97, ['day', 'night', 'passes']], [3, ['day', 'night', 'passes']], [5.5, ['day', 'night', 'passes']],
  ])('pressed at %d o\'clock, also while paused, goes without a jump to %j', (hour, order) => {
    const clock = at(hour);
    for (const wanted of order) {
      let light = daylightAt(clock.hour);
      expect(clock.next()).toBe(wanted);
      for (let i = 0; i < 122; i++) {
        clock.step(1 / 60, 0);
        const next = daylightAt(clock.hour);
        const [step, groups] = change(light, next);
        expect(step).toBeLessThanOrEqual(4);
        expect(groups).toBeLessThanOrEqual(2);
        light = next;
      }
      if (wanted !== 'passes') expect(clock.phase).toBe(wanted);
    }
  });

  it('has a whole day left when time passes again after the day was held', () => {
    const clock = at(22.8);
    clock.choose('day');
    for (let i = 0; i < 122; i++) clock.step(1 / 60, 1);
    expect(clock.hour).toBe(10.5);
  });

  it.each([6.5, 8, 10, 16])('from %d o\'clock goes on to the night in which all windows are lit, and holds the light of noon', (hour) => {
    const clock = at(hour);
    let last = hour;
    clock.next();
    for (let i = 0; i < 122; i++) {
      clock.step(1 / 60, 1);
      expect(clock.hour).toBeGreaterThanOrEqual(last);
      last = clock.hour;
    }
    expect(clock.hour).toBe(22.6);
    expect(daylightAt(clock.hour).lamps.every((on) => on === 1)).toBe(true);
    clock.next();
    for (let i = 0; i < 122; i++) clock.step(1 / 60, 1);
    expect(daylightAt(clock.hour)).toEqual(NOON);
  });

  it.each([[90, 72], [36, 27], [18, 18], [1, 1], [0, 0], [30, 0]])('begins a whole day after three quick presses by day, %d and %d frames apart', (toSecond, toThird) => {
    const clock = at(10);
    const run = (frames: number) => { for (let i = 0; i < frames; i++) clock.step(1 / 60, 1); };
    clock.next();
    run(toSecond);
    clock.next();
    run(toThird);
    expect(clock.next()).toBe('passes');
    run(122);
    expect(clock.hour).toBeGreaterThanOrEqual(10);
    expect(clock.hour).toBeLessThan(10.6);
  });

  it('is there at once where nothing may move, and a stored choice is given up by the next press', () => {
    const clock = new DayClock();
    clock.choose('night', true);
    expect(clock.phase).toBe('night');
    clock.step(60, 1);
    expect(clock.hour).toBe(22.6);
    expect(clock.next()).toBe('passes');
  });

  it('says what the button shows', () => {
    expect([8, 18.9, 19, 21.5, 21.6, 3, 5.2, 6.3, 6.4].map((hour) => at(hour).phase)).toEqual(['day', 'day', 'low', 'low', 'night', 'night', 'low', 'low', 'day']);
  });
});
