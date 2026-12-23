import { Tool } from '@/game/tools';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import { stripText, touchHint } from '@/app/hooks/actionText';

const TONES = { plain: '', warn: 'text-warn' };

/** One line above the toolbar about the tool in hand. */
export function ToolStrip({ tool, lockedText }: { tool: Tool; lockedText: string | null }) {
  const strip = stripText(tool, lockedText);
  if (!strip) return null;
  const { name } = TOOL_INFO[tool];
  const hint = strip.tone === 'plain' ? touchHint(tool) : null;
  return (
    <p className={`pointer-events-auto bg-panel px-3 py-1.5 text-[13px] max-sm:w-full max-sm:rounded-t-md max-sm:pb-0.5 sm:rounded-md ${TONES[strip.tone]}`}>
      <strong className="text-white">{name}</strong>
      {strip.text.slice(name.length)}
      {hint && <span className="hidden pointer-coarse:inline"> {hint}</span>}
    </p>
  );
}
