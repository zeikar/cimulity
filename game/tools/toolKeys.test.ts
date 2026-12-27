import { describe, expect, it } from 'vitest';
import { Tool } from './Tool';
import { plantForKey } from './toolKeys';

describe('plantForKey', () => {
  it('takes the plant used last, and then one unlocked plant after the other', () => {
    expect(plantForKey(Tool.ROAD, Tool.SOLAR_FARM, 3)).toBe(Tool.SOLAR_FARM);
    const round = (milestone: number) => {
      const seen = [Tool.POWER_PLANT];
      while (seen.length < 8) seen.push(plantForKey(seen[seen.length - 1], Tool.WIND_TURBINE, milestone));
      return seen;
    };
    expect(new Set(round(0))).toEqual(new Set([Tool.POWER_PLANT]));
    const { POWER_PLANT, WIND_TURBINE, SOLAR_FARM, HYDRO_DAM, NUCLEAR_PLANT, FUSION_PLANT } = Tool;
    expect(round(3)).toEqual([POWER_PLANT, WIND_TURBINE, SOLAR_FARM, HYDRO_DAM, POWER_PLANT, WIND_TURBINE, SOLAR_FARM, HYDRO_DAM]);
    expect(round(5)).toEqual([POWER_PLANT, WIND_TURBINE, SOLAR_FARM, HYDRO_DAM, NUCLEAR_PLANT, FUSION_PLANT, POWER_PLANT, WIND_TURBINE]);
  });
});
