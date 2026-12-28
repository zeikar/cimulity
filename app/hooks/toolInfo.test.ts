import { describe, expect, it, vi } from 'vitest';
import { TOOL_GROUPS, TOOL_INFO, formatNumber, percentDown, serviceReach, shortPrice, toolLabel } from './toolInfo';
import type { ToolCity } from './toolInfo';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from '@/game/core/ServiceCoverageMap';
import { SUBWAY_FROM, requiredMilestone } from '@/game/core/milestones';
import { isLandmark, isStructureType } from '@/game/core/StructureMap';
import { TileType, createTile } from '@/game/core/Tile';
import { World } from '@/game/core/World';
import { coast } from '@/game/core/testCoast';
import { planAction, executeClick, executeDrag, tickUpdate } from '@/game/engine';
import { Tool } from '@/game/tools';

const NEW = { centralStations: 0, milestone: 0, population: 0, landmarks: [], landmarkProgress: { skyscraperJobs: 0, parkResidents: 0 }, subwayEntrances: 0, railRiders: 0 };

describe('TOOL_INFO', () => {
  it('has every tool in one group, and a name of its own for each', () => {
    expect(TOOL_GROUPS.map(({ name }) => name)).toEqual(['Select', 'Road', 'Zones', 'Power', 'Buildings', 'Transit', 'Terrain', 'Bulldoze']);
    expect(TOOL_GROUPS.find(({ name }) => name === 'Transit')!.tools).toEqual([Tool.BUS_STOP, Tool.RAIL, Tool.SUBWAY, Tool.HARBOUR, Tool.FERRY_TERMINAL, Tool.AIRPORT]);
    const tools = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(tools).toEqual(Object.keys(TOOL_INFO));
    expect([...tools].sort()).toEqual(Object.values(Tool).sort());
    expect(new Set(tools.map((tool) => TOOL_INFO[tool].name)).size).toBe(tools.length);
  });

  it('quotes the price one click really costs', () => {
    for (const tool of Object.values(Tool)) {
      // No click builds a landmark that is not earned; landmarks.test.ts compares its price.
      if (tool === Tool.SELECT || tool === Tool.BULLDOZE || isLandmark(tool)) continue;
      const world = tool === Tool.HARBOUR || tool === Tool.FERRY_TERMINAL ? coast(12, 5) : new World(8, 8, { regenerate: false });
      const milestone = Math.max(3, isStructureType(tool) ? requiredMilestone(tool) : tool === Tool.SUBWAY ? SUBWAY_FROM : 0);
      world.setMilestone(milestone);
      // One tile of track is built only where it adds to a line.
      if (tool === Tool.RAIL) world.getRails().set(1, 2, true);
      if (tool === Tool.BUS_STOP || tool === Tool.SUBWAY) world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD));
      const { cost, changes } = planAction(tool, { x: 2, y: 2 }, { x: 2, y: 2 }, world);
      // Level changes nothing on this flat map.
      if (tool !== Tool.TERRAIN_LEVEL) expect(cost / changes, tool).toBe(TOOL_INFO[tool].cost({ ...NEW, milestone }));
    }
  });

  it.each([
    [0, 0, 20],
    [2, 799, 20],
    [2, 800, 60],
    [2, 2500, 150],
    [3, 800, 60],
    // A city that shrank keeps the price of its tier.
    [3, 300, 60],
    [5, 8000, 300],
  ])('prices land at tier %i with %i people at %i a tile: on the toolbar, in the plan and in what is paid', (milestone, population, price) => {
    const world = new World(8, 8, { regenerate: false });
    vi.spyOn(world, 'getPopulation').mockReturnValue(population);
    world.setMilestone(milestone);
    const start = { x: 2, y: 2 };
    // Level gets something to do because its drag goes further than the one of Raise.
    for (const [tool, x] of [[Tool.TERRAIN_UP, 3], [Tool.TERRAIN_LEVEL, 5], [Tool.TERRAIN_DOWN, 5]] as const) {
      world.setMoney(10_000);
      const quoted = TOOL_INFO[tool].cost(tickUpdate(world));
      expect(shortPrice(quoted)).toBe(String(price));
      const { cost } = planAction(tool, start, { x, y: 2 }, world);
      const { changedTiles } = executeDrag(tool, start, { x, y: 2 }, world);
      expect(changedTiles.length).toBeGreaterThan(0);
      expect(cost).toBe(quoted * changedTiles.length);
      expect(10_000 - world.getMoney()).toBe(cost);
    }
  });

  it('quotes the price of the next Central Station, however many stand', () => {
    const world = new World(16, 4, { regenerate: false });
    world.setMilestone(3);
    world.setMoney(10_000_000);
    const prices = [0, 1, 2, 3, 4, 5].map((centralStations) => {
      const at = { x: 2 * centralStations, y: 0 };
      const cost = TOOL_INFO[Tool.CENTRAL_STATION].cost({ ...NEW, centralStations });
      expect(planAction(Tool.CENTRAL_STATION, at, at, world).cost).toBe(cost);
      executeClick(Tool.CENTRAL_STATION, at, world);
      return cost;
    });
    expect(prices).toEqual([4000, 12_000, 36_000, 108_000, 324_000, 972_000]);
    expect(prices.map(shortPrice)).toEqual(['4,000', '12K', '36K', '108K', '324K', '972K']);
    expect([5, 2_187_000].map(shortPrice)).toEqual(['5', '2.2M']);
  });

  it.each([
    [Tool.ROAD, '10 a tile, 100 over water. Drag a street; it carries power, water and services.'],
    [Tool.BUS_STOP, '500, then 100 a month. One near homes, one near jobs, 6 to 12 tiles apart by road.'],
    [Tool.RAIL, '500 a tile, then 15 a month. Drag from one Central Station to another. It runs above roads, water and hills.'],
    [Tool.SUBWAY, '20,000 and 3,000 a tile of tunnel, then 500 a month. One near homes, one near jobs. It takes people off the roads.'],
    [Tool.ZONE_RESIDENTIAL, '5 a tile. People live here. Drag to fill a block. Needs a road and power.'],
    [Tool.ZONE_COMMERCIAL, '5 a tile. Jobs. Homes within 4 tiles gain land value. Needs a road and power.'],
    [Tool.ZONE_INDUSTRIAL, '5 a tile. Jobs. Homes within 4 tiles lose land value. Needs a road and power.'],
    [Tool.POWER_PLANT, '1,000, then 200 a month. Makes 400 MW for 4,000 people. Homes within 4 tiles lose land value.'],
    [Tool.WIND_TURBINE, '500, then 20 a month. Makes 20 MW by the sea, 90 on the highest hill. Homes do not mind it.'],
    [Tool.SOLAR_FARM, '4,000, then 150 a month. Makes 240 MW for 2,400 people. Homes do not mind it.'],
    [Tool.NUCLEAR_PLANT, '40,000, then 1,500 a month. Makes 2,000 MW for 20,000 people. Homes within 8 tiles lose land value.'],
    [Tool.FUSION_PLANT, '400,000, then 4,000 a month. Makes 10,000 MW for 100,000 people. Homes do not mind it.'],
    [Tool.SCHOOL, '800, then 160 a month. Buildings need it to grow past level 1. Reaches 18 tiles along the road.'],
    [Tool.PARK, '100, then 20 a month. Raises land value within 4 tiles.'],
    [Tool.CENTRAL_STATION, '4,000, then 600 a month. Halves traffic within 8 tiles. Fully grown buildings there can grow denser.'],
    [Tool.BOTANICAL_GARDEN, '400,000. Parks then reach 6 tiles instead of 4.'],
    [Tool.SKY_TOWER, '400,000. Buildings within 12 tiles can grow denser.'],
    [Tool.TERRAIN_UP, '20 a tile that changes. Lifts the ground one step.'],
    [Tool.TERRAIN_DOWN, '20 a tile that changes. Digs the ground one step. At sea level it becomes water.'],
    [Tool.TERRAIN_LEVEL, '20 a tile that changes. Drag from the height you want.'],
    [Tool.BULLDOZE, '2 a tile, or 2 for a whole placed building. Works without money too.'],
  ])('%s: %s', (tool, description) => {
    expect(TOOL_INFO[tool].description(NEW)).toBe(description);
  });

  it('counts the landmarks that stand, in their price and in the reach of a park', () => {
    const city = { ...NEW, landmarks: ['botanical_garden'] as const };
    expect(TOOL_INFO[Tool.SKY_TOWER].description(city)).toBe('800,000. Buildings within 12 tiles can grow denser.');
    expect(shortPrice(TOOL_INFO[Tool.SKY_TOWER].cost(city))).toBe('800K');
    expect(TOOL_INFO[Tool.PARK].description(city)).toBe('100, then 20 a month. Raises land value within 6 tiles.');
  });

  it.each([[3, 'City', 18], [4, 'Metropolis', 27], [5, 'Megacity', 27]])('states the service reach that a straight road gives, tier %i (%s): %i', (milestone, _, reach) => {
    const world = new World(32, 8, { regenerate: false });
    world.setMilestone(milestone);
    executeClick(Tool.POLICE_STATION, { x: 0, y: 2 }, world);
    executeDrag(Tool.ROAD, { x: 2, y: 2 }, { x: 31, y: 2 }, world);
    // Steps along the road from its first tile, which touches the station, in the row beside it.
    let steps = 0;
    while (world.getServiceCoverageMap().getCoverage(2 + steps + 1, 3) >= SERVICE_COVERAGE_THRESHOLD_RAW) steps++;
    expect([serviceReach(milestone), steps]).toEqual([reach, reach]);
    expect(TOOL_INFO[Tool.SCHOOL].description({ ...NEW, milestone })).toContain(`Reaches ${reach} tiles along the road.`);
  });
});

describe('toolLabel', () => {
  it('says the price, the upkeep and the lock', () => {
    expect(toolLabel(Tool.SELECT, NEW, null)).toBe('Select');
    expect(toolLabel(Tool.ZONE_COMMERCIAL, NEW, null)).toBe('Commercial, 5');
    expect(toolLabel(Tool.TERRAIN_UP, NEW, null)).toBe('Raise, 20');
    expect(toolLabel(Tool.POLICE_STATION, NEW, null)).toBe('Police, 800, then 160 a month');
    expect(toolLabel(Tool.BUS_STOP, NEW, 'Town')).toBe('Bus Stop, 500, then 100 a month, unlocks at Town');
    expect(toolLabel(Tool.SUBWAY, NEW, 'Metropolis')).toBe('Subway, 20,000, then 500 a month, unlocks at Metropolis');
    expect(toolLabel(Tool.RAIL, NEW, null)).toBe('Rail, 500 a tile, then 15 a month');
    expect(toolLabel(Tool.POLICE_STATION, NEW, 'Village')).toBe('Police, 800, then 160 a month, unlocks at Village');
    expect(toolLabel(Tool.CENTRAL_STATION, { ...NEW, centralStations: 4 }, null)).toBe('Central Station, 324,000, then 600 a month');
  });

  it('has a name for every button of the long rows that fits nine of them side by side on a phone 360 px wide', () => {
    const names = TOOL_GROUPS.filter(({ name }) => ['Buildings', 'Power', 'Transit'].includes(name)).flatMap(({ tools }) => tools.map((tool) => TOOL_INFO[tool])).map(({ name, short = name, tight = short }) => tight);
    expect(names.filter((name) => name.length > 8)).toEqual([]);
  });

  it('names no price of a landmark that stands, but the double price of the other one', () => {
    const city: ToolCity = { ...NEW, milestone: 4, landmarks: ['botanical_garden'] };
    expect(toolLabel(Tool.BOTANICAL_GARDEN, city, null)).toBe('Botanical Garden, stands already');
    expect(toolLabel(Tool.SKY_TOWER, city, null)).toBe('Sky Tower, 800,000');
  });
});

describe('formatNumber', () => {
  it('groups thousands and drops fractions', () => {
    expect([0, 999, 1000, 289752.4, -1234].map(formatNumber)).toEqual(['0', '999', '1,000', '289,752', '-1,234']);
  });
});

describe('percentDown', () => {
  it('never shows a threshold as passed that is not', () => {
    expect([0, 0.746, 0.7499, 0.75, 1].map(percentDown)).toEqual(['0%', '74%', '74%', '75%', '100%']);
  });
});
