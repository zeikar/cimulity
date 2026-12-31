import { describe, expect, it } from 'vitest';
import { cityStatus, sampleOf } from './cityStatus';
import { milestoneStatus } from './milestoneStatus';
import type { MilestoneStatus } from './milestoneStatus';
import { STATS_HISTORY_CAPACITY, nextHistory } from './sampleStats';
import type { StatsSample } from './sampleStats';
import { HOME_TURNS } from '@/game/core/growthConstants';
import { LANDMARKS } from '@/game/core/landmarks';
import { CITY, missingForGrowth } from '@/game/core/milestones';
import { createRng } from '@/game/core/prng';
import { World, ZONE_GROWTH_INTERVAL } from '@/game/core/World';
import type { HappinessParts } from '@/game/core/World';
import { executeClick, executeDrag, tickUpdate } from '@/game/engine';
import type { TickUpdate } from '@/game/engine';
import { zoneSlopes } from '@/game/engine/zonedSlopes';
import { Tool } from '@/game/tools';
import type { TileCoord } from '@/game/types/coordinates';

const { ROAD, POWER_PLANT, BULLDOZE, TERRAIN_UP, ZONE_RESIDENTIAL: HOMES, ZONE_COMMERCIAL: SHOPS, ZONE_INDUSTRIAL: INDUSTRY } = Tool;
/** A tool, then the tile it is clicked on or the two ends of its drag. */
type Action = [tool: Tool, x: number, y: number, toX?: number, toY?: number];

/** How many lines `text` takes in the goal card, which has room for 35 characters in each. */
function cardLines(text: string): number {
  let lines = 1;
  let used = -1;
  for (const { length } of text.split(' ')) {
    if (used + 1 + length > 35) [lines, used] = [lines + 1, -1];
    used += 1 + length;
  }
  return lines;
}

/** What a click or a drag does, but zones first take every even slope, as they did in the cities of old saves. */
function drag(world: World, tool: Tool, start: TileCoord, end: TileCoord): readonly TileCoord[] {
  const slopes = tool === HOMES || tool === SHOPS || tool === INDUSTRY ? zoneSlopes(world, tool, start, end) : [];
  return [...slopes, ...executeDrag(tool, start, end, world).changedTiles];
}

/** A real city played with commands and ticks, and the card its player sees. */
class City {
  readonly world = new World(40, 40, { regenerate: false });
  private samples: StatsSample[] = [];
  card!: MilestoneStatus;

  constructor(milestone = 0) {
    this.world.setMilestone(milestone);
    if (milestone > 0) this.world.setMoney(200_000);
    this.see();
  }

  private see(): void {
    const sim = tickUpdate(this.world);
    this.samples = nextHistory(this.samples, sampleOf(sim, this.samples.at(-1)));
    this.card = cityStatus(sim, this.samples).milestone;
    const { notice, needs, advice } = this.card;
    for (const text of [needs, advice]) expect(cardLines(text ?? ''), text!).toBeLessThanOrEqual(2);
    // A blackout is worth more: its size, what it costs, the way out and the help.
    expect(cardLines(notice?.text ?? ''), notice?.text).toBeLessThanOrEqual(sim.blackout === null ? 3 : 6);
  }

  build(...actions: Action[]): this {
    for (const [tool, x, y, toX = x, toY = y] of actions) {
      expect(drag(this.world, tool, { x, y }, { x: toX, y: toY }).length, `${tool} at ${x}, ${y}`).toBeGreaterThan(0);
      this.see();
    }
    return this;
  }

  run(ticks: number, each?: () => void): this {
    for (let i = 0; i < ticks; i++) {
      this.world.tick();
      this.see();
      each?.();
    }
    return this;
  }

  /** `passes` growth passes after the first homes brought jobs and every other home tile had its turn. */
  grow(passes: number, each?: () => void): this {
    return this.run((HOME_TURNS + passes) * ZONE_GROWTH_INTERVAL, each);
  }

  get population(): number {
    return this.world.getPopulation();
  }
}

const NO_HOMES = 'People need homes: zone Residential beside a road.';
const NO_STREET = 'Draw a road, then zone homes beside it.';
const NO_ROAD = 'The Residential zone needs a road beside it.';
const NO_PLANT = 'Homes need power: build a Power Plant beside the road.';
const LONELY_PLANT = "No road touches the Power Plant. Join it to the zone's road.";
const APART = "The Residential zone has no power: join its road to the Power Plant's.";
const SLOPE = 'The Residential zone is too steep to build on. Zone other land.';
const SOON = 'People are about to move in.';
const ALL_DARK = 'No power in any building: half tax, less happiness, no growth.';

const STREET: Action = [ROAD, 10, 10, 30, 10];
const PLANT: Action = [POWER_PLANT, 10, 8];
/** Three steps up from the ground beside it, one more than a wall holds. */
const cliff = (x: number, y: number, toX = x, toY = y): Action[] => Array<Action>(3).fill([TERRAIN_UP, x, y, toX, toY]);

describe('the card of a city without homes', () => {
  it.each<[string, [Action, string][]]>([
    ['zones first', [[[HOMES, 10, 11, 12, 12], NO_ROAD], [[SHOPS, 14, 11, 14, 12], NO_ROAD], [[INDUSTRY, 16, 11, 16, 12], NO_ROAD], [STREET, NO_PLANT], [PLANT, SOON]]],
    ['plant first', [[[POWER_PLANT, 10, 5], NO_STREET], [[HOMES, 10, 11, 12, 12], NO_ROAD], [STREET, LONELY_PLANT], [[ROAD, 9, 5, 9, 7], APART], [[ROAD, 9, 8, 9, 10], SOON]]],
    ['zones first, then a street through them', [[[HOMES, 10, 8, 14, 12], NO_ROAD], [STREET, NO_PLANT], [[POWER_PLANT, 20, 8], SOON]]],
    ['the only road is gone', [[STREET, NO_HOMES], [[BULLDOZE, 10, 10, 30, 10], NO_STREET]]],
    ['road first', [[STREET, NO_HOMES], [[HOMES, 10, 11, 20, 14], NO_PLANT], [[POWER_PLANT, 30, 30], LONELY_PLANT], [[ROAD, 29, 30, 29, 33], APART], [PLANT, SOON]]],
    ['only shops first', [[STREET, NO_HOMES], [PLANT, NO_HOMES], [[SHOPS, 14, 11, 16, 14], NO_HOMES], [[HOMES, 10, 11, 12, 14], SOON]]],
    ['homes on a cliff', [[STREET, NO_HOMES], [PLANT, NO_HOMES], ...cliff(14, 12, 18, 12).map((up): [Action, string] => [up, NO_HOMES]), [[HOMES, 14, 11, 18, 11], SLOPE], [[HOMES, 20, 11], SOON]]],
    ['homes on a slope', [[STREET, NO_HOMES], [PLANT, NO_HOMES], [[TERRAIN_UP, 14, 12, 18, 12], NO_HOMES], [[HOMES, 14, 11, 18, 11], SOON]]],
    ['a cliff at the road, flat ground behind', [...cliff(14, 12, 18, 12).map((up): [Action, string] => [up, NO_STREET]), [[HOMES, 14, 11, 18, 16], NO_ROAD], [STREET, SLOPE]]],
  ])('%s: each step is the one that is missing, and only the last one brings people', (_, steps) => {
    const city = new City();
    expect(city.card.needs).toBe(NO_STREET);
    for (const [action, sentence] of steps) {
      if (city.card.needs !== SOON) expect(city.grow(1).population).toBe(0);
      expect(city.build(action).card).toMatchObject({ notice: null, needs: sentence, advice: null });
    }
    city.grow(1);
    expect(city.population > 0).toBe(steps[steps.length - 1][1] === SOON);
  });

  it('says it at every tier, before the buildings of the next one', () => {
    for (const milestone of [1, 5]) {
      const city = new City(milestone).build([POWER_PLANT, 30, 30]);
      expect(city.card).toMatchObject({ notice: null, needs: milestone === 1 ? NO_STREET : `Very quiet here. ${NO_STREET}` });
      city.build(STREET, PLANT, [HOMES, 10, 11, 20, 14]).grow(1);
      expect(city.card.needs).not.toBe(SOON);
    }
    expect(new City(1).build(STREET, PLANT, [HOMES, 10, 11, 20, 14]).grow(1).card.needs).toBe('Town also needs: Water Tower, Police, Fire, Hospital, School.');
  });

  it('promises people exactly when the simulation brings them, on random maps', () => {
    const tools = [ROAD, ROAD, HOMES, HOMES, SHOPS, POWER_PLANT, BULLDOZE, TERRAIN_UP, TERRAIN_UP];
    const seen = new Set<string | null>();
    // These 25 meet a zone that is too steep from end to end, which few do.
    for (let seed = 91; seed < 116; seed++) {
      const random = createRng(seed);
      const at = (size: number) => Math.floor(random() * size);
      const city = new City(1);
      for (let i = 0; i < 25; i++) {
        const [x, y] = [at(16), at(16)];
        const along = at(2);
        const tool = tools[at(tools.length)], end = { x: x + along * at(8), y: y + (1 - along) * at(8) };
        for (let times = tool === TERRAIN_UP ? 3 : 1; times > 0; times--) drag(city.world, tool, { x, y }, end);
        const before = tickUpdate(city.world);
        const { needs } = cityStatus(before, [sampleOf(before)]).milestone;
        if (!before.nextSteps[0].firstHome) break;
        seen.add(needs);
        for (let tick = 0; tick < HOME_TURNS * ZONE_GROWTH_INTERVAL; tick++) city.world.tick();
        expect(city.population > 0, `seed ${seed}, action ${i}: ${needs}`).toBe(needs === SOON);
        if (needs === SOON) break;
      }
    }
    expect([...seen].sort()).toEqual([NO_STREET, NO_HOMES, NO_ROAD, NO_PLANT, LONELY_PLANT, APART, SLOPE, SOON].sort());
  });
});

describe('a city that spent its money before the first home', () => {
  const stuck = (what: string) => ({ notice: { tone: 'bad', text: `Not enough money left ${what}. Start a new city from the Menu.` }, needs: null, advice: null });
  const STUCK = stuck('for a Power Plant');
  const BROKE = stuck('to build anything');

  it('says that it can no longer start, and nothing else, whatever is done and however long it waits', () => {
    const city = new City();
    city.world.setMoney(1100);
    expect(city.build([HOMES, 10, 11, 14, 14]).card).toMatchObject({ notice: null, needs: NO_ROAD });
    expect(city.build([HOMES, 15, 11]).card).toMatchObject(STUCK);
    expect(city.build(STREET).run(600, () => expect(city.card).toMatchObject(STUCK)).world.getMoney()).toBe(0);
    expect(city.population).toBe(0);
    expect(city.build([BULLDOZE, 10, 11]).card).toMatchObject(STUCK);
  });

  it.each<[string, Action[], string]>([
    ['nothing is zoned', [PLANT], NO_STREET],
    ['the zone has no road', [PLANT, [HOMES, 10, 11, 12, 12]], NO_ROAD],
    ['no road touches the plant', [[HOMES, 10, 11, 12, 12], STREET, [POWER_PLANT, 30, 30]], LONELY_PLANT],
    ['the zone is too steep', [STREET, PLANT, ...cliff(14, 12, 18, 12), [HOMES, 14, 11, 18, 11]], SLOPE],
    ['the roads do not meet', [[HOMES, 10, 11, 12, 12], STREET, [POWER_PLANT, 30, 30], [ROAD, 29, 30, 29, 33]], APART],
  ])('says the same with the plant standing when %s', (_, actions, sentence) => {
    const city = new City().build(...actions);
    city.world.setMoney(5);
    expect(city.run(1).card.needs).toBe(sentence);
    city.world.setMoney(4);
    expect(city.run(1).card).toMatchObject(BROKE);
    expect(city.run(120, () => expect(city.card).toMatchObject(BROKE)).population).toBe(0);
  });

  it('says why the money runs out while there is still some, and what to do for people', () => {
    const city = new City().build(PLANT);
    city.world.setMoney(1475);
    expect(city.run(1).card).toMatchObject({ notice: { tone: 'bad', text: 'Nobody lives here to pay tax: the money runs out in about 8 months.' }, needs: NO_STREET, advice: null });
  });

  it('stays silent while people can still come without money', () => {
    const soon = new City().build(STREET, PLANT, [HOMES, 10, 11, 12, 12]);
    soon.world.setMoney(0);
    expect(soon.run(1).card.needs).toBe(SOON);
    expect(soon.grow(1).population).toBeGreaterThan(0);
  });

  it('stays silent while homes or shops stand, even empty ones', () => {
    const people = new City().build(STREET, PLANT, [HOMES, 10, 11, 12, 12]).grow(1);
    people.world.setMoney(500);
    expect(people.build([BULLDOZE, 10, 8]).card).toMatchObject({ needs: 'Village also needs: Power Plant.' });
    // Better land brings people back to derelict homes.
    for (const home of people.world.getMap().getBuildings().iterBuildings()) home.abandoned = true;
    expect(people.build([BULLDOZE, 30, 10]).population).toBe(0);
    expect(people.card).toMatchObject({ needs: 'Village also needs: Power Plant.' });

    const shops = new City().build(STREET, PLANT, [HOMES, 10, 11, 12, 12], [SHOPS, 14, 11, 15, 12]).grow(2).build([BULLDOZE, 10, 11, 12, 12]);
    shops.world.setMoney(0);
    expect(shops.build([BULLDOZE, 30, 10]).population).toBeGreaterThan(0);
    expect(shops.card.needs).toBe(NO_HOMES);
  });
});

describe('the advice to a Settlement with people', () => {
  const NO_JOBS = 'Homes need jobs: zone commercial and industrial too.';
  const MORE_JOBS = 'Homes need jobs: zone more shops and industry beside a road.';
  const MORE_OF_ALL = 'To grow, zone more homes, shops and industry beside a road.';
  const MORE_HOMES = 'Shops and industry need workers: zone more homes beside a road.';
  const MORE_SHOPS = 'To grow, zone more shops beside a road.';
  const WAIT = 'More buildings are on the way.';
  const NO_ROAD_TO_JOBS = 'Workers without a job have no road to the open jobs: build one.';

  it.each<[string, Action[], string, Action[]]>([
    ['homes only', [[HOMES, 10, 11, 12, 14]], NO_JOBS, [[SHOPS, 14, 11], [INDUSTRY, 15, 11]]],
    ['homes and too few shops', [[HOMES, 10, 11, 12, 14], [SHOPS, 14, 11]], MORE_JOBS, [[SHOPS, 15, 11], [INDUSTRY, 16, 11]]],
    ['all three, too few jobs', [[HOMES, 10, 11, 12, 12], [SHOPS, 14, 11, 14, 12], [INDUSTRY, 16, 11, 16, 12]], MORE_JOBS, [[SHOPS, 15, 11], [INDUSTRY, 17, 11]]],
    ['all three, in balance', [[HOMES, 10, 11, 13, 12], [SHOPS, 14, 11, 15, 12], [INDUSTRY, 16, 11, 17, 12]], MORE_OF_ALL, [[HOMES, 18, 11, 20, 11]]],
    ['all three, too few homes', [[HOMES, 10, 11, 11, 14], [SHOPS, 13, 11, 15, 14], [INDUSTRY, 16, 11, 18, 14]], MORE_HOMES, [[HOMES, 20, 11, 23, 11]]],
    ['no shops', [[HOMES, 10, 11, 13, 12], [INDUSTRY, 16, 11, 19, 12]], MORE_SHOPS, [[SHOPS, 14, 11]]],
    ['too few homes, with land left over behind them', [[HOMES, 10, 11, 11, 16], [SHOPS, 13, 11, 15, 14], [INDUSTRY, 16, 11, 18, 14]], MORE_HOMES, [[HOMES, 20, 11, 23, 11]]],
  ])('%s: waiting does nothing, and following the advice does', (_, zones, sentence, advised) => {
    const city = new City().build(STREET, PLANT, ...zones).grow(4);
    expect(city.card).toMatchObject({ needs: null, advice: sentence });
    const { population } = city;
    expect(city.grow(4).population).toBe(population);
    expect(city.card.advice).toBe(sentence);
    city.build(...advised);
    expect(city.card.advice).toBe(WAIT);
    expect(city.grow(1).population).toBeGreaterThan(population);
  });

  it('says that buildings come only when they do', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 10, 11, 12, 12], [SHOPS, 14, 11, 14, 12], [INDUSTRY, 16, 11, 16, 12]).grow(1);
    const { population } = city;
    expect(city.card.advice).toBe(WAIT);
    expect(city.grow(1).population).toBeGreaterThan(population);
    expect(city.card.advice).toBe(MORE_JOBS);
  });

  it.each<[string, Action[], string]>([
    ['without a road', [[SHOPS, 14, 20, 15, 22]], 'The Commercial zone needs a road beside it.'],
    ['on a road of its own', [[SHOPS, 14, 20, 15, 22], [ROAD, 14, 19, 15, 19]], "The Commercial zone has no power: join its road to the Power Plant's."],
    ['on a cliff', [...cliff(20, 12, 24, 12), [INDUSTRY, 20, 11, 24, 11]], 'The Industrial zone is too steep to build on. Zone other land.'],
  ])('names the workplaces that stay empty %s', (_, zones, sentence) => {
    const city = new City().build(STREET, PLANT, [HOMES, 10, 11, 12, 14], ...zones).grow(1);
    expect(city.card.advice).toBe(sentence);
    // Only what no road touches can lie anywhere. The others have marks, or a road that leads to them.
    expect(city.card.place).toEqual(sentence.endsWith('needs a road beside it.') ? { x: 14, y: 20 } : undefined);
    const { population } = city;
    expect(city.grow(2).population).toBe(population);
  });

  it('shows no place while the card says something else than the step', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 14, 11, 16, 14], [SHOPS, 14, 20, 15, 22]).grow(1);
    expect(city.card.place).toEqual({ x: 14, y: 20 });
    city.build([BULLDOZE, 12, 10]);
    expect(city.card.notice?.text).toContain(ALL_DARK);
    expect(city.card.place).toBeUndefined();
  });

  it('does not ask for more land while the homes are cut off from the plant, nor for anything else without one', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 14, 11, 16, 14], [SHOPS, 17, 11]).grow(3).build([BULLDOZE, 12, 10]);
    expect(city.card).toMatchObject({ notice: { tone: 'bad', text: `${ALL_DARK} Join their road to the Power Plant's.`, at: { x: 11, y: 10 } }, needs: null, advice: null });
    expect(city.build([BULLDOZE, 10, 8]).card).toMatchObject({ notice: { text: `${ALL_DARK} Build a Power Plant for 1,000.`, at: null }, needs: 'Village also needs: Power Plant.', advice: null });
    const roadless = new City().build(STREET, PLANT, [HOMES, 20, 11]).grow(2).build([BULLDOZE, 19, 10, 24, 10]);
    expect(roadless.card).toMatchObject({ notice: { tone: 'bad', text: `${ALL_DARK} Put a road beside it that joins the Power Plant's.`, at: { x: 20, y: 11 } }, advice: null });
  });

  it('names what keeps more land empty beside buildings that stand, until it can fill', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 10, 11, 11, 14], [SHOPS, 13, 11, 15, 14], [INDUSTRY, 16, 11, 18, 14]).grow(4);
    const { population } = city;
    city.build([ROAD, 10, 20, 25, 20], [HOMES, 10, 21, 15, 22]).grow(4);
    expect(city.card.advice).toBe("Some Residential land has no power: join its road to the Power Plant's.");
    expect(city.population).toBe(population);
    expect(city.build([ROAD, 25, 11, 25, 19]).card.advice).toBe(WAIT);
    expect(city.grow(1).population).toBeGreaterThan(population);

    const hill = new City().build(...cliff(20, 12, 24, 12), STREET, PLANT, [HOMES, 10, 11, 11, 14], [SHOPS, 13, 11, 15, 14], [INDUSTRY, 16, 11, 18, 14]).grow(4);
    expect(hill.build([HOMES, 20, 11, 24, 11]).card.advice).toBe('Marked Residential land is too steep to build on. Zone other land.');
    expect(hill.build([BULLDOZE, 20, 11, 24, 11]).card.advice).toBe(MORE_HOMES);
  });

  it('joins workers and open jobs before it asks for more of either', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 12, 11, 13, 12], [ROAD, 10, 20, 30, 20], [POWER_PLANT, 10, 18], [SHOPS, 20, 21, 21, 22], [INDUSTRY, 22, 21, 23, 22]).grow(4);
    expect(city.card).toMatchObject({ notice: null, advice: NO_ROAD_TO_JOBS });
    expect(city.world.getUnemployed()).toBe(5);
    expect(city.build([ROAD, 30, 11, 30, 19]).card.advice).not.toBe(NO_ROAD_TO_JOBS);
    expect(city.world.getUnemployed()).toBe(0);
  });

  const FAR_JOBS: Action[] = [[SHOPS, 14, 30, 16, 32], [INDUSTRY, 18, 30, 20, 32]];
  it.each<[string, Action[], string]>([
    ['nothing else is zoned', [], 'Zone commercial or industrial land beside a road.'],
    ['no road is beside the workplaces', FAR_JOBS, 'The Commercial zone needs a road beside it.'],
    ['their road has no power', [[ROAD, 10, 29, 30, 29], ...FAR_JOBS], "The Commercial zone has no power: join its road to the Power Plant's."],
    ['they are on a cliff', [...cliff(20, 12, 28, 12), [SHOPS, 20, 11, 23, 11], [INDUSTRY, 24, 11, 28, 11]], 'The Commercial zone is too steep to build on. Zone other land.'],
  ])('keeps the true step in the warning about jobs when %s', (_, zones, sentence) => {
    // Four of these homes come together, in the first pass. After that no home comes to a city without jobs.
    const city = new City().build(STREET, PLANT, ...zones, [HOMES, 12, 8, 20, 9]).grow(6);
    expect(city.card.notice).toEqual({ tone: 'warn', text: `100% of workers have no job. ${sentence}`, at: sentence.endsWith('needs a road beside it.') ? { x: 14, y: 30 } : undefined });
    expect(city.card.place).toBeUndefined(); // One button is enough.
    expect(city.build([SHOPS, 18, 11]).card.notice).toEqual({ tone: 'warn', text: '100% of workers have no job. More buildings are on the way.', at: undefined });
  });

  it('names the workplaces zoned without a road when some stand and no job is open', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 12, 11, 20, 12], [SHOPS, 21, 11], [INDUSTRY, 22, 11]).grow(3);
    const { population } = city;
    expect(city.card.notice?.text).toBe('71% of workers have no job. Zone commercial or industrial land beside a road.');
    expect(city.build(...FAR_JOBS).grow(2).card.notice?.text).toBe('71% of workers have no job. Some Commercial land needs a road beside it.');
    expect(city.population).toBe(population);
    expect(city.build([ROAD, 14, 29, 30, 29], [ROAD, 30, 11, 30, 28]).grow(1).population).toBeGreaterThan(population);
  });

  it('asks for the lost road to the plant, not for workplaces, when nothing is joined any more', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 12, 11, 16, 12]).grow(6).build([BULLDOZE, 10, 10, 30, 10]);
    expect(city.card.notice).toEqual({ tone: 'bad', text: `${ALL_DARK} No road touches the Power Plant.`, at: { x: 10, y: 8 }, to: null });
  });
});

describe('the advice from Village on, with every building in place', () => {
  const BUILT: Action[] = [STREET, PLANT, [Tool.WATER_TOWER, 14, 9], [Tool.POLICE_STATION, 16, 8], [Tool.FIRE_STATION, 18, 8], [Tool.HOSPITAL, 20, 8], [Tool.SCHOOL, 22, 8]];
  const MORE_HOMES = 'Shops and industry need workers: zone homes by a road near services.';
  const MORE_JOBS = 'Homes need jobs: zone shops and industry by a road near services.';
  const BLOCKS = 'Zone more blocks, and give them all four services.';
  /** All homes but the first come together, to jobs for most of them: one worker in six has none. */
  const FEW_JOBS: Action[] = [[HOMES, 15, 11, 20, 12], [SHOPS, 21, 11, 23, 12], [INDUSTRY, 24, 11, 25, 12]];

  it.each<[string, Action[], string, Action[]]>([
    ['too few homes', [[HOMES, 10, 11, 11, 14], [SHOPS, 13, 11, 15, 14], [INDUSTRY, 16, 11, 18, 14]], MORE_HOMES, [[HOMES, 20, 11, 23, 11]]],
    ['too few jobs', FEW_JOBS, MORE_JOBS, [[SHOPS, 26, 11], [INDUSTRY, 27, 11]]],
    ['no shops', [[HOMES, 15, 11, 18, 12], [INDUSTRY, 19, 11, 22, 12]], 'To grow, zone shops by a road near services.', [[SHOPS, 24, 11]]],
    ['all in balance', [[HOMES, 15, 11, 18, 12], [SHOPS, 19, 11, 20, 12], [INDUSTRY, 21, 11, 22, 12]], BLOCKS, [[HOMES, 24, 11, 26, 11]]],
  ])('%s: names what is wanted, and following it brings people', (_, zones, sentence, advised) => {
    const city = new City(1).build(...BUILT, ...zones).grow(3);
    expect(city.card).toMatchObject({ notice: null, needs: null, advice: sentence });
    const { population } = city;
    expect(city.build(...advised).grow(1).population).toBeGreaterThanOrEqual(population + 5 * advised.length);
  });

  const FULL: Action[] = [[HOMES, 10, 11, 11, 14], [SHOPS, 13, 11, 15, 14], [INDUSTRY, 16, 11, 18, 14]];

  it('names what keeps more zoned land empty, and asks for more once it can fill', () => {
    const city = new City(1).build(...BUILT, ...FULL).grow(3);
    const isBuilt = () => city.world.getMap().getBuildings().getBuildingAt(32, 11) !== null;
    city.build([ROAD, 32, 10, 39, 10], [HOMES, 32, 11, 39, 12]).grow(4);
    expect(city.card).toMatchObject({ notice: null, needs: null, advice: "Some Residential land has no power: join its road to the Power Plant's." });
    expect(isBuilt()).toBe(false);
    expect(city.build([ROAD, 31, 10]).card.advice).toBe(MORE_HOMES);
    city.grow(1);
    expect(isBuilt()).toBe(true);

    const hill = new City(1).build(...cliff(22, 12, 28, 12), ...BUILT, ...FULL).grow(3);
    expect(hill.build([HOMES, 22, 11, 28, 11]).card.advice).toBe('Marked Residential land is too steep to build on. Zone other land.');
    expect(hill.build([BULLDOZE, 22, 11, 28, 11]).card.advice).toBe(MORE_HOMES);
  });

  const SECOND_QUARTER: Action[] = [[ROAD, 30, 11, 30, 36], [ROAD, 8, 36, 29, 36], [HOMES, 10, 37, 14, 38], [SHOPS, 15, 37, 17, 38], [INDUSTRY, 18, 37, 19, 38]];

  it('counts the buildings of a second quarter that no service reaches, until services of its own do', () => {
    const city = new City(2).build(...BUILT, [Tool.PARK, 12, 9], ...FULL, ...SECOND_QUARTER).grow(3);
    expect(city.card).toMatchObject({ notice: null, needs: null, advice: '10 of 18 buildings lack a service: see Services in Data.' });
    // Land left over somewhere is no reason to be silent about it, and a road that is cut matters more.
    expect(city.build([HOMES, 10, 25, 11, 26]).card.advice).toMatch(/lack a service/);
    expect(city.build([BULLDOZE, 30, 20]).card).toMatchObject({ notice: { tone: 'bad' }, advice: null });
    city.build([ROAD, 30, 20], [Tool.POLICE_STATION, 10, 34], [Tool.FIRE_STATION, 12, 34], [Tool.HOSPITAL, 14, 34]);
    expect(city.card.advice).toMatch(/^10 of 18 buildings lack a service/);
    const { population } = city;
    expect(city.build([Tool.SCHOOL, 16, 34]).card.advice).toBe('Some Residential land needs a road beside it.');
    expect(city.grow(8).population).toBeGreaterThan(population);
  });

  it('goes on counting them just below the number at which it began', () => {
    const city = new City(2).build(...BUILT, [Tool.PARK, 12, 9], ...FULL, ...SECOND_QUARTER).grow(3).build([BULLDOZE, 10, 37]);
    expect(city.card.advice).toBe('9 of 17 buildings lack a service: see Services in Data.');
    const sim = tickUpdate(city.world);
    expect(cityStatus(sim, [sampleOf(sim)]).milestone.advice).not.toMatch(/lack a service/);
  });

  it('goes on about nicer land just below the share at which it began, in two lines', () => {
    const { world } = new City(3).build(...BUILT, ...FULL).grow(3);
    const wait = (waiting: number) => ({ ...tickUpdate(world), landHeld: { waiting, total: 1300, park: { at: { x: 1, y: 2 }, helps: 114 } } });
    const advice = (sim: TickUpdate, before?: StatsSample) => milestoneStatus({ ...sim, pastGoals: false, fewServices: false, landHolds: sampleOf(sim, before).landHolds, budgetWarning: null, laborWarning: null, slowed: false, lack: null, wanted: ['residential', 'commercial', 'industrial'], nextStep: null, missingForNext: [], centralStations: 2 }).advice;
    const LINE = '1,001 buildings need nicer land. A park here helps 114.';
    expect(advice(wait(1001))).toBe(LINE);
    expect(cardLines(LINE)).toBe(2);
    expect(cardLines('Your city is rich: choose the Low tax in Stats for happier people.')).toBe(2);
    expect(advice(wait(400))).not.toMatch(/nicer land/);
    expect(advice(wait(400), sampleOf(wait(1001)))).toMatch(/^400 buildings need nicer land/);
  });

  it('asks for the gaps once no field of 2 by 2 tiles is left beside a road, and for more blocks again with the next one', () => {
    const LITTLE = 'Little land is left: zone the gaps, and put parks near homes with none.';
    const { world } = new City(5);
    const littleLand = () => tickUpdate(world).littleLand;
    // A comb of streets with rows one tile deep between them covers the map.
    for (let y = 0; y < 40; y += 2) executeDrag(ROAD, { x: 0, y }, { x: 39, y }, world);
    expect(littleLand()).toBe(true);
    const sim = tickUpdate(world);
    const wanted = ['residential', 'commercial', 'industrial'] as const;
    const advice = (little: boolean) => milestoneStatus({ ...sim, missingForNext: [], missingForGrowth: [], offRoad: [], blackout: null, nextStep: null, centralStations: 7, landmarks: LANDMARKS, littleLand: little, pastGoals: false, fewServices: false, landHolds: false, budgetWarning: null, laborWarning: null, slowed: false, lack: null, wanted }).advice;
    expect(advice(true)).toBe(LITTLE);
    expect(cardLines(LITTLE)).toBe(2);
    expect(advice(false)).toBe(BLOCKS);
    executeDrag(BULLDOZE, { x: 10, y: 10 }, { x: 11, y: 10 }, world);
    expect(littleLand()).toBe(false);
    // A track or a cliff takes it away again, a slope does not.
    world.getRails().set(10, 9, true);
    world.getRails().set(11, 11, true);
    expect(littleLand()).toBe(true);
    world.getRails().set(10, 9, false);
    world.getRails().set(11, 11, false);
    const middle = (height: number) => { for (const vy of [10, 11]) world.getTerrain().unsafeSetVertexHeight(11, vy, height); };
    middle(3);
    expect(littleLand()).toBe(false);
    middle(6);
    expect(littleLand()).toBe(true);
  });

  it('asks for another road once no free tile that a lot can stand on lies beside the one there is, and to zone again beside the next', () => {
    const city = new City(5), { world } = city;
    const full = () => tickUpdate(world).roadsFull;
    executeDrag(ROAD, { x: 5, y: 5 }, { x: 16, y: 5 }, world);
    expect(full()).toBe(false);
    executeDrag(HOMES, { x: 4, y: 4 }, { x: 17, y: 6 }, world);
    expect(full()).toBe(true);
    // The free tile that is left lies on a slope, then on a cliff, then under a track.
    executeClick(BULLDOZE, { x: 8, y: 6 }, world);
    expect(full()).toBe(false);
    world.getTerrain().unsafeSetVertexHeight(8, 7, 3);
    expect(full()).toBe(false);
    world.getTerrain().unsafeSetVertexHeight(8, 7, 4);
    expect(full()).toBe(true);
    world.getTerrain().unsafeSetVertexHeight(8, 7, 1);
    expect(full()).toBe(false);
    world.getRails().set(8, 6, true);
    expect(full()).toBe(true);
    executeDrag(ROAD, { x: 16, y: 10 }, { x: 24, y: 10 }, world);
    expect(full()).toBe(false);
  });

  it('asks a village for a road where none has a place for a building that is still missing, though single tiles are free', () => {
    const SITE = 'Draw a road first: no place beside the others is large enough.';
    const { WATER_TOWER, POLICE_STATION, FIRE_STATION, HOSPITAL, SCHOOL } = Tool;
    const city = new City(1).build([ROAD, 10, 10, 21, 10], PLANT, [WATER_TOWER, 12, 9], [POLICE_STATION, 13, 8], [FIRE_STATION, 15, 8], [HOSPITAL, 17, 8], [HOMES, 10, 11, 20, 12], [SHOPS, 22, 10, 22, 11]).grow(1);
    // The row beside the hospital has a place for it.
    expect(city.card).toMatchObject({ needs: 'Town also needs: School.', advice: null });
    // Now only single tiles are free, which are enough to zone and for a water tower.
    city.build([HOMES, 20, 9, 21, 9], [SHOPS, 9, 10]);
    expect(tickUpdate(city.world)).toMatchObject({ roadsFull: false, noSite: true });
    expect(city.card).toMatchObject({ notice: null, needs: 'Town also needs: School.', advice: SITE });
    city.build([ROAD, 9, 10, 4, 10]);
    expect(city.card).toMatchObject({ needs: 'Town also needs: School.', advice: null });
    expect(city.build([SCHOOL, 5, 11]).card.needs).toBeNull();
  });

  it('does not take a town that has used all its roads for a full map', () => {
    const { world } = new City(5);
    // One street with a row on both sides, and the open map behind them.
    executeDrag(ROAD, { x: 5, y: 5 }, { x: 15, y: 5 }, world);
    executeDrag(HOMES, { x: 3, y: 3 }, { x: 17, y: 7 }, world);
    expect(tickUpdate(world).littleLand).toBe(false);
  });

  it('leads to land without a road also where it is a slope, because a road helps there too', () => {
    const city = new City(1).build(...BUILT, ...FULL, [TERRAIN_UP, 10, 29, 14, 29], [HOMES, 10, 30, 13, 32]).grow(3);
    expect(city.world.getMap().getTile(10, 30)?.type).toBe('zone_residential');
    expect(city.card).toMatchObject({ advice: 'Some Residential land needs a road beside it.', place: { x: 10, y: 30 } });
    expect(city.build([ROAD, 8, 11, 8, 29], [ROAD, 9, 29, 13, 29]).card.advice).toMatch(/has no power: join/);
  });

  it.each<[string, number, Action[], Tool, string, string]>([
    ['homes of a Settlement', 0, FULL, HOMES, 'Some Residential land needs a road beside it.', 'Shops and industry need workers: zone more homes beside a road.'],
    ['homes', 1, FULL, HOMES, 'Some Residential land needs a road beside it.', MORE_HOMES],
    ['workplaces', 1, FEW_JOBS, INDUSTRY, 'Some Industrial land needs a road beside it.', MORE_JOBS],
  ])('names %s zoned away from every road, also beside a cliff, but not the back land of a row', (_, milestone, zones, tool, sentence, more) => {
    const city = new City(milestone).build(...cliff(27, 12), ...(milestone === 0 ? [STREET, PLANT] : BUILT), ...zones).grow(3);
    expect(city.card.advice).toBe(more);
    // Behind what stands, further from the road than a lot is deep, and beyond a gap such as a refused tile leaves.
    const [, x, y, right, bottom] = zones.find(([zone]) => zone === tool)!;
    expect(city.build([tool, x, bottom! + 1, right!, y + 7], [tool, x, y + 9]).run(1).card.advice).toBe(more);
    expect(city.build([tool, 10, 30, 13, 31]).card.advice).toBe(sentence);
    expect(city.build([tool, 27, 11]).card.advice).toBe(sentence);
    expect(city.build([BULLDOZE, 27, 11], [ROAD, 10, 29, 14, 29]).card.advice).toMatch(/has no power: join/);
    expect(city.build([BULLDOZE, 10, 30, 13, 31]).card.advice).toBe(more);
    // A road helps land on a slope as well.
    expect(city.build([TERRAIN_UP, 10, 32, 14, 32], [tool, 10, 31, 14, 31]).card.advice).toBe(sentence);
    expect(city.build([ROAD, 10, 30, 14, 30]).card.advice).toMatch(/has no power: join/);
  });

  it('asks to join open jobs by road, not for more of them', () => {
    const city = new City(1).build(...BUILT, [HOMES, 10, 11, 20, 12], [SHOPS, 21, 11, 25, 12], [INDUSTRY, 26, 11, 29, 12], [ROAD, 10, 30, 30, 30], [POWER_PLANT, 10, 28], [INDUSTRY, 12, 31, 24, 32]).grow(3);
    expect(city.world.getUnemployed()).toBeGreaterThan(0);
    expect(city.card).toMatchObject({ notice: null, needs: null, advice: 'Workers without a job have no road to the open jobs: build one.' });
    expect(city.build([ROAD, 30, 11, 30, 29]).world.getUnemployed()).toBe(0);
    expect(city.run(1).card.advice).not.toMatch(/^Workers/);
  });

  it('counts the buildings that a cut road left without power, but not a zone that never had any', () => {
    // The homes at the far end; the plant and everything else stay joined.
    const city = new City(1).build(...BUILT, ...FULL, [HOMES, 27, 11, 30, 12]).grow(3);
    city.build([ROAD, 10, 30, 20, 30], [HOMES, 10, 31, 20, 32]).grow(2);
    expect(city.card.notice).toBeNull();
    city.build([BULLDOZE, 25, 10]);
    const dark = "No power in 4 of 12 buildings: half tax, less happiness, no growth. Join their road to the Power Plant's.";
    expect(city.card).toMatchObject({ notice: { tone: 'bad', text: dark, at: { x: 24, y: 10 } }, advice: null });
    expect(city.build([BULLDOZE, 18, 8]).card.notice?.text).toBe(dark);
    expect(city.card.needs).toBe('Town also needs: Fire.');
    city.world.setMilestone(2);
    expect(city.run(1).card.notice?.text).toBe(dark);
    expect(city.build([ROAD, 25, 10]).card.notice?.text).toBe('Buildings cannot grow without: Fire.');
    expect(city.build([Tool.FIRE_STATION, 18, 8]).card.notice).toBeNull();
  });

  it.each<[string, Action[], RegExp]>([
    ['a building that no road touches', [...FULL, [Tool.WATER_TOWER, 35, 35]], /^No road touches: Water Tower/],
    ['people without jobs', [[HOMES, 14, 8, 20, 9]], /of workers have no job/],
  ])('counts the buildings without power before it speaks of %s', (_, actions, other) => {
    const city = new City(1).build(STREET, PLANT, ...actions).grow(4);
    expect(city.card.notice?.text).toMatch(other);
    // The plant keeps the end of its road.
    city.build([BULLDOZE, 12, 10]);
    const dark = /^No power in .*no growth\. Join their road to the Power Plant's\.$/;
    expect(city.card.notice?.text).toMatch(dark);
    city.grow(4, () => expect(city.card.notice?.text).toMatch(dark));
    expect(city.build([ROAD, 12, 10]).card.notice?.text).toMatch(other);
  });

  it('speaks of a single building without power before what stops the whole city', () => {
    const city = new City(2).build(...BUILT, ...FULL, [HOMES, 27, 11]).grow(3).build([BULLDOZE, 18, 8]);
    const lost = 'Buildings cannot grow without: Fire.';
    expect(city.card.notice?.text).toBe(lost);
    expect(city.build([BULLDOZE, 25, 10]).card.notice?.text).toBe("No power in 1 of 9 buildings: half tax, less happiness, no growth. Join its road to the Power Plant's.");
    expect(city.build([ROAD, 25, 10]).card.notice?.text).toBe(lost);
  });

  it('promises the money for the repair to a poor city, brings it with the month, and then lets everyone back', () => {
    const city = new City().build(STREET, PLANT, [HOMES, 12, 11, 13, 12], [SHOPS, 14, 11, 15, 12]).run(2 * ZONE_GROWTH_INTERVAL);
    const { population } = city;
    city.build([BULLDOZE, 10, 8]).world.setMoney(0);
    const promise = `${ALL_DARK} Build a Power Plant for 1,000. Until the power is back, every month ends with at least 1,000 for repairs.`;
    city.run(13, () => expect(city.card.notice).toEqual({ tone: 'bad', text: promise, at: null, to: null }));
    // The notice stays true, but the money for a plant is there now.
    expect(city.run(1).world.getMoney()).toBe(1000);
    expect(city.card.notice?.text).toBe(`${ALL_DARK} Build a Power Plant for 1,000.`);
    expect(city.build(PLANT).card.notice).toBeNull();
    expect(city.population).toBe(population);
  });

  it('says "not now" about homes while none has power, and the usual once one has', () => {
    const city = new City(1).build(...BUILT, ...FULL).grow(3);
    const homes = () => {
      const sim = { ...tickUpdate(city.world), demand: { residential: 1, commercial: 0, industrial: 0 } };
      return cityStatus(sim, [sampleOf(sim)]).migration.text;
    };
    expect(homes()).not.toBe('not now');
    // Cut off, the homes at the west end are dark while the shops have power from a plant of their own.
    city.build([POWER_PLANT, 24, 8], [BULLDOZE, 10, 10, 12, 10]);
    expect(tickUpdate(city.world).blackout).toMatchObject({ homesDark: true });
    expect(city.world.monthlyTaxIncome()).toBeGreaterThan(city.population * 15);
    expect(homes()).toBe('not now');
    city.build([ROAD, 10, 10, 12, 10]);
    expect(homes()).not.toBe('not now');
  });

  it('counts the tax in how fast homes fill, and speaks of it only where the player can choose it', () => {
    const { world } = new City(3).build(...BUILT, ...FULL).grow(3);
    const look = (change: Partial<TickUpdate>) => {
      const sim = { ...tickUpdate(world), demand: { residential: 1, commercial: 1, industrial: 1 }, happiness: 0.7, ...change };
      const { milestone, migration } = cityStatus(sim, [sampleOf(sim)]);
      for (const text of [milestone.needs, milestone.advice]) expect(cardLines(text ?? ''), text!).toBeLessThanOrEqual(2);
      expect(cardLines(milestone.notice?.text ?? ''), milestone.notice?.text).toBeLessThanOrEqual(3);
      return { notice: milestone.notice?.text, needs: milestone.needs, homes: migration.text };
    };
    expect(look({ monthlyIncome: 1e6 }).homes).toBe('at the usual pace');
    expect(look({ monthlyIncome: 1e6, taxRate: 'low' }).homes).toBe('33% faster');
    expect(look({ monthlyIncome: 1e6, power: { need: 12_345, supply: 12_000 } })).toMatchObject({ homes: 'not now', notice: expect.stringMatching(/^Short of power/) });
    expect(look({ monthlyIncome: 1e6, nextTaxRate: 'high' }).homes).toBe('at the usual pace');
    expect(look({ monthlyIncome: 1e6, taxRate: 'high' }).homes).toBe('50% slower');

    const poor = { money: 5000, monthlyIncome: 0, monthlyUpkeep: 1000 };
    for (const [change, start] of [[{}, 'The money runs out'], [{ money: 0 }, 'Next month goes unpaid'], [{ serviceFundingPerMille: 990 }, 'Upkeep only 99% paid']] as const) {
      expect(look({ ...poor, ...change }).notice).toMatch(new RegExp(`^${start}.* Raise the tax or (cut|bulldoze) spare roads and services\\.$`));
      // At High already chosen, or below City, there is no higher tax.
      for (const none of [{ nextTaxRate: 'high' }, { milestone: 2 }] as const) expect(look({ ...poor, ...change, ...none }).notice).not.toContain('tax');
    }

    const almost = { monthlyIncome: 1e6, milestone: 4, missingForNext: [], population: 8000, happiness: 0.619 };
    expect(look(almost).needs).toBe('Megacity also needs 75% happiness (now 61%): cut taxes or add parks.');
    expect(look({ ...almost, nextTaxRate: 'low' }).needs).toBe('Megacity also needs 75% happiness (now 61%): add jobs and parks.');
  });

  it('asks a city without money for what it wants, and in no more lines whatever that is', () => {
    const { world } = new City(1).build(...BUILT, ...FULL).grow(3);
    const warning = (change: Partial<TickUpdate>) => {
      const sim = { ...tickUpdate(world), monthlyIncome: 0, monthlyUpkeep: 400, employed: 100, unemployed: 0, ...change };
      const text = cityStatus(sim, [sampleOf(sim)]).milestone.notice!.text;
      expect(cardLines(text), text).toBeLessThanOrEqual(3);
      return text;
    };
    const cut = 'or cut spare roads and services.';
    for (const [money, lead] of [[4800, 'The money runs out in about 12 months.'], [100, 'Next month goes unpaid and stops growth.']] as const) {
      expect(warning({ money, demand: { residential: 1, commercial: 0, industrial: 0 } })).toBe(`${lead} Zone homes ${cut}`);
      expect(warning({ money, demand: { residential: 1, commercial: 0, industrial: 0 }, employed: 90, unemployed: 10, jobsCapacity: 90 })).toBe(`${lead} Zone shops and industry ${cut}`);
      expect(warning({ money, demand: { residential: 1, commercial: 1, industrial: 1 } })).toBe(`${lead} Zone more land ${cut}`);
      // Where nothing is wanted, more land stays empty.
      expect(warning({ money, demand: { residential: 0, commercial: 0, industrial: 0 } })).toBe(`${lead} Cut spare roads and services.`);
    }
    expect(warning({ money: 4, demand: { residential: 1, commercial: 0, industrial: 0 } })).toBe('Next month goes unpaid and stops growth. Cut spare roads and services.');
    expect(warning({ money: 4, serviceFundingPerMille: 550 })).toBe("Upkeep only 55% paid: no growth. Bulldoze spare roads and services. The month's end brings 1,000.");
    expect(warning({ money: 5, serviceFundingPerMille: 550, demand: { residential: 1, commercial: 0, industrial: 0 } })).toBe('Upkeep only 55% paid: no growth. Zone homes or bulldoze spare roads and services.');
  });

  it('names plants before roads where one could go, and what an unpaid month brings a small town, in no more lines', () => {
    const { world } = new City(1).build(...BUILT, ...FULL).grow(3);
    const warning = (change: Partial<TickUpdate>) => {
      const sim = { ...tickUpdate(world), population: 59, monthlyIncome: 0, monthlyUpkeep: 400, plantToSpare: true, demand: { residential: 0, commercial: 1, industrial: 1 }, ...change };
      const text = cityStatus(sim, [sampleOf(sim)]).milestone.notice!.text;
      expect(cardLines(text), text).toBeLessThanOrEqual(3);
      return text;
    };
    expect(warning({ money: 4800 })).toBe('The money runs out in about 12 months. Zone shops and industry or cut spare plants and services.');
    expect(warning({ money: 100, milestone: 0 })).toBe('Next month goes unpaid and stops growth. Zone shops and industry or cut spare plants and roads.');
    const unpaid = 'Upkeep only 55% paid: no growth. Bulldoze spare';
    expect(warning({ money: 0, serviceFundingPerMille: 550 })).toBe(`${unpaid} plants and services. The month's end brings 1,000.`);
    expect(warning({ money: 0, serviceFundingPerMille: 550, plantToSpare: false })).toBe(`${unpaid} roads and services. The month's end brings 1,000.`);
    expect(warning({ money: 0, serviceFundingPerMille: 550, plantToSpare: false, milestone: 0 })).toBe(`${unpaid} roads. The month's end brings 1,000.`);
    expect(warning({ money: 5, serviceFundingPerMille: 550 })).toBe(`${unpaid} plants and services, or zone shops and industry.`);
    expect(warning({ money: 0, serviceFundingPerMille: 550, population: 60 })).toBe(`${unpaid} plants and services.`);
  });

  it('says of emptied buildings in no more than three lines how to fill them again', () => {
    const { world } = new City(3).build(...BUILT, ...FULL).grow(3);
    for (const missing of [missingForGrowth([]), []]) for (const milestone of [1, 5]) {
      const sim = { ...tickUpdate(world), milestone, missingForNext: [], missingForGrowth: missing, unserved: { lacking: 0, total: 2345, empty: 1234 } };
      const text = cityStatus(sim, [sampleOf(sim)]).milestone.notice!.text;
      expect(text).toMatch(/^1,234 of 2,345 buildings are empty/);
      expect(cardLines(text), text).toBeLessThanOrEqual(3);
    }
  });

  it('names a plant that lost its last road, also while people have no jobs', () => {
    // The shops stand on a road of their own, so that jobs are open but out of reach.
    const city = new City(1).build(STREET, PLANT, [HOMES, 14, 11, 20, 12], [SHOPS, 26, 11, 28, 12]).grow(4);
    city.build([BULLDOZE, 23, 10], [BULLDOZE, 10, 10, 11, 10]).grow(4, () => expect(city.card.notice?.text).toBe(`${ALL_DARK} No road touches the Power Plant.`));
  });

  it('keeps a sentence while it is still true, and asks for both when the opposite is wanted until one side lasts', () => {
    const world = new City(1).build(...BUILT, [HOMES, 10, 11, 13, 12], [SHOPS, 14, 11, 15, 12], [INDUSTRY, 16, 11, 17, 12]).grow(2).world;
    const [homes, jobs, all] = [{ residential: 1, commercial: 0, industrial: 0 }, { residential: 0, commercial: 0.5, industrial: 0.5 }, { residential: 0.1, commercial: 0.1, industrial: 0.1 }];
    let samples: StatsSample[] = [];
    const spells = [[homes, 20], [all, 8], [homes, 8], [all, 20], [homes, 20], [jobs, 8], [homes, 8], [jobs, 8], [homes, 8], [jobs, 20]] as const;
    const advice = spells.flatMap(([demand, ticks]) => Array(ticks).fill(demand)).map((demand, tick) => {
      const sim = { ...tickUpdate(world), tick, demand };
      samples = nextHistory(samples, sampleOf(sim));
      return cityStatus(sim, samples).milestone.advice;
    });
    const changes = advice.flatMap((text, tick) => (text === advice[tick - 1] ? [] : [[tick, text]]));
    expect(changes).toEqual([[0, MORE_HOMES], [36 + 16, BLOCKS], [56 + 16, MORE_HOMES], [76, BLOCKS], [108 + 16, MORE_JOBS]]);
  });

  it('names land left over only while its type is wanted, held like the rest, but drops it as soon as it is gone', () => {
    const city = new City(1).build(...cliff(22, 12, 28, 12), ...BUILT, [HOMES, 10, 11, 13, 12], [SHOPS, 14, 11, 15, 12], [INDUSTRY, 16, 11, 17, 12], [HOMES, 22, 11, 28, 11]).grow(2);
    const [homes, jobs] = [{ residential: 1, commercial: 0, industrial: 0 }, { residential: 0.1, commercial: 0.5, industrial: 0.5 }];
    let samples: StatsSample[] = [];
    let tick = 0;
    const adviceAfter = (demand: typeof homes, ticks: number) => {
      const seen = new Set<string | null>();
      for (let i = 0; i < ticks; i++) {
        const sim = { ...tickUpdate(city.world), tick: tick++, demand };
        samples = nextHistory(samples, sampleOf(sim));
        seen.add(cityStatus(sim, samples).milestone.advice);
      }
      return [...seen];
    };
    const slope = 'Marked Residential land is too steep to build on. Zone other land.';
    expect(adviceAfter(homes, 20)).toEqual([slope]);
    for (let i = 0; i < 3; i++) expect([...adviceAfter(jobs, 8), ...adviceAfter(homes, 8)]).toEqual([slope, slope]);
    expect(adviceAfter(jobs, 20)).toEqual([slope, MORE_JOBS]);
    for (let i = 0; i < 3; i++) expect(adviceAfter(jobs, 8)).toEqual([MORE_JOBS]);
    expect(adviceAfter(homes, 20)).toEqual([slope]);
    city.build([BULLDOZE, 22, 11, 28, 11]);
    expect(adviceAfter(homes, 1)).toEqual([MORE_HOMES]);
  });

  it('leaves land left over that is too steep to its marks from City on, and names what else waits', () => {
    const adviceAt = (milestone: number, ...more: Action[]) => {
      const { world } = new City(milestone).build(...cliff(22, 12, 28, 12), ...BUILT, ...FULL, [HOMES, 22, 11, 28, 11], ...more).grow(3);
      const sim = { ...tickUpdate(world), missingForNext: [], missingForGrowth: [], demand: { residential: 1, commercial: 1, industrial: 0 } };
      return cityStatus(sim, [sampleOf(sim)]).milestone.advice;
    };
    const slope = 'Marked Residential land is too steep to build on. Zone other land.';
    const farShops: Action = [SHOPS, 10, 30, 13, 31];
    for (const more of [[], [farShops]]) expect(adviceAt(CITY - 1, ...more)).toBe(slope);
    expect(adviceAt(CITY)).toBe('To grow, zone homes and shops by a road near services.');
    // The homes come first, so their cliff hid what the shops wait for.
    expect(adviceAt(CITY, farShops)).toBe('Some Commercial land needs a road beside it.');
    // A whole zone that is too steep is still what a city without homes waits for.
    expect(new City(CITY).build(STREET, PLANT, ...cliff(14, 12, 18, 12), [HOMES, 14, 11, 18, 11]).card.needs).toBe(SLOPE);
  });

  it('asks for workplaces while jobs are short, though demand still asks for homes', () => {
    const city = new City(1).build(...cliff(22, 12, 28, 12), ...BUILT, [HOMES, 10, 11, 13, 12], [SHOPS, 14, 11, 15, 12], [INDUSTRY, 16, 11, 17, 12], [HOMES, 22, 11, 28, 11]).grow(2);
    let samples: StatsSample[] = [];
    let tick = 0;
    /** The last advice after 20 ticks in which this many of 100 workers have no job. */
    const adviceAt = (unemployed: number, open = 0, workforce = 100) => {
      let advice: string | null = null;
      for (let i = 0; i < 20; i++) {
        const employed = workforce - unemployed;
        const sim = { ...tickUpdate(city.world), tick: tick++, demand: { residential: 1, commercial: 0, industrial: 0 }, employed, unemployed, jobsCapacity: employed + open };
        samples = nextHistory(samples, sampleOf(sim));
        const { milestone } = cityStatus(sim, samples);
        expect(milestone.notice).toBeNull();
        advice = milestone.advice;
      }
      return advice;
    };
    const slope = 'Marked Residential land is too steep to build on. Zone other land.';
    expect(adviceAt(4)).toBe(slope);
    expect(adviceAt(5)).toBe(MORE_JOBS);
    expect(adviceAt(19)).toBe(MORE_JOBS);
    expect(adviceAt(0)).toBe(slope);
    // More workplaces do not help workers whom no road joins to the open ones, and a few workers say nothing.
    expect(adviceAt(19, 1)).toBe(slope);
    expect(adviceAt(3, 0, 19)).toBe(slope);
  });

  it('names zoned workplaces that no road touches instead of asking for more, whether or not some stand and whatever demand asks for', () => {
    const HOMES_ONLY = { residential: 1, commercial: 0, industrial: 0 };
    const cardAt = (zones: Action[], unemployed: number, change: Partial<TickUpdate> = {}) => {
      const city = new City(3).build(...BUILT, [HOMES, 10, 11, 13, 12], ...zones).grow(2);
      city.world.getDemand = () => HOMES_ONLY;
      let samples: StatsSample[] = [];
      for (let tick = 0; ; tick++) {
        const sim = { ...tickUpdate(city.world), missingForNext: [], tick, employed: 100 - unemployed, unemployed, jobsCapacity: 100 - unemployed, ...change };
        samples = nextHistory(samples, sampleOf(sim));
        if (tick === 80) return cityStatus(sim, samples).milestone;
      }
    };
    const [SOME_SHOPS, SOME_INDUSTRY]: Action[] = [[SHOPS, 14, 11, 15, 12], [INDUSTRY, 16, 11, 17, 12]];
    const FAR_INDUSTRY: Action = [INDUSTRY, 10, 30, 13, 31];
    expect(cardAt([SOME_SHOPS], 10).advice).toBe(MORE_JOBS);
    expect(cardAt([SOME_SHOPS, FAR_INDUSTRY], 10).advice).toBe('The Industrial zone needs a road beside it.');
    expect(cardAt([SOME_INDUSTRY, [SHOPS, 10, 30, 13, 31]], 10).advice).toBe('The Commercial zone needs a road beside it.');
    expect(cardAt([SOME_SHOPS, FAR_INDUSTRY], 0).advice).toBe(MORE_HOMES);
    expect(cardAt([SOME_SHOPS], 30).notice?.text).toBe('30% of workers have no job. Zone commercial or industrial land beside a road.');
    expect(cardAt([SOME_SHOPS, FAR_INDUSTRY], 30).notice).toEqual({ tone: 'warn', text: '30% of workers have no job. The Industrial zone needs a road beside it.', at: { x: 10, y: 30 } });
    // The zone is not where the open jobs are.
    expect(cardAt([SOME_SHOPS, FAR_INDUSTRY], 30, { jobsCapacity: 120 }).notice).toEqual({ tone: 'warn', text: '30% of workers have no job. 50 jobs are open, but no road joins them.', at: undefined });
    // Happiness can miss jobs also while the few people without one are no reason to ask for workplaces.
    const unhappy = { happiness: 0.4, monthlyIncome: 100_000, happinessParts: { land: 0.35, jobs: 0, budget: 0.2, traffic: 0, power: 0, tax: 0 } };
    expect(cardAt([SOME_SHOPS, SOME_INDUSTRY], 4, unhappy).advice).toBe('Unhappy: too many have no job. Zone shops and industry.');
    expect(cardAt([SOME_SHOPS, SOME_INDUSTRY, FAR_INDUSTRY], 4, unhappy).advice).toBe('Some Industrial land needs a road beside it.');
    // Also after the last goal, but not while jobs are open that no road leads to.
    expect(cardAt([SOME_SHOPS, SOME_INDUSTRY, FAR_INDUSTRY], 4, { ...unhappy, population: 30_000, milestone: 5 }).advice).toBe('Some Industrial land needs a road beside it.');
    expect(cardAt([SOME_SHOPS, SOME_INDUSTRY, FAR_INDUSTRY], 4, { ...unhappy, jobsCapacity: 120 }).advice).toBe('Workers without a job have no road to the open jobs: build one.');
    expect(cardAt([SOME_SHOPS, SOME_INDUSTRY, [HOMES, 10, 30, 13, 31]], 4, unhappy).advice).toBe('Unhappy: too many have no job. Zone shops and industry.');
  });
});

describe('buildings that no road touches', () => {
  const SERVICES: Action[] = [[Tool.POLICE_STATION, 12, 30], [Tool.FIRE_STATION, 15, 30], [Tool.HOSPITAL, 18, 30], [Tool.SCHOOL, 21, 30]];
  const TOWER: Action = [Tool.WATER_TOWER, 14, 9];
  /** A Village with people and jobs for them, a plant at the road and nothing else. */
  const village = (milestone = 1) => new City(milestone).build(STREET, PLANT, [HOMES, 12, 11, 20, 14], [SHOPS, 21, 11, 25, 14], [INDUSTRY, 26, 11, 30, 14]).grow(3);
  const bad = (text: string) => ({ tone: 'bad', text });

  it('are named until a road joins them, and still count for the next tier', () => {
    const city = village().build(TOWER, SERVICES[0]);
    expect(city.card).toMatchObject({ notice: bad('No road touches: Police. It does nothing yet.'), needs: 'Town also needs: Fire, Hospital, School.' });
    city.build(...SERVICES.slice(1));
    expect(city.card).toEqual({ tier: 'Village', goal: expect.anything(), notice: bad('No road touches: Police, Fire, Hospital, School. They do nothing yet.'), needs: null, advice: null });
    expect(city.build([ROAD, 12, 29, 16, 29]).card.notice).toEqual(bad('No road touches: Hospital, School. They do nothing yet.'));
    expect(city.build([ROAD, 17, 29, 22, 29]).card.notice).toBeNull();
    expect(city.build([BULLDOZE, 12, 29, 22, 29]).card.notice).toEqual(bad('No road touches: Police, Fire, Hospital, School. They do nothing yet.'));
  });

  it('are fine as long as one of their kind works, and parks and stations need no road', () => {
    const city = village(3).build(TOWER, [Tool.WATER_TOWER, 35, 35], [POWER_PLANT, 32, 32], ...SERVICES.map(([tool], i): Action => [tool, 16 + 2 * i, 8]), ...SERVICES, [Tool.PARK, 5, 5], [Tool.CENTRAL_STATION, 3, 20]);
    expect(city.card.notice).toBeNull();
    expect(city.build([BULLDOZE, 16, 8]).card.notice).toEqual(bad('No road touches: Police. It does nothing yet.'));
  });

  it('share the line with the lost ones, come before jobs, and leave it to money', () => {
    const city = village(3).build(...SERVICES);
    expect(city.card.notice).toEqual(bad('Missing: Water Tower. No road touches: Police, Fire, Hospital, School.'));
    const idle = new City(1).build(STREET, PLANT, [HOMES, 12, 8, 20, 9], SERVICES[0]).grow(4);
    expect(idle.card.notice).toEqual(bad('No road touches: Police. It does nothing yet.'));
    // One of the kind that works is enough: then the jobs matter more than the other one.
    expect(idle.build([Tool.POLICE_STATION, 24, 8]).card.notice?.text).toMatch(/of workers have no job/);
    const poor = new City(1).build(STREET, PLANT, [HOMES, 12, 11], ...SERVICES).grow(1);
    expect(poor.card.notice?.text).toMatch(/^No road touches/);
    poor.world.setMoney(0);
    expect(poor.run(30).card.notice?.text).toMatch(/^Upkeep only/);
  });

  it('name the plant of a Settlement whose only road to it is gone', () => {
    const city = new City().build([POWER_PLANT, 7, 10], [ROAD, 9, 10, 30, 10], [HOMES, 14, 11, 16, 14], [SHOPS, 17, 11, 19, 11]).grow(3).build([BULLDOZE, 9, 10]);
    expect(city.card.notice).toEqual({ ...bad(`${ALL_DARK} No road touches the Power Plant.`), at: { x: 7, y: 10 }, to: null });
  });

  it('fit into three lines however many are lost or off the road', () => {
    const sim = tickUpdate(village(3).build(TOWER).world);
    const types = missingForGrowth([]);
    for (let mix = 0; mix < 3 ** types.length; mix++) {
      const at = (state: number) => types.filter((_, i) => Math.floor(mix / 3 ** i) % 3 === state);
      const { notice } = cityStatus({ ...sim, missingForGrowth: at(1), offRoad: at(2) }, [sampleOf(sim)]).milestone;
      expect(cardLines(notice?.text ?? ''), notice?.text).toBeLessThanOrEqual(3);
    }
  });
});

describe('the unhappy advice', () => {
  const MORE_JOBS = 'Homes need jobs: zone shops and industry by a road near services.';
  const MORE_HOMES = 'Shops and industry need workers: zone homes by a road near services.';
  const LOW_LAND = 'Unhappy: land value is low. Add services and parks near homes.';
  const TOO_FEW_JOBS = 'Unhappy: too many have no job. Zone shops and industry.';
  /** A city in which happiness slows homes on and off, watched for 600 ticks with one look every `step`, with or without one zoned tile that is too steep. */
  const adviceOver600Ticks = (step: number, leftover = false) => {
    const world = new World(64, 64, { regenerate: false });
    world.setMoney(60_000);
    world.setMilestone(3);
    for (const y of [20, 25, 30, 35]) executeDrag(ROAD, { x: 20, y }, { x: 44, y }, world);
    for (const x of [20, 32, 44]) executeDrag(ROAD, { x, y: 20 }, { x, y: 35 }, world);
    for (const [tool, x, y] of [[POWER_PLANT, 21, 18], [Tool.WATER_TOWER, 23, 19], [Tool.POLICE_STATION, 25, 18], [Tool.FIRE_STATION, 27, 18], [Tool.HOSPITAL, 29, 18], [Tool.SCHOOL, 31, 18], [Tool.CENTRAL_STATION, 45, 25]] as const) executeClick(tool, { x, y }, world);
    for (const [tool, x, y] of [[HOMES, 21, 21], [HOMES, 21, 26], [SHOPS, 33, 21], [INDUSTRY, 33, 31]] as const) executeDrag(tool, { x, y }, { x: x + 10, y: y + 3 }, world);
    if (leftover) {
      for (let i = 0; i < 3; i++) executeClick(TERRAIN_UP, { x: 15, y: 22 }, world);
      executeDrag(ROAD, { x: 19, y: 20 }, { x: 12, y: 20 }, world);
      expect(zoneSlopes(world, HOMES, { x: 15, y: 21 })).toHaveLength(1);
    }
    let samples: StatsSample[] = [];
    const advice: string[] = [];
    let turns = 0;
    for (let tick = 1; tick <= 600; tick++) {
      world.tick();
      if (tick % step !== 0) continue;
      // Its far end lacks a service, and that line would hide all but the unhappy ones.
      const sim = { ...tickUpdate(world), unserved: { lacking: 0, total: 0, empty: 0 } };
      samples = nextHistory(samples, sampleOf(sim));
      if (samples.length > 1 && samples[samples.length - 2].slowed !== samples[samples.length - 1].slowed) turns++;
      const text = cityStatus(sim, samples).milestone.advice;
      if (text !== null && text !== advice[advice.length - 1]) advice.push(text);
    }
    expect(turns).toBeGreaterThan(7);
    return advice;
  };

  // From City on, zoned land left over that is too steep changes nothing here.
  it.each([[1, false], [3, false], [1, true], [3, true]])('stays while the slowdown comes and goes, with a look every %i ticks, a zoned cliff left over: %s', (step, leftover) => {
    expect(adviceOver600Ticks(step, leftover)).toEqual([MORE_JOBS, MORE_HOMES, 'Zone more blocks, on the hills and at the water too.', MORE_JOBS, LOW_LAND, TOO_FEW_JOBS]);
  });

  it('keeps its part while others cost more for a moment, but drops the tax as soon as it can no longer be cut', () => {
    const city = new City(3).build(STREET, PLANT, [HOMES, 12, 11, 20, 14], [SHOPS, 21, 11, 25, 14], [INDUSTRY, 26, 11, 30, 14]).grow(3);
    const base = { ...tickUpdate(city.world), demand: { residential: 1, commercial: 1, industrial: 1 }, happiness: 0.5, missingForGrowth: [], missingForNext: [], offRoad: [], nextSteps: [], monthlyIncome: 100_000, employed: 100, unemployed: 0 };
    const parts = (change: Partial<HappinessParts>) => ({ land: 0.35, jobs: 0.3, budget: 0.2, traffic: 0, power: 0, tax: 0, ...change });
    const [LAND, JOBS, TAX_HIGH] = [parts({ land: 0.2 }), parts({ jobs: 0 }), parts({ tax: -0.2 })];
    let samples: StatsSample[] = [];
    let tick = 0;
    const adviceAfter = (ticks: number, change: Partial<TickUpdate>) => {
      const seen = new Set<string | null>();
      for (let i = 0; i < ticks; i++) {
        const sim = { ...base, tick: tick++, ...change };
        samples = nextHistory(samples, sampleOf(sim));
        seen.add(cityStatus(sim, samples).milestone.advice);
      }
      return [...seen];
    };
    adviceAfter(32, { happinessParts: LAND });
    expect(adviceAfter(1, { happinessParts: LAND })).toEqual([LOW_LAND]);
    // Jobs fall and come back with every growth pass, also with happy days between.
    for (let i = 0; i < 3; i++) expect([...adviceAfter(8, { happinessParts: JOBS }), ...adviceAfter(8, { happinessParts: LAND }), ...adviceAfter(4, { happinessParts: JOBS, happiness: 0.8 })]).toEqual([LOW_LAND, LOW_LAND, LOW_LAND]);
    expect(adviceAfter(40, { happinessParts: JOBS })).toEqual([LOW_LAND, TOO_FEW_JOBS]);

    const high = { happinessParts: TAX_HIGH, taxRate: 'high', nextTaxRate: 'high' } as const;
    expect(adviceAfter(40, high)).toEqual([TOO_FEW_JOBS, 'Unhappy: the tax is high. Lower it in Stats.']);
    expect(adviceAfter(1, { ...high, nextTaxRate: 'normal' })).toEqual([LOW_LAND]);
    // Normal would not pay the bills, so nothing says to lower it.
    expect(adviceAfter(1, { ...high, money: 1e6, monthlyUpkeep: 99_000 })).toEqual([LOW_LAND]);
  });
});

it('the goal card remembers that it was past the last goal for as long as the visit lasts, not only as long as the samples', () => {
  const now = { ...tickUpdate(new City(5).world), milestone: 5 };
  let samples: StatsSample[] = [];
  let tick = 0;
  const goalAt = (population: number, ticks = 1) => {
    let goal: MilestoneStatus['goal'] | null = null;
    for (let i = 0; i < ticks; i++) {
      const sim = { ...now, population, tick: tick++ };
      samples = nextHistory(samples, sampleOf(sim, samples[samples.length - 1]));
      goal = cityStatus(sim, samples).milestone.goal;
    }
    return goal!.name;
  };
  // A city opened between the two numbers has a bar.
  expect(goalAt(39_500)).toBe('40,000 people');
  expect(goalAt(40_000)).toBeNull();
  expect(goalAt(39_500, 2 * STATS_HISTORY_CAPACITY)).toBeNull();
  expect(goalAt(38_999)).toBe('40,000 people');
  expect(goalAt(39_500)).toBe('40,000 people');
});
