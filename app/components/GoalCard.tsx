'use client';

/**
 * One slot at the top left: the way to the next tier, or for a while the message for the tier just reached.
 */

import { useEffect } from 'react';
import { milestoneMessage } from '@/app/hooks/milestoneStatus';
import type { MilestoneStatus } from '@/app/hooks/milestoneStatus';
import type { TileCoord } from '@/game/types/coordinates';
import { BUTTON } from './ui';

const MESSAGE_MS = 20_000;
const CARD = 'pointer-events-auto min-h-0 touch-pan-y overflow-y-auto rounded-md bg-panel px-3 py-2.5 text-[13px]';

export interface GoalCardProps {
  status: MilestoneStatus;
  /** Tier just reached, or null when there is nothing to announce. */
  reached: number | null;
  population: number;
  /** Must be stable: a new identity restarts the message's timer. */
  onDismiss: () => void;
  /** Moves the map to the place of the notice. */
  onShow: (tile: TileCoord) => void;
  /** A panel is open, which on a phone is a sheet that needs the goal's room. */
  panelOpen: boolean;
}

export function GoalCard({ status: { goal, notice, needs, advice }, reached, population, onDismiss, onShow, panelOpen }: GoalCardProps) {
  useEffect(() => {
    if (reached === null) return;
    const timer = setTimeout(onDismiss, MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [reached, onDismiss]);

  const message = reached === null ? null : milestoneMessage(reached, population);
  const place = notice?.at;
  return (
    // data-panel: CameraController does not scroll the map while the mouse is over it.
    <div data-panel className="flex min-h-0 flex-col">
      {/* Always mounted, because screen readers announce changes inside a live region, not its arrival.
          The goal stays outside it: its live population would be read out at every change. */}
      <div role="status" className="flex min-h-0 flex-col">
        {message && (
          <div className={`${CARD} border-l-4 border-good`}>
            <div className="flex items-center justify-between gap-3">
              <strong className="text-[14px]">{message.title}</strong>
              <button className={`${BUTTON} h-11 shrink-0 px-3`} onClick={onDismiss}>Dismiss</button>
            </div>
            <p className="mt-1">{message.gives}</p>
            <p className="mt-1 text-dim">{message.body}</p>
          </div>
        )}
      </div>
      {!message && (goal || notice || needs || advice) && (
        <section aria-label="Goal" className={`${CARD} ${panelOpen ? 'max-sm:hidden' : ''}`}>
          {goal && (
            <>
              <div className="flex justify-between gap-2 text-[14px]">
                <strong>Next: {goal.name}</strong>
                <span>{goal.count}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black">
                <div className="h-full bg-warn" style={{ width: `${goal.progress * 100}%` }} />
              </div>
            </>
          )}
          {notice && <p className={`not-first:mt-1.5 ${notice.tone === 'bad' ? 'text-bad' : 'text-warn'}`}>{notice.text}</p>}
          {place && <button className={`${BUTTON} mt-1.5 h-11 px-4`} onClick={() => onShow(place)}>Show</button>}
          {needs && <p className="not-first:mt-1.5">{needs}</p>}
          {advice && <p className="text-dim not-first:mt-1.5">{advice}</p>}
        </section>
      )}
    </div>
  );
}
