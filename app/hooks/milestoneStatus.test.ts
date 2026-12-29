import { describe, expect, it } from 'vitest';
import { besideMessage, earnedLandmarks, fewServices, landmarkMessage, landmarksToAnnounce, lockedToolMessage, messageMs, milestoneMessage, milestoneStatus, onToolbar, pastLastGoal, peopleMessage, skyscraperMessage, toolLockedUntil } from './milestoneStatus';
import type { MilestoneInput } from './milestoneStatus';
import type { ToolCity } from './toolInfo';
import { laborStatus, laborWarning } from './laborStatus';
import type { Blackout } from '@/game/core/blackout';
import type { BuildingType } from '@/game/core/Building';
import { NONE_HELD } from '@/game/core/landHeld';
import { LANDMARKS } from '@/game/core/landmarks';
import { BUS_FROM, CITY, MILESTONES, METROPOLIS, missingForGrowth, missingForNext, peopleToAimFor } from '@/game/core/milestones';
import type { NextStep } from '@/game/core/nextStep';
import type { TaxRate } from '@/game/core/taxes';
import { Tool } from '@/game/tools';

const MEGACITY = MILESTONES.length - 1;
const [NORMAL, LARGE] = [64 * 64, 96 * 96];
const ALL_SERVICES = missingForNext(1, []);
const ALL_ZONES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

const NEARLY = { skyscraperJobs: 300, parkResidents: 1240 };
const EARNED = { skyscraperJobs: 400, parkResidents: 2000 };

/** A rich city with everything built, nothing wrong and demand in balance. A Megacity has taken the hint about Low tax already. */
const status = (population: number, milestone: number, rest: Partial<MilestoneInput> = {}) =>
  milestoneStatus({ population, pastGoals: pastLastGoal(population, rest.mapTiles ?? NORMAL, false), mapTiles: NORMAL, fewServices: false, unserved: { lacking: 0, total: 100, empty: 0 }, landHolds: false, landHeld: NONE_HELD, milestone, money: 1_000_000, wanted: ALL_ZONES, happiness: 0.8, centralStations: 7, landmarks: LANDMARKS, landmarkProgress: EARNED, missingForNext: [], missingForGrowth: [], offRoad: [], blackout: null, power: { need: 100, supply: 400 }, taxRate: 'normal', nextTaxRate: milestone === MEGACITY ? 'low' : 'normal', monthlyIncome: 150_000, monthlyFees: 0, monthlyUpkeep: 50_000, nextStep: null, littleLand: false, roadsFull: false, noSite: false, employed: 100, unemployed: 0, jobsCapacity: 100, budgetWarning: null, laborWarning: null, slowed: false, lack: 'land', ...rest });

describe('milestoneStatus', () => {
  it.each([
    [1, 150, 'Village', 'Town', 0.5, '150 / 300', 'Zone more blocks, and give them all four services.'],
    [2, 200, 'Town', 'City', 0.25, '200 / 800', 'Zone more blocks, and give them all four services.'],
    [3, 1250, 'City', 'Metropolis', 0.5, '1,250 / 2,500', 'Zone more blocks, on the hills and at the water too.'],
    [4, 2000, 'Metropolis', 'Megacity', 0.25, '2,000 / 8,000', 'Enough stations stand: now zone more blocks for more people.'],
  ])('tier %i at %i people with everything built', (milestone, population, tier, name, progress, count, advice) => {
    expect(status(population, milestone)).toEqual({ tier, goal: { name, progress, count }, notice: null, needs: null, advice });
  });

  it('asks for gaps and parks instead of more blocks where little land is left, but still names what demand asks for', () => {
    const littleLand = true;
    for (const [milestone, population] of [[1, 150], [3, 1250], [4, 2000], [5, 41_230]]) {
      expect(status(population, milestone, { littleLand }).advice).toBe('Little land is left: zone the gaps, and put parks near homes with none.');
    }
    expect(status(41_230, 5, { littleLand, wanted: ['residential'] }).advice).toBe('Shops and industry need workers: zone homes by a road near services.');
    expect(status(41_230, 5, { littleLand, slowed: true }).advice).toMatch(/^Unhappy/);
  });

  it('asks for a road first where no free tile is left beside one, or no place for a building that is needed, within the room of the card', () => {
    const roadsFull = true, noSite = true;
    const step = (what: 'zone' | 'plant', types: MilestoneInput['wanted'], firstHome = false) => ({ firstHome, what, types, partly: false });
    const low = { need: 390, supply: 400 }, short = { need: 406, supply: 400 };
    const texts = [
      [status(150, 1, { roadsFull }).advice, 'Draw a road for more blocks, and give them all four services.'],
      [status(1250, 3, { roadsFull }).advice, 'Draw a road for more blocks, on the hills and at the water too.'],
      [status(2000, 4, { roadsFull }).advice, 'Enough stations stand: draw a road and zone blocks for more people.'],
      [status(200, 2, { roadsFull, wanted: ['residential'] }).advice, 'Shops and industry need workers: draw a road, zone homes beside it.'],
      [status(200, 2, { roadsFull, wanted: ['commercial', 'industrial'] }).advice, 'Homes need jobs: draw a road, zone shops and industry beside it.'],
      [status(40, 0, { roadsFull, nextStep: step('zone', ALL_ZONES) }).advice, 'To grow, draw a road, zone homes, shops and industry beside it.'],
      [status(40, 0, { roadsFull, jobsCapacity: 0, nextStep: step('zone', ['commercial', 'industrial']) }).advice, 'Homes need jobs: draw a road, zone commercial and industrial by it.'],
      [status(0, 0, { roadsFull, nextStep: step('zone', ['residential'], true) }).needs, 'People need homes: draw a road, zone Residential beside it.'],
      [status(2000, 4, { noSite, power: short }).notice?.text, 'Short of power: 406 MW needed, 400 made. Nothing grows until another plant stands beside a new road.'],
      [status(2000, 4, { noSite, power: low }).notice?.text, 'Power is running low: 390 of 400 MW in use. Build another plant by a new road soon.'],
      [status(0, 0, { noSite, nextStep: step('plant', ['residential'], true) }).needs, 'Homes need power: build a Power Plant beside a new road.'],
      [status(150, 1, { noSite, missingForNext: ['fire_station'] }).advice, 'Draw a road first: no place beside the others is large enough.'],
      [status(2000, 4, { noSite, centralStations: 3 }).needs, 'Megacity needs 5 Central Stations (3 now). Draw a road for one.'],
      [status(900, 3, { noSite, missingForGrowth: ALL_SERVICES }).notice?.text, 'Buildings cannot grow. Draw a road, then build: Water Tower, Police, Fire, Hospital, School.'],
    ] as const;
    for (const [text, expected] of texts) {
      expect(text).toBe(expected);
      expect(text!.match(/(?=\S).{1,35}(?= |$)/g)!.length, expected).toBeLessThanOrEqual(/ MW |cannot grow/.test(expected) ? 3 : 2);
    }
    // A water tower or a park needs no more than the gaps that are left.
    expect(status(150, 1, { noSite, missingForNext: ['water_tower'] })).toMatchObject({ needs: 'Town also needs: Water Tower.', advice: null });
    expect(status(900, 3, { noSite, missingForGrowth: ['water_tower'] }).notice?.text).toBe('Buildings cannot grow without: Water Tower.');
    // Gaps are what is left there.
    expect(status(2000, 4, { roadsFull, littleLand: true }).advice).toMatch(/^Little land is left/);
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

  it('is proud of a tier with ten times the people of the next one, where that leaves room for what is missing', () => {
    const needs = (population: number, missing: MilestoneInput['missingForNext'], milestone = 1) => status(population, milestone, { missingForNext: missing }).needs;
    expect(needs(5470, ['police_station', 'fire_station'])).toBe('The largest village in the world! Town also needs: Police, Fire.');
    expect(needs(3000, ['school'])).toBe('The largest village in the world! Town also needs: School.');
    expect(needs(2999, ['school'])).toBe('Town also needs: School.');
    expect(needs(8000, ['park'], 2)).toBe('The largest town in the world! City also needs: Park.');
    expect(needs(5470, ALL_SERVICES)).toBe('Town also needs: Water Tower, Police, Fire, Hospital, School.');
    expect(lockedToolMessage(Tool.PARK, { population: 5470, milestone: 1, landmarks: [], centralStations: 0, landmarkProgress: NEARLY, subwayEntrances: 0, railRiders: 0 }, ['school'])).toBe('Park unlocks at Town: population 5,470 / 300. Town also needs: School.');
  });

  it('knows from City on that the homes were bulldozed, and still says what to do', () => {
    const needs = (population: number, milestone: number, what: NextStep['what'] = 'zone') => status(population, milestone, { nextStep: { firstHome: true, what, types: ['residential'], partly: false } }).needs;
    for (const milestone of [CITY, METROPOLIS, MEGACITY]) {
      expect(needs(0, milestone)).toBe('Very quiet here. Zone Residential beside a road: someone may return.');
      expect(needs(0, milestone, 'first-road')).toBe('Very quiet here. Draw a road, then zone homes beside it.');
      expect(needs(5465, milestone)).toBe('5,465 work here, nobody sleeps here. Zone Residential by a road.');
      expect(needs(5465, milestone, 'first-road')).toBe('Draw a road, then zone homes beside it.');
      expect(needs(0, milestone, 'plant')).toBe('Homes need power: build a Power Plant beside the road.');
    }
    expect(needs(0, 2)).toBe('People need homes: zone Residential beside a road.');
    expect(needs(0, 0, 'first-road')).toBe('Draw a road, then zone homes beside it.');
  });

  it('shows one notice: money, then jobs, then a lost building; the goal and the missing list stay', () => {
    const all = { budgetWarning: 'money', laborWarning: 'jobs', missingForGrowth: ['power_plant', 'school'], missingForNext: ['school'] } as const;
    expect(status(130, 1, all)).toMatchObject({ goal: { count: '130 / 300' }, notice: { tone: 'bad', text: 'money' }, needs: 'Town also needs: School.', advice: null });
    expect(status(130, 1, { ...all, budgetWarning: null }).notice).toEqual({ tone: 'warn', text: 'jobs' });
    // School is already named by the line for the next tier.
    expect(status(130, 1, { ...all, budgetWarning: null, laborWarning: null }).notice).toEqual({ tone: 'bad', text: 'Buildings cannot grow without: Power Plant.' });
    expect(status(130, 1, { budgetWarning: 'money' }).advice).toBeNull();
    // One that stands and only lacks a road comes before the jobs, not before the money.
    const offRoad = ['police_station'] as const;
    expect(status(130, 1, { laborWarning: 'jobs', offRoad }).notice).toEqual({ tone: 'bad', text: 'No road touches: Police. It does nothing yet.' });
    expect(status(130, 1, { ...all, offRoad }).notice?.text).toBe('money');
  });

  it('says early that power runs low, before what waits for people or roads, and at once when it runs short', () => {
    const low = { need: 372, supply: 400 }, short = { need: 1480, supply: 1200 };
    expect(status(900, CITY, { power: { need: 360, supply: 400 } }).notice).toBeNull();
    expect(status(900, CITY, { power: low }).notice).toEqual({ tone: 'warn', text: 'Power is running low: 372 of 400 MW in use. Build another plant by a road soon.' });
    // Where another coal plant lasts a day.
    const last = (milestone: number, money: number) => status(20_000, milestone, { power: { need: 1900, supply: 2000 }, money }).notice?.text;
    expect(last(MEGACITY, 400_000)).toBe('Power is running low: 1,900 of 2,000 MW in use. A Fusion Plant makes 10,000.');
    for (const text of [last(MEGACITY, 399_999), last(METROPOLIS, 400_000)]) expect(text).toBe('Power is running low: 1,900 of 2,000 MW in use. Build another plant by a road soon.');
    expect(status(900, CITY, { power: low, laborWarning: 'jobs', offRoad: ['police_station'] }).notice?.text).toMatch(/^Power is running low/);
    expect(status(900, CITY, { power: low, laborWarning: 'jobs', missingForGrowth: ['fire_station'] }).notice?.text).toBe('Buildings cannot grow without: Fire.');
    expect(status(900, CITY, { power: low, budgetWarning: 'money' }).notice?.text).toBe('money');
    expect(status(900, CITY, { power: short, laborWarning: 'jobs' }).notice).toEqual({ tone: 'bad', text: 'Short of power: 1,480 MW needed, 1,200 made. Nothing grows until another plant stands beside a road.' });
    expect(status(900, CITY, { power: short, budgetWarning: 'money' }).notice?.text).toBe('money');
  });

  describe('a blackout', () => {
    const DARK: Blackout = { dark: 6, total: 52, homesDark: false, lostTax: 900, cause: 'join', at: { x: 3, y: 4 }, to: { x: 9, y: 5 } };
    const text = (dark: Partial<Blackout>, money = 1000) => status(900, CITY, { blackout: { ...DARK, ...dark }, money }).notice!.text;

    it.each<[Partial<Blackout>, string]>([
      [{}, "No power in 6 of 52 buildings: half tax, less happiness, no growth. Join their road to the Power Plant's."],
      [{ dark: 1234, total: 2345 }, "No power in 1,234 of 2,345 buildings: half tax, less happiness, no growth. Join their road to the Power Plant's."],
      [{ cause: 'road' }, "No power in 6 of 52 buildings: half tax, less happiness, no growth. Put a road beside them that joins the Power Plant's."],
      [{ cause: 'plant-road' }, 'No power in 6 of 52 buildings: half tax, less happiness, no growth. No road touches the Power Plant.'],
      [{ dark: 52, cause: 'plant', at: null }, 'No power in any building: half tax, less happiness, no growth. Build a Power Plant for 1,000.'],
      [{ lostTax: 0 }, "No power in 6 of 52 buildings, all of them empty. Join their road to the Power Plant's."],
      [{ dark: 52, lostTax: 0 }, "No power in 52 of 52 buildings, all of them empty. Join their road to the Power Plant's."],
      [{ dark: 1 }, "No power in 1 of 52 buildings: half tax, less happiness, no growth. Join its road to the Power Plant's."],
      [{ dark: 1, cause: 'road' }, "No power in 1 of 52 buildings: half tax, less happiness, no growth. Put a road beside it that joins the Power Plant's."],
      [{ dark: 1, total: 1, lostTax: 0 }, "No power in 1 of 1 building, and it is empty. Join its road to the Power Plant's."],
    ])('%j', (dark, expected) => {
      expect(text(dark)).toBe(expected);
      expect(text(dark, 999)).toBe(`${expected} Until the power is back, every month ends with at least 1,000 for repairs.`);
    });

    it('comes before every other notice, with its place on the map, also without people', () => {
      const all: Partial<MilestoneInput> = { blackout: DARK, budgetWarning: 'money', laborWarning: 'jobs', missingForGrowth: ['power_plant', 'school'], offRoad: ['fire_station'] };
      expect(status(900, CITY, all)).toMatchObject({ notice: { tone: 'bad', text: expect.stringMatching(/^No power in 6 of 52/), at: { x: 3, y: 4 } }, advice: null });
      const nobody: Partial<MilestoneInput> = { ...all, blackout: { ...DARK, lostTax: 0, cause: 'plant', at: null }, money: 0, nextStep: { firstHome: true, what: 'plant', types: ['residential'], partly: false } };
      expect(status(0, 0, nobody)).toMatchObject({ notice: { text: expect.stringMatching(/^No power in 6 of 52 .* for repairs\.$/) } });
      expect(status(0, 0, { ...nobody, blackout: null, unserved: { lacking: 0, total: 0, empty: 0 } }).notice?.text).toMatch(/Start a new city/);
    });
  });

  describe('buildings that emptied', () => {
    const LEAD = '324 of 351 buildings are empty: low land value.';
    const ruin: Partial<MilestoneInput> = { unserved: { lacking: 351, total: 351, empty: 324 }, budgetWarning: 'money', laborWarning: 'jobs' };
    const text = (rest: Partial<MilestoneInput>) => status(170, MEGACITY, { ...ruin, ...rest }).notice?.text;

    it('are named with the way to fill them again, before the jobs and a lost building', () => {
      const lost = ['power_plant', 'water_tower', 'police_station', 'fire_station', 'hospital', 'school'] as const;
      expect(status(170, MEGACITY, { ...ruin, budgetWarning: null, missingForGrowth: lost })).toMatchObject({ notice: { tone: 'bad', text: `${LEAD} Build again: Police, Fire, Hospital, School.` }, advice: null });
      // The loss of a plant or a tower empties nothing.
      expect(text({ budgetWarning: null, missingForGrowth: ['power_plant', 'water_tower'] })).toBe(`${LEAD} Add services and parks near them.`);
      expect(text({ budgetWarning: null, offRoad: ['water_tower', 'fire_station'] })).toBe(`${LEAD} No road touches: Fire.`);
      expect(text({ budgetWarning: null, offRoad: ['fire_station'], missingForGrowth: ['school'] })).toBe(`${LEAD} Build again: School.`);
      // A Village has no parks yet.
      expect(status(100, 1, { ...ruin, budgetWarning: null }).notice?.text).toBe(`${LEAD} Add services near them.`);
    });

    it('come before the money while there is enough for the way out, because that warning asks to bulldoze services', () => {
      expect(text({ missingForGrowth: ['school'], money: 800 })).toBe(`${LEAD} Build again: School.`);
      expect(text({ missingForGrowth: ['school'], money: 799 })).toBe('money');
      expect(text({ money: 100 })).toBe(`${LEAD} Add services and parks near them.`);
      expect(text({ money: 99 })).toBe('money');
      expect(text({ offRoad: ['school'], money: 10 })).toBe(`${LEAD} No road touches: School.`);
      expect(text({ offRoad: ['school'], money: 9 })).toBe('money');
    });

    it('come after a power shortage and a lost water tower, without which nothing grows', () => {
      const short = { power: { need: 984, supply: 400 } };
      expect(text({ budgetWarning: null, ...short })).toMatch(/^Short of power: 984 MW needed/);
      // Money comes before power, with or without emptied buildings.
      expect([text({ ...short, money: 100 }), text({ ...short, money: 99 })]).toEqual([`${LEAD} Add services and parks near them.`, 'money']);
      expect(text({ budgetWarning: null, missingForGrowth: ['water_tower'] })).toBe('Buildings cannot grow without: Water Tower.');
      expect(text({ budgetWarning: null, offRoad: ['water_tower'] })).toBe('No road touches: Water Tower. It does nothing yet.');
      // Lost services are why the buildings emptied.
      expect(text({ budgetWarning: null, missingForGrowth: ['water_tower', 'school'] })).toBe(`${LEAD} Build again: School.`);
      // A Village that never had a tower reads of it below the notice.
      expect(status(100, 1, { ...ruin, budgetWarning: null, missingForGrowth: ['water_tower'], missingForNext: ['water_tower'] })).toMatchObject({ notice: { text: `${LEAD} Add services near them.` }, needs: 'Town also needs: Water Tower.' });
    });

    it('say nothing below 10 or a tenth of all, and leave it to a blackout and to the first home', () => {
      const at = (empty: number, total: number) => text({ unserved: { lacking: 0, total, empty } });
      expect([at(10, 100), at(9, 20), at(10, 101), at(35, 350)].map((line) => line === 'money')).toEqual([false, true, true, false]);
      expect(text({ blackout: { dark: 6, total: 52, homesDark: false, lostTax: 900, cause: 'join', at: null, to: null } })).toMatch(/^No power/);
      expect(status(0, MEGACITY, { ...ruin, budgetWarning: null, nextStep: { firstHome: true, what: 'zone', types: ['residential'], partly: false } }).notice).toBeNull();
    });
  });

  it('a homes-only Village hears about jobs first, and still what the next tier needs', () => {
    const labor = laborStatus({ employed: 0, unemployed: 35, jobsCapacity: 0 });
    const samples = Array.from({ length: 20 }, (_, tick) => ({ tick, population: 35, money: 0, happiness: 0, pastGoals: false, fewServices: false, landHolds: false, congestion: 0, unemploymentRate: labor.rate, slowed: false, lack: null, wanted: [] }));
    const missing = { missingForNext: missingForNext(1, []), missingForGrowth: missingForGrowth([]) };
    expect(status(35, 1, { ...missing, laborWarning: laborWarning(labor, samples) })).toMatchObject({
      notice: { tone: 'warn', text: '100% of workers have no job. Zone commercial or industrial land beside a road.' },
      needs: 'Town also needs: Water Tower, Police, Fire, Hospital, School.',
    });
  });

  it('says beside the missing buildings that zoned land has no power or no road, as on the far bank of a river', () => {
    const at = { x: 3, y: 4 };
    const card = (what: 'join' | 'road' | 'slope') => status(130, 1, { missingForNext: ['school'], nextStep: { firstHome: false, what, types: ['residential'], partly: true, at } });
    expect(card('join')).toMatchObject({ needs: 'Town also needs: School.', advice: "Some Residential land has no power: join its road to the Power Plant's." });
    expect(card('road')).toMatchObject({ needs: 'Town also needs: School.', advice: 'Some Residential land needs a road beside it.', place: at });
    expect(card('slope').advice).toBeNull();
    // Land left over holds a city back less than happiness does.
    const left = { nextStep: { firstHome: false, what: 'road', types: ['industrial'], partly: true, at } } as const;
    expect(status(600, 2, { ...left, missingForNext: ['park'], slowed: true }).advice).toBeNull();
    expect(status(9000, 4, { ...left, happiness: 0.4 })).toMatchObject({ needs: expect.stringContaining('75% happiness'), advice: null });
  });

  it('a Settlement is not told about buildings it cannot place', () => {
    expect(status(40, 0, { missingForNext: missingForNext(0, []), missingForGrowth: missingForGrowth([]) }).notice).toBeNull();
  });

  it('at Megacity the goal is a number of people, and past the last one the card stays, with nothing to fill', () => {
    const goal = (population: number) => status(population, MEGACITY).goal;
    expect(goal(8000)).toEqual({ name: '12,000 people', progress: 0, count: '8,000' });
    expect(goal(15_999)).toMatchObject({ name: '16,000 people', count: '15,999' });
    // The bar begins anew at each of them.
    expect(goal(16_000)).toEqual({ name: '20,000 people', progress: 0, count: '16,000' });
    expect(goal(18_000)).toEqual({ name: '20,000 people', progress: 0.5, count: '18,000' });
    expect(goal(36_000).progress).toBe(0.5);
    // One that has lost people since it became a Megacity.
    expect(goal(5000)).toEqual({ name: '12,000 people', progress: 0, count: '5,000' });
    expect([7999, 12_000, 16_000, 20_000, 24_000, 32_000, 39_999].map((population) => goal(population)?.name)).toEqual(['12,000', '16,000', '20,000', '24,000', '32,000', '40,000', '40,000'].map((people) => `${people} people`));
    const past = { tier: 'Megacity', goal: { name: null, progress: null, count: '41,230 people' }, notice: null, needs: null, advice: 'Zone more blocks, and give them all four services.' };
    expect(goal(40_000)).toEqual({ ...past.goal, count: '40,000 people' });
    expect(status(41_230, MEGACITY)).toEqual(past);
    expect(status(41_230, MEGACITY, { missingForGrowth: ['water_tower'] })).toEqual({ ...past, notice: { tone: 'bad', text: 'Buildings cannot grow without: Water Tower.' }, advice: null });
    expect(status(41_230, MEGACITY, { slowed: true }).advice).toMatch(/^Unhappy/);
    expect(status(41_230, MEGACITY, { nextStep: { firstHome: false, what: 'slope', types: ['residential'], partly: true } }).advice).toBe('Marked Residential land is on a slope. Bulldoze it, zone flat land.');
    // Its conditions are met for good, whatever happens to them later.
    expect(status(9000, MEGACITY, { happiness: 0.2, centralStations: 0, landmarks: [], money: 0 }).needs).toBe('Save 400,000 for the Garden or Sky Tower.');
  });

  it('on a large map there is more to aim for', () => {
    const goal = (population: number) => status(population, MEGACITY, { mapTiles: LARGE }).goal?.name;
    expect([39_999, 40_000, 60_000, 74_999, 75_000].map(goal)).toEqual(['40,000 people', '60,000 people', '75,000 people', '75,000 people', null]);
  });

  it('a city that swings about the last goal keeps the card without a bar until it is well below', () => {
    let before = false;
    const bars = [39_500, 40_000, 39_999, 39_000, 40_100, 38_999, 39_500, 39_999, 40_000].map((population) => {
      before = pastLastGoal(population, NORMAL, before);
      return status(population, MEGACITY, { pastGoals: before }).goal?.name;
    });
    expect(bars).toEqual(['40,000 people', null, null, null, null, '40,000 people', '40,000 people', '40,000 people', null]);
    expect(status(39_500, MEGACITY, { pastGoals: true }).goal).toEqual({ name: null, progress: null, count: '39,500 people' });
  });

  it.each<[BuildingType[], string]>([
    [['residential'], 'Shops and industry need workers: zone homes by a road near services.'],
    [['commercial', 'industrial'], 'Homes need jobs: zone shops and industry by a road near services.'],
    [['industrial'], 'Homes need jobs: zone shops and industry by a road near services.'],
    [['commercial'], 'To grow, zone shops by a road near services.'],
    [['residential', 'commercial'], 'To grow, zone homes and shops by a road near services.'],
    [['residential', 'industrial'], 'To grow, zone homes and industry by a road near services.'],
  ])('from Village to Megacity demand for %j alone names what to zone', (wanted, advice) => {
    for (let milestone = 1; milestone <= MEGACITY; milestone++) expect(status(100, milestone, { wanted })).toMatchObject({ notice: null, needs: null, advice });
    expect(status(3000, METROPOLIS, { wanted, centralStations: 4, money: 0 }).advice).toBe(advice);
    expect(advice.length).toBeLessThanOrEqual(70);
  });

  describe('buildings that lack a service', () => {
    const LINE = '39 of 73 buildings lack a service: see Services in Data.';
    const lacking = { fewServices: true, unserved: { lacking: 39, total: 73, empty: 0 } };
    const leftover: NextStep = { firstHome: false, what: 'road', types: ['commercial'], partly: true, at: { x: 1, y: 2 } };

    it('are too many from 10 and a fifth of all on, and until 8 or 15%', () => {
      const at = (before: boolean, ...cases: [number, number][]) => cases.map(([lack, total]) => fewServices({ lacking: lack, total }, before));
      expect(at(false, [10, 50], [9, 20], [10, 51], [40, 200], [39, 200])).toEqual([true, false, false, true, false]);
      expect(at(true, [9, 50], [8, 20], [31, 200], [30, 200], [0, 0])).toEqual([true, false, true, false, false]);
    });

    it('are the advice from Town on, before what to zone and land left over', () => {
      for (let milestone = 2; milestone <= MEGACITY; milestone++) {
        for (const wanted of [ALL_ZONES, ['residential'], ['commercial']] as const) expect(status(100, milestone, { ...lacking, wanted })).toMatchObject({ notice: null, needs: null, advice: LINE });
        expect(status(100, milestone, { ...lacking, nextStep: leftover })).toMatchObject({ advice: LINE, place: undefined });
      }
      expect(status(100, 1, lacking).advice).toBe('Zone more blocks, and give them all four services.');
      expect(status(100, 2, { ...lacking, fewServices: false }).advice).toBe('Zone more blocks, and give them all four services.');
      expect(status(100, 5, { ...lacking, unserved: { lacking: 1001, total: 1300, empty: 0 } }).advice).toBe('1,001 of 1,300 buildings lack a service: see Services in Data.');
    });

    it('wait for a notice, a missing building, unhappiness, a high tax, and a whole zone that cannot fill', () => {
      expect(status(900, CITY, { ...lacking, laborWarning: 'jobs' })).toMatchObject({ notice: { text: 'jobs' }, advice: null });
      expect(status(900, CITY, { ...lacking, budgetWarning: 'money' }).advice).toBeNull();
      expect(status(900, CITY, { ...lacking, missingForNext: ['central_station'] })).toMatchObject({ needs: 'Metropolis also needs: Central Station.', advice: null });
      expect(status(900, CITY, { ...lacking, slowed: true }).advice).toMatch(/^Unhappy: land value/);
      expect(status(900, CITY, { ...lacking, slowed: true, lack: 'budget' }).advice).toMatch(/^Unhappy: money/);
      expect(status(900, CITY, { ...lacking, nextTaxRate: 'high', taxRate: 'high' }).advice).toMatch(/^High tax/);
      expect(status(900, CITY, { ...lacking, nextStep: { ...leftover, partly: false } }).advice).toBe('The Commercial zone needs a road beside it.');
    });
  });

  describe('buildings that wait for land value', () => {
    const at = { x: 7, y: 9 };
    const held: Partial<MilestoneInput> = { landHolds: true, landHeld: { waiting: 1259, total: 2000, park: { at, helps: 14 } } };
    const LINE = '1,259 buildings need nicer land. A park here helps 14.';

    it('take the place of more blocks and of the gaps, with the place for the park', () => {
      for (const milestone of [CITY, METROPOLIS, MEGACITY]) {
        for (const rest of [{}, { littleLand: true }]) expect(status(5000, milestone, { ...held, ...rest })).toMatchObject({ notice: null, advice: LINE, place: undefined, parkAt: at });
      }
      // Beside a price to save for too.
      expect(status(3000, METROPOLIS, { ...held, centralStations: 4, money: 0 })).toMatchObject({ needs: expect.stringMatching(/^Megacity needs 5/), advice: LINE, place: undefined, parkAt: at });
    });

    it('leave the old advice while they are few, or where no park helps enough', () => {
      for (const none of [{ landHolds: false }, { landHeld: { waiting: 1259, total: 2000, park: null } }]) {
        expect(status(5000, METROPOLIS, { ...held, ...none })).toMatchObject({ advice: 'Enough stations stand: now zone more blocks for more people.', parkAt: undefined });
      }
    });

    it('wait for all else the card can ask for', () => {
      const leftover: NextStep = { firstHome: false, what: 'road', types: ['commercial'], partly: true, at: { x: 1, y: 2 } };
      const over = (rest: Partial<MilestoneInput>) => status(5000, METROPOLIS, { ...held, ...rest });
      expect(over({ laborWarning: 'jobs' })).toMatchObject({ notice: { text: 'jobs' }, advice: null, parkAt: undefined });
      expect(over({ slowed: true })).toMatchObject({ advice: expect.stringMatching(/^Unhappy: land value/), parkAt: undefined });
      expect(over({ taxRate: 'high', nextTaxRate: 'high' }).advice).toMatch(/^High tax/);
      expect(over({ fewServices: true, unserved: { lacking: 39, total: 73, empty: 0 } }).advice).toMatch(/lack a service/);
      expect(over({ nextStep: leftover })).toMatchObject({ advice: 'Some Commercial land needs a road beside it.', place: leftover.at, parkAt: undefined });
      expect(over({ wanted: ['residential'] })).toMatchObject({ advice: 'Shops and industry need workers: zone homes by a road near services.', parkAt: undefined });
    });
  });

  it('a Megacity with nothing left to save for hears of Low tax, until it is chosen or would not pay the bills', () => {
    const RICH = 'Your city is rich: choose the Low tax in Stats for happier people.';
    const advice = (rest: Partial<MilestoneInput>, milestone = MEGACITY) => status(20_000, milestone, { nextTaxRate: 'normal', ...rest }).advice;
    expect(advice({})).toBe(RICH);
    expect(advice({ wanted: ['residential'], landHolds: true, landHeld: { waiting: 40, total: 100, park: { at: { x: 1, y: 1 }, helps: 9 } } })).toBe(RICH);
    for (const rest of [{ nextTaxRate: 'low' }, { monthlyUpkeep: 120_001 }, { landmarks: ['sky_tower'] }] as const) expect(advice(rest)).not.toBe(RICH);
    // No further station is worth the wait for it.
    for (const centralStations of [5, 6, 7]) expect(advice({ centralStations, landmarks: LANDMARKS, money: 0 })).toBe(RICH);
    expect(advice({}, METROPOLIS)).not.toBe(RICH);
    expect(advice({ slowed: true })).toMatch(/^Unhappy/);
    expect(advice({ wanted: ['commercial'], unemployed: 5, employed: 100, jobsCapacity: 170 })).toMatch(/^Workers without a job/);
  });

  it('open jobs that no road joins to the jobless come before more jobs, but not before homes', () => {
    const jobs = { unemployed: 5, employed: 100, jobsCapacity: 170 };
    for (const wanted of [['commercial'], ['commercial', 'industrial']] as const) expect(status(100, 1, { wanted, ...jobs }).advice).toBe('Workers without a job have no road to the open jobs: build one.');
    expect(status(100, 1, { wanted: ['commercial'], ...jobs, jobsCapacity: 100 }).advice).toMatch(/^To grow, zone shops/);
    expect(status(100, 1, jobs).advice).toMatch(/^Zone more blocks/);
  });

  describe('landmarks', () => {
    const metropolis = (rest: Partial<MilestoneInput>) => status(3000, METROPOLIS, { centralStations: 5, landmarks: [], landmarkProgress: NEARLY, ...rest });
    const megacity = (rest: Partial<MilestoneInput>, population = 9000) => status(population, MEGACITY, { landmarkProgress: NEARLY, ...rest });
    const ENOUGH = 'Enough stations stand: now zone more blocks for more people.';
    const BLOCKS = 'Zone more blocks, and give them all four services.';

    it('are what a Metropolis with five stations hears of, after the stations and with advice until one can be built', () => {
      expect(metropolis({ centralStations: 4 }).needs).toBe('Megacity needs 5 Central Stations (4 now). See busy roads in Data.');
      expect(metropolis({})).toMatchObject({ needs: 'Megacity needs a landmark: put parks near 2,000 residents (1,240 now).', advice: ENOUGH });
      expect(metropolis({ landmarkProgress: { ...NEARLY, parkResidents: 2000 }, money: 399_999 })).toMatchObject({ needs: 'Megacity needs a landmark. The Garden costs 400,000.', advice: ENOUGH });
      expect(metropolis({ landmarkProgress: { ...NEARLY, skyscraperJobs: 400 }, money: 400_000 })).toMatchObject({ needs: 'Megacity needs a landmark: you can build the Sky Tower now.', advice: null });
      expect(metropolis({ landmarkProgress: EARNED, money: 0 }).needs).toBe('Megacity needs a landmark. The Garden or Sky Tower costs 400,000.');
      expect(metropolis({ landmarkProgress: EARNED }).needs).toBe('Megacity needs a landmark: you can build the Garden or Sky Tower now.');
      for (const landmark of LANDMARKS) expect(metropolis({ landmarks: [landmark] })).toMatchObject({ needs: null, advice: ENOUGH });
    });

    it('give way to a missing building, to missing happiness and to the advice for an unhappy city', () => {
      expect(metropolis({ missingForNext: ['park'] })).toMatchObject({ needs: 'Megacity also needs: Park.', advice: null });
      expect(status(8000, METROPOLIS, { landmarks: [], centralStations: 5, happiness: 0.7 }).needs).toMatch(/75% happiness/);
      expect(metropolis({ slowed: true })).toMatchObject({ needs: null, advice: expect.stringMatching(/^Unhappy/) });
      expect(metropolis({ slowed: true, budgetWarning: 'money' })).toMatchObject({ needs: expect.stringMatching(/^Megacity needs a landmark/), advice: null });
      expect(megacity({ centralStations: 5, slowed: true })).toMatchObject({ needs: null, advice: expect.stringMatching(/^Unhappy/) });
    });

    it('ask for the tax as the stations do, and no other sentence takes that back', () => {
      // 100,000 a month.
      const needs = (nextTaxRate: TaxRate, money: number) => metropolis({ landmarkProgress: { ...NEARLY, parkResidents: 2000 }, nextTaxRate, money }).needs;
      expect(needs('low', 299_999)).toBe('Megacity needs a landmark. The Garden costs 400,000: raise the tax in Stats.');
      expect(needs('low', 300_000)).toBe('Megacity needs a landmark. The Garden costs 400,000.');
      for (const rate of ['normal', 'high'] as const) expect(needs(rate, 0)).toBe('Megacity needs a landmark. The Garden costs 400,000.');
      // High is for saving, also for a landmark.
      expect(metropolis({ nextTaxRate: 'high', money: 0 }).advice).toBe(ENOUGH);
      const unhappy = (rest: Partial<MilestoneInput>) => status(8000, METROPOLIS, { centralStations: 5, landmarks: [], happiness: 0.6, ...rest }).needs;
      expect(unhappy({ money: 0 })).toMatch(/: add jobs and parks\.$/);
      expect(unhappy({})).toMatch(/: cut taxes or add parks\.$/);
    });

    it('are no wish of a Megacity under a red notice, but the next tier still names them', () => {
      const wish = { landmarks: [], landmarkProgress: EARNED };
      for (const bad of [{ budgetWarning: 'money' }, { missingForGrowth: ['school'] }, { power: { need: 900, supply: 400 } }] as const) {
        expect(megacity({ ...wish, ...bad })).toMatchObject({ notice: { tone: 'bad' }, needs: null, advice: null });
        expect(metropolis({ ...wish, ...bad }).needs).toMatch(/^Megacity needs a landmark/);
      }
      expect(megacity({ ...wish, laborWarning: 'jobs' })).toMatchObject({ notice: { tone: 'warn' }, needs: 'You can build the Garden or Sky Tower now.' });
    });

    it('are all that a Megacity is asked to save for, always with advice below, also when one can be built', () => {
      const [garden, tower] = LANDMARKS;
      const steps: [Partial<MilestoneInput>, string | null][] = [
        [{ landmarks: [tower] }, 'For the Garden, put parks near 2,000 residents (1,240 now).'],
        [{ landmarks: [garden] }, 'For the Sky Tower, grow skyscrapers with 400 jobs (300 now).'],
        [{ landmarks: [tower], landmarkProgress: EARNED, money: 799_999 }, 'Save 800,000 for the Garden.'],
        [{ landmarks: [garden], landmarkProgress: EARNED, money: 800_000 }, 'You can build the Sky Tower now.'],
        // A Megacity of an older save, or one whose landmark was bulldozed.
        [{ landmarks: [] }, 'For the Garden, put parks near 2,000 residents (1,240 now).'],
        [{ landmarks: [], landmarkProgress: EARNED, money: 0 }, 'Save 400,000 for the Garden or Sky Tower.'],
        [{ money: 0 }, null],
        [{ money: 5_000_000 }, null],
      ];
      for (const [rest, needs] of steps) {
        for (const population of [9000, 45_000]) for (const centralStations of [0, 5, 6, 7]) expect(megacity({ centralStations, ...rest }, population)).toMatchObject({ needs, advice: BLOCKS });
        expect(needs?.length ?? 0).toBeLessThanOrEqual(70);
      }
    });
  });

  it('once the people are there, a Metropolis that waits for a landmark is told to zone for the people after them', () => {
    const at = (population: number) => status(population, METROPOLIS, { centralStations: 5, landmarks: [], landmarkProgress: NEARLY }).advice;
    expect(at(7999)).toMatch(/^Enough stations stand/);
    expect(at(8000)).toBe('Zone more blocks, and give them all four services.');
  });

  it('a City without a station hears that Metropolis needs one', () => {
    expect(status(2600, CITY, { missingForNext: missingForNext(CITY, []) })).toMatchObject({ goal: { progress: 1 }, needs: 'Metropolis also needs: Central Station.', advice: null });
  });

  it('a Metropolis hears about happiness once the people are there, then about stations', () => {
    const stations = 'Megacity needs 5 Central Stations (3 now). See busy roads in Data.';
    expect(status(2600, METROPOLIS, { centralStations: 3, happiness: 0.6 })).toMatchObject({ needs: stations, advice: null });
    expect(status(7999, METROPOLIS, { happiness: 0.6 }).needs).toBeNull();
    expect(status(8000, METROPOLIS, { happiness: 0.619, centralStations: 3 }).needs).toBe('Megacity also needs 75% happiness (now 61%): cut taxes or add parks.');
    expect(status(8000, METROPOLIS, { happiness: 0.7499 }).needs).toBe('Megacity also needs 75% happiness (now 74%): cut taxes or add parks.');
    expect(status(8000, METROPOLIS, { happiness: 0.7, wanted: ['commercial', 'industrial'] }).needs).toBe('Megacity also needs 75% happiness (now 70%): add jobs and parks.');
    expect(status(8000, METROPOLIS, { happiness: 0.75, centralStations: 4 }).needs).toBe('Megacity needs 5 Central Stations (4 now). See busy roads in Data.');
    expect(status(8000, METROPOLIS, { happiness: 0.75 }).needs).toBeNull();
  });

  it('a Metropolis that cannot pay for the next station hears its price and how to earn it, and where to put it once it can', () => {
    const next = (centralStations: number, money: number, rest: Partial<MilestoneInput> = {}) => status(3000, METROPOLIS, { centralStations, money, ...rest });
    expect(next(3, 107_999)).toMatchObject({ needs: 'Megacity needs 5 Central Stations (3 now). The next costs 108,000.', advice: 'Zone more blocks, and give them all four services.' });
    expect(next(3, 108_000)).toMatchObject({ needs: 'Megacity needs 5 Central Stations (3 now). See busy roads in Data.', advice: null });
    expect(next(4, 323_999).needs).toBe('Megacity needs 5 Central Stations (4 now). The next costs 324,000.');
    expect(next(4, 0, { laborWarning: 'jobs' })).toMatchObject({ needs: expect.stringMatching(/324,000/), advice: null });
    expect(next(4, 0, { slowed: true })).toMatchObject({ needs: null, advice: expect.stringMatching(/^Unhappy/) });
    expect(status(8000, METROPOLIS, { centralStations: 4, money: 0, happiness: 0.7 })).toMatchObject({ needs: expect.stringMatching(/75% happiness/), advice: null });
  });

  it('asks for a higher tax while Low delays a station, and for a lower one when High has no station to pay for', () => {
    const start = 'Megacity needs 5 Central Stations (4 now). The next costs 324,000';
    // 100,000 a month.
    const needs = (nextTaxRate: TaxRate, money: number) => status(3000, METROPOLIS, { centralStations: 4, nextTaxRate, money }).needs;
    expect(needs('low', 223_999)).toBe(`${start}: raise the tax in Stats.`);
    expect(needs('low', 224_000)).toBe(`${start}.`);
    for (const rate of ['normal', 'high'] as const) expect(needs(rate, 0)).toBe(`${start}.`);

    const advice = (nextTaxRate: TaxRate, rest: Partial<MilestoneInput> = {}) => status(3000, METROPOLIS, { nextTaxRate, ...rest }).advice;
    expect(advice('high')).toBe('High tax halves growth: lower it in Stats to grow faster.');
    expect(advice('high', { centralStations: 4, money: 0 })).toBe('Zone more blocks, and give them all four services.');
    for (const rate of ['low', 'normal'] as const) expect(advice(rate)).toBe('Enough stations stand: now zone more blocks for more people.');
    expect(status(41_230, MEGACITY, { nextTaxRate: 'high' }).advice).toMatch(/^High tax halves growth/);
    expect(status(900, CITY, { nextTaxRate: 'high' }).advice).toMatch(/^High tax halves growth/);
    // Land left over beside buildings waits, a whole zone that cannot grow does not.
    const step = (partly: boolean): NextStep => ({ firstHome: false, what: 'slope', types: ['residential'], partly });
    expect(advice('high', { nextStep: step(true) })).toMatch(/^High tax halves growth/);
    expect(advice('high', { nextStep: step(false) })).toMatch(/^The Residential zone is on a slope/);
  });

  it('never asks for a rate that another sentence would take back', () => {
    // 150,000 on High are 125,000 on Normal and 100,000 on Low.
    const high = { taxRate: 'high', nextTaxRate: 'high', monthlyIncome: 150_000 } as const;
    expect(status(900, CITY, { ...high, monthlyUpkeep: 125_000 }).advice).toMatch(/lower it in Stats/);
    expect(status(900, CITY, { ...high, monthlyUpkeep: 125_001 }).advice).not.toMatch(/lower it in Stats/);
    const unhappy = (rest: Partial<MilestoneInput>) => status(8000, METROPOLIS, { happiness: 0.6, ...rest }).needs;
    expect(unhappy({ ...high, monthlyUpkeep: 125_001 })).toMatch(/: add jobs and parks\.$/);
    const normal = { taxRate: 'normal', nextTaxRate: 'normal', monthlyIncome: 125_000 } as const;
    expect(unhappy({ ...normal, monthlyUpkeep: 100_000 })).toMatch(/: cut taxes or add parks\.$/);
    expect(unhappy({ ...normal, monthlyUpkeep: 100_001 })).toMatch(/: add jobs and parks\.$/);
    // On Low the next station would ask to raise it.
    expect(unhappy({ ...normal, centralStations: 4, money: 0 })).toMatch(/: add jobs and parks\.$/);
    expect(unhappy({ ...high, centralStations: 4, money: 0 })).toMatch(/: cut taxes or add parks\.$/);
  });

  it('counts the train fares in full at every rate', () => {
    const high = { taxRate: 'high', nextTaxRate: 'high', monthlyIncome: 150_000, monthlyFees: 6000 } as const;
    expect(status(900, CITY, { ...high, monthlyUpkeep: 131_000 }).advice).toMatch(/lower it in Stats/);
    expect(status(900, CITY, { ...high, monthlyUpkeep: 131_001 }).advice).not.toMatch(/lower it in Stats/);
    // 106,000 a month towards a station of 324,000.
    const needs = (money: number) => status(3000, METROPOLIS, { centralStations: 4, nextTaxRate: 'low', monthlyFees: 6000, money }).needs;
    expect(needs(217_999)).toMatch(/: raise the tax in Stats\.$/);
    expect(needs(218_000)).toMatch(/costs 324,000\.$/);
  });

  it('the unhappy advice outranks the stations, but not the happiness Megacity waits for; beside a notice the stations are back', () => {
    const slowed = true;
    expect(status(3000, METROPOLIS, { slowed, centralStations: 3 })).toMatchObject({ needs: null, advice: 'Unhappy: land value is low. Add services and parks near homes.' });
    expect(status(3000, METROPOLIS, { slowed, centralStations: 3, budgetWarning: 'money' })).toMatchObject({ needs: 'Megacity needs 5 Central Stations (3 now). See busy roads in Data.', advice: null });
    expect(status(8000, METROPOLIS, { slowed, centralStations: 3, happiness: 0.5 }).needs).toMatch(/75% happiness \(now 50%\)/);
  });

  it('shows the lower number when population falls below the current tier', () => {
    expect(status(40, 2)).toMatchObject({ tier: 'Town', goal: { progress: 0.05, count: '40 / 800' } });
  });

  it('from Town on, a slowed city gets the unhappy advice; the missing list and notices still outrank it', () => {
    const unhappy = 'Unhappy: land value is low. Add services and parks near homes.';
    const slowed = true;
    expect(status(500, 2, { slowed }).advice).toBe(unhappy);
    for (const milestone of [CITY, METROPOLIS, MEGACITY]) expect(status(1200, milestone, { slowed }).advice).toBe(unhappy);
    expect(status(500, 2, { slowed, missingForNext: ['park'] })).toMatchObject({ needs: 'City also needs: Park.', advice: null });
    expect(status(1200, CITY, { slowed, laborWarning: 'jobs' }).advice).toBeNull();
    expect(status(150, 1, { slowed }).advice).toBe('Zone more blocks, and give them all four services.');
  });

  it.each([
    ['land', 'Unhappy: land value is low. Add services and parks near homes.'],
    ['jobs', 'Unhappy: too many have no job. Zone shops and industry.'],
    ['budget', 'Unhappy: money is short. Earn more than you spend, and save.'],
    ['traffic', 'Unhappy: roads are too full. Add bus stops or a second way round.'],
    ['tax', 'Unhappy: the tax is high. Lower it in Stats.'],
  ] as const)('names only what costs the most happiness: %s', (lack, advice) => {
    expect(status(1200, CITY, { slowed: true, lack }).advice).toBe(advice);
    expect(advice.length).toBeLessThanOrEqual(70);
  });

  it('names the subway to a city with full roads from Metropolis on', () => {
    const advice = 'Unhappy: roads are too full. Add bus stops, a subway or more roads.';
    expect(status(3000, METROPOLIS, { slowed: true, lack: 'traffic' }).advice).toBe(advice);
    expect(advice.length).toBeLessThanOrEqual(70);
  });

  it('asks an unhappy city to join the open jobs that the jobless cannot reach, not for more of them', () => {
    const jobs = { slowed: true, unemployed: 20, employed: 80, jobsCapacity: 150 };
    expect(status(1200, CITY, { ...jobs, lack: 'jobs' }).advice).toBe('Workers without a job have no road to the open jobs: build one.');
    expect(status(1200, CITY, { ...jobs, lack: 'land' }).advice).toMatch(/^Unhappy: land value/);
  });

  it('does not ask to cut the taxes again', () => {
    expect(status(8000, METROPOLIS, { happiness: 0.6, taxRate: 'high', nextTaxRate: 'low' }).needs).toMatch(/add jobs and parks\.$/);
  });

  it('the unhappy advice outranks land left over beside buildings, but not homes without power', () => {
    const slope: NextStep = { firstHome: false, what: 'slope', types: ['residential'], partly: true };
    for (const milestone of [2, CITY, METROPOLIS, MEGACITY]) {
      const at = (rest: Partial<MilestoneInput>) => status(700, milestone, { centralStations: milestone === MEGACITY ? 7 : 2, money: 0, ...rest });
      expect(at({ nextStep: slope }).advice).toBe('Marked Residential land is on a slope. Bulldoze it, zone flat land.');
      expect(at({ nextStep: slope, slowed: true })).toMatchObject({ needs: null, advice: 'Unhappy: land value is low. Add services and parks near homes.' });
      expect(at({ nextStep: { ...slope, what: 'join', partly: false }, slowed: true }).advice).toBe("The Residential zone has no power: join its road to the Power Plant's.");
    }
  });

  it('keeps every advice and missing list within two lines of the goal card', () => {
    for (let milestone = 0; milestone < MEGACITY; milestone++) {
      for (const slowed of [false, true]) expect(status(1, milestone, { slowed }).advice?.length ?? 0).toBeLessThanOrEqual(70);
      const missing = missingForNext(milestone, []);
      if (missing.length > 0) expect(status(0, milestone, { missingForNext: missing }).needs!.length).toBeLessThanOrEqual(70);
    }
    const landmarks = { centralStations: 5, landmarks: [] };
    for (const rest of [{ happiness: 0.74 }, { centralStations: 4 }, landmarks, { ...landmarks, money: 0 }, { ...landmarks, landmarkProgress: NEARLY }]) expect(status(25_000, METROPOLIS, rest).needs!.length).toBeLessThanOrEqual(70);
  });
});

describe('milestoneMessage', () => {
  it.each([
    [1, 'Your settlement is now a', 'Village!', [Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL], 'Unlocked: Water Tower, Police, Fire, Hospital and School.', 'Build all five near your homes. Houses grow taller only where every one of them reaches.'],
    [2, 'Your village is now a', 'Town!', [Tool.WIND_TURBINE, Tool.PARK, Tool.BUS_STOP], 'Unlocked: Wind Turbine, Park and Bus Stop.', 'Put a park on a garden in the middle of a built-up block: buildings near it can reach level 5. A bus stop near homes and one near jobs take people off the roads.'],
    [3, 'Your town is now a', 'City!', [Tool.SOLAR_FARM, Tool.CENTRAL_STATION, Tool.HARBOUR, Tool.FERRY_TERMINAL, Tool.RAIL], 'Unlocked: Solar Farm, Central Station, Harbour, Ferry Terminal and Rail.', 'Put a Central Station by your busiest roads: it halves traffic, and buildings round it can grow denser. In Stats you can now choose the tax.'],
    [4, 'Your city is now a', 'Metropolis!', [Tool.NUCLEAR_PLANT, Tool.AIRPORT, ...LANDMARKS, Tool.SUBWAY], 'Unlocked: Nuclear Plant, Airport, Botanical Garden, Sky Tower and Subway.', 'A Megacity needs a landmark. Put parks near 2,000 residents for the Garden, or grow 400 jobs in skyscrapers for the Sky Tower.'],
    [5, 'Your metropolis is now a', 'Megacity!', [Tool.FUSION_PLANT], 'Unlocked: Fusion Plant.', 'Few cities get this far. Can yours hold 12,000 people? Or start another city on a new map from the Menu.'],
  ])('tier %i, in at most 35 words below the pictures', (to, lead, tier, unlocks, gives, body) => {
    expect(milestoneMessage(to, MILESTONES[to].population, NORMAL)).toEqual({ lead, tier, unlocks, gives, body });
    expect(body.split(' ').length).toBeLessThanOrEqual(35);
  });

  it('a Megacity aims at the number of people that is its goal', () => {
    const body = (population: number, mapTiles = NORMAL) => milestoneMessage(MEGACITY, population, mapTiles).body;
    const populations = [8000, 9601, 11_999, 12_000, 14_000, 30_000, 32_000, 39_999];
    const aims = populations.map((population) => body(population).match(/hold ([\d,]+ people)\?/)?.[1]);
    expect(aims).toEqual(['12,000 people', '12,000 people', '12,000 people', '16,000 people', '16,000 people', '32,000 people', '40,000 people', '40,000 people']);
    expect(aims).toEqual(populations.map((population) => status(population, MEGACITY).goal.name));
    expect(body(40_000)).toMatch(/^Few cities get this far\. Start another city on a new map from the Menu\.$/);
    expect(body(40_000, LARGE)).toMatch(/hold 60,000 people\?/);
  });

  it('leaves the goal and a warning in red above it, but no needs and no advice', () => {
    const at = { x: 3, y: 4 };
    const dark = status(130, 1, { missingForNext: ALL_SERVICES, blackout: { dark: 6, total: 52, homesDark: false, lostTax: 900, cause: 'join', at, to: { x: 9, y: 5 } } });
    expect(besideMessage(dark)).toEqual({ tier: 'Village', goal: { name: 'Town', progress: 130 / MILESTONES[2].population, count: `130 / ${MILESTONES[2].population}` }, notice: dark.notice, needs: null, advice: null });
    expect(dark.notice).toMatchObject({ tone: 'bad', at, to: { x: 9, y: 5 } });
    expect(besideMessage(status(130, 1, { budgetWarning: 'money' })).notice).toEqual({ tone: 'bad', text: 'money' });
    expect(besideMessage(status(130, 1, { laborWarning: 'jobs' })).notice).toBeNull();
    expect(besideMessage(status(130, 1)).notice).toBeNull();
  });

  it('states the conditions the simulation checks', () => {
    expect(MILESTONES[MEGACITY]).toMatchObject({ population: 8000, happiness: 0.75, centralStations: 5, landmarks: 1 });
  });
});

describe('skyscraperMessage', () => {
  it('says how to get one, and where it is', () => {
    expect(skyscraperMessage({ x: 4, y: 9 })).toEqual({
      lead: 'Your city now has a', tier: 'Skyscraper!', unlocks: [], gives: 'Shops and offices on 3 by 2 tiles or more can become one.',
      body: 'The more tiles it stands on, the taller it is. To see behind it, turn the map or draw buildings low: buttons at the lower right. Jobs in skyscrapers earn the Sky Tower.', at: { x: 4, y: 9 },
    });
  });
});

describe('the message for a landmark just earned', () => {
  const city = (landmarks: ToolCity['landmarks'] = [], landmarkProgress = EARNED, milestone = METROPOLIS): ToolCity => ({ population: 3000, milestone, centralStations: 3, landmarks, landmarkProgress, subwayEntrances: 0, railRiders: 0 });
  const [garden, tower] = [Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER];

  it('says what it gives and its price now, and that the other one doubles while neither stands', () => {
    expect(landmarkMessage(garden, city())).toEqual({
      lead: 'You can build a', tier: 'Botanical Garden', unlocks: [garden], gives: 'Parks then reach 6 tiles instead of 4.', body: 'It costs 400,000. The second landmark costs twice as much.',
    });
    expect(landmarkMessage(tower, city(['botanical_garden']))).toEqual({
      lead: 'You can build the', tier: 'Sky Tower', unlocks: [tower], gives: 'Buildings within 12 tiles can grow denser.', body: 'It costs 800,000.',
    });
  });

  it('is only for those that a city earns, not for one that stands, nor before Metropolis', () => {
    expect(earnedLandmarks(city())).toEqual([garden, tower]);
    expect(earnedLandmarks(city([], NEARLY))).toEqual([]);
    expect(earnedLandmarks(city([], EARNED, CITY))).toEqual([]);
    // Its button comes back when it is bulldozed, and that is no news.
    expect(earnedLandmarks(city(['sky_tower'], NEARLY))).toEqual([tower]);
  });

  it('goes once the landmark stands or is no longer earned', () => {
    expect(landmarksToAnnounce([garden, tower], city())).toEqual([garden, tower]);
    expect(landmarksToAnnounce([garden, tower], city(['botanical_garden']))).toEqual([tower]);
    expect(landmarksToAnnounce([garden, tower], city([], { skyscraperJobs: 400, parkResidents: 1999 }))).toEqual([tower]);
  });
});

describe('locked tools', () => {
  const TOOLS = [Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER];
  const city = (population: number, milestone: number, rest: Partial<ToolCity> = {}): ToolCity =>
    ({ population, milestone, centralStations: 0, landmarks: [], landmarkProgress: { skyscraperJobs: 0, parkResidents: 0 }, subwayEntrances: 0, railRiders: 0, ...rest });
  const earned = { landmarkProgress: EARNED };

  it('names the next tier with live progress', () => {
    expect(lockedToolMessage(Tool.POLICE_STATION, city(35, 0), [])).toBe('Police unlocks at Village: population 35 / 60.');
  });

  it('adds the buildings the next tier still waits for', () => {
    expect(lockedToolMessage(Tool.PARK, city(315, 1), ['fire_station', 'school'])).toBe(
      'Park unlocks at Town: population 315 / 300. Town also needs: Fire, School.',
    );
  });

  it('says the same of the bus stop, Rail, the subway, the harbours and the airport, which the toolbar shows only once they are unlocked and which no tier asks for', () => {
    expect(lockedToolMessage(Tool.BUS_STOP, city(35, 0), [])).toBe('Bus Stop unlocks at Town, after Village.');
    expect(lockedToolMessage(Tool.BUS_STOP, city(300, BUS_FROM), [])).toBeNull();
    expect(MILESTONES.map((_, tier) => onToolbar(Tool.BUS_STOP, city(0, tier), Tool.SELECT))).toEqual([false, false, true, true, true, true]);
    expect(lockedToolMessage(Tool.RAIL, city(35, 0), [])).toBe('Rail unlocks at City, after Town.');
    expect(lockedToolMessage(Tool.RAIL, city(640, 2), ['park'])).toBe('Rail unlocks at City: population 640 / 800. City also needs: Park.');
    expect(lockedToolMessage(Tool.RAIL, city(800, CITY), [])).toBeNull();
    expect(lockedToolMessage(Tool.HARBOUR, city(35, 0), [])).toBe('Harbour unlocks at City, after Town.');
    for (const tool of [Tool.RAIL, Tool.HARBOUR, Tool.FERRY_TERMINAL]) expect(MILESTONES.map((_, tier) => onToolbar(tool, city(0, tier), Tool.SELECT))).toEqual([false, false, false, true, true, true]);
    expect(MILESTONES.map((_, tier) => onToolbar(Tool.AIRPORT, city(0, tier), Tool.SELECT))).toEqual([false, false, false, false, true, true]);
    expect(Object.values(Tool).filter((tool) => !onToolbar(tool, city(0, 0), Tool.SELECT))).toEqual([Tool.HARBOUR, Tool.FERRY_TERMINAL, Tool.AIRPORT, ...LANDMARKS, Tool.BUS_STOP, Tool.RAIL, Tool.SUBWAY]);
    expect(MILESTONES.map((_, tier) => onToolbar(Tool.SUBWAY, city(0, tier), Tool.SELECT))).toEqual([false, false, false, false, true, true]);
    expect(lockedToolMessage(Tool.SUBWAY, city(35, 0), [])).toBe('Subway unlocks at Metropolis, after City.');
    expect(lockedToolMessage(Tool.SUBWAY, city(3000, METROPOLIS), [])).toBeNull();
    // No tier waits for a stop either.
    expect(missingForNext(BUS_FROM, [])).toEqual(['park']);
    expect(missingForNext(CITY, [])).toEqual(['central_station']);
  });

  it('a landmark has a button from when it is earned until it stands, and always while it is in hand', () => {
    const shown = (at: ToolCity, held: Tool = Tool.SELECT) => TOOLS.map((tool) => onToolbar(tool, at, held));
    expect(MILESTONES.map((_, tier) => shown(city(3000, tier, earned)))).toEqual([0, 1, 2, 3, 4, 5].map((tier) => [tier >= METROPOLIS, tier >= METROPOLIS]));
    expect(shown(city(3000, METROPOLIS))).toEqual([false, false]);
    expect(shown(city(3000, METROPOLIS, { landmarkProgress: { skyscraperJobs: 400, parkResidents: 1999 } }))).toEqual([false, true]);
    expect(shown(city(3000, METROPOLIS, { ...earned, landmarks: ['sky_tower'] }))).toEqual([true, false]);
    // By its key, whatever the city lacks.
    for (const at of [city(0, 0), city(3000, METROPOLIS), city(3000, METROPOLIS, { ...earned, landmarks: ['sky_tower'] })]) expect(shown(at, Tool.SKY_TOWER)[1]).toBe(true);
  });

  it('says of a landmark which tier it waits for, then what it asks for, then that it stands', () => {
    const says = (at: ToolCity) => TOOLS.map((tool) => lockedToolMessage(tool, at, []));
    expect(says(city(35, 0))).toEqual(['Botanical Garden unlocks at Metropolis, after City.', 'Sky Tower unlocks at Metropolis, after City.']);
    expect(says(city(3000, METROPOLIS, { landmarkProgress: { skyscraperJobs: 212, parkResidents: 1340 } }))).toEqual([
      'Botanical Garden needs parks near 2,000 residents (1,340 now).', 'Sky Tower needs 400 jobs in skyscrapers (212 now).',
    ]);
    expect(says(city(3000, METROPOLIS, earned))).toEqual([null, null]);
    expect(says(city(3000, METROPOLIS, { ...earned, landmarks: ['botanical_garden'] }))).toEqual(['Botanical Garden stands already: a city has only one.', null]);
  });

  it('gives only the order for a later tier', () => {
    expect(lockedToolMessage(Tool.CENTRAL_STATION, city(35, 0), ['power_plant'])).toBe('Central Station unlocks at City, after Town.');
    expect(lockedToolMessage(Tool.PARK, city(35, 0), [])).toBe('Park unlocks at Town, after Village.');
  });

  it('is null for a tool that can be used', () => {
    expect(lockedToolMessage(Tool.POLICE_STATION, city(0, 1), ALL_SERVICES)).toBeNull();
    expect(lockedToolMessage(Tool.POWER_PLANT, city(0, 0), [])).toBeNull();
    for (const tool of [Tool.SELECT, Tool.ROAD, Tool.BULLDOZE, Tool.ZONE_RESIDENTIAL, Tool.TERRAIN_LEVEL]) {
      expect(lockedToolMessage(tool, city(0, 0), [])).toBeNull();
    }
  });

  it('toolLockedUntil names the tier until it is reached', () => {
    expect(toolLockedUntil(Tool.POLICE_STATION, 0)).toBe('Village');
    expect(toolLockedUntil(Tool.POLICE_STATION, 1)).toBeNull();
    expect(Object.values(Tool).filter((tool) => toolLockedUntil(tool, 0) !== null)).toHaveLength(19);
    expect(Object.values(Tool).filter((tool) => toolLockedUntil(tool, CITY) !== null)).toEqual([Tool.NUCLEAR_PLANT, Tool.FUSION_PLANT, Tool.AIRPORT, ...LANDMARKS, Tool.SUBWAY]);
  });
});

describe('peopleMessage', () => {
  it('says how many people the city has, and asks for the next number', () => {
    expect(peopleMessage(16_000, MEGACITY, NORMAL)).toEqual({ lead: 'Your city now has', tier: '16,000 people!', unlocks: [], gives: 'Few cities get this far.', body: 'Can yours hold 20,000 people?' });
    expect(peopleMessage(40_000, MEGACITY, LARGE).body).toBe('Can yours hold 60,000 people?');
    // Never the same words twice in a row, and those of 12,000 not after the message for the last tier either.
    expect(milestoneMessage(MEGACITY, 8000, NORMAL).body).toMatch(/^Few cities get this far\./);
    const [moving, few] = ['People keep moving in.', 'Few cities get this far.'];
    expect(peopleToAimFor(LARGE).map((people) => peopleMessage(people, MEGACITY, LARGE).gives)).toEqual([moving, few, moving, few, moving, few, moving, 'Your city is complete.']);
  });

  it('calls the city complete at the last number of its map, once it is a Megacity', () => {
    const last = { gives: 'Your city is complete.', body: 'Look around, or start another one from the Menu.' };
    expect(peopleMessage(50_000, MEGACITY, 96 * 64)).toMatchObject(last);
    expect(peopleMessage(75_000, MEGACITY, LARGE)).toMatchObject(last);
    // One of the normal size can still get more.
    expect(peopleMessage(40_000, MEGACITY, NORMAL)).toMatchObject({ gives: last.gives, body: 'Open new land, and it can grow to 50,000 people.' });
    expect(peopleMessage(40_000, MEGACITY, 96 * 64).body).toBe('Can yours hold 50,000 people?');
    expect(peopleMessage(40_000, METROPOLIS, NORMAL)).toMatchObject({ gives: 'Few cities get this far.', body: 'Now make it a Megacity.' });
  });
});

describe('messageMs', () => {
  const wordy = (words: number) => messageMs({ lead: 'one two', tier: 'three', unlocks: [], gives: 'four', body: Array(words - 4).fill('word').join(' ') });

  it('is 20 s up to 40 words, then 0.3 s more for each, and never above 40 s', () => {
    expect([10, 40, 41, 84, 106, 107, 300].map(wordy)).toEqual([20_000, 20_000, 20_300, 33_200, 39_800, 40_000, 40_000]);
  });

  it('gives every tier a time that fits its message', () => {
    for (let tier = 1; tier < MILESTONES.length; tier++) expect(messageMs(milestoneMessage(tier, 100, NORMAL))).toBeLessThan(40_000);
  });
});
