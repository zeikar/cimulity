import { describe, expect, it } from 'vitest';
import { besideMessage, lockedToolMessage, milestoneMessage, milestoneStatus, onToolbar, skyscraperMessage, toolLockedUntil } from './milestoneStatus';
import type { MilestoneInput } from './milestoneStatus';
import type { ToolCity } from './toolInfo';
import { laborStatus, laborWarning } from './laborStatus';
import type { Blackout } from '@/game/core/blackout';
import type { BuildingType } from '@/game/core/Building';
import { CITY, MILESTONES, METROPOLIS, missingForGrowth, missingForNext } from '@/game/core/milestones';
import type { NextStep } from '@/game/core/nextStep';
import type { TaxRate } from '@/game/core/taxes';
import { Tool } from '@/game/tools';

const MEGACITY = MILESTONES.length - 1;
const LANDMARKS: readonly Tool[] = [Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER];
const ALL_SERVICES = missingForNext(1, []);
const ALL_ZONES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

/** A rich city with everything built, nothing wrong and demand in balance. */
const status = (population: number, milestone: number, rest: Partial<MilestoneInput> = {}) =>
  milestoneStatus({ population, milestone, money: 1_000_000, wanted: ALL_ZONES, happiness: 0.8, centralStations: 6, missingForNext: [], missingForGrowth: [], offRoad: [], blackout: null, taxRate: 'normal', nextTaxRate: 'normal', monthlyIncome: 150_000, monthlyFares: 0, monthlyUpkeep: 50_000, nextStep: null, employed: 100, unemployed: 0, jobsCapacity: 100, budgetWarning: null, laborWarning: null, slowed: false, lack: 'land', ...rest });

describe('milestoneStatus', () => {
  it.each([
    [1, 150, 'Village', 'Town', 0.5, '150 / 300', 'Zone more blocks, and give them all four services.'],
    [2, 200, 'Town', 'City', 0.25, '200 / 800', 'Zone more blocks, and give them all four services.'],
    [3, 1250, 'City', 'Metropolis', 0.5, '1,250 / 2,500', 'Zone more blocks, on the hills too, and Raise the shores.'],
    [4, 2000, 'Metropolis', 'Megacity', 0.25, '2,000 / 8,000', 'Enough stations stand: now zone more blocks for more people.'],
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

  describe('a blackout', () => {
    const DARK: Blackout = { dark: 6, total: 52, homesDark: false, lostTax: 900, cause: 'join', at: { x: 3, y: 4 } };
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
      expect(status(0, 0, { ...nobody, blackout: null }).notice?.text).toMatch(/Start a new city/);
    });
  });

  it('a homes-only Village hears about jobs first, and still what the next tier needs', () => {
    const labor = laborStatus({ employed: 0, unemployed: 35, jobsCapacity: 0 });
    const samples = Array.from({ length: 20 }, (_, tick) => ({ tick, population: 35, money: 0, happiness: 0, congestion: 0, unemploymentRate: labor.rate, slowed: false, lack: null, wanted: [] }));
    const missing = { missingForNext: missingForNext(1, []), missingForGrowth: missingForGrowth([]) };
    expect(status(35, 1, { ...missing, laborWarning: laborWarning(labor, samples) })).toMatchObject({
      notice: { tone: 'warn', text: '100% of workers have no job. Zone commercial or industrial land beside a road.' },
      needs: 'Town also needs: Water Tower, Police, Fire, Hospital, School.',
    });
  });

  it('a Settlement is not told about buildings it cannot place', () => {
    expect(status(40, 0, { missingForNext: missingForNext(0, []), missingForGrowth: missingForGrowth([]) }).notice).toBeNull();
  });

  it('at Megacity the goal is a number of people, and from 24,000 on there is nothing at all while the city is healthy', () => {
    const goal = (population: number) => status(population, MEGACITY).goal;
    expect(goal(8000)).toEqual({ name: '16,000 people', progress: 0.5, count: '8,000' });
    expect(goal(15_999)).toMatchObject({ name: '16,000 people', count: '15,999' });
    expect(goal(16_000)).toMatchObject({ name: '24,000 people', count: '16,000' });
    expect(goal(23_999)?.name).toBe('24,000 people');
    expect(status(24_000, MEGACITY)).toEqual({ tier: 'Megacity', goal: null, notice: null, needs: null, advice: null });
    expect(status(24_000, MEGACITY, { missingForGrowth: ['water_tower'] })).toEqual({
      tier: 'Megacity', goal: null, notice: { tone: 'bad', text: 'Buildings cannot grow without: Water Tower.' }, needs: null, advice: null,
    });
    expect(status(24_000, MEGACITY, { wanted: ['industrial'], unemployed: 5, jobsCapacity: 200, nextStep: { firstHome: false, what: 'slope', types: ['residential'], partly: true } }).advice).toBeNull();
    // Its conditions are met for good, whatever happens to them later.
    expect(status(9000, MEGACITY, { happiness: 0.2, centralStations: 0, money: 0 }).needs).toBeNull();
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
    expect(status(3000, METROPOLIS, { wanted, centralStations: 5, money: 0 }).advice).toBe(advice);
    expect(advice.length).toBeLessThanOrEqual(70);
  });

  it('open jobs that no road joins to the jobless come before more jobs, but not before homes', () => {
    const jobs = { unemployed: 5, employed: 100, jobsCapacity: 170 };
    for (const wanted of [['commercial'], ['commercial', 'industrial']] as const) expect(status(100, 1, { wanted, ...jobs }).advice).toBe('Workers without a job have no road to the open jobs: build one.');
    expect(status(100, 1, { wanted: ['commercial'], ...jobs, jobsCapacity: 100 }).advice).toMatch(/^To grow, zone shops/);
    expect(status(100, 1, jobs).advice).toMatch(/^Zone more blocks/);
  });

  it('a healthy Megacity is told how to grow until the last goal is reached', () => {
    expect(status(23_999, MEGACITY).advice).toBe('Zone more blocks, and give them all four services.');
    expect(status(24_000, MEGACITY, { wanted: ['residential'] }).advice).toBeNull();
  });

  it('a City without a station hears that Metropolis needs one', () => {
    expect(status(2600, CITY, { missingForNext: missingForNext(CITY, []) })).toMatchObject({ goal: { progress: 1 }, needs: 'Metropolis also needs: Central Station.', advice: null });
  });

  it('a Metropolis hears about happiness once the people are there, then about stations', () => {
    const stations = 'Megacity needs 6 Central Stations (3 now). See busy roads in Data.';
    expect(status(2600, METROPOLIS, { centralStations: 3, happiness: 0.6 })).toMatchObject({ needs: stations, advice: null });
    expect(status(7999, METROPOLIS, { happiness: 0.6 }).needs).toBeNull();
    expect(status(8000, METROPOLIS, { happiness: 0.619, centralStations: 3 }).needs).toBe('Megacity also needs 75% happiness (now 61%): cut taxes or add parks.');
    expect(status(8000, METROPOLIS, { happiness: 0.7499 }).needs).toBe('Megacity also needs 75% happiness (now 74%): cut taxes or add parks.');
    expect(status(8000, METROPOLIS, { happiness: 0.7, wanted: ['commercial', 'industrial'] }).needs).toBe('Megacity also needs 75% happiness (now 70%): add jobs and parks.');
    expect(status(8000, METROPOLIS, { happiness: 0.75, centralStations: 5 }).needs).toBe('Megacity needs 6 Central Stations (5 now). See busy roads in Data.');
    expect(status(8000, METROPOLIS, { happiness: 0.75 }).needs).toBeNull();
  });

  it('a Metropolis that cannot pay for the next station hears its price and how to earn it, and where to put it once it can', () => {
    const next = (centralStations: number, money: number, rest: Partial<MilestoneInput> = {}) => status(3000, METROPOLIS, { centralStations, money, ...rest });
    expect(next(3, 107_999)).toMatchObject({ needs: 'Megacity needs 6 Central Stations (3 now). The next costs 108,000.', advice: 'Zone more blocks, and give them all four services.' });
    expect(next(3, 108_000)).toMatchObject({ needs: 'Megacity needs 6 Central Stations (3 now). See busy roads in Data.', advice: null });
    expect(next(5, 971_999).needs).toBe('Megacity needs 6 Central Stations (5 now). The next costs 972,000.');
    expect(next(5, 0, { laborWarning: 'jobs' })).toMatchObject({ needs: expect.stringMatching(/972,000/), advice: null });
    expect(next(5, 0, { slowed: true })).toMatchObject({ needs: null, advice: expect.stringMatching(/^Unhappy/) });
    expect(status(8000, METROPOLIS, { centralStations: 5, money: 0, happiness: 0.7 })).toMatchObject({ needs: expect.stringMatching(/75% happiness/), advice: null });
  });

  it('asks for a higher tax while Low delays a station, and for a lower one when High has no station to pay for', () => {
    const start = 'Megacity needs 6 Central Stations (5 now). The next costs 972,000';
    // 100,000 a month.
    const needs = (nextTaxRate: TaxRate, money: number) => status(3000, METROPOLIS, { centralStations: 5, nextTaxRate, money }).needs;
    expect(needs('low', 871_999)).toBe(`${start}: raise the tax in Stats.`);
    expect(needs('low', 872_000)).toBe(`${start}.`);
    for (const rate of ['normal', 'high'] as const) expect(needs(rate, 0)).toBe(`${start}.`);

    const advice = (nextTaxRate: TaxRate, rest: Partial<MilestoneInput> = {}) => status(3000, METROPOLIS, { nextTaxRate, ...rest }).advice;
    expect(advice('high')).toBe('High tax halves growth: lower it in Stats to grow faster.');
    expect(advice('high', { centralStations: 5, money: 0 })).toBe('Zone more blocks, and give them all four services.');
    for (const rate of ['low', 'normal'] as const) expect(advice(rate)).toBe('Enough stations stand: now zone more blocks for more people.');
    expect(status(24_000, MEGACITY, { nextTaxRate: 'high' }).advice).toBeNull();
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
    expect(unhappy({ ...normal, centralStations: 5, money: 0 })).toMatch(/: add jobs and parks\.$/);
    expect(unhappy({ ...high, centralStations: 5, money: 0 })).toMatch(/: cut taxes or add parks\.$/);
  });

  it('counts the train fares in full at every rate', () => {
    const high = { taxRate: 'high', nextTaxRate: 'high', monthlyIncome: 150_000, monthlyFares: 6000 } as const;
    expect(status(900, CITY, { ...high, monthlyUpkeep: 131_000 }).advice).toMatch(/lower it in Stats/);
    expect(status(900, CITY, { ...high, monthlyUpkeep: 131_001 }).advice).not.toMatch(/lower it in Stats/);
    // 106,000 a month towards a station of 972,000.
    const needs = (money: number) => status(3000, METROPOLIS, { centralStations: 5, nextTaxRate: 'low', monthlyFares: 6000, money }).needs;
    expect(needs(865_999)).toMatch(/: raise the tax in Stats\.$/);
    expect(needs(866_000)).toMatch(/costs 972,000\.$/);
  });

  it('the unhappy advice outranks the stations, but not the happiness Megacity waits for; beside a notice the stations are back', () => {
    const slowed = true;
    expect(status(3000, METROPOLIS, { slowed, centralStations: 3 })).toMatchObject({ needs: null, advice: 'Unhappy: land value is low. Add services and parks near homes.' });
    expect(status(3000, METROPOLIS, { slowed, centralStations: 3, budgetWarning: 'money' })).toMatchObject({ needs: 'Megacity needs 6 Central Stations (3 now). See busy roads in Data.', advice: null });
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
    ['traffic', 'Unhappy: roads are too full. Add a second way round.'],
    ['tax', 'Unhappy: the tax is high. Lower it in Stats.'],
  ] as const)('names only what costs the most happiness: %s', (lack, advice) => {
    expect(status(1200, CITY, { slowed: true, lack }).advice).toBe(advice);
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
      const at = (rest: Partial<MilestoneInput>) => status(700, milestone, { centralStations: 2, money: 0, ...rest });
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
    for (const rest of [{ happiness: 0.74 }, { centralStations: 5 }]) expect(status(25_000, METROPOLIS, rest).needs!.length).toBeLessThanOrEqual(70);
  });
});

describe('milestoneMessage', () => {
  it.each([
    [1, 'Your settlement is now a', 'Village!', [Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL], 'Unlocked: Water Tower, Police, Fire, Hospital and School.', /^Build all five near your homes\..*at least 25% of all four services reach them\.$/],
    [2, 'Your village is now a', 'Town!', [Tool.PARK], 'Unlocked: Park.', /^Bulldoze a tile in the middle of a built-up block and put a park there\..* Shops within 4 tiles help homes too, and industry that close holds them back\.$/],
    [3, 'Your town is now a', 'City!', [Tool.CENTRAL_STATION, Tool.RAIL], 'Unlocked: Central Station and Rail.', /^Put a station by your busiest roads: within 8 tiles it halves traffic and buildings can grow denser\. Each further station costs three times as much\. Join two with Rail, one near homes and one near jobs: people take the train and pay a fare\. Tall buildings cost more to serve\. Stats now lets you choose the tax: Low grows the city faster, High saves money faster\. Shaping land now costs 60 a tile\.$/],
    [4, 'Your city is now a', 'Metropolis!', LANDMARKS, 'Unlocked: Botanical Garden and Sky Tower.', /^Earn a landmark and its button appears\. The Garden asks for parks near 2,000 residents, and then every park reaches 6 tiles instead of 4\. The Sky Tower asks for 400 jobs in skyscrapers, and buildings near it grow denser\. A Megacity needs 8,000 people, 75% happiness and 6 Central Stations\. Services now reach 27 tiles along the road instead of 18\. Shaping land now costs 150 a tile\.$/],
    [5, 'Your metropolis is now a', 'Megacity!', [], 'This is the highest tier.', /^Few cities get this far\. Can yours hold 16,000 people\? Or start another city on a new map from the Menu\. Shaping land now costs 300 a tile\.$/],
  ])('tier %i', (to, lead, tier, unlocks, gives, body) => {
    expect(milestoneMessage(to, MILESTONES[to].population)).toEqual({ lead, tier, unlocks, gives, body: expect.stringMatching(body) });
  });

  it('quotes the land price of a city that already has the people of a later tier', () => {
    expect(milestoneMessage(3, 2500).body).toMatch(/ Shaping land now costs 150 a tile\.$/);
  });

  it('leaves only a warning in red beside it', () => {
    const at = { x: 3, y: 4 };
    const dark = status(130, 1, { missingForNext: ALL_SERVICES, blackout: { dark: 6, total: 52, homesDark: false, lostTax: 900, cause: 'join', at } });
    expect(besideMessage(dark)).toEqual({ tier: 'Village', goal: null, notice: dark.notice, needs: null, advice: null });
    expect(dark.notice).toMatchObject({ tone: 'bad', at });
    expect(besideMessage(status(130, 1, { budgetWarning: 'money' })).notice).toEqual({ tone: 'bad', text: 'money' });
    expect(besideMessage(status(130, 1, { laborWarning: 'jobs' })).notice).toBeNull();
    expect(besideMessage(status(130, 1)).notice).toBeNull();
  });

  it('states the conditions the simulation checks', () => {
    expect(MILESTONES[MEGACITY]).toMatchObject({ population: 8000, happiness: 0.75, centralStations: 6 });
  });
});

describe('skyscraperMessage', () => {
  it('says how to get one, and where it is', () => {
    expect(skyscraperMessage({ x: 4, y: 9 })).toEqual({
      lead: 'Your city now has a', tier: 'Skyscraper!', unlocks: [], gives: 'Shops and offices at High density become one.',
      body: 'The more tiles it stands on, the taller it is. To see behind it, turn the map or draw buildings low: buttons at the lower right.', at: { x: 4, y: 9 },
    });
  });
});

describe('locked tools', () => {
  const city = (population: number, milestone: number, rest: Partial<ToolCity> = {}): ToolCity =>
    ({ population, milestone, centralStations: 0, landmarks: [], landmarkProgress: { skyscraperJobs: 0, parkResidents: 0 }, ...rest });
  const EARNED = { landmarkProgress: { skyscraperJobs: 400, parkResidents: 2000 } };

  it('names the next tier with live progress', () => {
    expect(lockedToolMessage(Tool.POLICE_STATION, city(35, 0), [])).toBe('Police unlocks at Village: population 35 / 60.');
  });

  it('adds the buildings the next tier still waits for', () => {
    expect(lockedToolMessage(Tool.PARK, city(315, 1), ['fire_station', 'school'])).toBe(
      'Park unlocks at Town: population 315 / 300. Town also needs: Fire, School.',
    );
  });

  it('says the same of Rail, which the toolbar shows only from City on and which no tier asks for', () => {
    expect(lockedToolMessage(Tool.RAIL, city(35, 0), [])).toBe('Rail unlocks at City, after Town.');
    expect(lockedToolMessage(Tool.RAIL, city(640, 2), ['park'])).toBe('Rail unlocks at City: population 640 / 800. City also needs: Park.');
    expect(lockedToolMessage(Tool.RAIL, city(800, CITY), [])).toBeNull();
    expect(MILESTONES.map((_, tier) => onToolbar(Tool.RAIL, city(0, tier), Tool.SELECT))).toEqual([false, false, false, true, true, true]);
    expect(Object.values(Tool).filter((tool) => !onToolbar(tool, city(0, 0), Tool.SELECT))).toEqual([...LANDMARKS, Tool.RAIL]);
    expect(missingForNext(CITY, [])).toEqual(['central_station']);
  });

  it('a landmark has a button from when it is earned until it stands, and always while it is in hand', () => {
    const shown = (at: ToolCity, held: Tool = Tool.SELECT) => LANDMARKS.map((tool) => onToolbar(tool, at, held));
    expect(MILESTONES.map((_, tier) => shown(city(3000, tier, EARNED)))).toEqual([0, 1, 2, 3, 4, 5].map((tier) => [tier >= METROPOLIS, tier >= METROPOLIS]));
    expect(shown(city(3000, METROPOLIS))).toEqual([false, false]);
    expect(shown(city(3000, METROPOLIS, { landmarkProgress: { skyscraperJobs: 400, parkResidents: 1999 } }))).toEqual([false, true]);
    expect(shown(city(3000, METROPOLIS, { ...EARNED, landmarks: ['sky_tower'] }))).toEqual([true, false]);
    // By its key, whatever the city lacks.
    for (const at of [city(0, 0), city(3000, METROPOLIS), city(3000, METROPOLIS, { ...EARNED, landmarks: ['sky_tower'] })]) expect(shown(at, Tool.SKY_TOWER)[1]).toBe(true);
  });

  it('says of a landmark which tier it waits for, then what it asks for, then that it stands', () => {
    const says = (at: ToolCity) => LANDMARKS.map((tool) => lockedToolMessage(tool, at, []));
    expect(says(city(35, 0))).toEqual(['Botanical Garden unlocks at Metropolis, after City.', 'Sky Tower unlocks at Metropolis, after City.']);
    expect(says(city(3000, METROPOLIS, { landmarkProgress: { skyscraperJobs: 212, parkResidents: 1340 } }))).toEqual([
      'Botanical Garden needs parks near 2,000 residents (1,340 now).', 'Sky Tower needs 400 jobs in skyscrapers (212 now).',
    ]);
    expect(says(city(3000, METROPOLIS, EARNED))).toEqual([null, null]);
    expect(says(city(3000, METROPOLIS, { ...EARNED, landmarks: ['botanical_garden'] }))).toEqual(['Botanical Garden stands already: a city has only one.', null]);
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
    expect(Object.values(Tool).filter((tool) => toolLockedUntil(tool, 0) !== null)).toHaveLength(10);
    expect(Object.values(Tool).filter((tool) => toolLockedUntil(tool, CITY) !== null)).toEqual(LANDMARKS);
  });
});
