import { describe, expect, it } from 'vitest';
import { GROWTH_COOLDOWN_INTERVALS } from '@/game/core/growthConstants';
import { homeCooldown, migrationPace } from '@/game/core/migrationPace';
import { TAX } from '@/game/core/taxes';
import { SPELL_TICKS, migrationStatus, slowedLately } from './migrationStatus';
import type { StatsSample } from './sampleStats';

const city = { happiness: 0.7, monthlyNet: 0, residentialDemand: 0.1, growthBuildingsStanding: true, underfunded: false, withoutPower: false, taxPace: 1 };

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
  it.each([
    ['low', 0.7, '33% faster', false],
    ['low', 0.65, '20% faster', true],
    ['high', 0.7, '50% slower', false],
    ['high', 0.95, '25% slower', false],
    ['high', 0.4, '75% slower', true],
  ] as const)('at the %s tax and happiness %f homes fill %s, but only unhappiness counts as slowed', (rate, happiness, text, slowed) => {
    expect(migrationStatus({ ...city, happiness, taxPace: TAX[rate].pace })).toEqual({ text, slowed });
  });
  it('says not now while no home can fill, whatever the happiness', () => {
    const idle = { text: 'not now', slowed: false };
    expect(migrationStatus({ ...city, happiness: 0.3, residentialDemand: 0 })).toEqual(idle);
    expect(migrationStatus({ ...city, happiness: 0.3, growthBuildingsStanding: false })).toEqual(idle);
    expect(migrationStatus({ ...city, happiness: 0.3, underfunded: true })).toEqual(idle);
    expect(migrationStatus({ ...city, happiness: 0.3, withoutPower: true })).toEqual(idle);
  });
});

describe('slowedLately', () => {
  /** Ticks at which the answer changes, with one sample every `step` ticks. `slow` says at which ticks happiness slows homes. */
  const changes = (slow: (tick: number) => boolean, to: number, step = 1) => {
    const samples: StatsSample[] = [];
    const at: number[] = [];
    for (let tick = 0, last = false; tick <= to; tick += step) {
      samples.push({ tick, population: 0, money: 0, happiness: 0, pastGoals: false, fewServices: false, landHolds: false, congestion: 0, unemploymentRate: 0, slowed: slow(tick), lack: null, wanted: [] });
      if (slowedLately(samples) !== last) at.push(tick);
      last = slowedLately(samples);
    }
    return at;
  };

  it('comes when a slowdown has lasted, and goes when it has been over for as long', () => {
    expect(slowedLately([])).toBe(false);
    expect(changes((tick) => tick >= 10 && tick < 110, 200)).toEqual([10 + SPELL_TICKS, 110 + SPELL_TICKS]);
  });

  it('ignores shorter spells of either kind', () => {
    expect(changes((tick) => tick % 40 < SPELL_TICKS, 400)).toEqual([]);
    expect(changes((tick) => tick < 100 || tick % 40 < 20, 240)).toEqual([SPELL_TICKS]);
  });

  it('counts ticks, not samples', () => {
    expect(changes((tick) => tick >= 9 && tick < 108, 200, 3)).toEqual([42, 141]);
  });
});
