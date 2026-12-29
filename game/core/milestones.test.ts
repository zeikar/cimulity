import { describe, it, expect } from 'vitest';
import { LANDMARKS } from './landmarks';
import { METROPOLIS, MILESTONES, isValidMilestone, missingForGrowth, missingForNext, nextMilestone, peopleToAimFor, requiredMilestone, worksThroughRoad } from './milestones';
import { TileType } from './Tile';
import { isHarbour, isLandmark, isPowerPlant, isStructureType } from './StructureMap';
import type { Structure, StructureType } from './StructureMap';

const ALL_TYPES = (Object.values(TileType) as string[]).filter(isStructureType).filter((type) => !isLandmark(type));
/** Everything but `missing`, of plants every kind. */
const without = (missing: StructureType) => ALL_TYPES.filter((type) => type !== missing && !(missing === 'power_plant' && isPowerPlant(type)));
const LAST = MILESTONES.length - 1;
const HAPPY = 1;

function standing(types: readonly StructureType[]): Structure[] {
  return types.map((type, id) => ({ id, type, footprint: [{ x: id, y: 0 }], anchor: { x: id, y: 0 } }));
}

describe('MILESTONES', () => {
  it('unlocks every StructureType in exactly one tier, but no landmark, no plant after the first, no harbour and no airport', () => {
    const needed = ALL_TYPES.filter((type) => (!isPowerPlant(type) || type === 'power_plant') && !isHarbour(type) && type !== 'airport');
    expect(MILESTONES.flatMap((m) => m.unlocks).sort()).toEqual([...needed].sort());
    for (const type of needed) expect(MILESTONES[requiredMilestone(type)].unlocks).toContain(type);
    // The next tier would wait for them, and a map may have no place for a harbour.
    for (const type of ['harbour', 'ferry_terminal'] as const) expect(requiredMilestone(type)).toBe(3);
    expect(requiredMilestone('airport')).toBe(METROPOLIS);
    for (const type of LANDMARKS) expect(requiredMilestone(type)).toBe(METROPOLIS);
  });

  it('starts with only the power plant, and City is the last to unlock anything', () => {
    expect(MILESTONES[0].unlocks).toEqual(['power_plant']);
    expect(MILESTONES.slice(3).map(({ name, unlocks }) => [name, unlocks])).toEqual([['City', ['central_station']], ['Metropolis', []], ['Megacity', []]]);
    expect(MILESTONES[METROPOLIS].name).toBe('Metropolis');
  });
});

describe('nextMilestone', () => {
  it.each([[0, 60], [1, 300], [2, 800], [3, 2500]])('tier %i rises at %i people and not one fewer', (tier, population) => {
    const built = standing(MILESTONES[tier].unlocks);
    expect(nextMilestone(tier, population - 1, HAPPY, built)).toBe(tier);
    expect(nextMilestone(tier, population, HAPPY, built)).toBe(tier + 1);
  });

  it('does not rise while any one building the tier unlocked is missing', () => {
    for (let tier = 0; tier < LAST; tier++) {
      for (const missing of MILESTONES[tier].unlocks) {
        const built = standing(without(missing));
        expect(nextMilestone(tier, 1_000_000, HAPPY, built)).toBe(tier);
      }
    }
  });

  it('rises at most one tier per call and never past the last', () => {
    const everything = standing(ALL_TYPES);
    expect(nextMilestone(0, 1_000_000, HAPPY, everything)).toBe(1);
    expect(nextMilestone(LAST, 1_000_000, HAPPY, everything)).toBe(LAST);
  });

  it('Megacity needs 8,000 people, happiness 0.75, five central stations and a landmark of either kind, read from a one-time iterator', () => {
    const built = (stations: number, ...landmarks: StructureType[]) => standing([...Array<StructureType>(stations).fill('central_station'), ...landmarks]).values();
    for (const landmark of LANDMARKS) {
      expect(nextMilestone(METROPOLIS, 8000, 0.75, built(5, landmark))).toBe(LAST);
      expect(nextMilestone(METROPOLIS, 7999, 0.75, built(5, landmark))).toBe(METROPOLIS);
      expect(nextMilestone(METROPOLIS, 8000, 0.749, built(5, landmark))).toBe(METROPOLIS);
      expect(nextMilestone(METROPOLIS, 8000, 0.75, built(4, landmark))).toBe(METROPOLIS);
    }
    expect(nextMilestone(METROPOLIS, 8000, 0.75, built(6))).toBe(METROPOLIS);
    expect(nextMilestone(METROPOLIS, 8000, 0.75, built(4, ...LANDMARKS))).toBe(METROPOLIS);
  });

  it('low happiness holds back no tier before Megacity', () => {
    for (let tier = 0; tier < METROPOLIS; tier++) expect(nextMilestone(tier, 1_000_000, 0, standing(ALL_TYPES).values())).toBe(tier + 1);
  });

  it('never falls', () => {
    for (let tier = 0; tier <= LAST; tier++) expect(nextMilestone(tier, 0, HAPPY, [])).toBe(tier);
  });
});

describe('missingForNext', () => {
  it('lists what the tier unlocked and is not standing, and nothing from Metropolis on', () => {
    expect(missingForNext(0, [])).toEqual(['power_plant']);
    expect(missingForNext(1, [])).toEqual(['water_tower', 'police_station', 'fire_station', 'hospital', 'school']);
    expect(missingForNext(1, standing(['water_tower', 'fire_station']))).toEqual(['police_station', 'hospital', 'school']);
    expect(missingForNext(2, [])).toEqual(['park']);
    expect(missingForNext(2, standing(['park']))).toEqual([]);
    expect(missingForNext(3, [])).toEqual(['central_station']);
    for (const tier of [METROPOLIS, LAST]) expect(missingForNext(tier, [])).toEqual([]);
  });
});

describe('missingForGrowth', () => {
  it('needs the power plant, the water tower and all four services, and nothing else', () => {
    const needed: StructureType[] = ['power_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school'];
    expect(missingForGrowth(standing(needed))).toEqual([]);
    expect(missingForGrowth([])).toEqual(needed);
    for (const missing of needed) expect(missingForGrowth(standing(without(missing)))).toEqual([missing]);
  });

  it('takes any plant for the power plant, here and for the next tier, and it needs a road as that one does', () => {
    for (const plant of ALL_TYPES.filter(isPowerPlant)) {
      expect(missingForGrowth(standing([plant]))).not.toContain('power_plant');
      expect(missingForNext(0, standing([plant]))).toEqual([]);
      expect(worksThroughRoad(plant)).toBe(true);
    }
    expect((['park', 'central_station', 'sky_tower'] as const).map(worksThroughRoad)).toEqual([false, false, false]);
  });
});

describe('peopleToAimFor', () => {
  it('ends at a number that a map of so many tiles can hold', () => {
    const last = (w: number, h: number) => peopleToAimFor(w * h).slice(3);
    expect(last(64, 64)).toEqual([40_000]);
    expect(last(96, 64)).toEqual([40_000, 50_000]);
    expect(last(64, 96)).toEqual([40_000, 50_000]);
    expect(last(96, 96)).toEqual([40_000, 60_000, 75_000]);
  });
});

describe('isValidMilestone', () => {
  it('accepts every tier index and rejects everything else', () => {
    for (let tier = 0; tier <= LAST; tier++) expect(isValidMilestone(tier)).toBe(true);
    for (const bad of [-1, 6, 1.5, '1', undefined]) expect(isValidMilestone(bad)).toBe(false);
  });
});
