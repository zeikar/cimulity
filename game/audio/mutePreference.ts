/**
 * The mute choice in localStorage. It has its own key, so another city, a new save version or a
 * rejected save never changes it.
 */

const STORAGE_KEY = 'cimulity:muted';

/** A choice storage did not take. Every visit to a city loads the choice again, so it has to outlive the SoundPlayer. */
let unsaved: boolean | null = null;

/** Sound is on unless the player muted it, or storage cannot be read. */
export function loadMuted(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    // Storage blocked by the browser: use the default.
    return false;
  }
}

/** Best-effort: when storage is full or blocked, the choice still holds until the page reloads. */
export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
    unsaved = null;
  } catch {
    unsaved = muted;
  }
}
