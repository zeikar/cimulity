import { describe, expect, it } from 'vitest';
import { SIGHTS } from '@/game/render/sights';
import { BUILDING_NAMES, SIGHT_GROUPS, SIGHT_TEXT } from './sightText';

describe('the page of sights', () => {
  it('has every sight once', () => {
    expect(SIGHT_GROUPS.flatMap(({ sights }) => sights).toSorted()).toEqual([...SIGHTS].toSorted());
    expect(new Set(SIGHTS.map((sight) => SIGHT_TEXT[sight].name)).size).toBe(SIGHTS.length);
  });

  it('shows 28, and tile info calls a building as the page does', () => {
    expect(SIGHTS).toHaveLength(28);
    for (const sight of SIGHTS) expect(BUILDING_NAMES[sight]).toBe(SIGHT_TEXT[sight].name);
    expect(new Set(Object.values(BUILDING_NAMES)).size).toBe(40);
    expect(BUILDING_NAMES.assembly_plant).toBe('Assembly plant');
  });

  it('says how a city gets each, by the numbers of the rules', () => {
    const how = (sight: (typeof SIGHTS)[number]) => SIGHT_TEXT[sight].how;
    expect(['truss', 'cable-stayed', 'suspension'].map((kind) => how(kind as never))).toEqual(['A straight bridge of 4 to 7 tiles', 'A straight bridge of 8 to 12 tiles', 'A straight bridge of 13 tiles or more']);
    expect(how('harbour')).toBe('On a straight shore, from City on');
    expect(how('airport')).toBe('On 5 by 5 tiles, from Metropolis on');
    expect(how('fusion_plant')).toBe('On 3 by 3 tiles, from Megacity on');
    expect(how('botanical_garden')).toBe('With 2,000 residents near parks, from Metropolis on');
    expect(how('sky_tower')).toBe('With 400 jobs in skyscrapers, from Metropolis on');
    for (const sight of SIGHTS) expect(how(sight).length).toBeLessThan(55);
  });
});
