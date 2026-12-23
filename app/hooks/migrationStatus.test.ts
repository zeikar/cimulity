import { describe, expect, it } from 'vitest';
import { GROWTH_COOLDOWN_INTERVALS } from '@/game/core/growthConstants';
import { homeCooldown, migrationPace } from '@/game/core/migrationPace';
import { migrationStatus } from './migrationStatus';

const city = { happiness: 0.7, monthlyNet: 0, residentialDemand: 0.1, growthBuildingsStanding: true, underfunded: false };

describe('migrationStatus', () => {
  it.each([
    [0, '50% slower', true],
    [0.63, '14% slower', true],
    [0.65, '10% slower', true],
    [0.66, '8% slower', false],
    [0.7, 'at the usual pace', false],
    [0.76, '12% faster', false],
    [1, '50% faster', false],
  ])('happiness %f reads %s', (happiness, text, slowed) => {
    expect(migrationStatus({ ...city, happiness })).toEqual({ text, slowed });
  });
  it('stays silent only about slowdowns of at most one growth pass', () => {
    for (let i = 0; i <= 1000; i++) {
      if (migrationStatus({ ...city, happiness: i / 1000 }).slowed) continue;
      for (let base = GROWTH_COOLDOWN_INTERVALS; base <= GROWTH_COOLDOWN_INTERVALS + 6; base++) {
        expect(homeCooldown(base, migrationPace(i / 1000, 0))).toBeLessThanOrEqual(base + 1);
      }
    }
  });
  it('never reports a slowdown while the city runs a deficit, because there is none', () => {
    expect(migrationStatus({ ...city, happiness: 0.3, monthlyNet: -1 })).toEqual({ text: 'at the usual pace', slowed: false });
    expect(migrationStatus({ ...city, happiness: 0.8, monthlyNet: -1 }).text).toBe('20% faster');
  });
  it('says not now while no home can fill, whatever the happiness', () => {
    const idle = { text: 'not now', slowed: false };
    expect(migrationStatus({ ...city, happiness: 0.3, residentialDemand: 0 })).toEqual(idle);
    expect(migrationStatus({ ...city, happiness: 0.3, growthBuildingsStanding: false })).toEqual(idle);
    expect(migrationStatus({ ...city, happiness: 0.3, underfunded: true })).toEqual(idle);
  });
});
