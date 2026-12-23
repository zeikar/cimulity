/**
 * The mute choice in localStorage. It has its own key, so another city, a new save version or a
 * rejected save never changes it.
 */

const STORAGE_KEY = 'cimulity:muted';

/** Sound is on unless the player muted it, or storage cannot be read. */
export function loadMuted(): boolean {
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
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Nothing to recover: only the memory of the choice is lost.
  }
}
