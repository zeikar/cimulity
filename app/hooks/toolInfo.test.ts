import { describe, expect, it } from 'vitest';
import { SERVICE_REACH, TOOL_GROUPS, TOOL_INFO, formatNumber, toolLabel } from './toolInfo';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from '@/game/core/ServiceCoverageMap';
import { World } from '@/game/core/World';
import { planAction, executeClick, executeDrag } from '@/game/engine';
import { Tool } from '@/game/tools';

describe('TOOL_INFO', () => {
  it('has every tool in one group, and a name of its own for each', () => {
    expect(TOOL_GROUPS.map(({ name }) => name)).toEqual(['Select', 'Road', 'Zones', 'Buildings', 'Terrain', 'Bulldoze']);
    const tools = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(tools).toEqual(Object.keys(TOOL_INFO));
    expect([...tools].sort()).toEqual(Object.values(Tool).sort());
    expect(new Set(tools.map((tool) => TOOL_INFO[tool].name)).size).toBe(17);
  });

  it('quotes the price one click really costs', () => {
    for (const tool of Object.values(Tool)) {
      if (tool === Tool.SELECT || tool === Tool.BULLDOZE) continue;
      const world = new World(8, 8, { regenerate: false });
      world.setMilestone(3);
      expect(planAction(tool, { x: 2, y: 2 }, { x: 2, y: 2 }, world).cost, tool).toBe(TOOL_INFO[tool].cost);
    }
  });

  it.each([
    [Tool.ROAD, '10 a tile, then 2 a month. Carries power, water and services.'],
    [Tool.ZONE_INDUSTRIAL, '5 a tile. Jobs. Needs a road and power.'],
    [Tool.POWER_PLANT, '1,000, then 200 a month. Powers buildings beside its roads.'],
    [Tool.SCHOOL, '800, then 160 a month. Buildings need it to grow past level 1. Reaches 18 tiles along roads.'],
    [Tool.PARK, '100, then 20 a month. Raises land value within 4 tiles.'],
    [Tool.CENTRAL_STATION, '3,000, then 600 a month. Fully grown buildings within 8 tiles can grow denser.'],
    [Tool.TERRAIN_LEVEL, 'Free. Drag from the height you want.'],
    [Tool.BULLDOZE, '2 a tile, or 2 for a whole placed building. Works without money too.'],
  ])('%s: %s', (tool, description) => {
    expect(TOOL_INFO[tool].description).toBe(description);
  });

  it('states the service reach that a straight road gives', () => {
    const world = new World(32, 8, { regenerate: false });
    world.setMilestone(3);
    executeClick(Tool.POLICE_STATION, { x: 0, y: 2 }, world);
    executeDrag(Tool.ROAD, { x: 2, y: 2 }, { x: 31, y: 2 }, world);
    // Steps along the road from its first tile, which touches the station.
    const reach = (y: number) => {
      let steps = 0;
      while (world.getServiceCoverageMap().getCoverage(2 + steps + 1, y) >= SERVICE_COVERAGE_THRESHOLD_RAW) steps++;
      return steps;
    };
    expect(reach(3)).toBe(SERVICE_REACH.besideRoad);
    expect(reach(4)).toBe(SERVICE_REACH.secondRow);
  });
});

describe('toolLabel', () => {
  it('says the price, the upkeep and the lock', () => {
    expect(toolLabel(Tool.SELECT, null)).toBe('Select');
    expect(toolLabel(Tool.ZONE_COMMERCIAL, null)).toBe('Commercial, 5');
    expect(toolLabel(Tool.TERRAIN_UP, null)).toBe('Raise, free');
    expect(toolLabel(Tool.POLICE_STATION, null)).toBe('Police, 800, then 160 a month');
    expect(toolLabel(Tool.POLICE_STATION, 'Village')).toBe('Police, 800, then 160 a month, unlocks at Village');
  });
});

describe('formatNumber', () => {
  it('groups thousands and drops fractions', () => {
    expect([0, 999, 1000, 289752.4, -1234].map(formatNumber)).toEqual(['0', '999', '1,000', '289,752', '-1,234']);
  });
});
