'use client';

import { useEffect } from 'react';
import type { ActionPlan } from '@/game/engine';
import type { ScreenCoord } from '@/game/types/coordinates';
import { refusalText } from '@/app/hooks/actionText';

const SHOWN_MS = 3000;
/** What holds the ground and the two steps out take longer to read. */
const HOLD_SHOWN_MS = 7000;

export interface RefusalBubbleProps {
  /** Null while there is nothing to say. A new object starts the time again. */
  refused: { plan: ActionPlan; screen: ScreenCoord } | null;
  lockedText: string | null;
  /** Must be stable: a new identity restarts the timer. */
  onDone: () => void;
}

/** Says why the last click or drag changed nothing, above the pointer or the tile that refuses a road. */
export function RefusalBubble({ refused, lockedText, onDone }: RefusalBubbleProps) {
  useEffect(() => {
    if (refused === null) return;
    const timer = setTimeout(onDone, refused.plan.hold ? HOLD_SHOWN_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [refused, onDone]);

  const text = refused && refusalText(refused.plan, lockedText);
  return (
    // Always mounted, because screen readers announce changes inside a live region, not its arrival.
    <div role="status">
      {refused && text && (
        // A column from the top of the window to just above `screen`, with the bubble at its foot. Near the top, where it does not fit, it starts at the top instead.
        <div className="fixed top-2 flex w-[260px] -translate-x-1/2 flex-col [justify-content:safe_flex-end]" style={{ left: `clamp(138px, ${refused.screen.x}px, 100vw - 138px)`, height: Math.max(0, refused.screen.y - 28) }}>
          <p className="shrink-0 self-center rounded-md border-2 border-bad bg-panel px-3 py-2 text-[13px]">{text}</p>
        </div>
      )}
    </div>
  );
}
