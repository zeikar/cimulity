import { describe, expect, it } from 'vitest';
import type { Building } from './Building';
import { buildingCapacity } from './buildingCapacity';
import { TAX, ageStep, buildingTax, isTaxRate } from './taxes';
import type { TaxRate } from './taxes';
import { DAYS_PER_MONTH, ZONE_GROWTH_INTERVAL, buildingUpkeep } from './World';

const RATES = Object.keys(TAX) as TaxRate[];
const SIZES = [1, 2, 3, 4, 5].flatMap((level) => ([0, 1, 2] as const).flatMap((density) => [1, 2].map((w) => ({ level, density, w }))));

const building = ({ level, density, w }: (typeof SIZES)[number], abandoned = false): Building => ({
  id: 1, type: 'commercial', footprint: [{ x: 0, y: 0 }], anchor: { x: 0, y: 0 },
  level, density, age: 0, abandoned, frontage: 'S', structureRect: { x: 0, y: 0, w, h: 1 },
});

describe('buildingTax', () => {
  it('is 24, 30 or 36 a person, half of that without power, and always whole', () => {
    expect(RATES.map((rate) => TAX[rate].perPerson)).toEqual([24, 30, 36]);
    for (const size of SIZES) {
      const b = building(size);
      for (const rate of RATES) {
        const full = buildingCapacity(b) * TAX[rate].perPerson;
        expect(buildingTax(b, rate, true)).toBe(full);
        expect(buildingTax(b, rate, false)).toBe(full / 2);
        expect(Number.isInteger(full / 2)).toBe(true);
      }
    }
  });

  it('is 0 for an abandoned building', () => {
    for (const rate of RATES) for (const powered of [true, false]) expect(buildingTax(building(SIZES[0], true), rate, powered)).toBe(0);
  });

  it('covers the upkeep of every building with power at every rate', () => {
    for (const size of SIZES) for (const rate of RATES) expect(buildingTax(building(size), rate, true)).toBeGreaterThanOrEqual(buildingUpkeep(building(size)));
  });
});

describe('ageStep', () => {
  it('ages buildings by the pace of the rate over any six passes in a row', () => {
    const sum = (rate: TaxRate, from: number) => [0, 1, 2, 3, 4, 5].reduce((age, i) => age + ageStep(rate, from + i), 0);
    for (let from = 1; from <= 12; from++) {
      expect(RATES.map((rate) => sum(rate, from))).toEqual([8, 6, 3]);
      for (const rate of RATES) expect(sum(rate, from)).toBeCloseTo(6 * TAX[rate].pace, 8);
    }
  });

  it('gives no more to a player who takes Low and High in turn, month by month, than Normal does', () => {
    // A choice comes into force at the month's end, before a growth pass on the same tick.
    const ageAfter240 = (turns: readonly TaxRate[]) => Array.from({ length: 240 / ZONE_GROWTH_INTERVAL }, (_, i) => i + 1)
      .reduce((age, pass) => age + ageStep(turns[Math.floor(pass * ZONE_GROWTH_INTERVAL / DAYS_PER_MONTH) % turns.length], pass), 0);
    expect(ageAfter240(['normal'])).toBe(30);
    expect(ageAfter240(['low', 'high'])).toBe(29);
    expect(ageAfter240(['high', 'low'])).toBe(26);
  });
});

describe('isTaxRate', () => {
  it('knows the three rates and nothing else', () => {
    expect(RATES.every(isTaxRate)).toBe(true);
    for (const other of ['', 'High', 'toString', 1, null, undefined, {}, ['low']]) expect(isTaxRate(other)).toBe(false);
  });
});
