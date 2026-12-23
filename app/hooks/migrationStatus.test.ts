import { describe, expect, it } from 'vitest';
import { GROWTH_COOLDOWN_INTERVALS } from '@/game/core/growthConstants';
import { homeCooldown, migrationPace } from '@/game/core/migrationPace';
import { migrationStatus } from './migrationStatus';

const city = { happiness: 0.7, monthlyNet: 0, residentialDemand: 0.1, growthBuildingsStanding: true, underfunded: false };

describe('migrationStatus', () => {
  it.each([
    [0, 'move-in -50%', true],
    [0.63, 'move-in -14%', true],
    [0.65, 'move-in -10%', true],
    [0.66, 'move-in -8%', false],
    [0.7, 'move-in +0%', false],
    [0.76, 'move-in +12%', false],
    [1, 'move-in +50%', false],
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
    expect(migrationStatus({ ...city, happiness: 0.3, monthlyNet: -1 })).toEqual({ text: 'move-in +0%', slowed: false });
    expect(migrationStatus({ ...city, happiness: 0.8, monthlyNet: -1 }).text).toBe('move-in +20%');
  });
  it('says nobody is coming when R demand is 0, whatever else is wrong', () => {
    for (const growthBuildingsStanding of [false, true]) for (const underfunded of [false, true]) {
      expect(migrationStatus({ ...city, happiness: 0.3, residentialDemand: 0, growthBuildingsStanding, underfunded })).toEqual({ text: 'no move-ins', slowed: false });
    }
  });
  it('shows the plain score while no home can grow', () => {
    const plain = { text: '0.37', slowed: false };
    expect(migrationStatus({ ...city, happiness: 0.37, growthBuildingsStanding: false })).toEqual(plain);
    expect(migrationStatus({ ...city, happiness: 0.37, underfunded: true })).toEqual(plain);
  });
  it('always fits the 13 characters right of the bar', () => {
    for (let i = 0; i <= 100; i++) expect(migrationStatus({ ...city, happiness: i / 100 }).text.length).toBeLessThanOrEqual(13);
  });
});
