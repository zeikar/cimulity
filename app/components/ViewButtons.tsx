/** How the map is looked at: a turn to either side, all buildings low, and the light of the evening. Once it is turned, a small map joins the buttons and leads back. */

import { useEffect, useState } from 'react';
import type { Direction } from '@/game/render/turn';
import { Glyph } from './icons';
import { BUTTON, ON } from './ui';

const SQUARE = `${BUTTON} flex size-11 items-center justify-center disabled:cursor-default disabled:opacity-50 lg:size-9`;

/** Where the corner that was at the top at first is now, on the small map. */
const FIRST_CORNER = [[10, 4.5], [18, 10], [10, 15.5], [2, 10]] as const;

/** The way back outlasts the turn by this much, or the second click of a double click would use the tool on the map behind it. */
const BACK_STAYS_MS = 500;

export interface ViewButtonsProps {
  direction: Direction;
  low: boolean;
  /** The data view draws all buildings low by itself. */
  always: boolean;
  evening: boolean;
  /** A data view is on, which is drawn by day. */
  byDay: boolean;
  /** By quarters, clockwise on the screen. */
  onTurn: (quarters: number) => void;
  onTurnBack: () => void;
  onLowToggle: () => void;
  onEveningToggle: () => void;
}

export function ViewButtons({ direction, low, always, evening, byDay, onTurn, onTurnBack, onLowToggle, onEveningToggle }: ViewButtonsProps) {
  const [cx, cy] = FIRST_CORNER[direction];
  const pressed = low || always;
  const isEvening = evening && !byDay;
  const [back, setBack] = useState(direction !== 0);
  if (direction !== 0 && !back) setBack(true);
  useEffect(() => {
    if (direction !== 0) return;
    const timer = setTimeout(() => setBack(false), BACK_STAYS_MS);
    return () => clearTimeout(timer);
  }, [direction]);
  return (
    // data-panel: CameraController does not scroll the map while the mouse is over it.
    <div data-panel role="group" aria-label="View" className="pointer-events-auto flex shrink-0 gap-1 self-end rounded-md bg-panel p-1 max-sm:mt-auto sm:col-start-3 sm:row-start-2 sm:justify-self-end">
      {/* First, so that the others never move. */}
      {back && (
        <button className={`${SQUARE} text-warn`} title="Turn the map back" aria-label="Turn the map back to its first side" onClick={onTurnBack}>
          <svg aria-hidden viewBox="0 0 20 20" className="size-7 overflow-visible">
            <path d="M10 4.5l8 5.5-8 5.5-8-5.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <circle cx={cx} cy={cy} r="2.6" fill="currentColor" />
          </svg>
        </button>
      )}
      <button className={SQUARE} title="Turn the map left (< key)" aria-label="Turn the map left" aria-keyshortcuts="," onClick={() => onTurn(-1)}><Glyph name="turnLeft" className="size-6" /></button>
      <button className={SQUARE} title="Turn the map right (> key)" aria-label="Turn the map right" aria-keyshortcuts="." onClick={() => onTurn(1)}><Glyph name="turnRight" className="size-6" /></button>
      <button className={`${SQUARE} ${pressed ? ON : ''}`} title={always ? 'This view draws all buildings low' : 'Low buildings (X)'} aria-label="Low buildings" aria-keyshortcuts="X" aria-pressed={pressed} disabled={always} onClick={onLowToggle}><Glyph name="low" className="size-6" /></button>
      <button className={`${SQUARE} ${isEvening ? ON : ''}`} title={byDay ? 'This view is always by day' : 'Evening light (Z)'} aria-label="Evening light" aria-keyshortcuts="Z" aria-pressed={isEvening} disabled={byDay} onClick={onEveningToggle}><Glyph name="evening" className="size-6" /></button>
    </div>
  );
}
