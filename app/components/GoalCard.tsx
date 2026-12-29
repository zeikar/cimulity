'use client';

/**
 * One card at the top left: the way to the next tier, and for a while in its lower half the message for the tier or the number of people just reached, the first skyscraper or a landmark just earned, or the offer of new land, in place of what the next tier needs.
 */

import { LAND_MESSAGES, besideMessage, landmarkMessage, messageMs, milestoneMessage, peopleMessage, skyscraperMessage } from '@/app/hooks/milestoneStatus';
import type { MilestoneStatus } from '@/app/hooks/milestoneStatus';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import type { ToolCity } from '@/app/hooks/toolInfo';
import type { Tool } from '@/game/tools';
import type { TileCoord } from '@/game/types/coordinates';
import { Glyph, ToolIcon } from './icons';
import { BUTTON, GO } from './ui';
import { MESSAGE_ID, useReadingTime } from './useReadingTime';

const CARD = 'pointer-events-auto min-h-0 touch-pan-y goes-on overflow-y-auto sheet rounded-xl px-3 py-2 text-[13px] sm:py-2.5';

export interface GoalCardProps {
  status: MilestoneStatus;
  /** The last try to save failed. */
  unsaved: boolean;
  /** Tier just reached, or null when there is nothing to announce. */
  reached: number | null;
  /** The city can open new land, and the player has not read so yet, or it has just been opened. Announced after a new tier, and before all the rest. */
  land: keyof typeof LAND_MESSAGES | null;
  /** One of peopleToAimFor just reached, or null. */
  people: number | null;
  /** Where a skyscraper has just come up, or null. Announced after both. */
  skyscraper: TileCoord | null;
  /** One just earned, or null. Announced last. */
  landmark: Tool | null;
  city: ToolCity & { mapTiles: number };
  paused: boolean;
  onDismiss: () => void;
  /** The way from `land` to its sides. */
  onChooseLand: () => void;
  /** Moves the map to the place that a sentence speaks of, or to the gap between two. See GameSession.showTile. */
  onShow: (tile: TileCoord, to: TileCoord | null) => void;
  /** A panel is open, which on a phone is a sheet that needs the goal's room. */
  panelOpen: boolean;
}

export function GoalCard({ status, unsaved, reached, land, people, skyscraper, landmark, city, paused, onDismiss, onChooseLand, onShow, panelOpen }: GoalCardProps) {
  const message = reached !== null ? milestoneMessage(reached, city.population, city.mapTiles) : land ? LAND_MESSAGES[land] : people !== null ? peopleMessage(people, city.milestone, city.mapTiles) : skyscraper ? skyscraperMessage(skyscraper) : landmark && landmarkMessage(landmark, city);
  // Only the news that shows has a timer: a skyscraper must not hold the message for a tier longer.
  useReadingTime(reached ?? land ?? people ?? skyscraper ?? landmark, message ? messageMs(message) : 0, paused, onDismiss);
  const { goal, notice, needs, advice, place, parkAt } = message ? besideMessage(status) : status;
  /** A sentence with the way to the place it speaks of beside it: below it, the button would take more room on the map than the sentence. */
  const line = (text: string | null | undefined, look: string, at?: TileCoord | null, to: TileCoord | null = null) => text && (
    <div className="mt-1 flex items-center justify-between gap-2.5">
      <p className={look}>{text}</p>
      {at && <button className={`${BUTTON} h-11 shrink-0 px-3`} onClick={() => onShow(at, to)}>Show</button>}
    </div>
  );
  return (
    // data-panel: CameraController does not scroll the map while the mouse is over it.
    <div data-panel className="flex min-h-0 flex-col">
      <section aria-label="Goal" className={`${CARD} ${unsaved || notice?.tone === 'bad' ? 'sheet-bad' : notice ? 'sheet-warn' : ''} ${message ? 'shrink-0 rounded-b-none' : ''} ${panelOpen ? 'max-sm:hidden' : ''}`}>
        {/* On a phone the bar is in the same line, between the two. */}
        <div className="flex items-center justify-between gap-x-2 gap-y-1.5 text-[14px] whitespace-nowrap max-sm:[&>span]:order-1 sm:flex-wrap">
          <strong>{goal.name === null ? status.tier : `Next: ${goal.name}`}</strong>
          <span>{goal.count}</span>
          {goal.progress !== null && (
            <div className="h-2.5 overflow-hidden rounded-full border-[1.5px] border-edge bg-well max-sm:flex-1 sm:w-full">
              <div className="box-content h-full border-r-[1.5px] border-edge bg-zone-r" style={{ width: `${goal.progress * 100}%` }} />
            </div>
          )}
        </div>
        {/* The longest that fits in one line. */}
        {unsaved && <p className="mt-1 font-medium text-bad">Not saved: storage full or blocked.</p>}
        {line(notice?.text, `font-medium ${notice?.tone === 'bad' ? 'text-bad' : 'text-warn'}`, notice?.at, notice?.to)}
        {line(needs, '', advice === null ? place : null)}
        {line(advice, 'text-dim', parkAt ?? place, parkAt)}
      </section>
      {/* Always mounted, because screen readers announce changes inside a live region, not its arrival.
          The goal stays outside it: its live population would be read out at every change. */}
      <div role="status" id={MESSAGE_ID} className="flex min-h-0 flex-col">
        {message && (
          // A key of its own, so that the next tier arrives like this one if it comes before this one has gone.
          <div key={reached ?? land ?? people ?? (skyscraper ? 'skyscraper' : landmark)} className={`${CARD} ${panelOpen ? 'sm:rounded-t-none' : 'rounded-t-none'} border-l-6 border-on motion-safe:animate-arrive`}>
            {/* At 22px "Botanical Garden" and its picture leave no room for the button. */}
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12px]">{message.lead} <strong className={`flex h-7 items-center whitespace-nowrap ${message.tier.length > 12 ? 'gap-1.5 text-[18px]' : 'gap-2 text-[22px]'}`}>{message.tier}{message.unlocks.length === 1 && <ToolIcon tool={message.unlocks[0]} className="size-7!" />}</strong></p>
              {message !== LAND_MESSAGES.offer && <button className={`${BUTTON} h-11 shrink-0 px-3`} onClick={onDismiss}>Dismiss</button>}
            </div>
            {message.unlocks.length > 1 ? (
              // Each name below its picture, as on the toolbar, so the row is no higher than the names in a sentence.
              // Five fit a phone only side by side; two would then read as one name.
              <div className={`mt-0.5 flex items-center ${message.unlocks.length > 2 ? 'gap-1' : 'gap-4'} text-[11px] leading-3 whitespace-nowrap`}>
                <span className="text-good"><Glyph name="unlock" className="size-4" /><span className="sr-only">Unlocked: </span></span>
                {message.unlocks.map((tool) => (
                  <span key={tool} className="flex flex-col items-center"><ToolIcon tool={tool} className="size-6!" />{TOOL_INFO[tool].short ?? TOOL_INFO[tool].name} </span>
                ))}
              </div>
            ) : (
              <p className="mt-1">{message.gives}</p>
            )}
            {line(message.body, 'text-dim', message.at)}
            {message === LAND_MESSAGES.offer && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className={`${BUTTON} ${GO} h-11`} onClick={onChooseLand}>Choose</button>
                <button className={`${BUTTON} h-11`} onClick={onDismiss}>Later</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
