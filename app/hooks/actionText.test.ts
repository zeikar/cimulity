import { describe, expect, it } from 'vitest';
import { afterText, refusalText, stripText } from './actionText';
import { TOOL_INFO } from './toolInfo';
import { World } from '@/game/core/World';
import { isStructureType, type LandmarkType, type StructureType } from '@/game/core/StructureMap';
import { executeClick, executeDrag, planAction } from '@/game/engine';
import type { ActionPlan } from '@/game/engine';
import type { Reach } from '@/game/core/reach';
import { Tool } from '@/game/tools';
import type { Refusal } from '@/game/tools';
import { lockedToolMessage } from './milestoneStatus';

const TOOLS = Object.values(Tool).filter((tool) => tool !== Tool.SELECT);
const NEW = { power: { need: 120, supply: 400 }, centralStations: 0, milestone: 0, population: 0, money: 1_000_000, missingForNext: [], landmarks: [], landmarkProgress: { skyscraperJobs: 0, parkResidents: 0 }, subwayEntrances: 0, railRiders: 0 };
const LOCKED = 'Police unlocks at Village: population 35 / 60.';

function plan(tool: Tool, fields: Partial<ActionPlan> = {}): ActionPlan {
  return {
    tool,
    preview: { pathTiles: [], rejected: [], refused: new Map(), allOrNothingBlocked: false, affectedBuildingIds: new Set() },
    tiles: 1, changes: 1, cost: 0, ground: [], groundCost: 0, money: 640, removes: [], tracksRemoved: 0, busStopsRemoved: 0, entrancesRemoved: 0, bridges: 0, rail: null, bus: null, subway: null, station: null, reason: null, yard: null, takes: null, zonesTaken: 0, spoils: 0, offRoad: false, output: null, visitors: null, leaves: null, sloped: 0, toWater: [], toLand: [],
    ...fields,
  };
}

const strip = (p: ActionPlan) => stripText(p.tool, NEW, p, null);

/** The preview of a drag that leaves out a tile for each of `reasons`. */
const without = (...reasons: Refusal[]): Pick<ActionPlan, 'preview'> => ({ preview: { ...plan(Tool.PARK).preview, refused: new Map(reasons.map((reason, x) => [{ x, y: 0 }, reason])) } });

describe('stripText', () => {
  it('has nothing to say about Select', () => {
    expect(stripText(Tool.SELECT, NEW, null, null)).toBeNull();
  });

  it('names and describes every other tool', () => {
    for (const tool of TOOLS) expect(stripText(tool, NEW, null, null)).toMatchObject({ tone: 'plain' });
    const full = (tool: Tool) => { const { text, mouseText } = stripText(tool, NEW, null, null)!; return mouseText ? `${text} ${mouseText}` : text; };
    for (const tool of TOOLS) expect(full(tool)).toBe(`${TOOL_INFO[tool].name} ${TOOL_INFO[tool].description(NEW)}`);
    expect(stripText(Tool.ROAD, NEW, null, null)?.text).toBe('Road 10 a tile, 100 over water. Drag a street; it carries power, water and services.');
  });

  it('has room for the hint of a touch screen in two lines of a phone, also once shaping land costs 300', () => {
    const tooLong = TOOLS.map((tool) => stripText(tool, { ...NEW, milestone: 5 }, null, null)!).map(({ text, touchHint }) => `${text} ${touchHint}`).filter((text) => text.length > 119);
    expect(tooLong).toEqual([]);
  });

  it('quotes the price the next Central Station has now', () => {
    expect(stripText(Tool.CENTRAL_STATION, { ...NEW, centralStations: 1, money: 12_000 }, null, null)).toMatchObject({ text: 'Central Station 12,000, then 600 a month. Halves traffic within 8 tiles.', mouseText: 'Fully grown buildings there can grow denser.' });
    expect(stripText(Tool.CENTRAL_STATION, { ...NEW, centralStations: 2 }, null, 'Central Station unlocks at City, after Town.')?.text).toBe('Central Station unlocks at City, after Town. Costs 36,000, then 600 a month.');
  });

  it('says in amber what the treasury holds when the tool in hand costs more', () => {
    const short = { ...NEW, centralStations: 3, milestone: 3, population: 1000, money: 64_000 };
    const expected = { tone: 'warn', text: 'Central Station 108,000, then 600 a month. You have 64,000.' };
    expect(stripText(Tool.CENTRAL_STATION, short, null, null)).toEqual(expected);
    expect(stripText(Tool.CENTRAL_STATION, { ...short, money: 107_999 }, null, null)?.tone).toBe('warn');
    expect(stripText(Tool.CENTRAL_STATION, { ...short, money: 108_000 }, null, null)?.tone).toBe('plain');
    // What is wrong with the land under the pointer comes first.
    expect(stripText(Tool.CENTRAL_STATION, short, plan(Tool.CENTRAL_STATION, { reason: 'zone', changes: 0 }), null)?.tone).toBe('bad');
  });

  it('names an airport among what goes, and says before the click what its noise does', () => {
    const removes = (kinds: ActionPlan['removes']) => stripText(Tool.BULLDOZE, NEW, plan(Tool.BULLDOZE, { cost: 2, removes: kinds }), null)?.text;
    expect(removes(['airport'])).toContain('Removes Airport.');
    expect(removes(['airport', 'residential'])).toContain('Removes 2 buildings, an Airport too.');
    const { text, mouseText, touchHint } = stripText(Tool.AIRPORT, { ...NEW, milestone: 4 }, plan(Tool.AIRPORT, { cost: 80_000 }), null)!;
    expect(text).toBe('Airport 80,000, then 2,000 a month. Lets shops in the whole city grow denser.');
    expect(mouseText).toBe('Homes within 6 tiles lose land value.');
    // On a touch screen only a finger that is held has a place, so the hint to hold it gives way.
    expect(touchHint).toBe(mouseText);
    expect(`${text} ${touchHint}`.length).toBeLessThanOrEqual(119);
    const second: Reach = { harms: false, gains: [], shared: [], buildings: new Set(), served: new Set([1, 2]) };
    const further = (rest: Partial<ActionPlan>) => stripText(Tool.AIRPORT, { ...NEW, milestone: 4 }, plan(Tool.AIRPORT, { cost: 84_500, groundCost: 4_500, ...rest }), null, 'none', second)!.text;
    expect(further({})).toBe('Airport 84,500 (4,500 for the ground), then 2,000 a month. The shops of the city have one already.');
    expect(further({ leaves: 1_500 })).toBe('Airport 84,500 (4,500 for the ground), then 2,000 a month. This leaves 1,500. The shops of the city have one already.');
    expect(further({ leaves: 1_500 }).length).toBeLessThanOrEqual(119);
    // What stops it from working at all counts more.
    expect(further({ offRoad: true })).toMatch(/ month\. No road touches it here\.$/);
  });

  it('says what a place for a harbour needs', () => {
    expect(stripText(Tool.HARBOUR, { ...NEW, milestone: 3, money: 64_000 }, plan(Tool.HARBOUR, { reason: 'shore', changes: 0 }), null)).toMatchObject({ tone: 'bad', text: expect.stringContaining('A harbour needs a straight shore, and open water from there to the edge of the map for its ships.') });
  });

  it('with an empty treasury, only what still works stays plain', () => {
    const plain = TOOLS.filter((tool) => stripText(tool, { ...NEW, money: 0 }, null, null)?.tone === 'plain');
    expect(plain).toEqual([Tool.BULLDOZE]);
  });

  describe('on a landmark', () => {
    const EARNED = { ...NEW, milestone: 4, population: 3000, landmarkProgress: { skyscraperJobs: 400, parkResidents: 2000 } };
    const TOWER = 'Buildings within 12 tiles can grow denser.';
    const says = (tool: Tool, fields: Partial<Omit<typeof EARNED, 'landmarks' | 'missingForNext'>> & { landmarks?: LandmarkType[]; missingForNext?: StructureType[] }, p: ActionPlan | null = null) => {
      const city = { ...EARNED, ...fields };
      const { tone, text } = stripText(tool, city, p, lockedToolMessage(tool, city, city.missingForNext))!;
      return [tone, text];
    };

    it('names price and effect once it is earned, and the double price beside the other one', () => {
      expect(says(Tool.SKY_TOWER, {})).toEqual(['plain', `Sky Tower 400,000. ${TOWER}`]);
      expect(says(Tool.SKY_TOWER, { landmarks: ['botanical_garden'] })).toEqual(['plain', `Sky Tower 800,000. ${TOWER}`]);
      expect(says(Tool.BOTANICAL_GARDEN, {})).toEqual(['plain', 'Botanical Garden 400,000. Parks then reach 6 tiles instead of 4.']);
    });

    it('keeps the effect, in amber, while the money is short', () => {
      expect(says(Tool.SKY_TOWER, { money: 399_999 })).toEqual(['warn', `Sky Tower 400,000. ${TOWER} You have 399,999.`]);
      expect(says(Tool.SKY_TOWER, { money: 400_000 })[0]).toBe('plain');
    });

    it('says what it asks for and how far the city is, then price and effect, wherever the pointer is', () => {
      const few = { landmarkProgress: { skyscraperJobs: 212, parkResidents: 1340 } };
      const tower = ['warn', `Sky Tower needs 400 jobs in skyscrapers (212 now). Costs 400,000. ${TOWER}`];
      expect(says(Tool.SKY_TOWER, few)).toEqual(tower);
      expect(says(Tool.SKY_TOWER, few, plan(Tool.SKY_TOWER, { reason: 'locked', changes: 0 }))).toEqual(tower);
      expect(says(Tool.BOTANICAL_GARDEN, few)).toEqual(['warn', 'Botanical Garden needs parks near 2,000 residents (1,340 now). Costs 400,000. Parks then reach 6 tiles instead of 4.']);
    });

    it('names no price of one that stands', () => {
      expect(says(Tool.SKY_TOWER, { landmarks: ['sky_tower'] })).toEqual(['warn', 'Sky Tower stands already: a city has only one.']);
    });

    it('names the tier before a Metropolis, and in a City that lacks a building only what is missing', () => {
      expect(says(Tool.SKY_TOWER, { milestone: 1, missingForNext: ['school'] })).toEqual(['warn', `Sky Tower unlocks at Metropolis, after City. Costs 400,000. ${TOWER}`]);
      expect(says(Tool.SKY_TOWER, { milestone: 3, population: 1200 })).toEqual(['warn', `Sky Tower unlocks at Metropolis: population 1,200 / 2,500. Costs 400,000. ${TOWER}`]);
      expect(says(Tool.SKY_TOWER, { milestone: 3, population: 1200, missingForNext: ['central_station'] })).toEqual(['warn', 'Sky Tower unlocks at Metropolis: population 1,200 / 2,500. Metropolis also needs: Central Station.']);
    });

    it('stays within two lines of a phone', () => {
      const lengths = [Tool.BOTANICAL_GARDEN, Tool.SKY_TOWER].flatMap((tool) => [0, 1, 3, 4].flatMap((milestone) =>
        [0, 999].map((short) => says(tool, { milestone, population: 2499, money: short * 800, missingForNext: short === 0 ? ['central_station'] : [], landmarks: [tool === Tool.SKY_TOWER ? 'botanical_garden' : 'sky_tower'], landmarkProgress: { skyscraperJobs: 400 - Number(short === 0), parkResidents: 2000 - Number(short === 0) } })[1].length)));
      // The longest, the Garden in a City, fills 364 and 357 of the 366 px at a width of 390 px.
      expect(Math.max(...lengths)).toBeLessThanOrEqual(119);
    });

    it('names the ground in the price, and still what it gives', () => {
      expect(says(Tool.SKY_TOWER, {}, plan(Tool.SKY_TOWER, { cost: 400_120, groundCost: 120, money: 1_000_000 }))).toEqual(['plain', `Sky Tower 400,120 (120 for the ground). ${TOWER}`]);
      const [tone, text] = says(Tool.BOTANICAL_GARDEN, { landmarks: ['sky_tower'] }, plan(Tool.BOTANICAL_GARDEN, { cost: 810_800, groundCost: 10_800, money: 1_000_000 }));
      expect([tone, text]).toEqual(['plain', 'Botanical Garden 810,800 (10,800 for the ground). Parks then reach 6 tiles instead of 4.']);
      expect(text.length).toBeLessThanOrEqual(119);
    });

    it('that stands and changes the parks, says so of Park', () => {
      expect(says(Tool.PARK, { landmarks: ['botanical_garden'] })).toEqual(['plain', 'Park 100, then 20 a month. Raises land value within 6 tiles.']);
    });
  });

  it('says of a locked tool what unlocks it and what it will cost, wherever the pointer is', () => {
    const expected = { tone: 'warn', text: `${LOCKED} Costs 800, then 160 a month.` };
    expect(stripText(Tool.POLICE_STATION, NEW, null, LOCKED)).toEqual(expected);
    expect(stripText(Tool.POLICE_STATION, NEW, plan(Tool.POLICE_STATION, { reason: 'locked', changes: 0 }), LOCKED)).toEqual(expected);
    // One tile alone joins nothing, so its price must not read as that of a line.
    expect(stripText(Tool.RAIL, NEW, null, 'Rail unlocks at City, after Town.')?.text).toBe('Rail unlocks at City, after Town. Costs 500 a tile, then 15 a month.');
  });

  it.each([
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 12, changes: 12, cost: 60 }), 'Residential, 12 tiles, 60.'],
    // The rest is residential land already.
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 12, changes: 9, cost: 45 }), 'Residential, 9 tiles, 45.'],
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 12, changes: 9, cost: 45, ...without('water', 'water', 'road') }), 'Residential, 9 of 12 tiles, 45.'],
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 16, changes: 9, cost: 45, ...without('water', 'water', 'road') }), 'Residential, 9 of 12 tiles, 45.'],
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 16, changes: 9, cost: 45, ...without(...Array<Refusal>(7).fill('water')) }), 'Residential, 9 tiles, 45. 7 tiles are water.'],
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 16, changes: 9, cost: 45, ...without('building', 'road', 'track') }), 'Residential, 9 tiles, 45. 3 tiles are taken.'],
    [plan(Tool.ZONE_COMMERCIAL, { tiles: 1000, changes: 700, cost: 3500, removes: ['residential'], ...without(...Array<Refusal>(300).fill('road')) }), 'Commercial, 700 tiles, 3,500. Removes 1 residential building. 300 tiles are taken. Blue: homes gain land value.'],
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 12, changes: 9, cost: 45, sloped: 1 }), 'Residential, 9 tiles, 45. 1 slope needs a road at its height.'],
    [plan(Tool.ZONE_COMMERCIAL, { tiles: 12, changes: 8, cost: 40, removes: ['residential'], sloped: 3 }), 'Commercial, 8 tiles, 40. Removes 1 residential building. 3 slopes need a road at their height.'],
    [plan(Tool.ROAD, { tiles: 120, changes: 120, cost: 1200 }), 'Road, 120 tiles, 1,200, then 240 a month.'],
    [plan(Tool.ROAD, { tiles: 12, changes: 10, cost: 460, bridges: 4 }), 'Road, 10 tiles, 460, then 52 a month. 4 over water.'],
    [plan(Tool.ROAD, { cost: 100, bridges: 1 }), 'Road, 1 tile, 100, then 10 a month. A bridge.'],
    [plan(Tool.PARK, { tiles: 6, changes: 5, cost: 500, ...without('zone') }), 'Park, 5 tiles, 500. 1 tile is taken.'],
    [plan(Tool.TERRAIN_UP, { changes: 9, cost: 180 }), 'Raise 20 a tile that changes. Lifts the ground one step. Here: 9 tiles, 180.'],
    [plan(Tool.TERRAIN_DOWN, { changes: 1, cost: 20 }), 'Lower 20 a tile that changes. Digs the ground one step. At sea level it becomes water. Here: 1 tile, 20.'],
    [plan(Tool.TERRAIN_LEVEL, { tiles: 12, changes: 29, cost: 580 }), 'Level, 29 tiles change, 580.'],
    [plan(Tool.TERRAIN_LEVEL, { tiles: 12, changes: 1, cost: 20 }), 'Level, 1 tile changes, 20.'],
    [plan(Tool.ZONE_COMMERCIAL, { cost: 5, removes: ['residential'] }), 'Commercial, 1 tile, 5. Removes 1 residential building. Blue: homes gain land value.'],
    [plan(Tool.ZONE_INDUSTRIAL, { tiles: 24, changes: 11, cost: 1255, groundCost: 1200, money: 20_000, ...without(...Array<Refusal>(12).fill('road'), 'water') }), 'Industrial, 11 of 24 tiles, 1,255 (1,200 for walls). Violet: homes lose land value.'],
    [plan(Tool.ZONE_INDUSTRIAL, { tiles: 24, changes: 11, cost: 1255, groundCost: 1200, money: 20_000, removes: ['residential'], ...without(...Array<Refusal>(12).fill('road'), 'water') }), 'Industrial, 11 of 24 tiles, 1,255 (1,200 for walls). Removes 1 residential building.'],
    [plan(Tool.BULLDOZE, { cost: 2, removes: ['police_station'] }), 'Bulldoze costs 2. Removes Police.'],
    [plan(Tool.BULLDOZE, { tiles: 9, changes: 6, cost: 12, removes: ['residential', 'park'] }), 'Bulldoze costs 12. Removes 2 buildings.'],
    [plan(Tool.BULLDOZE, { tiles: 9, changes: 6, cost: 12, money: 3, removes: ['school', 'school'] }), 'Bulldoze costs 3. Removes 2 buildings.'],
    [plan(Tool.BULLDOZE, { cost: 2, tracksRemoved: 1 }), 'Bulldoze costs 2. Removes 1 tile of track. What is under it stays.'],
    [plan(Tool.BULLDOZE, { tiles: 40, changes: 15, cost: 30, removes: ['police_station'], tracksRemoved: 13 }), 'Bulldoze costs 30. Removes Police. Removes 13 tiles of track. What is under it stays.'],
    [plan(Tool.RAIL, { tiles: 13, changes: 13, cost: 6500, rail: { more: 620, joins: true } }), 'Rail, 13 tiles, 6,500, then 195 a month. 620 more people take the train.'],
    [plan(Tool.RAIL, { tiles: 13, changes: 13, cost: 6500, rail: { more: 1, joins: true } }), 'Rail, 13 tiles, 6,500, then 195 a month. 1 more person takes the train.'],
    [plan(Tool.RAIL, { tiles: 13, changes: 13, cost: 6500, rail: { more: 0, joins: true } }), 'Rail, 13 tiles, 6,500, then 195 a month. No more people would take the train.'],
    [plan(Tool.RAIL, { tiles: 5, changes: 5, cost: 2500, rail: { more: 0, joins: false } }), 'Rail, 5 tiles, 2,500, then 75 a month. It joins no two stations yet.'],
    [plan(Tool.RAIL, { cost: 500, rail: { more: 40, joins: true } }), 'Rail, 1 tile, 500, then 15 a month. 40 more people take the train.'],
    [plan(Tool.CENTRAL_STATION, { cost: 9000, rail: { more: 640, joins: true } }), 'Central Station 9,000, then 600 a month. Joined by rail, 640 more people would take the train.'],
    [plan(Tool.CENTRAL_STATION, { cost: 9000, rail: { more: 1, joins: true } }), 'Central Station 9,000, then 600 a month. Joined by rail, 1 more person would take the train.'],
    [plan(Tool.CENTRAL_STATION, { cost: 9000, rail: { more: 0, joins: true } }), 'Central Station 9,000, then 600 a month. Joined by rail, no more people would take the train.'],
    [plan(Tool.ROAD, { tiles: 14, changes: 14, cost: 620, groundCost: 480, money: 20_000 }), 'Road, 14 tiles, 620 (480 for the ground), then 28 a month.'],
    [plan(Tool.ROAD, { cost: 90, groundCost: 80, money: 20_000 }), 'Road, 1 tile, 90 (80 for the ground), then 2 a month.'],
    [plan(Tool.ZONE_RESIDENTIAL, { tiles: 39, changes: 28, cost: 1160, groundCost: 1020, money: 20_000, sloped: 11 }), 'Residential, 28 tiles, 1,160 (1,020 for walls). 11 slopes need a road at their height.'],
    [plan(Tool.PARK, { cost: 180, groundCost: 80, money: 20_000 }), 'Park, 1 tile, 180 (80 for the ground).'],
    [plan(Tool.POWER_PLANT, { cost: 1120, groundCost: 120, money: 20_000, output: 400 }), 'Coal Plant 1,120 (120 for the ground), then 200 a month. Makes 400 MW; the city uses 120 of 400 MW.'],
    [plan(Tool.CENTRAL_STATION, { cost: 9120, groundCost: 120, money: 20_000, rail: { more: 640, joins: true } }), 'Central Station 9,120 (120 for the ground), then 600 a month. Joined by rail, 640 more people would take the train.'],
  ])('says what a drag or a removal will cost: $1', (p, text) => {
    expect(strip(p)).toEqual({ tone: 'plain', text });
  });

  it.each<[Partial<ActionPlan>, string]>([
    // No track may stand yet, so the riders are no promise.
    [{ rail: { more: 640, joins: true }, station: { traffic: 'halves', buildingsGain: true } }, '9,000, then 600 a month. Halves traffic inside the line. Joined by rail, 640 more riders.'],
    [{ rail: { more: 0, joins: true }, station: { traffic: 'halves', buildingsGain: true } }, '9,000, then 600 a month. Halves traffic inside the line.'],
    [{ rail: { more: 1, joins: true }, station: { traffic: 'halved', buildingsGain: true } }, '9,000, then 600 a month. Stations already halve this traffic. Joined by rail, 1 more rider.'],
    [{ rail: { more: 0, joins: true }, station: { traffic: 'halved', buildingsGain: true } }, '9,000, then 600 a month. Stations already halve this traffic. Buildings here still gain.'],
    [{ rail: { more: 0, joins: true }, station: { traffic: 'halved', buildingsGain: false } }, '9,000, then 600 a month. Stations already halve this traffic. Only open land gains.'],
    [{ rail: { more: 0, joins: true }, station: { traffic: 'none', buildingsGain: false } }, '9,000, then 600 a month. No traffic within 8 tiles. Only open land gains.'],
    // Shaped ground is in the price and takes no word away.
    [{ rail: { more: 1565, joins: true }, station: { traffic: 'halved', buildingsGain: true }, cost: 78_732_900, groundCost: 900, money: 100_000_000 }, '78,732,900, then 600 a month. Stations already halve this traffic. Joined by rail, 1,565 more riders.'],
  ])('says in Traffic alone what a further station does to it: %j', (fields, text) => {
    const further = plan(Tool.CENTRAL_STATION, { cost: 9000, ...fields });
    expect(stripText(Tool.CENTRAL_STATION, NEW, further, null, 'traffic')).toEqual({ tone: 'plain', text: `Central Station ${text}` });
    // The last fills 334 and 340 of the 366 px at a width of 390 px.
    expect(`Central Station ${text}`.length).toBeLessThanOrEqual(119);
    for (const view of ['none', 'land'] as const) expect(stripText(Tool.CENTRAL_STATION, NEW, further, null, view)).toEqual(strip(further));
    expect(strip(further)?.text).not.toContain('raffic');
  });

  it.each<[number, Partial<ActionPlan>, string]>([
    [15_000, { rail: { more: 0, joins: true }, station: { traffic: 'none', buildingsGain: false }, cost: 13_500, groundCost: 1500 }, 'Central Station 13,500 (1,500 for the ground). No traffic within 8 tiles. Only open land gains.'],
    // The dearest there is: 16 tiles of 300 are a tenth of the money only at the first prices. Fills 329 and 340 of the 366 px.
    [48_000, { rail: { more: 1565, joins: true }, station: { traffic: 'halved', buildingsGain: true }, cost: 40_800, groundCost: 4800 }, 'Central Station 40,800 (4,800 for the ground). Stations already halve this traffic. Joined by rail, 1,565 more riders.'],
  ])('names in Traffic the ground that turns the strip amber, with %i in the treasury', (money, fields, text) => {
    const dear = plan(Tool.CENTRAL_STATION, { money, ...fields });
    expect(stripText(Tool.CENTRAL_STATION, NEW, dear, null, 'traffic')).toEqual({ tone: 'warn', text });
    expect(text.length).toBeLessThanOrEqual(119);
    // A coin more than ten times the ground, and it is no longer dear.
    const cheap = stripText(Tool.CENTRAL_STATION, NEW, { ...dear, money: dear.groundCost * 10 + 1 }, null, 'traffic');
    expect(cheap).toEqual({ tone: 'plain', text: text.replace(/ \(.*?\)/, ', then 600 a month') });
  });

  it('says the same of a track in every view', () => {
    const track = plan(Tool.RAIL, { tiles: 13, changes: 13, cost: 6500, rail: { more: 620, joins: true } });
    expect(stripText(Tool.RAIL, NEW, track, null, 'traffic')).toEqual(strip(track));
  });

  it.each<[ActionPlan['removes'], number, string]>([
    [['residential', 'residential', 'botanical_garden'], 0, 'Removes 3 buildings, the Botanical Garden too.'],
    [['central_station', 'residential'], 0, 'Removes 2 buildings, a Central Station too.'],
    [['central_station', 'residential', 'sky_tower', 'central_station'], 0, 'Removes 4 buildings, the Sky Tower and 2 Central Stations too.'],
    [['botanical_garden'], 0, 'Removes Botanical Garden.'],
    [['central_station'], 0, 'Removes Central Station.'],
    // Nothing else goes, so there is no "too".
    [['central_station', 'central_station'], 0, 'Removes 2 Central Stations.'],
    [['sky_tower', 'botanical_garden'], 0, 'Removes the Botanical Garden and the Sky Tower.'],
    [['residential', 'central_station'], 13, 'Removes 2 buildings, a Central Station too. Removes 13 tiles of track.'],
    [['residential', 'central_station', 'sky_tower'], 13, 'Removes 3 buildings, the Sky Tower and a Central Station too.'],
  ])('names in amber the landmarks and Central Stations that a bulldozer takes: %j and %i tiles of track', (removes, tracksRemoved, text) => {
    expect(strip(plan(Tool.BULLDOZE, { tiles: 9, changes: 9, cost: 18, removes, tracksRemoved }))).toEqual({ tone: 'warn', text: `Bulldoze costs 18. ${text}` });
  });

  it('keeps within two lines of a phone what a box over the whole city takes', () => {
    const homes = Array<'residential'>(1200).fill('residential'), stations = Array<'central_station'>(12).fill('central_station');
    for (const [dear, tracksRemoved] of [[['botanical_garden', 'sky_tower', ...stations], 0], [['botanical_garden', 'sky_tower', ...stations], 200], [stations, 200], [['botanical_garden'], 200], [[], 200]] as const) {
      for (const [busStopsRemoved, entrancesRemoved] of [[0, 0], [120, 0], [0, 40], [120, 40]]) {
        const text = strip(plan(Tool.BULLDOZE, { tiles: 4096, changes: 4000, cost: 8000, money: 1_000_000, removes: [...homes, ...dear], tracksRemoved, busStopsRemoved, entrancesRemoved }))!.text;
        expect(text.length, text).toBeLessThanOrEqual(119);
      }
    }
  });

  it('says of a real box and of a click what stands there, which no zone can take', () => {
    const world = new World(12, 12, { regenerate: false });
    world.setMilestone(3);
    world.setMoney(100_000);
    executeClick(Tool.CENTRAL_STATION, { x: 2, y: 2 }, world);
    executeClick(Tool.PARK, { x: 5, y: 2 }, world);
    const box = (tool: Tool, x: number, y: number, toX: number, toY: number) => strip(planAction(tool, { x, y }, { x: toX, y: toY }, world));
    expect(box(Tool.BULLDOZE, 1, 1, 6, 4)).toEqual({ tone: 'warn', text: 'Bulldoze costs 4. Removes 2 buildings, a Central Station too.' });
    expect(box(Tool.BULLDOZE, 3, 3, 3, 3)).toEqual({ tone: 'warn', text: 'Bulldoze costs 2. Removes Central Station.' });
    expect(box(Tool.BULLDOZE, 5, 2, 5, 2)).toEqual({ tone: 'plain', text: 'Bulldoze costs 2. Removes Park.' });
    expect(planAction(Tool.ZONE_RESIDENTIAL, { x: 1, y: 1 }, { x: 6, y: 4 }, world).removes).toEqual([]);
  });

  it('counts what becomes water, in amber, and what becomes land, for a click and for a drag', () => {
    const some = (n: number) => Array.from({ length: n }, (_, x) => ({ x, y: 0 }));
    expect(strip(plan(Tool.TERRAIN_LEVEL, { tiles: 60, changes: 95, cost: 1900, toWater: some(83) }))).toEqual({ tone: 'warn', text: 'Level, 95 tiles change, 1,900. 83 become water.' });
    expect(strip(plan(Tool.TERRAIN_UP, { tiles: 20, changes: 40, cost: 800, toLand: some(29) }))).toEqual({ tone: 'plain', text: 'Raise, 40 tiles change, 800. 29 become land.' });
    expect(strip(plan(Tool.TERRAIN_DOWN, { tiles: 2, changes: 2, cost: 40, toWater: some(1) }))?.text).toBe('Lower, 2 tiles change, 40. 1 becomes water.');
    // The count takes the place of the sentence about the sea level.
    expect(strip(plan(Tool.TERRAIN_DOWN, { changes: 9, cost: 180, toWater: some(9) }))).toEqual({ tone: 'warn', text: 'Lower, 9 tiles change, 180. 9 become water.' });
    expect(strip(plan(Tool.TERRAIN_UP, { changes: 9, cost: 180, toLand: some(1) }))).toEqual({ tone: 'plain', text: 'Raise, 9 tiles change, 180. 1 becomes land.' });
  });

  it('names the ground also in amber, over a building that no road touches', () => {
    expect(strip(plan(Tool.POWER_PLANT, { cost: 1120, groundCost: 120, offRoad: true }))).toEqual({ tone: 'warn', text: 'Coal Plant 1,120 (120 for the ground), then 200 a month. No road touches it here.' });
  });

  it('says of a held drag of a terrain tool that nothing would change, as the bubble does after it, and nothing of a pointer that only passes', () => {
    const level = plan(Tool.TERRAIN_LEVEL, { reason: 'ground', tiles: 12, changes: 0 });
    expect(strip(level)).toEqual({ tone: 'warn', text: `Level ${refusalText(level, null)}` });
    expect(strip(plan(Tool.TERRAIN_LEVEL, { reason: 'occupied', tiles: 2, changes: 0 }))?.text).toBe('Level Ground under roads, zones and buildings cannot be reshaped.');
    expect(strip({ ...level, tiles: 1 })).toEqual(stripText(Tool.TERRAIN_LEVEL, NEW, null, null));
  });

  it('keeps the description while there is nothing to add to it', () => {
    for (const p of [
      plan(Tool.ROAD, { cost: 10 }),
      plan(Tool.RAIL, { cost: 500, rail: { more: 0, joins: true } }),
      plan(Tool.RAIL, { reason: 'same', changes: 0 }),
      plan(Tool.RAIL, { reason: 'one-station', changes: 0 }),
      plan(Tool.RAIL, { reason: 'lone', changes: 0 }),
      plan(Tool.PARK, { cost: 100 }),
      plan(Tool.BULLDOZE, { tiles: 4, changes: 4, cost: 8 }),
      plan(Tool.ROAD, { reason: 'same', changes: 0 }),
      plan(Tool.BULLDOZE, { reason: 'nothing', changes: 0 }),
      plan(Tool.TERRAIN_UP, { reason: 'occupied', changes: 0 }),
      plan(Tool.TERRAIN_UP, { reason: 'ground', changes: 0 }),
    ]) expect(strip(p)).toEqual(stripText(p.tool, NEW, null, null));
  });

  it('says why the footprint is red', () => {
    expect(strip(plan(Tool.POLICE_STATION, { reason: 'money', cost: 800 }))).toEqual({ tone: 'bad', text: 'Police Not enough money: this costs 800, you have 640.' });
    expect(strip(plan(Tool.TERRAIN_LEVEL, { reason: 'reserve', tiles: 300, changes: 420, cost: 8400, money: 9000 }))).toEqual({ tone: 'bad', text: 'Level Until this is a Village, keep 3,000 for its first homes. This costs 8,400, you have 9,000.' });
    for (const reason of ['off-map', 'building', 'zone', 'road', 'water', 'slope'] as const) expect(strip(plan(Tool.PARK, { reason, changes: 0 }))?.tone).toBe('bad');
  });

  it('counts what a drag builds, and names what is in its way but not what stands there already', () => {
    const world = new World(24, 24, { regenerate: false });
    world.setMilestone(2);
    world.setMoney(1_000_000);
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 0, y: 20 }, world);
    const drag = (tool: Tool, [x, y]: number[], [toX, toY]: number[]) => strip(planAction(tool, { x, y }, { x: toX, y: toY }, world))?.text;
    // Out of a street that lies.
    expect(drag(Tool.ROAD, [0, 5], [5, 5])).toBe('Road, 5 tiles, 50, then 10 a month.');
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 1, y: 6 }, { x: 4, y: 7 }, world);
    expect(drag(Tool.ZONE_RESIDENTIAL, [1, 6], [4, 8])).toBe('Residential, 4 tiles, 20.');
    expect(drag(Tool.ZONE_RESIDENTIAL, [0, 6], [4, 8])).toBe('Residential, 4 tiles, 20. 3 tiles are taken.');
    executeDrag(Tool.PARK, { x: 8, y: 6 }, { x: 10, y: 6 }, world);
    expect(drag(Tool.PARK, [8, 6], [12, 6])).toBe('Park, 2 tiles, 200.');
    expect(drag(Tool.ZONE_RESIDENTIAL, [8, 6], [12, 7])).toBe('Residential, 7 tiles, 35. 3 tiles are taken.');
    expect(drag(Tool.PARK, [4, 6], [10, 6])).toBe('Park, 3 tiles, 300. 1 tile is taken.');
    for (const vx of [15, 16]) for (const vy of [6, 7]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    const wet = [14, 15, 16].flatMap((x) => [5, 6, 7].map((y) => world.isWater(x, y))).filter(Boolean).length;
    expect(drag(Tool.ZONE_RESIDENTIAL, [14, 5], [16, 9])).toBe(`Residential, ${15 - wet} tiles, ${5 * (15 - wet)}. ${wet} tiles are water.`);
  });

  it('says in amber that no road touches a building that works only through one, and still places it', () => {
    const world = new World(16, 16, { regenerate: false });
    world.setMilestone(5);
    world.setMoney(1_000_000);
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 15, y: 5 }, world);
    const look = (tool: Tool, y: number) => {
      const at = { x: 4, y };
      return strip(planAction(tool, at, at, world));
    };
    const throughRoads = TOOLS.filter((tool) => look(tool, 9)?.text.endsWith('No road touches it here.'));
    expect(throughRoads).toEqual([Tool.POWER_PLANT, Tool.WIND_TURBINE, Tool.SOLAR_FARM, Tool.NUCLEAR_PLANT, Tool.FUSION_PLANT, Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL, Tool.AIRPORT]);
    for (const tool of throughRoads) expect(look(tool, 6)?.tone, tool).toBe('plain');
    // From one tile further the larger ones go to the road, and those of one tile cannot.
    expect(throughRoads.filter((tool) => look(tool, 7)?.tone === 'warn')).toEqual([Tool.WIND_TURBINE, Tool.WATER_TOWER, Tool.AIRPORT]);
    // Its south edge touches the road from here, although the tile under the pointer does not.
    expect(look(Tool.POLICE_STATION, 3)?.tone).toBe('plain');
    expect(look(Tool.WATER_TOWER, 3)).toEqual({ tone: 'warn', text: 'Water Tower 800, then 160 a month. No road touches it here.' });
    expect(executeClick(Tool.WATER_TOWER, { x: 4, y: 3 }, world).changedTiles).toHaveLength(1);
    // What stops the click comes first.
    world.setMoney(10);
    expect(look(Tool.SCHOOL, 7)?.tone).toBe('bad');
  });

  it.each([
    [Tool.PARK, { cost: 120, groundCost: 20, spoils: 1 }, 'Park 120 (20 for the ground). 1 zoned tile nearby can then get no building.', '1 zoned tile nearby can get no building now. 20 of the price was for the ground.'],
    [Tool.PARK, { cost: 560, groundCost: 360, tiles: 7, changes: 2, sloped: 5, spoils: 2 }, 'Park, 2 tiles, 560 (360 for the ground). 2 zoned tiles nearby can then get no building.', null],
    [Tool.POLICE_STATION, { cost: 820, groundCost: 20, spoils: 2 }, 'Police 820 (20 for the ground). 2 zoned tiles nearby can then get no building.', '2 zoned tiles nearby can get no building now. 20 of the price was for the ground.'],
    [Tool.ROAD, { cost: 66, tiles: 6, changes: 6, zonesTaken: 3, spoils: 2 }, 'Road, 6 tiles, 66. Takes 3 zoned tiles, and 2 nearby can then get no building.', null],
    [Tool.ROAD, { cost: 60, tiles: 6, changes: 6, spoils: 2 }, 'Road, 6 tiles, 60. 2 zoned tiles nearby can then get no building.', null],
    [Tool.WIND_TURBINE, { cost: 1020, groundCost: 20, output: 12, spoils: 1 }, 'Wind Turbine 1,020 (20 for the ground). Makes 12 MW. 1 zoned tile nearby can then get no building.', '1 zoned tile nearby can get no building now. 20 of the price was for the ground.'],
    [Tool.CENTRAL_STATION, { cost: 12_000, rail: { more: 0, joins: true }, station: { traffic: 'halves' as const, buildingsGain: false }, spoils: 2 }, 'Central Station 12,000. 2 zoned tiles nearby can then get no building.', '2 zoned tiles nearby can get no building now.'],
    [Tool.CENTRAL_STATION, { cost: 12_000, rail: { more: 640, joins: true }, spoils: 2 }, 'Central Station 12,000. 2 zoned tiles nearby can then get no building.', '2 zoned tiles nearby can get no building now.'],
  ])('says in amber, and after a tap, what zoned land %s spoils: %j', (tool, fields, text, after) => {
    const spoiling = plan(tool, { ...fields, money: 1_000_000 });
    expect(strip(spoiling)).toEqual({ tone: 'warn', text });
    expect(afterText(spoiling)).toBe(after);
    expect(strip({ ...spoiling, spoils: 0 })?.text).not.toContain('no building');
    // What stops the building itself counts more.
    for (const worse of [{ offRoad: true }, { leaves: 200 }]) expect(strip({ ...spoiling, ...worse })?.text).not.toContain('no building');
  });

  it('keeps to what a building would be good for where that is nothing, without a colour it does not explain', () => {
    const allHave = { harms: false, gains: [], shared: [], buildings: new Set<number>(), served: new Set([1]) };
    for (const [spoiling, reach, text] of [
      [plan(Tool.SCHOOL, { cost: 800, spoils: 2, money: 1_000_000 }), allHave, 'All in reach have it.'],
      [plan(Tool.AIRPORT, { cost: 80_000, spoils: 2, money: 1_000_000 }), allHave, 'The shops of the city have one already.'],
      [plan(Tool.CENTRAL_STATION, { cost: 12_000, rail: { more: 0, joins: true }, spoils: 2, money: 1_000_000 }), null, 'no more people would take the train.'],
      [plan(Tool.HARBOUR, { cost: 5000, visitors: 0, spoils: 2, money: 1_000_000 }), null, 'No more shops'],
    ] as const) {
      const said = stripText(spoiling.tool, NEW, spoiling, null, 'none', reach);
      expect(said).toMatchObject({ tone: 'plain', text: expect.stringContaining(text) });
      expect(afterText(spoiling)).toContain('2 zoned tiles nearby can get no building now.');
    }
  });

  it.each([
    [Tool.POWER_PLANT, { cost: 1000, output: 400 }, 'Coal Plant 1,000, then 200 a month. This leaves 200. Makes 400 MW; the city uses 120 of 400 MW.'],
    [Tool.POWER_PLANT, { cost: 1120, groundCost: 120, output: 400, offRoad: true }, 'Coal Plant 1,120 (120 for the ground), then 200 a month. This leaves 200. No road touches it here.'],
    [Tool.WATER_TOWER, { cost: 800, offRoad: true }, 'Water Tower 800, then 160 a month. This leaves 200. No road touches it here.'],
    [Tool.PARK, { cost: 100 }, 'Park, 1 tile, 100. This leaves 200.'],
    [Tool.ROAD, { cost: 10 }, 'Road, 1 tile, 10, then 2 a month. This leaves 200.'],
    [Tool.ROAD, { cost: 1100, tiles: 23, changes: 11, bridges: 11 }, 'Road, 11 tiles, 1,100, then 110 a month. 11 over water. This leaves 200.'],
    [Tool.PARK, { cost: 420, groundCost: 120, tiles: 6, changes: 3, sloped: 3 }, 'Park, 3 tiles, 420 (120 for the ground). This leaves 200. 3 slopes stay empty.'],
    [Tool.CENTRAL_STATION, { cost: 12_000, rail: { more: 640, joins: true } }, 'Central Station 12,000, then 600 a month. This leaves 200.'],
  ])('says in amber what the last money leaves: %s %j', (tool, fields, text) => {
    const last = plan(tool, { ...fields, leaves: 200, money: 1_000_000 });
    expect(strip(last)).toEqual({ tone: 'warn', text });
    expect(strip({ ...last, leaves: null })?.text).not.toContain('This leaves');
  });

  describe('over a place for a power plant, water tower or service', () => {
    const reach = (gain: number, have: number): Reach => ({ harms: false, gains: [], shared: [], buildings: new Set(Array(gain).keys()), served: new Set([...Array(have).keys()].map((id) => gain + id)) });
    const over = (tool: Tool, r: Reach, fields: Partial<ActionPlan> = {}) => stripText(tool, NEW, plan(tool, { cost: 800, money: 20_000, ...fields }), null, 'none', r);

    it.each<[Tool, number, number, string, string?]>([
      [Tool.POLICE_STATION, 12, 30, 'Police 800, then 160 a month. Buildings need it to grow past level 1. 12 buildings gain.'],
      [Tool.WATER_TOWER, 1, 0, 'Water Tower 800, then 160 a month. Buildings need water to grow past level 1. 1 building gains.'],
      [Tool.SCHOOL, 0, 30, 'School 800, then 160 a month. All in reach have it. Nearer is better for land value.'],
      [Tool.WATER_TOWER, 0, 30, 'Water Tower 800, then 160 a month. All buildings in reach have it already.'],
      [Tool.HOSPITAL, 0, 0, 'Hospital 800, then 160 a month. Buildings need it to grow past level 1. No building in reach yet.'],
    ])('says of %s how many of those in reach gain: %i, and %i have it', (tool, gain, have, text, touchHint) => {
      expect(over(tool, reach(gain, have), { cost: TOOL_INFO[tool].cost(NEW) })).toEqual({ tone: 'plain', text, touchHint });
    });

    it('says of a plant what it makes and whether the city needs it, and which buildings it would be the first to reach', () => {
    const over = (gain: number, have: number, city = NEW) => stripText(Tool.POWER_PLANT, city, plan(Tool.POWER_PLANT, { cost: 1000, output: 400 }), null, 'none', reach(gain, have))?.text;
    expect(over(0, 30)).toBe('Coal Plant 1,000, then 200 a month. Makes 400 MW; the city uses 120 of 400 MW.');
    expect(over(12, 30)).toBe('Coal Plant 1,000, then 200 a month. Makes 400 MW; the city uses 120 of 400 MW. 12 buildings gain.');
    expect(over(0, 0, { ...NEW, power: { need: 0, supply: 0 } })).toBe('Coal Plant 1,000, then 200 a month. Makes 400 MW.');
  });

  it('says it beside the price of the ground and what little is left, in two lines of a phone', () => {
      expect(over(Tool.FIRE_STATION, reach(0, 9), { cost: 920, groundCost: 120 })?.text).toBe('Fire 920 (120 for the ground), then 160 a month. All in reach have it. Nearer is better for land value.');
      const dear = over(Tool.HOSPITAL, reach(0, 9), { cost: 5600, groundCost: 4800, leaves: 1234 })!.text;
      expect(dear).toBe('Hospital 5,600 (4,800 for the ground), then 160 a month. This leaves 1,234. All in reach have it.');
      expect(over(Tool.HOSPITAL, reach(0, 9), { cost: 5600, groundCost: 4800 })!.text.length).toBeLessThanOrEqual(119);
      expect(over(Tool.HOSPITAL, reach(0, 9), { leaves: 1234 })!.text).toBe('Hospital 800, then 160 a month. This leaves 1,234. All in reach have it. Nearer is better for land value.');
      const longest = over(Tool.WATER_TOWER, reach(0, 9), { cost: 5600, groundCost: 4800, leaves: 1234 });
      expect(longest).toEqual({ tone: 'warn', text: 'Water Tower 5,600 (4,800 for the ground), then 160 a month. This leaves 1,234. All buildings in reach have it already.' });
      expect(longest!.text.length).toBeLessThanOrEqual(119);
      expect(over(Tool.WATER_TOWER, reach(1000, 0))!.text.length).toBeLessThanOrEqual(119);
    });

    it('leaves what is wrong with the place alone, and tools whose gain is no yes or no', () => {
      const nobody = reach(0, 0);
      expect(over(Tool.POLICE_STATION, nobody, { offRoad: true })?.text).toBe('Police 800, then 160 a month. No road touches it here.');
      expect(over(Tool.POLICE_STATION, nobody, { reason: 'money', money: 640 })).toEqual(strip(plan(Tool.POLICE_STATION, { cost: 800, reason: 'money' })));
      for (const tool of [Tool.PARK, Tool.SKY_TOWER]) expect(over(tool, nobody), tool).toEqual(stripText(tool, NEW, null, null));
    });
  });

  it('says it after a tap, but not after a drag, and never of what was refused', () => {
    expect(afterText(plan(Tool.POWER_PLANT, { leaves: 200 }))).toBe('You have 200 left, and no month adds to it yet.');
    expect(afterText(plan(Tool.PARK, { leaves: 200, tiles: 2 }))).toBeNull();
    expect(afterText(plan(Tool.POWER_PLANT, { leaves: 200, reason: 'money' }))).toBeNull();
  });

  it('says it again after the click, for a finger that saw no strip before, and only of what was built', () => {
    expect(afterText(plan(Tool.SCHOOL, { offRoad: true }))).toBe('No road touches it here. It does nothing until one does.');
    expect(afterText(plan(Tool.SCHOOL))).toBeNull();
    expect(afterText(plan(Tool.SCHOOL, { offRoad: true, reason: 'money' }))).toBeNull();
  });

  it('says after a tap that the road became a bridge', () => {
    expect(afterText(plan(Tool.ROAD, { cost: 100, bridges: 1 }))).toBe('A road over water is a bridge, for 100 a tile.');
    expect(afterText(plan(Tool.ROAD, { cost: 200, bridges: 2, tiles: 2 }))).toBeNull();
  });

  it('explains the colour of homes only where the zone reaches land for homes', () => {
    const zoned = plan(Tool.ZONE_INDUSTRIAL, { tiles: 28, changes: 28, cost: 140 });
    const none: Reach = { harms: true, gains: [], shared: [], buildings: new Set(), served: new Set() };
    expect(stripText(Tool.ZONE_INDUSTRIAL, NEW, zoned, null, 'none', none)?.text).toBe('Industrial, 28 tiles, 140.');
    expect(stripText(Tool.ZONE_INDUSTRIAL, NEW, zoned, null, 'none', { ...none, buildings: new Set([1]) })?.text).toBe('Industrial, 28 tiles, 140. Violet: homes lose land value.');
  });

  it('says after a tap what the ground cost, but not after a drag, whose price stood on the strip', () => {
    expect(afterText(plan(Tool.PARK, { groundCost: 120 }))).toBe('120 of the price was for the ground.');
    expect(afterText(plan(Tool.ZONE_RESIDENTIAL, { groundCost: 20 }))).toBe('20 of the price was for walls.');
    expect(afterText(plan(Tool.PARK, { groundCost: 120, tiles: 2 }))).toBeNull();
    expect(afterText(plan(Tool.PARK, { groundCost: 120, reason: 'money' }))).toBeNull();
    expect(afterText(plan(Tool.SCHOOL, { groundCost: 120, offRoad: true }))).toBe('No road touches it here. It does nothing until one does. 120 of the price was for the ground.');
  });

  it('says after a tap of a terrain tool what it did to the shore', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMoney(100_000);
    const at = { x: 3, y: 3 };
    const tap = (tool: Tool) => {
      const said = afterText(planAction(tool, at, at, world));
      executeClick(tool, at, world);
      return said;
    };
    expect(tap(Tool.TERRAIN_UP)).toBeNull();
    expect(tap(Tool.TERRAIN_DOWN)).toBeNull();
    expect(tap(Tool.TERRAIN_DOWN)).toBe('9 became water.');
    expect(tap(Tool.TERRAIN_UP)).toBe('9 became land.');
    const some = [{ x: 0, y: 0 }];
    expect(afterText(plan(Tool.TERRAIN_LEVEL, { toWater: some, toLand: some }))).toBe('1 became water. 1 became land.');
    expect(afterText(plan(Tool.TERRAIN_LEVEL, { toWater: some, tiles: 2 }))).toBeNull();
  });

  it.each([
    [Tool.ROAD, { tiles: 14, changes: 14 }],
    [Tool.ZONE_RESIDENTIAL, { tiles: 39, changes: 28, sloped: 11 }],
    [Tool.PARK, { tiles: 4, changes: 4 }],
    [Tool.POWER_PLANT, {}],
    [Tool.CENTRAL_STATION, { rail: { more: 640, joins: true } }],
  ])('turns amber for %s once the ground takes a tenth of the treasury', (tool, fields) => {
    const tone = (groundCost: number, money: number) => strip(plan(tool, { ...fields, cost: 2000, groundCost, money }))?.tone;
    expect(tone(999, 10_000)).toBe('plain');
    expect(tone(1000, 10_000)).toBe('warn');
    // Digging is the point of the terrain tools, however much it costs.
    expect(strip(plan(Tool.TERRAIN_LEVEL, { tiles: 9, changes: 9, cost: 5000, money: 5000 }))?.tone).toBe('plain');
  });

  it('ignores the plan of the tool that was in hand before', () => {
    expect(stripText(Tool.PARK, NEW, plan(Tool.ROAD, { reason: 'water' }), null)).toEqual(stripText(Tool.PARK, NEW, null, null));
  });
});

describe('a bus stop', () => {
  const says = (fields: Partial<ActionPlan>) => strip(plan(Tool.BUS_STOP, { cost: 500, ...fields }));
  const PRICE = 'Bus Stop 500, then 100 a month.';
  const at = { x: 0, y: 0, w: 1, h: 1 };
  const [SUBWAY, RAILWAY] = [{ line: 'subway', at }, { line: 'railway', at }] as const;

  it('says who takes the bus, before the pointer is on the map', () => {
    expect(stripText(Tool.BUS_STOP, NEW, null, null)).toEqual({ tone: 'plain', text: `${PRICE} One near homes, one near jobs, 6 to 12 tiles apart by road.`, touchHint: 'Hold to look.' });
    expect(stripText(Tool.BUS_STOP, { ...NEW, money: 400 }, null, null)).toEqual({ tone: 'warn', text: `${PRICE} You have 400.` });
    expect(stripText(Tool.BUS_STOP, NEW, null, 'Bus Stop unlocks at Town, after Village.')).toEqual({ tone: 'warn', text: 'Bus Stop unlocks at Town, after Village. Costs 500, then 100 a month.' });
  });

  it.each<[NonNullable<ActionPlan['bus']>, string]>([
    [{ kind: 'first', more: 0, joins: null }, 'It needs a second stop, 6 to 12 tiles along the road.'],
    [{ kind: 'far', more: 0, joins: null }, 'No other stop within 12 tiles along the road.'],
    [{ kind: 'near', more: 0, joins: null }, 'Too near the other stop: people walk less than 6 tiles.'],
    [{ kind: 'joined', more: 62, joins: null }, '62 more people take the bus and pay 186 a month.'],
    [{ kind: 'joined', more: 1234, joins: null }, '1,234 more people take the bus and pay 3,702 a month.'],
    [{ kind: 'joined', more: 1, joins: null }, '1 more person takes the bus and pays 3 a month.'],
    [{ kind: 'joined', more: 0, joins: null }, 'No more people would take it. Try other homes or other jobs.'],
    [{ kind: 'first', more: 0, joins: SUBWAY }, 'It joins the subway here. Add a stop 6 to 12 tiles along the road.'],
    [{ kind: 'far', more: 0, joins: RAILWAY }, 'It joins the railway here. Add a stop 6 to 12 tiles along the road.'],
    [{ kind: 'joined', more: 0, joins: RAILWAY }, 'It joins the railway here. Now add stops farther out, near homes.'],
    [{ kind: 'joined', more: 1234, joins: RAILWAY }, 'It joins the railway here. 1,234 more people take the bus.'],
    [{ kind: 'joined', more: 1, joins: SUBWAY }, 'It joins the subway here. 1 more person takes the bus.'],
  ])('says what the place would bring or lacks: %j', (bus, text) => {
    expect(says({ bus })).toEqual({ tone: 'plain', text: `${PRICE} ${text}` });
    expect(says({ bus })!.text.length).toBeLessThanOrEqual(bus.joins === null ? 119 : 105);
  });

  it.each([['the subway', { subwayEntrances: 1, railRiders: 40 }], ['a station', { railRiders: 40 }]])('belongs beside %s once a city has one that people ride', (beside, city) => {
    const { text, touchHint } = stripText(Tool.BUS_STOP, { ...NEW, ...city }, null, null)!;
    expect(text).toBe(`${PRICE} One near homes, one beside ${beside}, 6 to 12 tiles apart.`);
    expect(`${text} ${touchHint}`.length).toBeLessThanOrEqual(105);
  });

  it('says after a tap what a stop lacks that brings nobody, for a finger that saw no strip before', () => {
    expect(afterText(plan(Tool.BUS_STOP, { bus: { kind: 'first', more: 0, joins: null } }))).toBe('It needs a second stop, 6 to 12 tiles along the road.');
    expect(afterText(plan(Tool.BUS_STOP, { bus: { kind: 'far', more: 0, joins: null } }))).toBe('No other stop within 12 tiles along the road.');
    expect(afterText(plan(Tool.BUS_STOP, { bus: { kind: 'joined', more: 0, joins: null } }))).toBe('No more people would take it. Try other homes or other jobs.');
    expect(afterText(plan(Tool.BUS_STOP, { bus: { kind: 'joined', more: 62, joins: null } }))).toBeNull();
    expect(afterText(plan(Tool.BUS_STOP, { bus: { kind: 'joined', more: 0, joins: SUBWAY } }))).toBe('It joins the subway here. Now add stops farther out, near homes.');
    expect(afterText(plan(Tool.BUS_STOP, { bus: { kind: 'joined', more: 62, joins: SUBWAY } }))).toBeNull();
  });

  it('says why it cannot stand there: at once in red, or in amber where one stands, whose road is not red', () => {
    expect(says({ reason: 'no-road', changes: 0 })).toEqual({ tone: 'bad', text: 'Bus Stop Put it on a road, not on a bridge.' });
    expect(says({ reason: 'money', money: 40 })).toEqual({ tone: 'bad', text: 'Bus Stop Not enough money: this costs 500, you have 40.' });
    const same = plan(Tool.BUS_STOP, { reason: 'same', changes: 0 });
    expect(refusalText(same, null)).toBe('There is a bus stop here already.');
    expect(strip(same)).toEqual({ tone: 'warn', text: 'Bus Stop There is a bus stop here already.' });
  });

  it.each<[Partial<ActionPlan>, string]>([
    [{ busStopsRemoved: 1 }, 'Removes 1 bus stop. The road under it stays.'],
    [{ busStopsRemoved: 3 }, 'Removes 3 bus stops. The road under them stays.'],
    [{ busStopsRemoved: 3, tracksRemoved: 1 }, 'Removes 1 tile of track and 3 bus stops. What is under them stays.'],
    [{ busStopsRemoved: 1, removes: ['residential'] }, 'Removes 1 residential building. Removes 1 bus stop. The road under it stays.'],
    [{ tracksRemoved: 2 }, 'Removes 2 tiles of track. What is under it stays.'],
  ])('says what Bulldoze takes: %j', (fields, text) => {
    expect(strip(plan(Tool.BULLDOZE, { tiles: 9, changes: 4, cost: 8, ...fields }))).toEqual({ tone: 'plain', text: `Bulldoze costs 8. ${text}` });
  });
});

describe('a subway entrance', () => {
  const says = (fields: Partial<ActionPlan>) => strip(plan(Tool.SUBWAY, { cost: 20_000, money: 1_000_000, ...fields }));
  const FIRST = 'Nobody can ride yet: it needs a second one, 6 or more tiles away.';
  const NEAR = 'Too near the next entrance: people walk less than 6 tiles.';
  const NONE = 'No more people would take it here.';
  const tunnel = (tiles: number) => ({ to: { x: 0, y: 0 }, tiles });

  it('says what the tunnel costs and where the entrances belong, before the pointer is on the map', () => {
    const idle = 'Subway 20,000 and 3,000 a tile of tunnel, then 500 a month. One near homes, one near jobs.';
    expect(stripText(Tool.SUBWAY, NEW, null, null)).toEqual({ tone: 'plain', text: idle, mouseText: 'It takes people off the roads.', touchHint: 'Hold to look.' });
    expect(`${idle} Hold to look.`.length).toBeLessThanOrEqual(105);
    expect(stripText(Tool.SUBWAY, { ...NEW, money: 400 }, null, null)).toMatchObject({ tone: 'warn', text: expect.stringContaining('You have 400.') });
  });

  it.each<[NonNullable<ActionPlan['subway']>, number, string]>([
    [{ kind: 'first', more: 0, tunnel: null }, 20_000, `20,000, then 500 a month. ${FIRST}`],
    [{ kind: 'near', more: 0, tunnel: tunnel(4) }, 32_000, `32,000 with 4 tiles of tunnel. ${NEAR}`],
    [{ kind: 'near', more: 0, tunnel: tunnel(1) }, 23_000, `23,000 with 1 tile of tunnel. ${NEAR}`],
    [{ kind: 'joined', more: 280, tunnel: tunnel(9) }, 47_000, '47,000 with 9 tiles of tunnel, then 500 a month. 280 more people take the subway.'],
    [{ kind: 'joined', more: 12_345, tunnel: tunnel(127) }, 401_000, '401,000 with 127 tiles of tunnel, then 500 a month. 12,345 more people take the subway.'],
    [{ kind: 'joined', more: 1, tunnel: tunnel(1) }, 23_000, '23,000 with 1 tile of tunnel, then 500 a month. 1 more person takes the subway.'],
    [{ kind: 'joined', more: 80, tunnel: null }, 20_000, '20,000, then 500 a month. 80 more people take the subway.'],
    [{ kind: 'joined', more: 0, tunnel: tunnel(9) }, 47_000, `47,000 with 9 tiles of tunnel, then 500 a month. ${NONE}`],
    [{ kind: 'joined', more: 0, tunnel: tunnel(127) }, 401_000, `401,000 with 127 tiles of tunnel, then 500 a month. ${NONE} Try nearer.`],
  ])('says the price with the tunnel, and what the place would bring or lacks, on two lines of a phone: %j', (subway, cost, text) => {
    expect(says({ subway, cost })).toEqual({ tone: 'plain', text: `Subway ${text}` });
    expect(says({ subway, cost })!.text.length).toBeLessThanOrEqual(105);
  });

  it('says after a tap what the tunnel cost and what an entrance lacks that brings nobody, for a finger that saw no strip before', () => {
    const after = (subway: ActionPlan['subway']) => afterText(plan(Tool.SUBWAY, { subway }));
    expect(after({ kind: 'first', more: 0, tunnel: null })).toBe(FIRST);
    expect(after({ kind: 'near', more: 0, tunnel: tunnel(1) })).toBe(`${NEAR} 3,000 of the price was for 1 tile of tunnel.`);
    expect(after({ kind: 'joined', more: 0, tunnel: tunnel(12) })).toBe(`${NONE} Try nearer. 36,000 of the price was for 12 tiles of tunnel.`);
    expect(after({ kind: 'joined', more: 280, tunnel: tunnel(24) })).toBe('72,000 of the price was for 24 tiles of tunnel.');
    expect(after({ kind: 'joined', more: 280, tunnel: null })).toBeNull();
  });

  it('says why it cannot stand there, and why no bus stop can where it stands', () => {
    expect(says({ reason: 'no-road', changes: 0 })).toEqual({ tone: 'bad', text: 'Subway Put it on a road, not on a bridge.' });
    expect(says({ reason: 'stop', changes: 0 })).toEqual({ tone: 'bad', text: 'Subway A bus stop is here already. Take the next tile of road.' });
    expect(strip(plan(Tool.BUS_STOP, { reason: 'stop', changes: 0 }))).toEqual({ tone: 'bad', text: 'Bus Stop A subway entrance is here already. Take the next tile of road.' });
    expect(says({ reason: 'money', cost: 47_000, money: 40 })).toEqual({ tone: 'bad', text: 'Subway Not enough money: this costs 47,000, you have 40.' });
    const same = plan(Tool.SUBWAY, { reason: 'same', changes: 0 });
    expect(refusalText(same, null)).toBe('There is an entrance here already.');
    expect(strip(same)).toEqual({ tone: 'warn', text: 'Subway There is an entrance here already.' });
  });

  it.each<[Partial<ActionPlan>, string]>([
    [{ entrancesRemoved: 1 }, 'Removes 1 subway entrance. The road under it stays.'],
    [{ entrancesRemoved: 2 }, 'Removes 2 subway entrances. The road under them stays.'],
    [{ entrancesRemoved: 1, busStopsRemoved: 1 }, 'Removes 1 bus stop and 1 subway entrance. The road under them stays.'],
    [{ entrancesRemoved: 1, busStopsRemoved: 3, tracksRemoved: 2 }, 'Removes 2 tiles of track, 3 bus stops and 1 subway entrance.'],
    [{ entrancesRemoved: 1, busStopsRemoved: 3, removes: ['central_station'] }, 'Removes Central Station. Removes 1 subway entrance.'],
  ])('is dear, so Bulldoze names it in amber: %j', (fields, text) => {
    expect(strip(plan(Tool.BULLDOZE, { tiles: 9, changes: 4, cost: 8, ...fields }))).toEqual({ tone: 'warn', text: `Bulldoze costs 8. ${text}` });
  });
});

describe('a ferry terminal over the map', () => {
  const text = (fields: Partial<ActionPlan>) => strip(plan(Tool.FERRY_TERMINAL, { cost: 15_000, money: 100_000, visitors: 0, ...fields }))?.text;

  it('says what its visitors would spend there, or that there is no shop, or that it needs a road first', () => {
    expect(text({ visitors: 1230 })).toBe('Ferry Terminal 15,000, then 500 a month. Visitors here spend 1,230 a month.');
    expect(text({})).toBe('Ferry Terminal 15,000, then 500 a month. No more shops with power within 10 tiles.');
    expect(text({ visitors: 1230, offRoad: true })).toBe('Ferry Terminal 15,000, then 500 a month. No road touches it here.');
    // The rest would not fit two lines of a phone, and that so little is left counts more.
    expect(text({ visitors: 1230, leaves: 400, groundCost: 180, cost: 15_180 })).toMatch(/This leaves 400\.$/);
    expect(refusalText(plan(Tool.FERRY_TERMINAL, { reason: 'shore', visitors: null }), null)).toBe('A ferry terminal needs a straight shore, and open water from there to the edge of the map for its ships.');
  });
});

describe('touch hint', () => {
  const hint = (tool: Tool) => stripText(tool, NEW, null, null)?.touchHint;

  it('names the two-finger move for the tools that build by dragging, and for the others how to look before the finger builds', () => {
    for (const tool of TOOLS) expect(hint(tool), tool).toMatch(tool === Tool.BUS_STOP || tool === Tool.SUBWAY ? /^Hold to look\.$/ : isStructureType(tool) && tool !== Tool.PARK ? /^Hold to look, slide away to cancel\.$/ : /Two fingers move the map\.$/);
    expect(hint(Tool.ROAD)).toBe('Two fingers move the map.');
    expect(hint(Tool.TERRAIN_UP)).toBe('A tap changes up to 9 tiles. Two fingers move the map.');
    expect(hint(Tool.BULLDOZE)).toBe('Drag clears a box. Two fingers move the map.');
  });

  it('of a building fits two lines of a phone, because it takes the place of the last sentence', () => {
    const rich = { ...NEW, centralStations: 4, milestone: 4, money: 10_000_000 };
    for (const tool of TOOLS.filter((tool) => isStructureType(tool) || tool === Tool.BUS_STOP || tool === Tool.SUBWAY)) {
      const { text, touchHint } = stripText(tool, rich, null, null)!;
      expect(`${text} ${touchHint}`.length, tool).toBeLessThanOrEqual(119);
    }
    expect(stripText(Tool.POLICE_STATION, NEW, null, null)).toEqual({
      tone: 'plain', text: 'Police 800, then 160 a month. Buildings need it to grow past level 1.', mouseText: 'Reaches 18 tiles along the road.', touchHint: 'Hold to look, slide away to cancel.',
    });
    // Too dear to be placed, so a lifted finger builds nothing.
    expect(stripText(Tool.POLICE_STATION, { ...NEW, money: 500 }, null, null)?.touchHint).toBeUndefined();
  });

  it('gives way to what a drag will cost', () => {
    expect(strip(plan(Tool.ROAD, { tiles: 3, changes: 3, cost: 30 }))?.touchHint).toBeUndefined();
  });
});

describe('refusalText', () => {
  const EVEN = 'The ground cannot be made flat here. Try a tile or two further on.';
  const EMPTY = 'What stands beside this slope holds it, so it stays empty.';
  const ROAD_FIRST = 'A slope can only be zoned from a road of about its height. Draw one there first.';
  const FLAT = 'The ground cannot be made flat here: what stands beside it holds it, or it is too steep. Try a tile or two further on.';

  /** An 8x8 city with a road at y 0, homes land at y 1, a park at 0,3, water at 6,6, and a street at x 5 that climbs a step at 5,3 and holds the ground at 6,3 with the park at 7,4. */
  function city(): World {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(3);
    executeDrag(Tool.ROAD, { x: 0, y: 0 }, { x: 4, y: 0 }, world);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 1 }, { x: 4, y: 1 }, world);
    executeClick(Tool.PARK, { x: 0, y: 3 }, world);
    for (const [vx, vy] of [[5, 4], [6, 4], [5, 5], [6, 5]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    executeDrag(Tool.ROAD, { x: 5, y: 2 }, { x: 5, y: 4 }, world);
    executeClick(Tool.PARK, { x: 7, y: 4 }, world);
    for (const [vx, vy] of [[6, 6], [7, 6], [6, 7], [7, 7]]) world.getTerrain().unsafeSetVertexHeight(vx, vy, 0);
    return world;
  }

  it.each([
    [Tool.PARK, 0, 0, 'A road is in the way. Bulldoze it first.'],
    [Tool.WATER_TOWER, 0, 1, 'This land is zoned. Bulldoze it first.'],
    [Tool.PARK, 0, 3, 'There is a park here already.'],
    [Tool.PARK, 6, 6, 'There is water here. Use Raise first.'],
    [Tool.PARK, 6, 3, EMPTY],
    [Tool.WATER_TOWER, 6, 3, FLAT],
    [Tool.POLICE_STATION, 7, 0, 'That goes past the edge of the map.'],
    [Tool.ROAD, 0, 3, 'A building is in the way. Bulldoze it first.'],
    [Tool.ROAD, 6, 3, EVEN],
    [Tool.ROAD, 0, 0, 'There is a road here already.'],
    [Tool.ZONE_RESIDENTIAL, 0, 1, 'This land is already residential.'],
    [Tool.ZONE_COMMERCIAL, 0, 0, 'A road is in the way. Bulldoze it first.'],
    [Tool.ZONE_COMMERCIAL, 4, 5, ROAD_FIRST],
    [Tool.BULLDOZE, 3, 5,'There is nothing to bulldoze here.'],
    [Tool.TERRAIN_UP, 0, 3, 'Ground under roads, zones and buildings cannot be reshaped.'],
    [Tool.TERRAIN_DOWN, 6, 6, 'The ground cannot go lower here.'],
    [Tool.TERRAIN_LEVEL, 2, 6, 'The ground is level already, or what stands beside it holds it.'],
    [Tool.TERRAIN_LEVEL, 6, 3, 'The ground is level already, or what stands beside it holds it.'],
  ])('%s at %i, %i: %s', (tool, x, y, text) => {
    expect(refusalText(planAction(tool, { x, y }, { x, y }, city()), null)).toBe(text);
  });

  it('says the same of a longer road, which one red tile refuses', () => {
    const refused = planAction(Tool.ROAD, { x: 5, y: 3 }, { x: 7, y: 3 }, city());
    expect(refusalText(refused, null)).toBe(EVEN);
    expect(refused.preview.rejected).toHaveLength(1);
  });

  it('says of a drag that fits nowhere what helps: Level for parks, a road for zones', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(3);
    world.getTerrain().unsafeSetVertexHeight(3, 3, 2);
    const [start, end] = [{ x: 2, y: 2 }, { x: 3, y: 3 }];
    for (const [tool, text] of [[Tool.ZONE_RESIDENTIAL, ROAD_FIRST], [Tool.PARK, 'These slopes stay empty. Level can flatten open ground.']] as const) {
      const refused = planAction(tool, start, end, world);
      expect(refused).toMatchObject({ reason: 'slope', sloped: 4 });
      expect(refusalText(refused, null)).toBe(text);
    }
    // What the sentence promises.
    const beside = new World(8, 8, { regenerate: false });
    beside.getTerrain().unsafeSetVertexHeight(3, 3, 2);
    executeDrag(Tool.ROAD, { x: 2, y: 1 }, { x: 3, y: 1 }, beside);
    expect(planAction(Tool.ZONE_RESIDENTIAL, start, end, beside)).toMatchObject({ reason: null, changes: 4, sloped: 0 });
    executeDrag(Tool.TERRAIN_LEVEL, { x: 5, y: 5 }, start, world);
    expect(planAction(Tool.PARK, start, end, world)).toMatchObject({ reason: null, changes: 4, sloped: 0 });
    // Of a drag also where a single slope is what it leaves; the sentence without Level is for a click.
    expect(refusalText(plan(Tool.PARK, { reason: 'slope', tiles: 2, sloped: 1 }), null)).toBe('This slope stays empty. Level can flatten open ground.');
  });

  it('does not send a click of a park on a slope to Level, which cannot flatten it either', () => {
    const world = city();
    const at = { x: 6, y: 3 };
    expect(refusalText(planAction(Tool.PARK, at, at, world), null)).toBe(EMPTY);
    executeClick(Tool.TERRAIN_LEVEL, at, world);
    expect(planAction(Tool.PARK, at, at, world).reason).toBe('slope');
  });

  it('says of a park in a garden on a slope that the building holds the ground', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(3);
    world.setMoney(100_000);
    for (let vx = 0; vx <= 8; vx++) for (let vy = 3; vy <= 8; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, 2);
    executeDrag(Tool.ROAD, { x: 0, y: 0 }, { x: 7, y: 0 }, world);
    for (const [x, tool, type] of [[1, Tool.ZONE_RESIDENTIAL, 'residential'], [2, Tool.ZONE_COMMERCIAL, 'commercial']] as const) {
      executeDrag(tool, { x, y: 1 }, { x, y: 2 }, world);
      world.getMap().getBuildings().addBuilding({
        type, footprint: [1, 2].map((y) => ({ x, y })), anchor: { x, y: 1 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { x, y: 1, w: 1, h: 1 },
      });
    }
    const says = (x: number) => refusalText(planAction(Tool.PARK, { x, y: 2 }, { x, y: 2 }, world), null);
    expect(says(1)).toBe('This garden is on a slope, and its building holds the ground. A park needs flat ground.');
    expect(says(2)).toBe('This yard is on a slope, and its building holds the ground. A park needs flat ground.');
    expect(says(4)).toBeNull();
  });

  it('says how much of a price that is too high is for the ground', () => {
    const world = city();
    world.setMoney(700);
    world.getTerrain().unsafeSetVertexHeight(2, 6, 2);
    const { cost, groundCost } = planAction(Tool.POWER_PLANT, { x: 1, y: 5 }, { x: 1, y: 5 }, world);
    expect(groundCost).toBeGreaterThan(0);
    expect(refusalText(planAction(Tool.POWER_PLANT, { x: 1, y: 5 }, { x: 1, y: 5 }, world), null)).toBe(`Not enough money: this costs 1,${cost - 1000} (${groundCost} for the ground), you have 700.`);
  });

  it('says that a yard can go without its building, unless something stands in the way too', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(3);
    for (const [x, tool, type] of [[1, Tool.ZONE_RESIDENTIAL, 'residential'], [2, Tool.ZONE_COMMERCIAL, 'commercial'], [3, Tool.ZONE_INDUSTRIAL, 'industrial']] as const) {
      executeDrag(tool, { x, y: 1 }, { x, y: 3 }, world);
      world.getMap().getBuildings().addBuilding({
        type, footprint: [1, 2, 3].map((y) => ({ x, y })), anchor: { x, y: 1 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { x, y: 1, w: 1, h: 1 },
      });
    }
    const says = (tool: Tool, x: number, y: number, toY = y) => refusalText(planAction(tool, { x, y }, { x, y: toY }, world), null);
    const garden = 'A garden is in the way. Bulldoze it first, the house stays.';
    for (const tool of [Tool.ROAD, Tool.POLICE_STATION]) expect(says(tool, 1, 3), tool).toBe(garden);
    for (const x of [2, 3]) expect(says(Tool.ROAD, x, 2)).toBe('A yard is in the way. Bulldoze it first, the building stays.');
    expect(says(Tool.ROAD, 1, 1)).toBe('A building is in the way. Bulldoze it first.');
    expect(says(Tool.ROAD, 1, 3, 1)).toBe('A building is in the way. Bulldoze it first.');
    // What the sentence promises.
    executeClick(Tool.BULLDOZE, { x: 1, y: 3 }, world);
    expect(planAction(Tool.ROAD, { x: 1, y: 3 }, { x: 1, y: 3 }, world).reason).toBeNull();
    expect(world.getMap().getBuildings().getBuildingAt(1, 1)).not.toBeNull();
    executeClick(Tool.PARK, { x: 1, y: 3 }, world);
    expect(says(Tool.ROAD, 1, 2, 4)).toBe('A building is in the way. Bulldoze it first.');
  });

  it('says how many zoned tiles a road takes, of a tap only after it', () => {
    const world = new World(12, 12, { regenerate: false });
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 2, y: 2 }, { x: 4, y: 4 }, world);
    const says = (x: number, toX = x) => {
      const plan = planAction(Tool.ROAD, { x, y: 3 }, { x: toX, y: 3 }, world);
      return [strip(plan), afterText(plan)];
    };
    expect(says(0, 7)).toEqual([{ tone: 'plain', text: 'Road, 8 tiles, 86, then 16 a month. Takes 3 zoned tiles.' }, null]);
    expect(says(2)).toEqual([{ tone: 'plain', text: 'Road, 1 tile, 12, then 2 a month. Takes 1 zoned tile.' }, 'Takes 1 zoned tile.']);
    expect(says(1)).toEqual([{ tone: 'plain', text: expect.stringMatching(/^Road 10 a tile/), touchHint: 'Two fingers move the map.' }, null]);
  });

  it('says what a park on zoned land takes, and that a drag of parks takes none', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(3);
    for (const [x, tool, type] of [[1, Tool.ZONE_RESIDENTIAL, 'residential'], [2, Tool.ZONE_COMMERCIAL, 'commercial'], [3, Tool.ZONE_INDUSTRIAL, 'industrial']] as const) {
      executeDrag(tool, { x, y: 1 }, { x, y: 4 }, world);
      world.getMap().getBuildings().addBuilding({
        type, footprint: [1, 2, 3].map((y) => ({ x, y })), anchor: { x, y: 1 }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'N', structureRect: { x, y: 1, w: 1, h: 1 },
      });
    }
    const plan = (x: number, y: number, toY = y) => planAction(Tool.PARK, { x, y }, { x, y: toY }, world);
    const says = (x: number, y: number) => [strip(plan(x, y))!.text, afterText(plan(x, y))];
    const grows = 'stays, but may grow less.';
    expect(says(1, 3)).toEqual(['Park 102. Takes a garden. 1 zoned tile nearby can then get no building.', `Takes a garden: the house ${grows} 1 zoned tile nearby can get no building now.`]);
    expect(says(2, 2)).toEqual(['Park 102. Takes a yard. 2 zoned tiles nearby can then get no building.', `Takes a yard: the building ${grows} 2 zoned tiles nearby can get no building now.`]);
    // Without land behind, each says what becomes of its building.
    executeDrag(Tool.BULLDOZE, { x: 1, y: 4 }, { x: 3, y: 4 }, world);
    expect(says(1, 3)).toEqual([`Park 102. Takes a garden: the house ${grows}`, `Takes a garden: the house ${grows}`]);
    expect(says(2, 3)).toEqual([`Park 102. Takes a yard: the building ${grows}`, `Takes a yard: the building ${grows}`]);
    expect(says(3, 3)).toEqual([`Park 102. Takes a yard: the building ${grows}`, `Takes a yard: the building ${grows}`]);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 1, y: 4 }, { x: 1, y: 4 }, world);
    expect(says(1, 4)).toEqual(['Park 102. Takes zoned land.', 'Takes zoned land.']);
    expect(says(1, 5)[0]).toMatch(/^Park 100, then/);
    expect(refusalText(plan(1, 1), null)).toBe('A building is in the way. Bulldoze it first.');
    const oneByOne = 'This land is zoned. A click on a single tile puts a park there.';
    expect(refusalText(plan(1, 2, 3), null)).toBe(oneByOne);
    expect(refusalText(plan(1, 4, 3), null)).toBe(oneByOne);
    expect(refusalText(plan(1, 1, 3), null)).toBe('A building is in the way. Bulldoze it first.');
  });

  it('says where a track can go, and what one is in the way of', () => {
    const world = city();
    world.setMoney(1_000_000);
    executeClick(Tool.CENTRAL_STATION, { x: 2, y: 4 }, world);
    executeDrag(Tool.RAIL, { x: 5, y: 2 }, { x: 7, y: 2 }, world);
    const refusal = (tool: Tool, [x, y]: readonly [number, number], [toX, toY]: readonly [number, number] = [x, y]) =>
      refusalText(planAction(tool, { x, y }, { x: toX, y: toY }, world), null);
    expect(refusal(Tool.RAIL, [0, 3])).toBe('A track cannot start or end on a building. Drag between stations, roads or open land.');
    expect(refusal(Tool.RAIL, [5, 5], [0, 1])).toBe('A track cannot start or end on zoned land. Drag between stations, roads or open land.');
    expect(refusal(Tool.RAIL, [6, 2], [6, 5])).toBe('Tracks cannot branch. Start at a station or at the end of a track.');
    expect(refusal(Tool.RAIL, [2, 5])).toBe('Drag from this station to another one.');
    expect(refusal(Tool.RAIL, [7, 5])).toBe('Drag from one Central Station to another.');
    expect(refusal(Tool.RAIL, [6, 2])).toBe('There is track here already.');
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 2 }, { x: 4, y: 2 }, world);
    executeDrag(Tool.RAIL, { x: 5, y: 0 }, { x: 7, y: 0 }, world);
    expect(refusal(Tool.RAIL, [0, 0], [5, 5])).toBe('Buildings, zoned land and other tracks close every way. Bulldoze a gap, or start elsewhere.');
    for (const tool of [Tool.ZONE_RESIDENTIAL, Tool.PARK, Tool.POLICE_STATION]) expect(refusal(tool, [5, 2])).toBe('A track is in the way. Bulldoze it first.');
  });

  it('says what a tool costs and what the treasury holds', () => {
    expect(refusalText(plan(Tool.CENTRAL_STATION, { reason: 'money', cost: 3000, money: 1640 }), null)).toBe('Not enough money: this costs 3,000, you have 1,640.');
  });

  it('says why a Settlement may not dig its last money away', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMoney(3179);
    const at = { x: 3, y: 3 };
    expect(refusalText(planAction(Tool.TERRAIN_UP, at, at, world), null)).toBe('Until this is a Village, keep 3,000 for its first homes. This costs 180, you have 3,179.');
  });

  it('names the live price of a second Central Station', () => {
    const world = new World(8, 8, { regenerate: false });
    world.setMilestone(3);
    executeClick(Tool.CENTRAL_STATION, { x: 0, y: 0 }, world);
    const at = { x: 4, y: 4 };
    expect(refusalText(planAction(Tool.CENTRAL_STATION, at, at, world), null)).toBe('Not enough money: this costs 12,000, you have 6,000.');
  });

  it('gives every tool a sentence for the reasons it can have, and none for an action that works', () => {
    expect(refusalText(plan(Tool.TERRAIN_UP, { reason: 'ground' }), null)).toBe('The ground cannot go higher here.');
    for (const tool of [Tool.ZONE_COMMERCIAL, Tool.ZONE_INDUSTRIAL]) expect(refusalText(plan(tool, { reason: 'same' }), null)).toBe(`This land is already ${TOOL_INFO[tool].name.toLowerCase()}.`);
    expect(refusalText(plan(Tool.POLICE_STATION, { reason: 'locked' }), LOCKED)).toBe(LOCKED);
    expect(refusalText(plan(Tool.PARK), null)).toBeNull();
  });
});
