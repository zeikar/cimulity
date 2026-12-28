/**
 * All tools in one row, and a landmark's from when it is earned until it stands. The plants have one button there, for the one
 * last used, and a row of their own above it while one is in hand; what carries people and goods the same, once there is more than one. A window too narrow for them with
 * their names (under 70rem) shows the groups as buttons, and the tools of the open group beside or above them. The open group is the one of the tool in hand.
 */

import { Fragment } from 'react';
import { Tool, TOOL_KEYS } from '@/game/tools';
import { lockedToolMessage, onToolbar, toolLockedUntil } from '@/app/hooks/milestoneStatus';
import { TOOL_GROUPS, TOOL_INFO, shortPrice, standsAlready, tooDear, toolLabel } from '@/app/hooks/toolInfo';
import type { ToolCity, ToolGroup } from '@/app/hooks/toolInfo';
import { Glyph, ToolIcon } from './icons';
import { BUTTON, ON } from './ui';

/** Just unlocked and not yet used. The border says so without the motion. */
const FRESH = 'border-on! motion-safe:animate-fresh';

/** In the wide toolbar these groups have one button, and a row of their own above it. */
const IN_ROWS: readonly ToolGroup[] = ['Power', 'Transit'];
/** With one tool to show, the button is that tool. */
const hasRow = ({ name, tools }: { name: ToolGroup; tools: readonly Tool[] }) => IN_ROWS.includes(name) && tools.length > 1;

export interface ToolbarProps {
  currentTool: Tool;
  onToolChange: (tool: Tool) => void;
  /** A group button, which takes the tool last used in that group. */
  onGroup: (group: ToolGroup) => void;
  /** The tool last in hand of each group. */
  lastTools: Partial<Record<ToolGroup, Tool>>;
  money: number;
  /** Tools of a later tier are locked but stay selectable. */
  city: ToolCity;
  /** Tools to point out for a while. */
  fresh: readonly Tool[];
}

function ToolButton({ tool, label, held, fresh, money, city, onToolChange }: { tool: Tool; /** Instead of its name. */ label?: string; held: boolean; fresh: boolean } & Pick<ToolbarProps, 'money' | 'city' | 'onToolChange'>) {
  const { name, group, short = name, tight = short } = TOOL_INFO[tool];
  const cost = TOOL_INFO[tool].cost(city);
  const key = TOOL_KEYS[tool];
  const lockedUntil = toolLockedUntil(tool, city.milestone);
  const stands = standsAlready(tool, city);
  // A key takes a landmark in hand also before it is earned, and once it stands.
  const locked = lockedToolMessage(tool, city, []) !== null;
  // Amber, not the usual green: a locked tool is held, but it cannot build.
  const look = !held ? (fresh ? FRESH : '') : locked ? 'held' : ON;
  // On the green neither dim nor red text can be read; for the tool in hand the strip says that money is short.
  const quiet = (look: string) => (held ? '' : look);
  // Up to nine side by side; the other groups have three.
  const small = group === 'Buildings' || IN_ROWS.includes(group) ? 'max-[70rem]:text-[11px] max-[24.375rem]:text-[10px]' : '';
  return (
    <button
      className={`${BUTTON} relative flex h-16 min-w-8 flex-col items-center text-[12px] leading-[1.2] max-sm:flex-auto sm:min-w-[42px] sm:px-1 min-[70rem]:h-[66px] xl:min-w-[46px] xl:px-1.5 ${look}`}
      aria-label={`${label === undefined ? '' : `${label}, `}${toolLabel(tool, city, lockedUntil)}`}
      aria-pressed={held}
      aria-keyshortcuts={key}
      title={`${name} (${key})${stands ? ': stands already' : lockedUntil !== null ? `: unlocks at ${lockedUntil}` : ''}`}
      onClick={() => onToolChange(tool)}
    >
      <ToolIcon tool={tool} className={locked ? 'grayscale' : ''} />
      <span className={`absolute top-0 left-[3px] text-[11px] max-[56rem]:hidden ${quiet('text-dim')}`}>{key}</span>
      {locked && <span className="absolute top-px right-px text-warn"><Glyph name="lock" className="size-3.5" /></span>}
      <span className={`tracking-[-0.02em] whitespace-nowrap ${small}`}>{label ?? (tight === short ? short : <><span className="xl:hidden">{tight}</span><span className="max-xl:hidden">{short}</span></>)}</span>
      {tool !== Tool.SELECT && !stands && <span className={quiet(tooDear(tool, city, money) ? 'font-bold text-bad' : 'text-dim')}>{shortPrice(cost)}</span>}
    </button>
  );
}

export function Toolbar({ currentTool, onToolChange, onGroup, lastTools, money, city, fresh }: ToolbarProps) {
  const openGroup = TOOL_INFO[currentTool].group;
  const groups = TOOL_GROUPS.map(({ name, tools }) => ({ name, tools: tools.filter((tool) => onToolbar(tool, city, currentTool)) })).filter(({ tools }) => tools.length > 0);
  // Only these need more than 640px beside the group buttons: nine buildings 840px. Stacked and not wrapped, because a wrapped row is as wide as the window.
  const stacked = openGroup === 'Buildings' || IN_ROWS.includes(openGroup) ? 'max-[52.5rem]:flex-col-reverse max-[52.5rem]:items-center' : 'max-sm:flex-col-reverse';
  const button = (tool: Tool) => <ToolButton key={tool} tool={tool} held={tool === currentTool} fresh={fresh.includes(tool)} money={money} city={city} onToolChange={onToolChange} />;
  const openRow = groups.find((group) => group.name === openGroup && hasRow(group));
  const divider = 'border-line min-[70rem]:border-l min-[70rem]:pl-1';
  return (
    <>
      {openRow && (
        <div role="toolbar" aria-label={openRow.name === 'Power' ? 'Power plants' : openRow.name} className="pointer-events-auto sheet hidden gap-0.5 rounded-xl p-1 min-[70rem]:flex">{openRow.tools.map(button)}</div>
      )}
      <div role="toolbar" aria-label="Tools" className={`pointer-events-auto flex max-w-full sheet gap-1 p-1 max-sm:w-full sm:rounded-xl ${stacked}`}>
        <div className="flex gap-0.5 max-sm:w-full min-[70rem]:hidden">
          {/* As high as a row of tools where that is always beside them, so that the bar does not shrink away under the pointer. */}
          {groups.map(({ name, tools }) => (
            <button
              key={name}
              className={`${BUTTON} min-h-11 min-w-11 px-1 text-[12px] min-[52.5rem]:min-h-16 max-sm:flex-auto max-sm:px-0 max-sm:text-[11px] max-[24.375rem]:min-w-9 max-[22rem]:min-w-0 max-[22rem]:text-[10px] ${name === openGroup ? ON : tools.some((tool) => fresh.includes(tool)) ? FRESH : ''}`}
              aria-pressed={name === openGroup}
              onClick={() => onGroup(name)}
            >
              {tools.length > 1 ? name : TOOL_INFO[tools[0]].short ?? name}
            </button>
          ))}
        </div>
        {groups.map(({ name, tools }, i) => (
          <Fragment key={name}>
            {hasRow({ name, tools }) && (
              <div className={`hidden min-[70rem]:flex ${divider}`}>
                <ToolButton tool={tools.find((tool) => tool === lastTools[name]) ?? tools[0]} label={name} held={openGroup === name} fresh={tools.some((tool) => fresh.includes(tool))} money={money} city={city} onToolChange={() => onGroup(name)} />
              </div>
            )}
            <div
              role="group"
              aria-label={name}
              // The button of a group with one tool already is that tool.
              className={`gap-0.5 max-sm:w-full ${hasRow({ name, tools }) ? 'min-[70rem]:hidden' : 'min-[70rem]:flex'} ${name === openGroup && tools.length > 1 ? 'flex' : 'hidden'} ${i > 0 ? divider : ''}`}
            >
              {tools.map(button)}
            </div>
          </Fragment>
        ))}
      </div>
    </>
  );
}
