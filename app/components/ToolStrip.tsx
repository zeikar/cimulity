import type { PlannedAction } from '@/game/engine';
import type { DataView } from '@/game/render/dataView';
import { Tool } from '@/game/tools';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import { stripText } from '@/app/hooks/actionText';
import type { StripCity, StripText } from '@/app/hooks/actionText';

const TONES = { plain: '', warn: 'sheet-warn bg-held font-medium text-warn', bad: 'sheet-bad font-medium text-bad' };

/** One line above the toolbar about the tool in hand and, over the map, what it would do there. `services` takes its place while Select is held in the Services view. */
export function ToolStrip({ tool, city, action, lockedText, view, services }: { tool: Tool; city: StripCity; action: PlannedAction | null; lockedText: string | null; view: DataView; services: StripText | null }) {
  const strip = services ?? stripText(tool, city, action?.plan ?? null, lockedText, view, action?.reach);
  if (!strip) return null;
  const name = services ? 'Services' : TOOL_INFO[tool].name;
  return (
    <p className={`sheet pointer-events-auto px-3 py-1.5 text-[13px] max-sm:w-full max-sm:rounded-t-xl max-sm:pb-1.5 sm:rounded-xl ${TONES[strip.tone]}`}>
      <strong className="text-ink">{name}</strong>
      {strip.text.slice(name.length)}
      {strip.mouseText && <span className="pointer-coarse:hidden"> {strip.mouseText}</span>}
      {strip.touchHint && <span className="hidden pointer-coarse:inline"> {strip.touchHint}</span>}
    </p>
  );
}
