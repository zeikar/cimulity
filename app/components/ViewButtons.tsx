/** How the map is looked at: a turn to either side, all buildings low, the time of day, and the page of sights. Once it is turned, a small map joins the buttons and leads back, and so does the way to new land while there is any to open. */

import { useEffect, useState } from 'react';
import type { Phase } from '@/game/render/dayClock';
import type { Direction } from '@/game/render/turn';
import type { Daytime } from '@/game/storedChoice';
import { Glyph } from './icons';
import { BUTTON, ON } from './ui';

const SQUARE = `${BUTTON} flex size-11 items-center justify-center aria-disabled:cursor-default aria-disabled:opacity-50 lg:size-9`;

/** Where the corner that was at the top at first is now, on the small map. */
const FIRST_CORNER = [[10, 4.5], [18, 10], [10, 15.5], [2, 10]] as const;

/** The way back outlasts the turn by this much, or the second click of a double click would use the tool on the map behind it. */
const BACK_STAYS_MS = 500;

const DAYTIME_LABELS: Record<Daytime, string> = { passes: 'Day and night take turns', day: 'Always day', night: 'Always night' };
/** Why the last two buttons are grey under some data views. */
const VIEW_IS_LOW = 'This view draws all buildings low';
const VIEW_IS_BY_DAY = 'This view is always by day';
/** Above the buttons after a choice, or a press on a grey one: a phone has no tooltip, and at noon "Always day" changes nothing on the map. */
const LABEL_MS = 2000;

export interface ViewButtonsProps {
  /** A panel has the right column. */
  besidePanel: boolean;
  direction: Direction;
  low: boolean;
  /** The data view draws all buildings low by itself. */
  always: boolean;
  daytime: Daytime;
  /** Of the day that passes over the city. */
  phase: Phase;
  /** A data view is on, which is drawn by day. */
  byDay: boolean;
  /** The page of sights is open. */
  sights: boolean;
  /** Whether the panel of new land is open; null while the city has none to open. */
  land: boolean | null;
  /** By quarters, clockwise on the screen. */
  onTurn: (quarters: number) => void;
  onTurnBack: () => void;
  onLowToggle: () => void;
  onDaytimeNext: () => void;
  onSights: () => void;
  onLand: () => void;
}

export function ViewButtons({ besidePanel, direction, low, always, daytime, phase, byDay, sights, land, onTurn, onTurnBack, onLowToggle, onDaytimeNext, onSights, onLand }: ViewButtonsProps) {
  const [cx, cy] = FIRST_CORNER[direction];
  const pressed = low || always;
  const says = DAYTIME_LABELS[daytime];
  const shown = byDay ? 'day' : daytime === 'passes' ? phase : daytime;
  const [back, setBack] = useState(direction !== 0);
  if (direction !== 0 && !back) setBack(true);
  useEffect(() => {
    if (direction !== 0) return;
    const timer = setTimeout(() => setBack(false), BACK_STAYS_MS);
    return () => clearTimeout(timer);
  }, [direction]);
  // An object, so that a second press on the same button starts the time again.
  const [label, setLabel] = useState<{ text: string } | null>(null);
  const [chosen, setChosen] = useState(daytime);
  if (chosen !== daytime) {
    setChosen(daytime);
    setLabel({ text: says });
  }
  useEffect(() => {
    if (label === null) return;
    const timer = setTimeout(() => setLabel(null), LABEL_MS);
    return () => clearTimeout(timer);
  }, [label]);
  // The reason goes with the view that gave it.
  const isOver = (label?.text === VIEW_IS_LOW && !always) || (label?.text === VIEW_IS_BY_DAY && !byDay);
  return (
    // data-panel: CameraController does not scroll the map while the mouse is over it.
    <div data-panel role="group" aria-label="View" className={`pointer-events-auto relative flex shrink-0 justify-end sheet gap-1 self-end rounded-xl p-1 max-sm:mt-auto max-sm:max-w-full max-sm:flex-wrap sm:col-start-3 sm:row-start-2 sm:justify-self-end ${besidePanel ? 'low-beside:col-span-2 low-beside:col-start-1' : ''}`}>
      {/* Always there, or a screen reader would miss its first words. `z-1`: it lies over the foot of a panel, whose fade (`goes-on`) comes later in the page. */}
      <div role="status" className="pointer-events-none absolute right-0 bottom-full z-1 pb-3 text-[13px] whitespace-nowrap">
        {label && !isOver && <div className="sheet rounded-xl px-3 py-1.5">{label.text}</div>}
      </div>
      {/* These two first, so that the others never move. */}
      {land !== null && <button className={`${SQUARE} ${land ? ON : 'text-good'}`} title="New land: choose a side to open" aria-label="New land" aria-expanded={land} onClick={onLand}><Glyph name="land" className="size-7" /></button>}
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
      <button className={`${SQUARE} ${pressed ? ON : ''}`} title={always ? VIEW_IS_LOW : 'Low buildings (X)'} aria-label="Low buildings" aria-keyshortcuts="X" aria-pressed={pressed} aria-disabled={always} onClick={always ? () => setLabel({ text: VIEW_IS_LOW }) : onLowToggle}><Glyph name="low" className="size-6" /></button>
      <button className={`${SQUARE} ${daytime !== 'passes' && !byDay ? ON : ''}`} title={byDay ? VIEW_IS_BY_DAY : `${says} (Z)`} aria-label={`Time of day: ${says}`} aria-keyshortcuts="Z" aria-disabled={byDay} onClick={byDay ? () => setLabel({ text: VIEW_IS_BY_DAY }) : onDaytimeNext}><Glyph name={shown === 'day' ? 'sun' : shown === 'night' ? 'moon' : 'lowSun'} className="size-6" /></button>
      <button className={`${SQUARE} ${sights ? ON : ''}`} title="Sights: what there is to see" aria-label="Sights" aria-expanded={sights} onClick={onSights}><Glyph name="sights" className="size-6" /></button>
    </div>
  );
}
