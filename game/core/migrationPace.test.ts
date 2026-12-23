import { describe, expect, it } from 'vitest';
import { GROWTH_COOLDOWN_INTERVALS } from './growthConstants';
import { EMPTY_CITY_HAPPINESS } from './World';
import { homeCooldown, MIGRATION_PACE_MAX, MIGRATION_PACE_MIN, migrationPace, NEUTRAL_HAPPINESS } from './migrationPace';

const LONGEST_BASE = GROWTH_COOLDOWN_INTERVALS + 6; // stagger() is 0..6

describe('migrationPace', () => {
  it.each([[0, 0.5], [0.45, 0.5], [0.5, 0.6], [0.6, 0.8], [0.7, 1], [0.8, 1.2], [0.95, 1.5], [1, 1.5]])('happiness %f gives pace %f', (h, pace) => {
    expect(migrationPace(h, 0)).toBeCloseTo(pace, 10);
  });
  it('is exactly 1 at neutral, so homes there keep the base cooldown', () => {
    expect(migrationPace(NEUTRAL_HAPPINESS, 0)).toBe(1);
    for (let base = GROWTH_COOLDOWN_INTERVALS; base <= LONGEST_BASE; base++) expect(homeCooldown(base, 1)).toBe(base);
  });
  it('never falls as happiness rises, and never reaches zero', () => {
    let last = 0;
    for (let i = 0; i <= 100; i++) {
      const pace = migrationPace(i / 100, 0);
      expect(pace).toBeGreaterThanOrEqual(Math.max(last, MIGRATION_PACE_MIN));
      expect(pace).toBeLessThanOrEqual(MIGRATION_PACE_MAX);
      last = pace;
    }
    expect(MIGRATION_PACE_MIN).toBeGreaterThan(0);
    expect(migrationPace(EMPTY_CITY_HAPPINESS, 0)).toBeGreaterThan(0);
  });
  it('never slows homes during a deficit, and still speeds them up', () => {
    for (let i = 0; i <= 100; i++) expect(migrationPace(i / 100, -1)).toBe(Math.max(1, migrationPace(i / 100, 0)));
  });
  it('bounds every wait between 5 and 28 growth passes', () => {
    expect(homeCooldown(LONGEST_BASE, MIGRATION_PACE_MIN)).toBe(28);
    expect(homeCooldown(GROWTH_COOLDOWN_INTERVALS, MIGRATION_PACE_MAX)).toBe(5);
  });
});
