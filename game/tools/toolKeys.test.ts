import { describe, expect, it } from 'vitest';
import { Tool } from './Tool';
import { toolForKey } from './toolKeys';

describe('toolForKey', () => {
  it('goes round the harbours, which all come with City, and from Metropolis on the airport', () => {
    expect(toolForKey(Tool.ROAD, Tool.HARBOUR, 3)).toBe(Tool.HARBOUR);
    expect(toolForKey(Tool.HARBOUR, Tool.HARBOUR, 3)).toBe(Tool.FERRY_TERMINAL);
    expect(toolForKey(Tool.FERRY_TERMINAL, Tool.FERRY_TERMINAL, 3)).toBe(Tool.HARBOUR);
    expect(toolForKey(Tool.FERRY_TERMINAL, Tool.FERRY_TERMINAL, 4)).toBe(Tool.AIRPORT);
    expect(toolForKey(Tool.AIRPORT, Tool.AIRPORT, 4)).toBe(Tool.HARBOUR);
    // It stays in hand, with the sentence that says when it unlocks.
    expect(toolForKey(Tool.HARBOUR, Tool.HARBOUR, 0)).toBe(Tool.HARBOUR);
  });

  it('takes the plant used last, and then one unlocked plant after the other', () => {
    expect(toolForKey(Tool.ROAD, Tool.SOLAR_FARM, 3)).toBe(Tool.SOLAR_FARM);
    const round = (milestone: number) => {
      const seen = [Tool.POWER_PLANT];
      while (seen.length < 7) seen.push(toolForKey(seen[seen.length - 1], Tool.WIND_TURBINE, milestone));
      return seen;
    };
    expect(new Set(round(0))).toEqual(new Set([Tool.POWER_PLANT]));
    const { POWER_PLANT, WIND_TURBINE, SOLAR_FARM, NUCLEAR_PLANT, FUSION_PLANT } = Tool;
    expect(round(3)).toEqual([POWER_PLANT, WIND_TURBINE, SOLAR_FARM, POWER_PLANT, WIND_TURBINE, SOLAR_FARM, POWER_PLANT]);
    expect(round(5)).toEqual([POWER_PLANT, WIND_TURBINE, SOLAR_FARM, NUCLEAR_PLANT, FUSION_PLANT, POWER_PLANT, WIND_TURBINE]);
  });
});
