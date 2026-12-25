'use client';

/** Stands in for the game once another tab has opened or deleted this city: only one of them may play and save it. */

import { useSyncExternalStore } from 'react';
import { hasUnsavedPlay, isCityDeleted, keepAsNewCity, reopenCity } from '@/game/core/worldStore';
import { useBack } from './cityEntry';
import { BUTTON, GO } from './ui';

const CHOICE = `${BUTTON} px-4 py-2`;

function onStorage(changed: () => void): () => void {
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export function OtherTabScreen({ onPlay, onMenu }: { onPlay: () => void; onMenu: () => void }) {
  // The other tab can delete the city later, too.
  const deleted = useSyncExternalStore(onStorage, isCityDeleted, () => false);
  const onlyHere = deleted || hasUnsavedPlay();
  useBack(() => {
    onMenu();
    return true;
  });
  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-ground p-4 text-[14px] leading-normal">
      <div className="flex max-w-[480px] flex-col sheet gap-4 rounded-xl p-5">
        <h1 className="text-[20px] font-bold">This city was {deleted ? 'deleted' : 'opened'} in another tab</h1>
        {deleted ? (
          <p>It has stopped here and is not saved any more. Keep as New City goes on with it, as a separate city. Menu leaves it deleted.</p>
        ) : (
          <p>It has stopped here, so that the two tabs do not overwrite each other. Play Here goes on from the last save of the other tab and stops the city there.</p>
        )}
        {onlyHere && !deleted && <p className="font-medium text-bad">This tab could not save your latest changes, because the browser&apos;s storage is full or blocked. Keep as New City goes on with them here, as a separate city. Play Here and Menu lose them.</p>}
        <div className="flex flex-wrap gap-2">
          {/* The home screen lists a city that is damaged by now. */}
          {!deleted && <button autoFocus={!onlyHere} className={`${CHOICE} ${onlyHere ? '' : GO}`} onClick={() => (reopenCity() ? onPlay() : onMenu())}>Play Here</button>}
          {/* The focus goes to what loses nothing: the player may be pressing Space or Enter just now. */}
          {onlyHere && <button autoFocus className={`${CHOICE} ${GO}`} onClick={() => { keepAsNewCity(); onPlay(); }}>Keep as New City</button>}
          <button className={CHOICE} onClick={onMenu}>Menu</button>
        </div>
      </div>
    </main>
  );
}
