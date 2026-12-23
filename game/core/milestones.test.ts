import { describe, it, expect } from 'vitest';
import { MILESTONES, isValidMilestone, missingForGrowth, missingForNext, nextMilestone, requiredMilestone } from './milestones';
import { TileType } from './Tile';
import { isStructureType } from './StructureMap';
import type { Structure, StructureType } from './StructureMap';

const ALL_TYPES = (Object.values(TileType) as string[]).filter(isStructureType);
const LAST = MILESTONES.length - 1;

function standing(types: readonly StructureType[]): Structure[] {
  return types.map((type, id) => ({ id, type, footprint: [{ x: id, y: 0 }], anchor: { x: id, y: 0 } }));
}

describe('MILESTONES', () => {
  it('unlocks every StructureType in exactly one tier', () => {
    expect(MILESTONES.flatMap((m) => m.unlocks).sort()).toEqual([...ALL_TYPES].sort());
    for (const type of ALL_TYPES) expect(MILESTONES[requiredMilestone(type)].unlocks).toContain(type);
  });

  it('starts with only the power plant and ends with the central station', () => {
    expect(MILESTONES[0].unlocks).toEqual(['power_plant']);
    expect(MILESTONES[LAST].unlocks).toEqual(['central_station']);
  });
});

describe('nextMilestone', () => {
  it.each([[0, 60], [1, 300], [2, 800]])('tier %i rises at %i people and not one fewer', (tier, population) => {
    const built = standing(MILESTONES[tier].unlocks);
    expect(nextMilestone(tier, population - 1, built)).toBe(tier);
    expect(nextMilestone(tier, population, built)).toBe(tier + 1);
  });

  it('does not rise while any one building the tier unlocked is missing', () => {
    for (let tier = 0; tier < LAST; tier++) {
      for (const missing of MILESTONES[tier].unlocks) {
        const built = standing(ALL_TYPES.filter((type) => type !== missing));
        expect(nextMilestone(tier, 1_000_000, built)).toBe(tier);
      }
    }
  });

  it('rises at most one tier per call and never past the last', () => {
    const everything = standing(ALL_TYPES);
    expect(nextMilestone(0, 1_000_000, everything)).toBe(1);
    expect(nextMilestone(LAST, 1_000_000, everything)).toBe(LAST);
  });

  it('never falls', () => {
    for (let tier = 0; tier <= LAST; tier++) expect(nextMilestone(tier, 0, [])).toBe(tier);
  });
});

describe('missingForNext', () => {
  it('lists what the tier unlocked and is not standing, and nothing at City', () => {
    expect(missingForNext(0, [])).toEqual(['power_plant']);
    expect(missingForNext(1, [])).toEqual(['water_tower', 'police_station', 'fire_station', 'hospital', 'school']);
    expect(missingForNext(1, standing(['water_tower', 'fire_station']))).toEqual(['police_station', 'hospital', 'school']);
    expect(missingForNext(2, [])).toEqual(['park']);
    expect(missingForNext(2, standing(['park']))).toEqual([]);
    expect(missingForNext(LAST, [])).toEqual([]);
  });
});

describe('missingForGrowth', () => {
  it('needs the power plant, the water tower and all four services, and nothing else', () => {
    const needed: StructureType[] = ['power_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school'];
    expect(missingForGrowth(standing(needed))).toEqual([]);
    expect(missingForGrowth([])).toEqual(needed);
    for (const missing of needed) expect(missingForGrowth(standing(ALL_TYPES.filter((type) => type !== missing)))).toEqual([missing]);
  });
});

describe('isValidMilestone', () => {
  it('accepts every tier index and rejects everything else', () => {
    for (let tier = 0; tier <= LAST; tier++) expect(isValidMilestone(tier)).toBe(true);
    for (const bad of [-1, 4, 1.5, '1', undefined]) expect(isValidMilestone(bad)).toBe(false);
  });
});
