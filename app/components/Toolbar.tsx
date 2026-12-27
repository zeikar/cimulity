/**
 * All tools in one row, and a landmark's from when it is earned until it stands. The plants have one button there, for the one
 * last used, and a row of their own above it while one is in hand. A window too narrow for them (under
 * 56rem) shows seven group buttons, and the tools of the open group beside or above them. The open group is the one of the tool in hand.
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

export interface ToolbarProps {
  currentTool: Tool;
  onToolChange: (tool: Tool) => void;
  /** A group button, which takes the tool last used in that group. */
  onGroup: (group: ToolGroup) => void;
  /** The plant last in hand. */
  lastPlant: Tool;
  money: number;
  /** Tools of a later tier are locked but stay selectable. */
  city: ToolCity;
  /** Tools to point out for a while. */
  fresh: readonly Tool[];
}

function ToolButton({ tool, label, held, fresh, crowded, money, city, onToolChange }: { tool: Tool; /** Instead of its name. */ label?: string; held: boolean; fresh: boolean; crowded: boolean } & Pick<ToolbarProps, 'money' | 'city' | 'onToolChange'>) {
  const { name, short = name } = TOOL_INFO[tool];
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
  return (
    <button
      className={`${BUTTON} relative flex h-[50px] w-11 flex-col items-center text-[12px] leading-[1.2] max-sm:w-auto max-sm:flex-1 min-[56rem]:h-[54px] xl:h-[66px] xl:w-auto xl:min-w-[46px] xl:px-1.5 ${crowded ? 'max-sm:min-w-8 max-[62rem]:w-[39px]' : 'max-sm:min-w-10'} ${look}`}
      aria-label={`${label === undefined ? '' : `${label}, `}${toolLabel(tool, city, lockedUntil)}`}
      aria-pressed={held}
      aria-keyshortcuts={key}
      title={`${name} (${key})${stands ? ': stands already' : lockedUntil !== null ? `: unlocks at ${lockedUntil}` : ''}`}
      onClick={() => onToolChange(tool)}
    >
      <ToolIcon tool={tool} className={locked ? 'grayscale' : ''} />
      <span className={`absolute top-0 left-[3px] text-[11px] max-[56rem]:hidden ${quiet('text-dim')}`}>{key}</span>
      {locked && <span className="absolute top-px right-px text-warn"><Glyph name="lock" className="size-3.5" /></span>}
      <span className="tracking-[-0.02em] whitespace-nowrap max-xl:hidden">{label ?? short}</span>
      {tool !== Tool.SELECT && !stands && <span className={quiet(tooDear(tool, city, money) ? 'font-bold text-bad' : 'text-dim')}>{shortPrice(cost)}</span>}
    </button>
  );
}

export function Toolbar({ currentTool, onToolChange, onGroup, lastPlant, money, city, fresh }: ToolbarProps) {
  const openGroup = TOOL_INFO[currentTool].group;
  const groups = TOOL_GROUPS.map(({ name, tools }) => ({ name, tools: tools.filter((tool) => onToolbar(tool, city, currentTool)) }));
  // With a landmark's button all tools still fit one row from 56rem on, and all buildings one row on a phone.
  const crowded = groups.some(({ tools }) => tools.length > 7);
  // Only these need more than 640px beside the group buttons. Stacked and not wrapped, because a wrapped row is as wide as the window.
  const stacked = openGroup === 'Buildings' || openGroup === 'Power' ? 'max-[50rem]:flex-col-reverse max-[50rem]:items-center' : 'max-sm:flex-col-reverse';
  const button = (tool: Tool) => <ToolButton key={tool} tool={tool} held={tool === currentTool} fresh={fresh.includes(tool)} crowded={crowded} money={money} city={city} onToolChange={onToolChange} />;
  const plants = groups.find(({ name }) => name === 'Power')!.tools;
  const divider = 'border-line min-[56rem]:border-l min-[56rem]:pl-1';
  return (
    <>
      {openGroup === 'Power' && (
        <div role="toolbar" aria-label="Power plants" className="pointer-events-auto sheet hidden gap-0.5 rounded-xl p-1 min-[56rem]:flex">{plants.map(button)}</div>
      )}
      <div role="toolbar" aria-label="Tools" className={`pointer-events-auto flex max-w-full sheet gap-1 p-1 max-sm:w-full sm:rounded-xl ${stacked}`}>
        <div className="flex gap-0.5 max-sm:w-full min-[56rem]:hidden">
          {groups.map(({ name, tools }) => (
            <button
              key={name}
              className={`${BUTTON} h-11 min-w-11 px-1.5 text-[12px] max-sm:flex-auto max-sm:px-0 max-[24.375rem]:min-w-10 ${name === openGroup ? ON : tools.some((tool) => fresh.includes(tool)) ? FRESH : ''}`}
              aria-pressed={name === openGroup}
              onClick={() => onGroup(name)}
            >
              {name}
            </button>
          ))}
        </div>
        {groups.map(({ name, tools }, i) => (
          <Fragment key={name}>
            {name === 'Power' && (
              <div className={`hidden min-[56rem]:flex ${divider}`}>
                <ToolButton tool={lastPlant} label="Power" held={openGroup === 'Power'} fresh={plants.some((tool) => fresh.includes(tool))} crowded={crowded} money={money} city={city} onToolChange={() => onGroup('Power')} />
              </div>
            )}
            <div
              role="group"
              aria-label={name}
              // The button of a group with one tool already is that tool.
              className={`gap-0.5 max-sm:w-full ${name === 'Power' ? 'min-[56rem]:hidden' : 'min-[56rem]:flex'} ${name === openGroup && tools.length > 1 ? 'flex' : 'hidden'} ${i > 0 ? divider : ''}`}
            >
              {tools.map(button)}
            </div>
          </Fragment>
        ))}
      </div>
    </>
  );
}
