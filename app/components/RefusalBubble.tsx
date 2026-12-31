'use client';

import { useEffect } from 'react';
import type { ActionPlan } from '@/game/engine';
import type { ScreenCoord } from '@/game/types/coordinates';
import { afterText, refusalText } from '@/app/hooks/actionText';

const SHOWN_MS = 3000;
/** Why ground does not fit takes longer to read, and a missing road is still missing after 3 s. */
const LONG_SHOWN_MS = 7000;

export interface RefusalBubbleProps {
  /** Null while there is nothing to say. A new object starts the time again. */
  refused: { plan: ActionPlan; screen: ScreenCoord } | null;
  lockedText: string | null;
  /** Must be stable: a new identity restarts the timer. */
  onDone: () => void;
}

/**
 * Says why the last click or drag changed nothing, above the pointer or the tile that refuses a road. On a touch screen it
 * also says how little money is left, that no road touches what was just built, what the ground or the walls under a tap, or a tunnel, cost, that it built a bridge and what it did to the shore: with a mouse the strip did before the click, but a tap leaves no time to read it.
 */
export function RefusalBubble({ refused, lockedText, onDone }: RefusalBubbleProps) {
  useEffect(() => {
    if (refused === null) return;
    const { reason } = refused.plan;
    const timer = setTimeout(onDone, reason === 'slope' || reason === null ? LONG_SHOWN_MS : SHOWN_MS);
    // Whoever goes on has read it, and it can lie over other red tiles. The press that made it is over by now.
    window.addEventListener('pointerdown', onDone, { capture: true, passive: true });
    window.addEventListener('wheel', onDone, { capture: true, passive: true });
    // Not a key that is still held from before, to move the map: it would take the words away unread.
    const onKey = ({ repeat }: KeyboardEvent) => { if (!repeat) onDone(); };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', onDone, { capture: true });
      window.removeEventListener('wheel', onDone, { capture: true });
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [refused, onDone]);

  const refusal = refused && refusalText(refused.plan, lockedText);
  const text = refusal ?? (refused && afterText(refused.plan));
  return (
    // Always mounted, because screen readers announce changes inside a live region, not its arrival.
    <div role="status">
      {refused && text && (
        // A column from the top of the window to just above `screen`, with the bubble at its foot. Near the top, where it does not fit, it starts at the top instead.
        // `z-1`: in front of the label of ViewButtons, which has it too.
        <div className={`fixed top-2 z-1 w-[260px] -translate-x-1/2 flex-col [justify-content:safe_flex-end] ${refusal ? 'flex' : 'hidden pointer-coarse:flex'}`} style={{ left: `clamp(138px, ${refused.screen.x}px, 100vw - 138px)`, height: Math.max(0, refused.screen.y - 28) }}>
          <p className={`sheet shrink-0 self-center rounded-xl px-3.5 py-2.5 text-[13px] ${refusal ? 'sheet-bad' : 'sheet-warn bg-held'}`}>{text}</p>
        </div>
      )}
    </div>
  );
}
