'use client';

/**
 * One slot at the top left: the way to the next tier, or for a while the message for the tier just reached, the first skyscraper or a landmark just earned, below a warning if there is one.
 */

import { useEffect } from 'react';
import { besideMessage, landmarkMessage, milestoneMessage, skyscraperMessage } from '@/app/hooks/milestoneStatus';
import type { MilestoneStatus } from '@/app/hooks/milestoneStatus';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import type { ToolCity } from '@/app/hooks/toolInfo';
import type { Tool } from '@/game/tools';
import type { TileCoord } from '@/game/types/coordinates';
import { Glyph, ToolIcon } from './icons';
import { BUTTON } from './ui';

const MESSAGE_MS = 20_000;
const CARD = 'pointer-events-auto min-h-0 touch-pan-y goes-on overflow-y-auto sheet rounded-xl px-3 py-2.5 text-[13px]';

export interface GoalCardProps {
  status: MilestoneStatus;
  /** The last try to save failed. */
  unsaved: boolean;
  /** Tier just reached, or null when there is nothing to announce. */
  reached: number | null;
  /** Where a skyscraper has just come up, or null. A new tier is announced first. */
  skyscraper: TileCoord | null;
  /** One just earned, or null. Announced last. */
  landmark: Tool | null;
  city: ToolCity;
  /** Must be stable: a new identity restarts the message's timer. */
  onDismiss: () => void;
  /** Moves the map to the place of the notice. */
  onShow: (tile: TileCoord) => void;
  /** A panel is open, which on a phone is a sheet that needs the goal's room. */
  panelOpen: boolean;
}

export function GoalCard({ status, unsaved, reached, skyscraper, landmark, city, onDismiss, onShow, panelOpen }: GoalCardProps) {
  // Only the news that shows has a timer: a skyscraper must not hold the message for a tier longer.
  const news = reached ?? skyscraper ?? landmark;
  useEffect(() => {
    if (news === null) return;
    const timer = setTimeout(onDismiss, MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [news, onDismiss]);

  const message = reached !== null ? milestoneMessage(reached, city.population) : skyscraper ? skyscraperMessage(skyscraper) : landmark && landmarkMessage(landmark, city);
  const { goal, notice, needs, advice } = message ? besideMessage(status) : status;
  const place = notice?.at;
  const newsAt = message?.at;
  return (
    // data-panel: CameraController does not scroll the map while the mouse is over it.
    <div data-panel className="flex min-h-0 flex-col">
      {(goal || unsaved || notice || needs || advice) && (
        <section aria-label={message ? 'Warning' : 'Goal'} className={`${CARD} ${unsaved || notice?.tone === 'bad' ? 'sheet-bad' : notice ? 'sheet-warn' : ''} ${message ? 'mb-3 shrink-0' : ''} ${panelOpen ? 'max-sm:hidden' : ''}`}>
          {goal && (
            <>
              <div className="flex justify-between gap-2 text-[14px]">
                <strong>{goal.name === null ? status.tier : `Next: ${goal.name}`}</strong>
                <span>{goal.count}</span>
              </div>
              {goal.progress !== null && (
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full border-[1.5px] border-edge bg-well">
                  <div className="box-content h-full border-r-[1.5px] border-edge bg-zone-r" style={{ width: `${goal.progress * 100}%` }} />
                </div>
              )}
            </>
          )}
          {/* The longest that fits in one line. */}
          {unsaved && <p className="font-medium text-bad not-first:mt-1.5">Not saved: storage full or blocked.</p>}
          {notice && <p className={`font-medium not-first:mt-1.5 ${notice.tone === 'bad' ? 'text-bad' : 'text-warn'}`}>{notice.text}</p>}
          {place && <button className={`${BUTTON} mt-1.5 h-11 px-4`} onClick={() => onShow(place)}>Show</button>}
          {needs && <p className="not-first:mt-1.5">{needs}</p>}
          {advice && <p className="text-dim not-first:mt-1.5">{advice}</p>}
        </section>
      )}
      {/* Always mounted, because screen readers announce changes inside a live region, not its arrival.
          The goal stays outside it: its live population would be read out at every change. */}
      <div role="status" className="flex min-h-0 flex-col">
        {message && (
          // A key of its own, so that the next tier arrives like this one if it comes before this one has gone.
          <div key={reached ?? (skyscraper ? 'skyscraper' : landmark)} className={`${CARD} border-l-6 border-on motion-safe:animate-arrive`}>
            {/* At 22px "Botanical Garden" and its picture leave no room for the button. */}
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12px]">{message.lead} <strong className={`flex h-7 items-center whitespace-nowrap ${message.tier.length > 12 ? 'gap-1.5 text-[18px]' : 'gap-2 text-[22px]'}`}>{message.tier}{message.unlocks.length === 1 && <ToolIcon tool={message.unlocks[0]} className="size-7!" />}</strong></p>
              <button className={`${BUTTON} h-11 shrink-0 px-3`} onClick={onDismiss}>Dismiss</button>
            </div>
            {message.unlocks.length > 1 ? (
              // Each name below its picture, as on the toolbar, so the row is no higher than the names in a sentence.
              <div className="mt-0.5 flex items-center gap-1 text-[11px] leading-3 whitespace-nowrap">
                <span className="text-good"><Glyph name="unlock" className="size-4" /><span className="sr-only">Unlocked: </span></span>
                {message.unlocks.map((tool) => (
                  <span key={tool} className="flex flex-col items-center"><ToolIcon tool={tool} className="size-6!" />{TOOL_INFO[tool].name} </span>
                ))}
              </div>
            ) : (
              <p className="mt-1">{message.gives}</p>
            )}
            <p className="mt-1 text-dim">{message.body}</p>
            {newsAt && <button className={`${BUTTON} mt-1.5 h-11 px-4`} onClick={() => onShow(newsAt)}>Show</button>}
          </div>
        )}
      </div>
    </div>
  );
}
