import { describe, expect, it } from 'vitest';
import { stripText, touchHint } from './actionText';
import { TOOL_INFO } from './toolInfo';
import { Tool } from '@/game/tools';

const TOOLS = Object.values(Tool).filter((tool) => tool !== Tool.SELECT);

describe('stripText', () => {
  it('has nothing to say about Select', () => {
    expect(stripText(Tool.SELECT, null)).toBeNull();
  });

  it('names and describes every other tool', () => {
    for (const tool of TOOLS) expect(stripText(tool, null)).toEqual({ tone: 'plain', text: `${TOOL_INFO[tool].name} ${TOOL_INFO[tool].description}` });
    expect(stripText(Tool.ROAD, null)?.text).toBe('Road 10 a tile, then 2 a month. Carries power, water and services.');
  });

  it('says of a locked tool what unlocks it and what it will cost', () => {
    expect(stripText(Tool.POLICE_STATION, 'Police unlocks at Village: population 35 / 60.')).toEqual({
      tone: 'warn',
      text: 'Police unlocks at Village: population 35 / 60. Costs 800, then 160 a month.',
    });
  });
});

describe('touchHint', () => {
  it('names the two-finger move for the tools that build by dragging', () => {
    expect(TOOLS.filter((tool) => touchHint(tool) === null).every((tool) => TOOL_INFO[tool].group === 'Buildings')).toBe(true);
    expect(touchHint(Tool.SELECT)).toBeNull();
    expect(touchHint(Tool.TERRAIN_UP)).toBe('Two fingers move the map.');
    expect(touchHint(Tool.BULLDOZE)).toBe('Drag clears a box. Two fingers move the map.');
  });
});
