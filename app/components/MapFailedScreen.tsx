/** Stands in for the game when the map cannot be drawn: no tool, speed or panel would do anything without it. */

import { BUTTON, ON } from './ui';

export function MapFailedScreen({ webGLOff, onMenu }: { webGLOff: boolean; onMenu: () => void }) {
  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-ground p-4 font-mono text-[14px] leading-normal text-white">
      <div className="flex max-w-[480px] flex-col items-start gap-4 rounded-md bg-panel p-5">
        <p role="alert">
          {webGLOff
            ? 'This browser cannot draw the map, because WebGL is off: turn on hardware acceleration in its settings, or try another browser.'
            : 'The map could not be drawn: reload the page, or try another browser.'}
        </p>
        <button autoFocus className={`${BUTTON} ${ON} px-4 py-2`} onClick={onMenu}>Menu</button>
      </div>
    </main>
  );
}
