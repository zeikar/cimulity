/**
 * Yes-or-no choices of the player in localStorage. Each has a key of its own, so another city, a new save version or a
 * rejected save never changes it.
 */

export interface StoredChoice {
  /** False until the player chose otherwise, or if storage cannot be read. */
  load(): boolean;
  /** Best-effort: when storage is full or blocked, the choice still holds until the page reloads. */
  save(on: boolean): void;
}

function storedChoice(key: string): StoredChoice {
  /** A choice storage did not take. Every visit to a city loads the choice again, so it has to outlive that. */
  let unsaved: boolean | null = null;
  return {
    load() {
      if (unsaved !== null) return unsaved;
      try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
      } catch {
        // Storage blocked by the browser: use the default.
        return false;
      }
    },
    save(on) {
      try {
        localStorage.setItem(key, on ? '1' : '0');
        unsaved = null;
      } catch {
        unsaved = on;
      }
    },
  };
}

export const MUTED = storedChoice('cimulity:muted');
export const EVENING = storedChoice('cimulity:evening');
