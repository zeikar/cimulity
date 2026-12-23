'use client';

/** Stands in for the game once another tab has opened this city: only one of them may play and save it. */

import { hasUnsavedPlay, keepAsNewCity, reopenCity } from '@/game/core/worldStore';
import { BUTTON, ON } from './ui';

const CHOICE = `${BUTTON} px-4 py-2`;

export function OtherTabScreen({ onPlay, onMenu }: { onPlay: () => void; onMenu: () => void }) {
  const unsaved = hasUnsavedPlay();
  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-[#1a1a1a] p-4 font-mono text-[14px] leading-normal text-white">
      <div className="flex max-w-[480px] flex-col gap-4 rounded-md bg-panel p-5">
        <h1 className="text-[20px] font-bold">This city was opened in another tab</h1>
        <p>It has stopped here, so that the two tabs do not overwrite each other. Play Here goes on from the last save of the other tab and stops the city there.</p>
        {unsaved && <p className="text-bad">This tab could not save your latest changes, because the browser&apos;s storage is full or blocked. Keep as New City goes on with them here, as a separate city. Play Here and Menu lose them.</p>}
        <div className="flex flex-wrap gap-2">
          {/* The home screen lists a city that is gone or damaged by now. */}
          <button autoFocus={!unsaved} className={`${CHOICE} ${unsaved ? '' : ON}`} onClick={() => (reopenCity() ? onPlay() : onMenu())}>Play Here</button>
          {/* The focus goes to what loses nothing: the player may be pressing Space or Enter just now. */}
          {unsaved && <button autoFocus className={`${CHOICE} ${ON}`} onClick={() => { keepAsNewCity(); onPlay(); }}>Keep as New City</button>}
          <button className={CHOICE} onClick={onMenu}>Menu</button>
        </div>
      </div>
    </main>
  );
}
