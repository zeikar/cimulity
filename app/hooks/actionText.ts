// actionText: every sentence about the tool in hand and what it would do. Pure, so the wording stays under test.

import { Tool } from '@/game/tools';
import { TOOL_INFO, priceText } from './toolInfo';

export interface StripText {
  tone: 'plain' | 'warn';
  /** Begins with the name of the tool, which the strip sets in bold. */
  text: string;
}

/** The strip above the toolbar, or null for Select, which has none. `lockedText` is from lockedToolMessage. */
export function stripText(tool: Tool, lockedText: string | null): StripText | null {
  if (tool === Tool.SELECT) return null;
  const { name, cost, upkeep, description } = TOOL_INFO[tool];
  if (lockedText !== null) return { tone: 'warn', text: `${lockedText} Costs ${priceText(cost, upkeep)}.` };
  return { tone: 'plain', text: `${name} ${description}` };
}

/** For a finger, which builds with some tools and moves the map with others; null for those. */
export function touchHint(tool: Tool): string | null {
  const { group } = TOOL_INFO[tool];
  if (group === 'Select' || group === 'Buildings') return null;
  return `${group === 'Bulldoze' ? 'Drag clears a box. ' : ''}Two fingers move the map.`;
}
