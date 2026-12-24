import { describe, expect, it, vi } from 'vitest';
import { TOOL_GROUPS, TOOL_INFO, formatNumber, percentDown, serviceReach, shortPrice, toolLabel } from './toolInfo';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from '@/game/core/ServiceCoverageMap';
import { World } from '@/game/core/World';
import { planAction, executeClick, executeDrag, tickUpdate } from '@/game/engine';
import { Tool } from '@/game/tools';

const NEW = { centralStations: 0, milestone: 0, population: 0 };

describe('TOOL_INFO', () => {
  it('has every tool in one group, and a name of its own for each', () => {
    expect(TOOL_GROUPS.map(({ name }) => name)).toEqual(['Select', 'Road', 'Zones', 'Buildings', 'Terrain', 'Bulldoze']);
    const tools = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(tools).toEqual(Object.keys(TOOL_INFO));
    expect([...tools].sort()).toEqual(Object.values(Tool).sort());
    expect(new Set(tools.map((tool) => TOOL_INFO[tool].name)).size).toBe(18);
  });

  it('quotes the price one click really costs', () => {
    for (const tool of Object.values(Tool)) {
      if (tool === Tool.SELECT || tool === Tool.BULLDOZE) continue;
      const world = new World(8, 8, { regenerate: false });
      world.setMilestone(3);
      const { cost, changes } = planAction(tool, { x: 2, y: 2 }, { x: 2, y: 2 }, world);
      // Level changes nothing on this flat map.
      if (tool !== Tool.TERRAIN_LEVEL) expect(cost / changes, tool).toBe(TOOL_INFO[tool].cost({ ...NEW, milestone: 3 }));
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
    expect(prices).toEqual([3000, 9000, 27_000, 81_000, 243_000, 729_000]);
    expect(prices.map(shortPrice)).toEqual(['3,000', '9,000', '27,000', '81,000', '243K', '729K']);
    expect([5, 2_187_000].map(shortPrice)).toEqual(['5', '2.2M']);
  });

  it.each([
    [Tool.ROAD, '10 a tile, then 2 a month. Carries power, water and services.'],
    [Tool.RAIL, '500 a tile, then 15 a month. Drag from one Central Station to another, above roads, water and hills.'],
    [Tool.ZONE_RESIDENTIAL, '5 a tile. People live here. Needs a road and power.'],
    [Tool.ZONE_COMMERCIAL, '5 a tile. Shops and jobs. Raises the land value of homes within 4 tiles. Needs a road and power.'],
    [Tool.ZONE_INDUSTRIAL, '5 a tile. Jobs. Fine on cheap land. Homes within 4 tiles lose land value. Needs a road and power.'],
    [Tool.POWER_PLANT, '1,000, then 200 a month. Powers buildings beside its roads.'],
    [Tool.SCHOOL, '800, then 160 a month. Buildings need it to grow past level 1. Reaches 18 tiles beside the road, and 12 in the row behind.'],
    [Tool.PARK, '100, then 20 a month. Raises land value within 4 tiles.'],
    [Tool.CENTRAL_STATION, '3,000, then 600 a month. Halves traffic within 8 tiles. Fully grown buildings there can grow denser.'],
    [Tool.TERRAIN_UP, '20 a tile that changes. Lifts the ground one step.'],
    [Tool.TERRAIN_DOWN, '20 a tile that changes. Digs the ground one step; at sea level it becomes water.'],
    [Tool.TERRAIN_LEVEL, '20 a tile that changes. Drag from the height you want, also from a road.'],
    [Tool.BULLDOZE, '2 a tile, or 2 for a whole placed building. Works without money too.'],
  ])('%s: %s', (tool, description) => {
    expect(TOOL_INFO[tool].description(NEW)).toBe(description);
  });

  it.each([[3, 'City', 18, 12], [4, 'Metropolis', 27, 18], [5, 'Megacity', 27, 18]])('states the service reach that a straight road gives, tier %i (%s): %i and %i', (milestone, _, besideRoad, secondRow) => {
    const world = new World(32, 8, { regenerate: false });
    world.setMilestone(milestone);
    executeClick(Tool.POLICE_STATION, { x: 0, y: 2 }, world);
    executeDrag(Tool.ROAD, { x: 2, y: 2 }, { x: 31, y: 2 }, world);
    // Steps along the road from its first tile, which touches the station.
    const reach = (y: number) => {
      let steps = 0;
      while (world.getServiceCoverageMap().getCoverage(2 + steps + 1, y) >= SERVICE_COVERAGE_THRESHOLD_RAW) steps++;
      return steps;
    };
    expect(serviceReach(milestone)).toEqual({ besideRoad, secondRow });
    expect([reach(3), reach(4)]).toEqual([besideRoad, secondRow]);
    expect(TOOL_INFO[Tool.SCHOOL].description({ ...NEW, milestone })).toContain(`Reaches ${besideRoad} tiles beside the road, and ${secondRow} in the row behind.`);
  });
});

describe('toolLabel', () => {
  it('says the price, the upkeep and the lock', () => {
    expect(toolLabel(Tool.SELECT, NEW, null)).toBe('Select');
    expect(toolLabel(Tool.ZONE_COMMERCIAL, NEW, null)).toBe('Commercial, 5');
    expect(toolLabel(Tool.TERRAIN_UP, NEW, null)).toBe('Raise, 20');
    expect(toolLabel(Tool.POLICE_STATION, NEW, null)).toBe('Police, 800, then 160 a month');
    expect(toolLabel(Tool.POLICE_STATION, NEW, 'Village')).toBe('Police, 800, then 160 a month, unlocks at Village');
    expect(toolLabel(Tool.CENTRAL_STATION, { ...NEW, centralStations: 4 }, null)).toBe('Central Station, 243,000, then 600 a month');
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
