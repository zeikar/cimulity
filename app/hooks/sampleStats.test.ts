import { describe, expect, it } from 'vitest';
import { STATS_HISTORY_CAPACITY, StatsSample, nextHistory } from './sampleStats';

const s = (tick: number, population = 0, money = 0, happiness = 0, congestion = 0, unemploymentRate = 0): StatsSample => ({
  tick,
  population,
  pastGoals: false, fewServices: false, landHolds: false,
  money,
  happiness,
  congestion,
  unemploymentRate,
  slowed: false, lack: null, wanted: [],
});

describe('nextHistory', () => {
  it('empty prev → single-element array containing next', () => {
    const result = nextHistory([], s(1, 100, 500, 0.5));
    expect(result).toEqual([s(1, 100, 500, 0.5)]);
  });

  it('strictly-increasing ticks append in order', () => {
    const a = s(1, 10, 100, 0.1);
    const b = s(2, 20, 200, 0.2);
    const c = s(3, 30, 300, 0.3);
    const result = nextHistory(nextHistory([a], b), c);
    expect(result).toEqual([a, b, c]);
  });

  it('same-tick call REPLACES last element (length unchanged, values updated)', () => {
    // Simulates the paused tool-spend scenario: money is spent and happiness
    // changes without the tick advancing.
    const initial = s(5, 100, 1000, 0.6, 0.1, 0.10);
    const updated = s(5, 100, 800, 0.55, 0.2, 0.30); // same tick, less money, slightly lower happiness, higher congestion, higher unemployment
    const prev = [s(1), s(3), initial];
    const result = nextHistory(prev, updated);

    expect(result.length).toBe(3);
    expect(result[result.length - 1]).toEqual(updated);
    expect(result[result.length - 1]).not.toEqual(initial);
    expect(result[result.length - 1].unemploymentRate).toBe(0.30);
  });

  it('starts again when the tick goes back', () => {
    const reset = s(0, 0, 10_000, 0.5);
    expect(nextHistory([s(4), s(5)], reset)).toEqual([reset]);
  });

  it('appending past capacity drops oldest and keeps newest capacity items', () => {
    const capacity = 5;
    let history: readonly StatsSample[] = [];
    // Fill beyond capacity
    for (let t = 1; t <= capacity + 3; t++) {
      history = nextHistory(history, s(t, t * 10), capacity);
    }
    expect(history.length).toBe(capacity);
    // Oldest (tick 1..3) should be gone; newest (tick 4..8) should remain.
    expect(history[0].tick).toBe(4);
    expect(history[history.length - 1].tick).toBe(8);
  });

  it('prev is never mutated', () => {
    const prev = [s(1, 10, 100, 0.1), s(2, 20, 200, 0.2)];
    const originalPrev = prev.map((x) => ({ ...x }));

    // Append path
    nextHistory(prev, s(3));
    expect(prev).toEqual(originalPrev);

    // Replace path (same tick)
    nextHistory(prev, s(2, 99, 99, 0.99));
    expect(prev).toEqual(originalPrev);
  });

  it('STATS_HISTORY_CAPACITY is 240', () => {
    expect(STATS_HISTORY_CAPACITY).toBe(240);
  });

  it('default capacity is STATS_HISTORY_CAPACITY', () => {
    // Fill to exactly capacity using default, then add one more — oldest drops.
    let history: readonly StatsSample[] = [];
    for (let t = 1; t <= STATS_HISTORY_CAPACITY + 1; t++) {
      history = nextHistory(history, s(t));
    }
    expect(history.length).toBe(STATS_HISTORY_CAPACITY);
    expect(history[0].tick).toBe(2);
    expect(history[history.length - 1].tick).toBe(STATS_HISTORY_CAPACITY + 1);
  });
});
