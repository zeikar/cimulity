import { describe, expect, it } from 'vitest';
import type { Building } from './Building';
import { buildingCapacity } from './buildingCapacity';
import { TAX, buildingTax } from './taxes';
import type { TaxRate } from './taxes';
import { buildingUpkeep } from './World';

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
