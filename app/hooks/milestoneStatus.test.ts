import { describe, expect, it } from 'vitest';
import { lockedToolMessage, milestoneMessage, milestoneStatus, toolLockedUntil } from './milestoneStatus';
import type { MilestoneInput } from './milestoneStatus';
import { laborStatus, laborWarning } from './laborStatus';
import { MILESTONES, missingForGrowth, missingForNext } from '@/game/core/milestones';
import { Tool } from '@/game/tools';

const CITY = MILESTONES.length - 1;
const ALL_SERVICES = missingForNext(1, []);

/** A city with everything built and nothing wrong. */
const status = (population: number, milestone: number, rest: Partial<MilestoneInput> = {}) =>
  milestoneStatus({ population, milestone, missingForNext: [], missingForGrowth: [], budgetWarning: null, laborWarning: null, slowed: false, ...rest });

describe('milestoneStatus', () => {
  it.each([
    [0, 0, 'Settlement', 'Village', 0, '0 / 60', 'People move in where a road links the zones to a power plant.'],
    [0, 30, 'Settlement', 'Village', 0.5, '30 / 60', 'Homes need jobs: zone commercial and industrial too.'],
    [1, 150, 'Village', 'Town', 0.5, '150 / 300', 'To grow past level 1, buildings need water and all four services.'],
    [2, 200, 'Town', 'City', 0.25, '200 / 800', 'Zone more blocks, and give them all four services.'],
  ])('tier %i at %i people with everything built', (milestone, population, tier, name, progress, count, advice) => {
    expect(status(population, milestone)).toEqual({ tier, goal: { name, progress, count }, notice: null, needs: null, advice });
  });

  it('lists only what is missing, in place of the advice, and that explains a full bar', () => {
    expect(status(0, 0, { missingForNext: missingForNext(0, []) })).toMatchObject({ needs: 'Village also needs: Power Plant.', advice: null });
    expect(status(130, 1, { missingForNext: ALL_SERVICES }).needs).toBe('Town also needs: Water Tower, Police, Fire, Hospital, School.');
    expect(status(1315, 1, { missingForNext: ['fire_station', 'school'] })).toEqual({
      tier: 'Village',
      goal: { name: 'Town', progress: 1, count: '1,315 / 300' },
      notice: null,
      needs: 'Town also needs: Fire, School.',
      advice: null,
    });
    expect(status(900, 2, { missingForNext: ['park'] }).needs).toBe('City also needs: Park.');
  });

  it('shows one notice: money, then jobs, then a lost building; the goal and the missing list stay', () => {
    const all = { budgetWarning: 'money', laborWarning: 'jobs', missingForGrowth: ['power_plant', 'school'], missingForNext: ['school'] } as const;
    expect(status(130, 1, all)).toMatchObject({ goal: { count: '130 / 300' }, notice: { tone: 'bad', text: 'money' }, needs: 'Town also needs: School.', advice: null });
    expect(status(130, 1, { ...all, budgetWarning: null }).notice).toEqual({ tone: 'warn', text: 'jobs' });
    // School is already named by the line for the next tier.
    expect(status(130, 1, { ...all, budgetWarning: null, laborWarning: null }).notice).toEqual({ tone: 'bad', text: 'Buildings cannot grow without: Power Plant.' });
    expect(status(130, 1, { budgetWarning: 'money' }).advice).toBeNull();
  });

  it('a homes-only Village hears about jobs first, and still what the next tier needs', () => {
    const labor = laborStatus({ employed: 0, unemployed: 35, jobsCapacity: 0 });
    const samples = Array.from({ length: 20 }, (_, tick) => ({ tick, population: 35, money: 0, happiness: 0, congestion: 0, unemploymentRate: labor.rate }));
    const missing = { missingForNext: missingForNext(1, []), missingForGrowth: missingForGrowth([]) };
    expect(status(35, 1, { ...missing, laborWarning: laborWarning(labor, samples) })).toMatchObject({
      notice: { tone: 'warn', text: '100% of workers have no job. Zone commercial or industrial land.' },
      needs: 'Town also needs: Water Tower, Police, Fire, Hospital, School.',
    });
  });

  it('a Settlement is not told about buildings it cannot place', () => {
    expect(status(40, 0, { missingForNext: missingForNext(0, []), missingForGrowth: missingForGrowth([]) }).notice).toBeNull();
  });

  it('at City there is no goal, and nothing at all while the city is healthy', () => {
    expect(status(1200, CITY)).toEqual({ tier: 'City', goal: null, notice: null, needs: null, advice: null });
    expect(status(1200, CITY, { missingForGrowth: ['water_tower'] })).toEqual({
      tier: 'City', goal: null, notice: { tone: 'bad', text: 'Buildings cannot grow without: Water Tower.' }, needs: null, advice: null,
    });
  });

  it('shows the lower number when population falls below the current tier', () => {
    expect(status(40, 2)).toMatchObject({ tier: 'Town', goal: { progress: 0.05, count: '40 / 800' } });
  });

  it('from Town on, a slowed city gets the unhappy advice; the missing list and notices still outrank it', () => {
    const unhappy = 'Unhappy cities fill slowly: add jobs, services and parks.';
    const slowed = true;
    expect(status(500, 2, { slowed }).advice).toBe(unhappy);
    expect(status(1200, CITY, { slowed })).toMatchObject({ goal: null, advice: unhappy });
    expect(status(500, 2, { slowed, missingForNext: ['park'] })).toMatchObject({ needs: 'City also needs: Park.', advice: null });
    expect(status(1200, CITY, { slowed, laborWarning: 'jobs' }).advice).toBeNull();
    expect(status(150, 1, { slowed }).advice).toBe('To grow past level 1, buildings need water and all four services.');
  });

  it('keeps every advice and missing list within two lines of the goal card', () => {
    for (let milestone = 0; milestone < CITY; milestone++) {
      for (const population of [0, 1]) for (const slowed of [false, true]) expect(status(population, milestone, { slowed }).advice!.length).toBeLessThanOrEqual(70);
      expect(status(0, milestone, { missingForNext: missingForNext(milestone, []) }).needs!.length).toBeLessThanOrEqual(70);
    }
  });
});

describe('milestoneMessage', () => {
  it.each([
    [1, 'Your settlement is now a Village!', 'Unlocked: Water Tower, Police, Fire, Hospital, School.', /^Build all five near your homes\..*at least 25% of all four services reach them, .*The Level tool is free\.$/],
    [2, 'Your village is now a Town!', 'Unlocked: Park.', /^Bulldoze a tile in the middle of a built-up block and put a park there\./],
    [3, 'Your town is now a City!', 'Unlocked: Central Station.', /^Put it by your busiest roads: within 8 tiles it halves traffic and buildings can grow denser\. Each further station costs three times as much\. Tall buildings cost more to serve, so income slows as the city grows up\.$/],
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
