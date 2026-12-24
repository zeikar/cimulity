import type { ActionPlan } from '@/game/engine';
import { Tool } from '@/game/tools';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import type { ToolCity } from '@/app/hooks/toolInfo';
import { stripText } from '@/app/hooks/actionText';
import type { StripText } from '@/app/hooks/actionText';

const TONES = { plain: '', warn: 'text-warn', bad: 'text-bad' };

/** One line above the toolbar about the tool in hand and, over the map, what it would do there. `services` takes its place while Select is held in the Services view. */
export function ToolStrip({ tool, city, plan, lockedText, services }: { tool: Tool; city: ToolCity & { money: number }; plan: ActionPlan | null; lockedText: string | null; services: StripText | null }) {
  const strip = services ?? stripText(tool, city, plan, lockedText);
  if (!strip) return null;
  const name = services ? 'Services' : TOOL_INFO[tool].name;
  return (
    <p className={`pointer-events-auto bg-panel px-3 py-1.5 text-[13px] max-sm:w-full max-sm:rounded-t-md max-sm:pb-0.5 sm:rounded-md ${TONES[strip.tone]}`}>
      <strong className="text-white">{name}</strong>
      {strip.text.slice(name.length)}
      {strip.touchHint && <span className="hidden pointer-coarse:inline"> {strip.touchHint}</span>}
    </p>
  );
}
