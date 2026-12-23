import { describe, expect, it } from 'vitest';
import { lockedToolMessage, milestoneMessage, milestoneStatus, toolLockedUntil } from './milestoneStatus';
import { MILESTONES, missingForNext } from '@/game/core/milestones';
import { Tool } from '@/game/tools';

const CITY = MILESTONES.length - 1;
const ALL_SERVICES = missingForNext(1, []);

describe('milestoneStatus', () => {
  it.each([
    [0, 0, 'Settlement', 'Village', 0, '0 / 60', 'People move in where a road links the zones to a power plant.'],
    [0, 30, 'Settlement', 'Village', 0.5, '30 / 60', 'Homes need jobs: zone commercial and industrial too.'],
    [1, 150, 'Village', 'Town', 0.5, '150 / 300', 'To grow past level 1, buildings need water and all four services.'],
    [2, 200, 'Town', 'City', 0.25, '200 / 800', 'Zone more blocks, and give them all four services.'],
  ])('tier %i at %i people with everything built', (milestone, population, tier, name, progress, count, hint) => {
    expect(milestoneStatus(population, milestone, [], 0, false)).toEqual({ tier, goal: { name, progress, count }, hint });
  });

  it('lists only what is missing, and that explains a full bar', () => {
    expect(milestoneStatus(0, 0, missingForNext(0, []), 0, false).hint).toBe('Village also needs: Power Plant.');
    expect(milestoneStatus(130, 1, ALL_SERVICES, 0, false).hint).toBe('Town also needs: Water Tower, Police, Fire, Hospital, School.');
    expect(milestoneStatus(315, 1, ['fire_station', 'school'], 0, false)).toEqual({
      tier: 'Village',
      goal: { name: 'Town', progress: 1, count: '315 / 300' },
      hint: 'Town also needs: Fire, School.',
    });
    expect(milestoneStatus(900, 2, ['park'], 0, false).hint).toBe('City also needs: Park.');
  });

  it('one warning hides the advice but keeps the goal and the missing list', () => {
    expect(milestoneStatus(130, 1, [], 1, false)).toMatchObject({ goal: { count: '130 / 300' }, hint: null });
    expect(milestoneStatus(130, 1, ['school'], 1, false)).toMatchObject({ goal: { count: '130 / 300' }, hint: 'Town also needs: School.' });
  });

  it('two warnings hide the goal and the hint', () => {
    expect(milestoneStatus(130, 1, ['school'], 2, false)).toEqual({ tier: 'Village', goal: null, hint: null });
  });

  it('shows the lower number when population falls below the current tier', () => {
    expect(milestoneStatus(40, 2, [], 0, false)).toMatchObject({ tier: 'Town', goal: { progress: 0.05, count: '40 / 800' } });
  });

  it('from Town on, a slowed city gets the unhappy advice; the missing list and warnings still outrank it', () => {
    const unhappy = 'Unhappy cities fill slowly: add jobs, services and parks.';
    expect(unhappy.length).toBeLessThanOrEqual(70);
    expect(milestoneStatus(500, 2, [], 0, true).hint).toBe(unhappy);
    expect(milestoneStatus(1200, CITY, [], 0, true)).toEqual({ tier: 'City', goal: null, hint: unhappy });
    expect(milestoneStatus(500, 2, ['park'], 0, true).hint).toBe('City also needs: Park.');
    expect(milestoneStatus(500, 2, [], 1, true).hint).toBeNull();
    expect(milestoneStatus(1200, CITY, [], 1, true).hint).toBeNull();
    expect(milestoneStatus(150, 1, [], 0, true).hint).toBe('To grow past level 1, buildings need water and all four services.');
  });

  it('has no goal at City', () => {
    expect(milestoneStatus(1200, CITY, [], 0, false)).toEqual({ tier: 'City', goal: null, hint: null });
  });

  it('keeps every hint within the two lines the HUD has room for', () => {
    for (let milestone = 0; milestone < CITY; milestone++) {
      for (const missing of [[], missingForNext(milestone, [])]) {
        expect(milestoneStatus(0, milestone, missing, 0, false).hint!.length).toBeLessThanOrEqual(70);
        expect(milestoneStatus(1, milestone, missing, 0, false).hint!.length).toBeLessThanOrEqual(70);
      }
    }
  });
});

describe('milestoneMessage', () => {
  it.each([
    [1, 'Your settlement is now a Village!', 'Unlocked: Water Tower, Police, Fire, Hospital, School.', /^Build all five near your homes\..*The Level tool is free\.$/],
    [2, 'Your village is now a Town!', 'Unlocked: Park.', /^Bulldoze a tile in the middle of a built-up block and put a park there\./],
    [3, 'Your town is now a City!', 'Unlocked: Central Station.', /buildings within 8 tiles can grow denser\. Expect more traffic\.$/],
  ])('tier %i', (to, title, unlocked, body) => {
    expect(milestoneMessage(to)).toEqual({ title, unlocked, body: expect.stringMatching(body) });
  });
});

describe('locked tools', () => {
  it('names the next tier with live progress', () => {
    expect(lockedToolMessage(Tool.POLICE_STATION, 35, 0, [])).toBe('Police unlocks at Village: population 35 / 60.');
  });

  it('adds the buildings the next tier still waits for', () => {
    expect(lockedToolMessage(Tool.PARK, 315, 1, ['fire_station', 'school'])).toBe(
      'Park unlocks at Town: population 315 / 300. Town also needs: Fire, School.',
    );
  });

  it('gives only the order for a later tier', () => {
    expect(lockedToolMessage(Tool.CENTRAL_STATION, 35, 0, ['power_plant'])).toBe('Central Station unlocks at City, after Town.');
    expect(lockedToolMessage(Tool.PARK, 35, 0, [])).toBe('Park unlocks at Town, after Village.');
  });

  it('is null for a tool that can be used', () => {
    expect(lockedToolMessage(Tool.POLICE_STATION, 0, 1, ALL_SERVICES)).toBeNull();
    expect(lockedToolMessage(Tool.POWER_PLANT, 0, 0, [])).toBeNull();
    for (const tool of [Tool.SELECT, Tool.ROAD, Tool.BULLDOZE, Tool.ZONE_RESIDENTIAL, Tool.TERRAIN_LEVEL]) {
      expect(lockedToolMessage(tool, 0, 0, [])).toBeNull();
    }
  });

  it('toolLockedUntil names the tier until it is reached', () => {
    expect(toolLockedUntil(Tool.POLICE_STATION, 0)).toBe('Village');
    expect(toolLockedUntil(Tool.POLICE_STATION, 1)).toBeNull();
    expect(Object.values(Tool).filter((tool) => toolLockedUntil(tool, 0) !== null)).toHaveLength(7);
    expect(Object.values(Tool).every((tool) => toolLockedUntil(tool, CITY) === null)).toBe(true);
  });
});
