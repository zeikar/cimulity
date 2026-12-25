/**
 * Choices of the player in localStorage. Each has a key of its own, so another city, a new save version or a
 * rejected save never changes it.
 */

export interface StoredChoice<T> {
  /** The first of the values until the player chose otherwise, or if storage cannot be read. */
  load(): T;
  /** Best-effort: when storage is full or blocked, the choice still holds until the page reloads. */
  save(value: T): void;
}

/** `values`: each with the text it is stored as. */
function storedChoice<T>(key: string, values: readonly (readonly [text: string, value: T])[]): StoredChoice<T> {
  const [[, first]] = values;
  /** A choice storage did not take. Every visit to a city loads the choice again, so it has to outlive that. */
  let unsaved: T | null = null;
  return {
    load() {
      if (unsaved !== null) return unsaved;
      try {
        const text = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
        return values.find(([stored]) => stored === text)?.[1] ?? first;
      } catch {
        // Storage blocked by the browser: use the default.
        return first;
      }
    },
    save(value) {
      try {
        localStorage.setItem(key, values.find((one) => one[1] === value)![0]);
        unsaved = null;
      } catch {
        unsaved = value;
      }
    },
  };
}

export const MUTED = storedChoice('cimulity:muted', [['0', false], ['1', true]]);

/** Whether the time of day passes, or it is always day or night. */
export type Daytime = 'passes' | 'day' | 'night';
export const DAYTIME = storedChoice<Daytime>('cimulity:daytime', [['passes', 'passes'], ['day', 'day'], ['night', 'night']]);

/** Whether seasons take turns, or it is always one of them. */
export type SeasonChoice = 'passes' | 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASON = storedChoice<SeasonChoice>('cimulity:season', [['passes', 'passes'], ['spring', 'spring'], ['summer', 'summer'], ['autumn', 'autumn'], ['winter', 'winter']]);
