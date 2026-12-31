import { describe, expect, it } from 'vitest';
import { servicesStrip, tileText } from './tileText';
import type { TileText } from './tileText';
import { TOOL_INFO } from './toolInfo';
import { LEVEL_THRESHOLDS } from '@/game/core/growthConstants';
import type { GrowthBlocker } from '@/game/core/growthBlockers';
import { METROPOLIS } from '@/game/core/milestones';
import { World } from '@/game/core/World';
import type { StructureType } from '@/game/core/StructureMap';
import { TileType, createTile } from '@/game/core/Tile';
import { executeClick, executeDrag, inspectTile } from '@/game/engine';
import type { TileBuildingInfo, TileInfo } from '@/game/engine';
import { BEACH_SCENES } from '@/game/render/beachShapes';
import { Tool } from '@/game/tools';

const SETTLEMENT = 0;
const VILLAGE = 1;
const TOWN = 2;

const land: TileInfo = {
  x: 29, y: 38, type: TileType.GRASS, powered: false, watered: false,
  coverage: 0, serviceCovered: false, fireCoverage: 0, fireServiceCovered: false,
  hospitalCoverage: 0, hospitalServiceCovered: false, schoolCoverage: 0, schoolServiceCovered: false,
  landValue: 0.315, congestionPenalty: 0, industryLoss: 0, plantLoss: 0, airportLoss: 0, shopGain: 0, waterGain: 0, amenityGain: 0, traffic: 0, ground: 'flat', bridge: null, emptyZone: null, building: null, structure: null, busStop: null, entrance: null, rail: null, parkRadius: 4, serviceRange: 24,
};

const MEDIUM = { density: 1, floorAreaRatio: 500, floors: 8 } as const;
const HIGH = { density: 2, floorAreaRatio: 800, floors: 20 } as const;

function home(blockers: GrowthBlocker[], building: Partial<TileBuildingInfo> = {}, tile: Partial<TileInfo> = {}): TileInfo {
  return {
    ...land, type: TileType.ZONE_RESIDENTIAL, powered: true, watered: true, ...tile,
    building: { type: 'residential', level: 3, density: 0, abandoned: false, capacity: 25, tax: 750, upkeep: 300, besideRoad: true, land: { width: 1, depth: 2 }, allowed: MEDIUM, largest: false, joins: false, roomForShop: true, parkBeside: null, serviceSite: 0, blockers, ...building },
  };
}

/** So well covered that no nearer service helps. */
const COVERED = { coverage: 0.9, fireCoverage: 0.9, hospitalCoverage: 0.9, schoolCoverage: 0.9 };

const line = (info: TileInfo, milestone = TOWN) => tileText(info, milestone).lines[0];

/** A road along y = 4, and buildings one tile deep, each `[type, x, y, width]`. */
function town(...buildings: [TileBuildingInfo['type'], number, number, number?][]): World {
  const world = new World(20, 6, { regenerate: false });
  executeDrag(Tool.ROAD, { x: 0, y: 4 }, { x: 19, y: 4 }, world);
  for (const [type, x, y, w = 1] of buildings) {
    const footprint = Array.from({ length: w }, (_, i) => ({ x: x + i, y }));
    for (const c of footprint) world.getMap().setTile(c.x, c.y, createTile(c.x, c.y, `zone_${type}` as TileType));
    world.getMap().getBuildings().addBuilding({ type, footprint, anchor: { x, y }, level: 4, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y, w, h: 1 } });
  }
  world.markLaborDirty();
  return world;
}

/** The home at 8, 3 of that town with this service cover (0 to 255), where only land value is in the way. */
function servedHome(cover: number, ...buildings: Parameters<typeof town>): TileInfo {
  const world = town(...buildings);
  for (const map of [world.getServiceCoverageMap(), world.getFireCoverageMap(), world.getHospitalCoverageMap(), world.getSchoolCoverageMap()]) map.getRaw().fill(cover);
  const info = inspectTile(world, { x: 8, y: 3 })!;
  return { ...info, powered: true, building: { ...info.building!, blockers: ['land-value'] } };
}

describe('tileText on a building', () => {
  it('names it and counts its people', () => {
    expect(tileText(home([]), TOWN)).toMatchObject({ title: 'Residential, level 3 of 5', note: 'Tile 29, 38. 25 residents' });
    expect(tileText(home([], { type: 'industrial', capacity: 1200 }), TOWN)).toMatchObject({ title: 'Industrial, level 3 of 5', note: 'Tile 29, 38. 1,200 jobs' });
    expect(tileText(home(['abandoned'], { abandoned: true }), TOWN).note).toBe('Tile 29, 38. 0 residents');
  });

  it('has the name of one with a look of its own as the title, and changes nothing else', () => {
    const shop = home(['demand'], { type: 'commercial', level: 2, capacity: 10 });
    const { title, note, ...rest } = tileText(shop, TOWN, 'Cinema');
    expect([title, note]).toEqual(['Cinema', 'Commercial, level 2 of 5. Tile 29, 38. 10 jobs']);
    expect(tileText(shop, TOWN)).toEqual({ title: 'Commercial, level 2 of 5', note: 'Tile 29, 38. 10 jobs', ...rest });
  });

  it.each<[GrowthBlocker[], string, string]>([
    [[], 'good', 'Growing. The next step comes by itself.'],
    [['abandoned', 'road'], 'warn', 'Abandoned. Level 3 needs 45% land value. It fills again when the value recovers.'],
    [['road'], 'warn', 'Not growing. It has no road in front.'],
    [['unpaid'], 'warn', "Not growing. Last month's upkeep was not fully paid."],
    [['water'], 'warn', 'Not growing. Its road must lead to a water tower.'],
    [['school', 'land-value'], 'warn', 'Not growing. Needs more School cover.'],
    [['police', 'school'], 'warn', 'Not growing. Needs more Police and School cover.'],
    [['police', 'fire', 'hospital', 'school'], 'warn', 'Not growing. Needs more Police, Fire, Hospital and School cover.'],
    [['demand'], 'plain', 'Not growing. There is no demand for more homes now.'],
    [['density-demand'], 'plain', 'Fully grown for now. It gets denser when demand is high, or near a Central Station.'],
  ])('%j', (blockers, tone, text) => {
    expect(line(home(blockers))).toEqual({ tone, text });
  });

  it('names the Sky Tower beside the station from Metropolis on', () => {
    const grown = home(['density-demand'], { level: 5 });
    expect(line(grown, METROPOLIS - 1).text).toBe('Fully grown for now. It gets denser when demand is high, or near a Central Station.');
    expect(line(grown, METROPOLIS).text).toBe('Fully grown for now. It gets denser when demand is high, or near a Central Station or the Sky Tower.');
  });

  it.each<[GrowthBlocker[], string, string]>([
    [['density-demand'], 'plain', 'Fully grown for now. It gets denser when demand is high, or near a Central Station.'],
    [['land-value', 'density-demand'], 'warn', 'Not getting denser. It needs 85% land value. Better service cover raises it.'],
    [['police', 'land-value'], 'warn', 'Not getting denser. Needs more Police cover.'],
  ])('%j holds back the density of a building that may already join, but not without demand', (blockers, tone, text) => {
    const grown = (all: GrowthBlocker[]) => line(home(all, { level: 5, joins: true }), SETTLEMENT);
    expect(grown(blockers)).toEqual({ tone, text: `${text} It can already join fully grown neighbours of the same zone, if their lots together fill a rectangle.` });
    if (blockers[0] !== 'density-demand') expect(grown([...blockers.filter((one) => one !== 'density-demand'), 'demand'])).toEqual({ tone, text });
  });

  it('says how a fully grown building joins, and what more land would bring it', () => {
    const grown = (building: Partial<TileBuildingInfo>) => line(home(['full'], { level: 5, density: 1, ...building }));
    const joins = 'Fully grown. With fully grown neighbours of the same zone it can become one building of up to 3 by 3 tiles, if their lots together fill a rectangle.';
    const denser = { tone: 'plain', text: `${joins} On land of 3 by 2 tiles or more it can grow to High density.` };
    const skyscraper = { tone: 'plain', text: `${joins} On land of 3 by 2 tiles or more it can become a skyscraper.` };
    expect(grown({})).toEqual(denser);
    expect(grown({ type: 'commercial' })).toEqual(skyscraper);
    expect(grown({ allowed: HIGH, density: 2 })).toEqual({ tone: 'plain', text: joins });
    const giant = { tone: 'plain', text: `${joins} Two skyscrapers can become one of 3 by 4 tiles, if no other that large stands within 8 tiles.` };
    expect(grown({ type: 'commercial', allowed: HIGH, density: 2 })).toEqual(giant);
    // Of an older city: a skyscraper on two tiles.
    expect(grown({ type: 'commercial', density: 2 })).toEqual(giant);
    for (const type of ['residential', 'commercial'] as const) expect(grown({ type, allowed: HIGH, density: 2, largest: true })).toEqual({ tone: 'plain', text: 'Fully grown. It gets no larger.' });
  });

  it('says why a building at High density stands on land that allows only Medium', () => {
    const says = (building: Partial<TileBuildingInfo>) => tileText(home(['full'], { level: 5, ...building }), TOWN).lines.map(({ text }) => text);
    const stays = 'It is higher than this land allows now, but it may stay.';
    expect(says({ density: 2 })[1]).toBe(stays);
    expect(says({ density: 1 })).not.toContain(stays);
    expect(says({ density: 2, allowed: HIGH })).not.toContain(stays);
  });

  it('says of shops and offices that they can become a skyscraper, and when one is', () => {
    const shop = (building: Partial<TileBuildingInfo>) => home(['density-demand'], { type: 'commercial', level: 5, density: 1, ...building });
    expect(line(shop({ allowed: HIGH })).text).toBe('Fully grown for now. It gets denser when demand is high, or near a Central Station. At High density it is a skyscraper.');
    expect(line(shop({ density: 0 })).text).not.toContain('skyscraper');
    expect(line(home(['density-demand'], { level: 5, density: 1, allowed: HIGH })).text).not.toContain('skyscraper');
    const density = (building: Partial<TileBuildingInfo>) => tileText(home(['full'], { level: 5, density: 2, allowed: HIGH, ...building }), TOWN).facts.find(({ label }) => label === 'Density')!.value;
    expect([density({ type: 'commercial' }), density({}), density({ type: 'industrial' })]).toEqual(['High, a skyscraper', 'High', 'High']);
  });

  it('says first that it has no power and what that costs, also when fully grown, but not when abandoned', () => {
    const dark = { powered: false };
    const join = { tone: 'warn', text: 'No power: it pays half its tax and does not grow. Its road must lead to a Power Plant.' };
    const tax = (info: TileInfo) => tileText(info, TOWN).facts.find(({ label }) => label === 'Tax income')!.value;
    for (const blockers of [['power'], ['road', 'power'], ['full']] as GrowthBlocker[][]) expect(line(home(blockers, {}, dark))).toEqual(join);
    expect(line(home(['road', 'power'], { besideRoad: false }, dark))).toEqual({ tone: 'warn', text: 'No road beside it, so no power: it pays half its tax and does not grow.' });
    expect(tax(home(['power'], { tax: 375 }, dark))).toBe('375 a month (half: no power)');
    expect(line(home(['abandoned', 'power'], { abandoned: true }, dark)).text).toMatch(/^Abandoned\./);
    expect(tax(home(['abandoned', 'power'], { abandoned: true, tax: 0 }, dark))).toBe('0 a month');
  });

  it('has a word for the demand of each type', () => {
    expect(line(home(['demand'], { type: 'commercial' })).text).toContain('more shops now');
    expect(line(home(['demand'], { type: 'industrial' })).text).toContain('more industry now');
  });

  it('does not send a Settlement to a water tower it cannot build', () => {
    expect(line(home(['water', 'police']), SETTLEMENT)).toEqual({ tone: 'warn', text: 'Buildings need water to grow. Water Tower unlocks at Village.' });
  });

  it('says what raises the land value', () => {
    const short = (tile: Partial<TileInfo>, milestone: number, level = 3) => line(home(['land-value'], { level }, { ...COVERED, ...tile }), milestone).text;
    expect(short({ landValue: 0.58, congestionPenalty: 0.085 }, VILLAGE)).toBe('Not growing. Level 4 needs 65% land value. Traffic takes 8% of it: add a second road.');
    expect(short({ landValue: 0.5, congestionPenalty: 0.085 }, TOWN)).toBe('Not growing. Level 4 needs 65% land value. A park within 4 tiles raises it.');
    expect(short({ landValue: 0.5, congestionPenalty: 0.085 }, VILLAGE)).toBe('Not growing. Level 4 needs 65% land value. Better service cover raises it.');
    expect(short({ landValue: 0.7 }, TOWN, 5)).toBe('Not growing. It needs 85% land value. A park within 4 tiles raises it.');
  });

  it('names what is missing by itself: industry, then traffic, then a shop, before a park that only helps', () => {
    const hint = (tile: Partial<TileInfo>, building: Partial<TileBuildingInfo> = {}) => line(home(['land-value'], building, { ...COVERED, ...tile })).text;
    expect(hint({ landValue: 0.6, congestionPenalty: 0.08, industryLoss: 0.06 })).toMatch(/Industry within 4 tiles takes 6% of it: /);
    // Its loss is large enough, but not without what it adds to the mix of zones.
    expect(hint({ landValue: 0.58, congestionPenalty: 0.08, industryLoss: 0.08 })).toMatch(/Traffic takes 8% of it: add a second road\.$/);
    expect(hint({ landValue: 0.61, congestionPenalty: 0.03, industryLoss: 0.0799999 })).toBe('Not growing. Level 4 needs 65% land value. Industry within 4 tiles takes 8% of it: zone that land for homes, or drag Bulldoze over all of it.');
    expect(hint({ landValue: 0.61, plantLoss: 0.05 })).toMatch(/ A coal or nuclear plant nearby takes 5% of it: build a clean one instead\.$/);
    expect(hint({ landValue: 0.58, industryLoss: 0.08, plantLoss: 0.08 }), 'one goes, the other stays').not.toMatch(/Industry|plant/);
    expect(hint({ landValue: 0.61, airportLoss: 0.05 })).toMatch(/ The noise of an airport takes 5% of it: zone shops here instead\.$/);
    expect(line(home(['land-value'], {}, { landValue: 0.61, plantLoss: 0.05 }), VILLAGE).text).toMatch(/5% of it: a clean one unlocks at Town\.$/);
    expect(hint({ landValue: 0.58, industryLoss: 0.06 })).toBe('Not growing. Level 4 needs 65% land value. A shop right beside it raises it.');
    expect(hint({ landValue: 0.62, shopGain: 0.04 })).toMatch(/A shop right beside it raises it\.$/);
    // The four points that a nearer shop would add, or all eight, are not enough here.
    expect(hint({ landValue: 0.6, shopGain: 0.04 })).toMatch(/A park within 4 tiles raises it\.$/);
    expect(hint({ landValue: 0.56 })).toMatch(/A park within 4 tiles raises it\.$/);
    expect(hint({ landValue: 0.56, parkRadius: 6 })).toMatch(/A park within 6 tiles raises it\.$/);
    // Right at the water or another park one more would add nothing; with a Botanical Garden, beside water, hardly anything.
    expect(hint({ landValue: 0.56, amenityGain: 0.2 })).toMatch(/Better service cover raises it\.$/);
    expect(hint({ landValue: 0.56, amenityGain: 0.2, parkRadius: 6 })).toMatch(/Better service cover raises it\.$/);
    expect(hint({ landValue: 0.56, amenityGain: 0.15 })).toMatch(/A park within 4 tiles raises it\.$/);
    // Nor does anyone pull down a neighbour for it.
    expect(hint({ landValue: 0.62 }, { roomForShop: false })).toMatch(/A park within 4 tiles raises it\.$/);
    // Workplaces gain nothing from a shop.
    expect(hint({ landValue: 0.62 }, { type: 'commercial' })).toMatch(/A park within 4 tiles raises it\.$/);
  });

  it('names what is enough by itself before all that only helps: a park, then a nearer service; and both where it takes both', () => {
    const hint = (tile: Partial<TileInfo>, gain: number | null, building: Partial<TileBuildingInfo> = {}) => line(home(['land-value'], { parkBeside: gain === null ? null : { gain, onYard: false }, ...building }, { ...COVERED, ...tile })).text.replace('Not growing. Level 4 needs 65% land value. ', '');
    const PARK = 'A park right beside its door is enough.';
    const far = { hospitalCoverage: 0.3 };
    expect(hint({ landValue: 0.6, ...far }, 0.2)).toBe(PARK);
    expect(hint({ landValue: 0.6, ...far }, null)).toBe('A nearer Hospital is enough, up to 5 tiles away by road.');
    expect(hint({ landValue: 0.6, ...far, serviceRange: 36 }, 0.05), 'the park adds too little').toBe('A nearer Hospital is enough, up to 7 tiles away by road.');
    expect(hint({ landValue: 0.6, fireCoverage: 0.3, schoolCoverage: 0.4 }, null)).toMatch(/^A nearer Fire station is enough/);
    // Only a site next door would do.
    expect(hint({ landValue: 0.585, ...far }, null, { roomForShop: false })).toBe('A park within 4 tiles raises it.');
    expect(hint({ landValue: 0.5, ...far }, 0.15)).toBe('It takes a park right beside its door and a nearer Hospital, up to 14 tiles away by road.');
    expect(hint({ landValue: 0.5, ...far }, null)).toBe('A park within 4 tiles raises it.');
    // Nor would one for which no land that near is free: then what comes next.
    const sites = [5, 6, null].map((serviceSite) => hint({ landValue: 0.6, ...far, congestionPenalty: 0.08 }, null, { serviceSite }));
    expect(sites).toEqual(['A nearer Hospital is enough, up to 5 tiles away by road.', ...Array(2).fill('Traffic takes 8% of it: add a second road.')]);
    expect([14, 15].map((serviceSite) => hint({ landValue: 0.5, ...far }, 0.15, { serviceSite }))).toEqual([expect.stringMatching(/^It takes a park/), 'A park within 4 tiles raises it.']);
    // A player tries the buildings beside the door first, and is told to bulldoze one.
    const onYard = (gain: number) => ({ parkBeside: { gain, onYard: true } });
    expect(hint({ landValue: 0.6 }, null, onYard(0.2))).toBe('A park on a yard right beside its door is enough.');
    expect(hint({ landValue: 0.5, ...far }, null, onYard(0.15))).toBe('It takes a park on a yard right beside its door and a nearer Hospital, up to 14 tiles away by road.');
    // Exactly what is missing is none too much: a garden that goes, or a new way to work, shifts the traffic.
    expect(hint({ landValue: 0.58 }, 0.07)).not.toBe(PARK);
    // Traffic alone, and a shop, come after both.
    const jammed = { landValue: 0.6, congestionPenalty: 0.08 };
    expect([hint(jammed, 0.2), hint({ ...jammed, ...far }, null), hint(jammed, null)]).toEqual([PARK, 'A nearer Hospital is enough, up to 5 tiles away by road.', 'Traffic takes 8% of it: add a second road.']);
    expect(hint({ landValue: 0.6 }, 0.2), 'a shop would do too').toBe(PARK);
    expect(hint({ landValue: 0.58, ...far }, 0.05), 'better one thing than two').toBe('A shop right beside it raises it.');
    // Workplaces are told the same.
    expect(hint({ landValue: 0.6 }, 0.2, { type: 'commercial' })).toBe(PARK);
  });

  it('names a shop only for a lot one tile wide, where either side is enough: at the far end of a wide one it is not', () => {
    const [narrow, wide] = ([1, 2] as const).map((width): Parameters<typeof town>[0] => ['residential', 8, 3, width]);
    expect(line(servedHome(211, narrow)).text).toBe('Not growing. Level 5 needs 85% land value. A shop right beside it raises it.');
    for (const [x, y] of [[7, 3], [9, 3], [8, 2]]) expect(servedHome(211, narrow, ['commercial', x, y]).landValue, `${x}, ${y}`).toBeGreaterThan(0.85);
    expect(line(servedHome(211, wide)).text).toBe('Not growing. Level 5 needs 85% land value. A park within 4 tiles raises it.');
    expect(servedHome(211, wide, ['commercial', 10, 3]).landValue).toBeLessThan(0.85);
  });

  it.each([[230, false], [250, true]])('names industry right beside the home only if moving it is enough, although the mix of zones goes with it (cover %i)', (cover, enough) => {
    expect(servedHome(cover, ['residential', 8, 3]).landValue >= 0.85).toBe(enough);
    const { text } = line(servedHome(cover, ['residential', 8, 3], ['industrial', 7, 3]));
    expect(text).toContain(enough ? 'Industry within 4 tiles takes 8% of it: zone that land for homes, or drag Bulldoze over all of it.' : 'A shop right beside it');
  });

  it('asks less land value of industry', () => {
    const { lines, checks } = tileText(home(['land-value'], { type: 'industrial' }, { ...COVERED, landValue: 0.4 }), TOWN);
    expect(lines[0].text).toBe('Not growing. Level 4 needs 45% land value. A park within 4 tiles raises it.');
    expect(checks!.landValue).toEqual({ label: 'Land value, 45% needed', value: '40%', passed: false });
    expect(line(home(['abandoned'], { type: 'industrial', abandoned: true })).text).toMatch(/^Abandoned\. Level 3 needs 25% land value\./);
  });

  it('says what a shop and industry do to homes, below the line about growing, also when abandoned', () => {
    const second = (type: TileBuildingInfo['type'], abandoned = false) => tileText(home([abandoned ? 'abandoned' : 'full'], { type, abandoned }), TOWN).lines.slice(1);
    for (const abandoned of [false, true]) {
      expect(second('commercial', abandoned)).toEqual([{ tone: 'plain', text: 'Raises the land value of homes within 4 tiles, most right beside it.' }]);
      expect(second('industrial', abandoned)).toEqual([{ tone: 'plain', text: 'Lowers the land value of homes within 4 tiles. It needs less land value than they do.' }]);
      expect(second('residential', abandoned)).toEqual([]);
    }
  });

  it.each([[1, '8%'], [2, '6%'], [3, '4%'], [4, '2%']])('shows the whole step of a shop and of industry %i tiles away: %s', (d, value) => {
    const world = town(['residential', 8, 3], ['commercial', 8 - d, 3], ['industrial', 8 + d, 3]);
    const rows = [{ label: 'Gained from shops', value }, { label: 'Lost to industry', value }];
    const facts = (x: number, y: number) => tileText(inspectTile(world, { x, y })!, TOWN).facts;
    expect(facts(8, 3).slice(0, 2)).toEqual(rows);
    // Open land, as far from both.
    expect(facts(8, 2)).toEqual([{ label: 'Land value for homes', value: expect.stringMatching(/%$/) }, ...rows]);
    for (const { label } of facts(8 - d, 3)) expect(label).not.toMatch(/shops|industry/);
  });

  it('checks each need against its threshold', () => {
    const { checks, facts } = tileText(home(['school', 'land-value'], { allowed: HIGH, land: { width: 2, depth: 3 } }, {
      watered: false, landValue: 0.585, congestionPenalty: 0.085,
      coverage: 64 / 255, serviceCovered: true, fireCoverage: 0.1, fireServiceCovered: false,
      hospitalCoverage: 0.9, hospitalServiceCovered: true, schoolCoverage: 63 / 255, schoolServiceCovered: false,
    }), TOWN);
    expect(checks!.utilities).toEqual([{ label: 'Power', value: 'yes', passed: true }, { label: 'Water', value: 'no', passed: false }]);
    expect(checks!.servicesHeading).toBe('Services, 25% needed');
    expect(checks!.services).toEqual([
      { label: 'Police', value: '25%', passed: true },
      { label: 'Fire', value: '10%', passed: false },
      { label: 'Hospital', value: '90%', passed: true },
      { label: 'School', value: '24%', passed: false },
    ]);
    expect(checks!.landValue).toEqual({ label: 'Land value, 65% needed', value: '58%', passed: false });
    expect(facts).toEqual([{ label: 'Lost to traffic', value: '8%' }, { label: 'Density', value: 'Low, up to High' }, { label: 'Land', value: '2 x 3 tiles' }, { label: 'Floors allowed', value: '20' }, { label: 'Floor area ratio', value: 'up to 800%' }, { label: 'Tax income', value: '750 a month' }, { label: 'Upkeep', value: '300 a month' }]);
  });

  it('gives no verdict on what a fully grown building no longer needs, but does while it can still get denser', () => {
    const tile = { landValue: 0.84, coverage: 0.1, watered: false };
    const { checks } = tileText(home(['full'], { level: 5, density: 1 }, tile), TOWN);
    expect(checks!.utilities.map(({ passed }) => passed)).toEqual([true, false]);
    expect(checks!.servicesHeading).toBe('Services');
    expect(checks!.services[0]).toEqual({ label: 'Police', value: '10%', passed: null });
    expect(checks!.services.every(({ passed }) => passed === null)).toBe(true);
    expect(checks!.landValue).toEqual({ label: 'Land value', value: '84%', passed: null });
    expect(tileText(home(['police', 'land-value', 'density-demand'], { level: 5 }, tile), TOWN).checks).toMatchObject({
      servicesHeading: 'Services, 25% needed',
      services: [{ passed: false }, {}, {}, {}],
      landValue: { label: 'Land value, 85% needed', value: '84%', passed: false },
    });
    expect(tileText(home(['density-demand'], { level: 5 }, { landValue: 0.9 }), TOWN).checks).toMatchObject({
      servicesHeading: 'Services, 25% needed',
      services: Array(4).fill({ passed: expect.any(Boolean) }),
      landValue: { label: 'Land value, 85% needed', passed: true },
    });
  });

  it('asks less land value of a shop for level 5 than of a home', () => {
    const { lines, checks } = tileText(home(['land-value'], { type: 'commercial', level: 4 }, { landValue: 0.74 }), TOWN);
    expect(checks!.landValue).toEqual({ label: 'Land value, 75% needed', value: '74%', passed: false });
    expect(lines[0].text).toMatch(/^Not growing\. Level 5 needs 75% land value\./);
  });

  it('tells power from water', () => {
    expect(tileText(home(['power'], {}, { powered: false }), TOWN).checks!.utilities).toEqual([{ label: 'Power', value: 'no', passed: false }, { label: 'Water', value: 'yes', passed: true }]);
  });

  it('marks each service by its own cover', () => {
    const flags = ['serviceCovered', 'fireServiceCovered', 'hospitalServiceCovered', 'schoolServiceCovered'] as const;
    for (const flag of flags) {
      const { checks } = tileText(home([], {}, { [flag]: true }), TOWN);
      expect(checks!.services.map(({ passed }) => passed)).toEqual(flags.map((other) => other === flag));
    }
  });

  it('names the missing services in the Services view, also of a fully grown building', () => {
    const covered = { serviceCovered: true, fireServiceCovered: true, hospitalServiceCovered: true, schoolServiceCovered: true };
    const some = home(['full'], {}, { ...covered, fireServiceCovered: false, schoolServiceCovered: false });
    const missing = { tone: 'warn', text: 'Services No fire, no school.' };
    expect(servicesStrip(some, null)).toEqual(missing);
    expect(servicesStrip(home([]), some)).toEqual({ tone: 'warn', text: 'Services No police, fire, hospital or school.' });
    expect(servicesStrip(home([], {}, covered), null)).toEqual({ tone: 'plain', text: 'Services All 4 reach this building.' });
    // The selected building speaks while the pointer is on none.
    for (const none of [null, land]) expect(servicesStrip(none, some)).toEqual(missing);
    for (const none of [null, land]) expect(servicesStrip(none, none)).toEqual({ tone: 'plain', text: 'Services Select a building to check them.' });
  });

  it('keeps the strip of the Services view on one line of a phone, or the sheet above it would jump', () => {
    for (let bits = 0; bits < 16; bits++) {
      const has = (i: number) => (bits & (1 << i)) !== 0;
      const info = home([], {}, { serviceCovered: has(0), fireServiceCovered: has(1), hospitalServiceCovered: has(2), schoolServiceCovered: has(3) });
      expect(servicesStrip(info, null).text.length).toBeLessThanOrEqual(46);
    }
    expect(servicesStrip(null, null).text.length).toBeLessThanOrEqual(46);
  });

  it('leaves out what gives or takes nothing, and never calls a small gain or loss 0%', () => {
    const little = { shopGain: 0.002, industryLoss: 0.003, congestionPenalty: 0.004 };
    expect(tileText(home([], {}, little), TOWN).facts.slice(0, 3)).toEqual([{ label: 'Gained from shops', value: '1%' }, { label: 'Lost to industry', value: '1%' }, { label: 'Lost to traffic', value: '1%' }]);
    const lost = (industryLoss: number, plantLoss: number) => tileText(home([], {}, { industryLoss, plantLoss }), TOWN).facts.filter(({ label }) => label.startsWith('Lost'));
    expect([lost(0.08, 0.06), lost(0.06, 0.08)], 'only the one that counts').toEqual([[{ label: 'Lost to industry', value: '8%' }], [{ label: 'Lost to a power plant', value: '8%' }]]);
    expect(tileText(home([], {}, { industryLoss: 0.02, airportLoss: 0.07 }), TOWN).facts).toContainEqual({ label: 'Lost to an airport', value: '7%' });
    expect(tileText(home([], { density: 1, land: { width: 1, depth: 1 } }), TOWN).facts).toEqual([{ label: 'Density', value: 'Medium' }, { label: 'Land', value: '1 x 1 tile' }, { label: 'Floors allowed', value: '8' }, { label: 'Floor area ratio', value: 'up to 500%' }, { label: 'Tax income', value: '750 a month' }, { label: 'Upkeep', value: '300 a month' }]);
  });

  it('shows the tax and upkeep of a tower, and none for an abandoned building', () => {
    expect(tileText(home([], { level: 5, tax: 6000, upkeep: 4800 }), TOWN).facts.slice(-2)).toEqual([{ label: 'Tax income', value: '6,000 a month' }, { label: 'Upkeep', value: '4,800 a month' }]);
    expect(tileText(home(['abandoned'], { abandoned: true, tax: 0, upkeep: 0 }), TOWN).facts.slice(-2)).toEqual([{ label: 'Tax income', value: '0 a month' }, { label: 'Upkeep', value: '0 a month' }]);
  });

  it('holds an abandoned building to the level it has', () => {
    expect(tileText(home(['abandoned'], { abandoned: true }, { landValue: 0.4 }), TOWN).checks!.landValue.label).toBe('Land value, 45% needed');
  });

  it('never shows a land value that reads as enough when it is not', () => {
    for (const needed of LEVEL_THRESHOLDS.slice(2)) {
      // LandValueMap stores 32-bit floats, so take the ones around the threshold.
      for (const value of [needed - 1e-7, needed, needed + 1e-7].map(Math.fround)) {
        const { value: shown, passed } = tileText(home([], { level: LEVEL_THRESHOLDS.indexOf(needed) - 1 }, { landValue: value }), TOWN).checks!.landValue;
        expect(parseInt(shown) >= Math.round(needed * 100), `${value}`).toBe(passed);
      }
    }
  });
});

describe('tileText on everything else', () => {
  const RAISES = { tone: 'plain' as const, text: 'Raises the land value of homes within 4 tiles, most right beside it.' };
  const LOWERS = { tone: 'plain' as const, text: 'Lowers the land value of homes within 4 tiles. It needs less land value than they do.' };
  it.each<[string, Partial<TileInfo>, Partial<TileText>]>([
    ['open land', {}, { title: 'Open land', lines: [], facts: [{ label: 'Land value for homes', value: '31%' }] }],
    ['open land by the water', { waterGain: 0.2 }, { facts: [{ label: 'Land value for homes', value: '31%' }, { label: 'Gained from the shore', value: '20%' }] }],
    ['cleared ground on a slope', { type: TileType.DIRT, ground: 'slope' }, { title: 'Cleared ground', lines: [{ tone: 'plain', text: 'A slope. Zones stand on walls here, from a road of about its height. Roads, parks and other buildings flatten it where the ground beside it allows. All of them cost extra.' }] }],
    ['water', { ground: 'water' }, { title: 'Water', lines: [{ tone: 'plain', text: 'Raises land value within 4 tiles, like a park. Roads and tracks cross it; for all else, raise the ground first.' }], facts: [] }],
    ['a quiet road', { type: TileType.ROAD, traffic: 0.499, powered: true }, { title: 'Road', lines: [], facts: [{ label: 'Traffic', value: '49%' }, { label: 'Power', value: 'yes' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '2 a month' }] }],
    ['a bridge', { type: TileType.ROAD, ground: 'water' }, { title: 'Bridge', lines: [], facts: [{ label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '10 a month' }] }],
    ['a long bridge', { type: TileType.ROAD, ground: 'water', bridge: 'cable-stayed' }, { title: 'Cable-stayed bridge', lines: [] }],
    ['a busy road', { type: TileType.ROAD, traffic: 0.5, watered: true }, { facts: [{ label: 'Traffic', value: '50%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'yes' }, { label: 'Upkeep', value: '2 a month' }], lines: [{ tone: 'plain', text: 'Busy. Traffic lowers land value nearby; a second road helps, or bus stops where people live and work.' }] }],
    ['a quiet road under a track', { type: TileType.ROAD, rail: { trains: true } }, { title: 'Road', lines: [{ tone: 'plain', text: 'A track runs above it.' }] }],
    ['a busy road under a track', { type: TileType.ROAD, traffic: 0.5, rail: { trains: false } }, { lines: [{ tone: 'plain', text: 'Busy. Traffic lowers land value nearby; a second road helps, or bus stops where people live and work.' }, { tone: 'plain', text: 'A track runs above it.' }] }],
    ['a bus stop alone', { type: TileType.ROAD, busStop: { joined: 0, usable: false, riders: 0, joins: null, slow: true } }, { title: 'Bus Stop', lines: [{ tone: 'warn', text: 'No bus yet. It needs another stop 6 to 12 tiles along the road.' }], facts: [{ label: 'Take the bus here', value: '0' }, { label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '102 a month' }] }],
    ['a bus stop joined to one', { type: TileType.ROAD, busStop: { joined: 1, usable: true, riders: 1124, joins: null, slow: false } }, { title: 'Bus Stop', lines: [{ tone: 'good', text: 'Joined to 1 other stop.' }] }],
    ['a bus stop on a busy road under a track', { type: TileType.ROAD, traffic: 0.6, busStop: { joined: 3, usable: true, riders: 124, joins: null, slow: true }, rail: { trains: true } }, { lines: [{ tone: 'good', text: 'Joined to 3 other stops.' }, { tone: 'plain', text: 'Traffic keeps people off the bus here.' }, { tone: 'plain', text: 'A track runs above it.' }] }],
    ['a bus stop beside the subway', { type: TileType.ROAD, busStop: { joined: 5, usable: true, riders: 1124, joins: { line: 'subway', changes: 640 }, slow: false } }, { lines: [{ tone: 'good', text: 'Joined to 5 other stops and the subway.' }], facts: [{ label: 'Take the bus here', value: '1,124' }, { label: 'Change here', value: '640' }, { label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '102 a month' }] }],
    ['a bus stop joined to one beside the subway', { type: TileType.ROAD, busStop: { joined: 5, usable: true, riders: 121, joins: { line: 'subway', changes: null }, slow: false } }, { lines: [{ tone: 'good', text: 'Joined to 5 other stops and the subway.' }], facts: [{ label: 'Take the bus here', value: '121' }, { label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '102 a month' }] }],
    ['a bus stop beside a joined station', { type: TileType.ROAD, busStop: { joined: 1, usable: true, riders: 10, joins: { line: 'railway', changes: 0 }, slow: false } }, { lines: [{ tone: 'good', text: 'Joined to 1 other stop and the railway.' }] }],
    ['a bus stop alone beside the subway', { type: TileType.ROAD, busStop: { joined: 0, usable: false, riders: 0, joins: { line: 'subway', changes: 0 }, slow: false } }, { lines: [{ tone: 'warn', text: 'No bus yet. It needs another stop 6 to 12 tiles along the road.' }] }],
    ['a subway entrance without a bus stop', { type: TileType.ROAD, entrance: { entrances: 1, stations: 0, usable: true, riders: 10, bus: { stops: 0, changes: 0 } } }, { lines: [{ tone: 'good', text: 'Joined to 1 other entrance.' }, { tone: 'plain', text: 'A bus stop beside it brings people from farther out.' }], facts: [{ label: 'Take the subway here', value: '10' }, { label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '502 a month' }] }],
    ['a subway entrance beside bus stops', { type: TileType.ROAD, entrance: { entrances: 4, stations: 5, usable: true, riders: 1310, bus: { stops: 2, changes: 640 } } }, { lines: [{ tone: 'good', text: 'Joined to 4 other entrances, 5 Central Stations and 2 bus stops.' }], facts: [{ label: 'Take the subway here', value: '1,310' }, { label: 'Change here', value: '640' }, { label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '502 a month' }] }],
    ['a subway entrance alone', { type: TileType.ROAD, entrance: { entrances: 0, stations: 0, usable: false, riders: 0, bus: null } }, { title: 'Subway Entrance', lines: [{ tone: 'warn', text: 'Nobody can ride from here yet. The next entrance must be 6 or more tiles away.' }], facts: [{ label: 'Take the subway here', value: '0' }, { label: 'Traffic', value: '0%' }, { label: 'Power', value: 'no' }, { label: 'Water', value: 'no' }, { label: 'Upkeep', value: '502 a month' }] }],
    ['a subway entrance joined to one', { type: TileType.ROAD, entrance: { entrances: 1, stations: 0, usable: true, riders: 1124, bus: null } }, { title: 'Subway Entrance', lines: [{ tone: 'good', text: 'Joined to 1 other entrance.' }] }],
    ['a subway entrance joined to a station alone', { type: TileType.ROAD, entrance: { entrances: 0, stations: 1, usable: true, riders: 10, bus: null } }, { lines: [{ tone: 'good', text: 'Joined to 1 Central Station.' }] }],
    ['a subway entrance on a busy road under a track', { type: TileType.ROAD, traffic: 0.6, entrance: { entrances: 4, stations: 5, usable: true, riders: 10, bus: null }, rail: { trains: true } }, { lines: [{ tone: 'good', text: 'Joined to 4 other entrances and 5 Central Stations.' }, { tone: 'plain', text: 'A track runs above it.' }] }],
    ['a track with trains over land', { rail: { trains: true } }, { title: 'Rail', lines: [{ tone: 'good', text: 'A train runs here.' }], facts: [{ label: 'Upkeep', value: '15 a month' }] }],
    ['a track without trains over water', { ground: 'water', rail: { trains: false } }, { title: 'Rail', lines: [{ tone: 'warn', text: 'No train yet. The track must join two Central Stations.' }], facts: [{ label: 'Upkeep', value: '15 a month' }] }],
    ['a zone without a road', { type: TileType.ZONE_COMMERCIAL, emptyZone: 'road' }, { title: 'Commercial zone', lines: [{ tone: 'warn', text: 'No road reaches this zone.' }, RAISES], facts: [{ label: 'Land value', value: '31%' }] }],
    ['a zone without power', { type: TileType.ZONE_INDUSTRIAL, emptyZone: 'power' }, { title: 'Industrial zone', lines: [{ tone: 'warn', text: 'No power. Its road must lead to a power plant.' }, LOWERS] }],
    ['a zone on a slope', { type: TileType.ZONE_RESIDENTIAL, emptyZone: 'slope' }, { lines: [{ tone: 'warn', text: 'Too steep to build on from this road. A road closer to its height can help.' }] }],
    ['a zone without demand', { type: TileType.ZONE_COMMERCIAL, emptyZone: 'demand' }, { lines: [{ tone: 'plain', text: 'There is no demand for more shops now.' }, RAISES] }],
    ['a zone that fills soon', { type: TileType.ZONE_RESIDENTIAL, emptyZone: 'soon' }, { title: 'Residential zone', lines: [{ tone: 'plain', text: 'A building will start here soon.' }], facts: [{ label: 'Land value for homes', value: '31%' }] }],
  ])('%s', (_, tile, expected) => {
    expect(tileText({ ...land, ...tile }, TOWN)).toMatchObject({ note: 'Tile 29, 38', checks: null, ...expected });
  });

  it('names no bus stop of a busy road before Town, when none can be placed', () => {
    expect(tileText({ ...land, type: TileType.ROAD, traffic: 0.5 }, TOWN - 1).lines).toEqual([{ tone: 'plain', text: 'Busy. Traffic lowers land value nearby; a second road helps.' }]);
  });

  it('shows no check or cross on a real structure, and warns only those that need a road', () => {
    const structures = [Tool.POWER_PLANT, Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL, Tool.PARK, Tool.CENTRAL_STATION];
    for (const tool of structures) {
      const world = new World(8, 8, { regenerate: false });
      world.setMilestone(3);
      executeClick(tool, { x: 2, y: 2 }, world);
      const alone = tileText(inspectTile(world, { x: 2, y: 2 })!, 3);
      expect(alone, tool).toMatchObject({ title: TOOL_INFO[tool].name, note: 'Tile 2, 2', checks: null });
      expect(alone.lines[0].text === 'Not connected. Put a road next to it.', tool).toBe(tool !== Tool.PARK && tool !== Tool.CENTRAL_STATION);
      executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 7, y: 1 }, world);
      const joined = tileText(inspectTile(world, { x: 2, y: 2 })!, 3);
      expect(joined.lines, tool).toHaveLength(1);
      expect(joined.lines[0].tone).toBe('plain');
      expect(joined.facts.slice(tool === Tool.POWER_PLANT ? 2 : 0), tool).toEqual([{ label: 'Upkeep', value: expect.stringMatching(/^\d+ a month$/) }]);
    }
  });

  it('says of a landmark what it gives, that it costs nothing, and why it is dark, but asks for no road', () => {
    for (const [type, title, gives] of [
      ['botanical_garden', 'Botanical Garden', 'Every park in the city reaches 6 tiles instead of 4.'],
      ['sky_tower', 'Sky Tower', 'Within 12 tiles fully grown buildings can grow denser on ordinary demand, shops on 3 by 2 tiles or more even into skyscrapers.'],
    ] as const) {
      const at = (connected: boolean) => tileText({ ...land, structure: { type, connected, rail: null, subway: null, bus: null, plant: null, ships: null, visitors: null } }, 4);
      expect(at(true)).toEqual({ note: 'Tile 29, 38', title, lines: [{ tone: 'plain', text: gives }], checks: null, facts: [{ label: 'Upkeep', value: 'none' }] });
      expect(at(false).lines).toEqual([{ tone: 'plain', text: gives }, { tone: 'plain', text: 'Dark at night: no road with power beside it.' }]);
    }
  });

  it('says of an airport what it gives and takes, and names it to shops that wait for demand once it can be built', () => {
    const at = (connected: boolean) => tileText({ ...land, structure: { type: 'airport', connected, rail: null, subway: null, bus: null, plant: null, ships: null, visitors: null } }, 4).lines.map(({ text }) => text).join(' ');
    expect(at(true)).toMatch(/^Fully grown shops in the whole city can grow denser on ordinary demand, on 3 by 2 tiles or more even into skyscrapers\. One airport is enough for all\. Its noise takes land value from homes within 6 tiles, most right beside it\.$/);
    expect(at(false)).toMatch(/road/);
    const shop = (milestone: number) => tileText(home(['density-demand'], { type: 'commercial' }), milestone).lines.map(({ text }) => text).join(' ');
    expect(shop(3)).not.toContain('Airport');
    expect(shop(4)).toContain('or near a Central Station or the Sky Tower, or once the city has a working Airport.');
  });

  it('says that the next step takes a look away right after what that step needs', () => {
    const info = home(['land-value'], { level: 4 });
    const [growth, ...rest] = tileText(info, TOWN, 'House with a boat').lines;
    expect(tileText(info, TOWN, 'House with a boat', null, true).lines).toEqual([growth, { tone: 'plain', text: 'The next step takes this look away.' }, ...rest]);
  });

  it('calls whoever shows on a beach by name, with a line of their own before the useful one', () => {
    const sea: TileInfo = { ...land, ground: 'water' }, water = tileText(sea, TOWN);
    for (const beach of BEACH_SCENES) {
      const { title, note, lines, ...rest } = tileText(sea, TOWN, undefined, beach);
      expect({ ...rest, lines: lines.slice(1) }).toEqual({ checks: null, facts: water.facts, lines: water.lines });
      expect(title).not.toBe('Water');
      expect(note).toBe('Water. Tile 29, 38');
      expect(lines[0].tone).toBe('plain');
    }
    expect(tileText(sea, TOWN, undefined, 'snowman')).toMatchObject({ title: 'Snowman', lines: [{ text: 'Will be water in spring.' }, {}] });
    expect(tileText(land, TOWN, undefined, 'snowman'), 'dry land that was selected just after').toEqual(tileText(land, TOWN));
  });

  it('says of a harbour what it gives, and what it still needs', () => {
    const at = (connected: boolean, ships: boolean | 'dry') => tileText({ ...land, structure: { type: 'harbour', connected, rail: null, subway: null, bus: null, plant: null, ships, visitors: null } }, 3).lines.map(({ text }) => text);
    const gives = 'Within 10 tiles fully grown industry can grow denser on ordinary demand.';
    expect(at(true, true)).toEqual([gives]);
    expect(at(true, false)).toEqual(['No ship can reach it, so it does nothing. Open a way for them to the edge of the map, three tiles wide.', gives]);
    expect(at(true, 'dry')).toEqual(['The sea has gone. The captain is still waiting. No ship can reach it, so it does nothing. Open a way for them to the edge of the map, three tiles wide.', gives]);
    expect(at(false, true)).toContain('Not connected. Put a road next to it.');
  });

  it('says of a ferry terminal who comes, and what they spend once it works', () => {
    const at = (visitors: number | null) => tileText({ ...land, structure: { type: 'ferry_terminal', connected: true, rail: null, subway: null, bus: null, plant: null, ships: visitors !== null, visitors } }, 3);
    expect(at(1230)).toMatchObject({
      title: 'Ferry Terminal',
      lines: [{ tone: 'plain', text: 'Ferries bring visitors, and now and then a cruise ship does. Every month they spend 3 for each job in shops with power within 10 tiles. A shop near two terminals counts once.' }],
      facts: [{ label: 'Visitors spend', value: '1,230 a month' }, { label: 'Upkeep', value: '500 a month' }],
    });
    expect(at(null).facts).toEqual([{ label: 'Upkeep', value: '500 a month' }]);
    expect(at(null).lines[0].text).toMatch(/^No ship can reach it/);
  });

  it('says of a station whether rail or the subway joins it, once there is another one', () => {
    const at = (rail: NonNullable<TileInfo['structure']>['rail'], subway: NonNullable<TileInfo['structure']>['subway'] = null, bus: NonNullable<TileInfo['structure']>['bus'] = null) => {
      const { lines, facts } = tileText({ ...land, structure: { type: 'central_station', connected: true, rail, subway, bus, plant: null, ships: null, visitors: null } }, 3);
      return { more: lines.slice(1), facts };
    };
    const upkeep = { label: 'Upkeep', value: '600 a month' };
    expect(at({ joined: false, riders: 0, others: false, across: false })).toEqual({ more: [], facts: [upkeep] });
    expect(at({ joined: false, riders: 0, others: true, across: false })).toEqual({
      more: [{ tone: 'plain', text: 'Join it to another station with Rail: people who live near one and work near the other take the train.' }],
      facts: [upkeep],
    });
    expect(at({ joined: true, riders: 1240, others: true, across: false })).toEqual({
      more: [{ tone: 'good', text: 'Joined by rail.' }],
      facts: [{ label: 'Take the train here', value: '1,240' }, upkeep],
    });
    // The shortest railway in the world.
    expect(at({ joined: true, riders: 80, others: true, across: true }).more).toEqual([{ tone: 'good', text: 'Joined by rail. The next stop is across the street.' }]);
    // Whoever has the subway needs no hint about Rail.
    expect(at({ joined: false, riders: 0, others: true, across: false }, { riders: 1310 })).toEqual({
      more: [{ tone: 'good', text: 'Joined by subway.' }],
      facts: [{ label: 'Take the subway here', value: '1,310' }, upkeep],
    });
    expect(at({ joined: true, riders: 1240, others: true, across: false }, { riders: 0 })).toEqual({
      more: [{ tone: 'good', text: 'Joined by rail and subway.' }],
      facts: [{ label: 'Take the train here', value: '1,240' }, { label: 'Take the subway here', value: '0' }, upkeep],
    });
    // A bus stop is worth a word where people could change, and its name once it stands.
    expect(at({ joined: true, riders: 1240, others: true, across: false }, null, { stops: 0, changes: 0 })).toEqual({
      more: [{ tone: 'good', text: 'Joined by rail.' }, { tone: 'plain', text: 'A bus stop beside it brings people from farther out.' }],
      facts: [{ label: 'Take the train here', value: '1,240' }, upkeep],
    });
    expect(at({ joined: true, riders: 1240, others: true, across: false }, { riders: 0 }, { stops: 2, changes: 85 })).toEqual({
      more: [{ tone: 'good', text: 'Joined by rail, subway and bus.' }],
      facts: [{ label: 'Take the train here', value: '1,240' }, { label: 'Take the subway here', value: '0' }, { label: 'Change here', value: '85' }, upkeep],
    });
  });

  it('says what a plant makes and what the city uses of all of them', () => {
    const plant = { output: 400, city: { need: 1372, supply: 1600 } };
    expect(tileText({ ...land, structure: { type: 'power_plant', connected: true, rail: null, subway: null, bus: null, plant, ships: null, visitors: null } }, 3).facts).toEqual([
      { label: 'Makes', value: '400 MW' }, { label: 'City uses', value: '1,372 of 1,600 MW' }, { label: 'Upkeep', value: '200 a month' },
    ]);
  });

  it('quotes the reach of each structure', () => {
    const effect = (type: StructureType, milestone = 3) => tileText({ ...land, structure: { type, connected: true, rail: null, subway: null, bus: null, plant: null, ships: null, visitors: null } }, milestone).lines[0].text;
    expect(effect('power_plant')).toBe('Powers buildings beside every road connected to it. Homes within 4 tiles lose land value, most right beside it.');
    expect(effect('nuclear_plant')).toMatch(/ Homes within 8 tiles lose land value, most right beside it\.$/);
    expect(effect('solar_farm')).toBe('Powers buildings beside every road connected to it.');
    expect(effect('wind_turbine')).toMatch(/ The higher it stands, the more it makes\.$/);
    expect(effect('water_tower')).toBe('Brings water to buildings beside every road connected to it.');
    for (const type of ['police_station', 'fire_station', 'hospital', 'school'] as const) expect(effect(type), type).toBe('Buildings need 25% cover from it to grow. Cover runs along roads and fades: it is enough up to 18 tiles away.');
    expect(effect('hospital', 4)).toMatch(/enough up to 27 tiles away\.$/);
    expect(effect('park')).toBe('Raises land value within 4 tiles, most right beside it. Buildings need high land value for levels 4 and 5.');
    expect(tileText({ ...land, parkRadius: 6, structure: { type: 'park', connected: true, rail: null, subway: null, bus: null, plant: null, ships: null, visitors: null } }, 4).lines[0].text).toMatch(/^Raises land value within 6 tiles,/);
    expect(effect('central_station')).toBe('Within 8 tiles it halves traffic and fully grown buildings can grow denser on ordinary demand, shops on 3 by 2 tiles or more even into skyscrapers. It also raises land value there like a park.');
  });
});
