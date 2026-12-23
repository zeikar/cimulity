/**
 * Toolbar component for tool selection
 */

import { Tool, ToolCategory, TOOL_CATEGORY, CATEGORY_ORDER } from '@/game/tools';
import { toolLockedUntil } from '@/app/hooks/milestoneStatus';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import { BUTTON, ON } from './ui';

export interface ToolbarProps {
  currentTool: Tool;
  onToolChange: (tool: Tool) => void;
  /** Current population tier; tools of a later one are dimmed but stay selectable. */
  milestone: number;
}

const SHORTCUTS: Record<Tool, string> = {
  [Tool.SELECT]: 'S',
  [Tool.ROAD]: 'T',
  [Tool.BULLDOZE]: 'B',
  [Tool.ZONE_RESIDENTIAL]: 'Q',
  [Tool.ZONE_COMMERCIAL]: 'W',
  [Tool.ZONE_INDUSTRIAL]: 'E',
  [Tool.POWER_PLANT]: 'P',
  // 'A' (aqua) is used — 'W' is already Commercial; see KeyboardHandler.ts.
  [Tool.WATER_TOWER]: 'A',
  [Tool.POLICE_STATION]: 'C',
  [Tool.FIRE_STATION]: 'D',
  [Tool.HOSPITAL]: 'H',
  [Tool.SCHOOL]: 'L',
  [Tool.PARK]: 'K',
  [Tool.CENTRAL_STATION]: 'N',
  [Tool.TERRAIN_UP]: 'R',
  [Tool.TERRAIN_DOWN]: 'F',
  [Tool.TERRAIN_LEVEL]: 'G',
};

const CATEGORY_LABELS: Record<ToolCategory, string> = {
  [ToolCategory.CURSOR]: 'Cursor',
  [ToolCategory.TERRAIN]: 'Terrain',
  [ToolCategory.BUILD]: 'Build',
  [ToolCategory.ZONE]: 'Zone',
  [ToolCategory.POWER]: 'Power',
  [ToolCategory.WATER]: 'Water',
  [ToolCategory.POLICE]: 'Police',
  [ToolCategory.FIRE]: 'Fire',
  [ToolCategory.HOSPITAL]: 'Hospital',
  [ToolCategory.SCHOOL]: 'School',
  [ToolCategory.PARK]: 'Park',
  [ToolCategory.TRANSIT]: 'Transit',
  [ToolCategory.DEMOLISH]: 'Demolish',
};

const TOOL_GROUPS = CATEGORY_ORDER.map(cat => ({
  category: cat,
  label: CATEGORY_LABELS[cat],
  tools: (Object.values(Tool) as Tool[]).filter(t => TOOL_CATEGORY[t] === cat),
}));

export function Toolbar({ currentTool, onToolChange, milestone }: ToolbarProps) {
  return (
    <div role="toolbar" aria-label="Tools" className="pointer-events-auto flex max-h-[45dvh] max-w-full flex-wrap items-center gap-1 overflow-y-auto rounded-md bg-panel p-1">
      {TOOL_GROUPS.map(({ label, tools }) => (
        <div key={label} className="flex flex-wrap items-center gap-1">
          <span className="px-1 text-[12px] text-dim">{label}</span>
          {tools.map((tool) => {
            const { name } = TOOL_INFO[tool];
            const lockedUntil = toolLockedUntil(tool, milestone);
            const selected = currentTool === tool;
            // Amber, not the usual green: a locked tool is held, but it cannot build.
            const look = !selected ? (lockedUntil === null ? '' : 'text-dim') : lockedUntil === null ? ON : 'border-warn! bg-held! font-bold';
            return (
              <button
                key={tool}
                className={`${BUTTON} h-11 px-2.5 whitespace-nowrap lg:h-9 ${look}`}
                aria-pressed={selected}
                title={lockedUntil === null ? `${name} (${SHORTCUTS[tool]})` : `${name} (${SHORTCUTS[tool]}): unlocks at ${lockedUntil}`}
                onClick={() => onToolChange(tool)}
              >
                {name} <span className={`text-[12px] ${selected ? '' : 'text-dim'}`}>{SHORTCUTS[tool]}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
