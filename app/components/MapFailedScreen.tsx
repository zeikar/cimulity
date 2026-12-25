/** Stands in for the game when the map cannot be drawn: no tool, speed or panel would do anything without it. */

import { BUTTON, GO } from './ui';

export function MapFailedScreen({ webGLOff, unsaved, onMenu }: {
  webGLOff: boolean;
  /** The last try to save failed. */
  unsaved: boolean;
  onMenu: () => void;
}) {
  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-ground p-4 text-[14px] leading-normal">
      <div className="flex max-w-[480px] flex-col items-start sheet gap-4 rounded-xl p-5">
        <p role="alert">
          {webGLOff
            ? 'This browser cannot draw the map, because WebGL is off: turn on hardware acceleration in its settings, or try another browser.'
            : 'The map could not be drawn: reload the page, or try another browser.'}
        </p>
        {/* Menu tries once more to save. */}
        {unsaved && <p role="alert" className="font-medium text-bad">Not saved: storage full or blocked. A reload loses what is not saved. Make room first, then press Menu.</p>}
        <button autoFocus className={`${BUTTON} ${GO} px-4 py-2`} onClick={onMenu}>Menu</button>
      </div>
    </main>
  );
}
