import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAYTIME, MUTED, SEASON } from './storedChoice';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  });
  return data;
}

describe('the choice of the time of day', () => {
  it('passes at first, and keeps each of the three', () => {
    const data = stubStorage();
    expect(DAYTIME.load()).toBe('passes');
    for (const daytime of ['night', 'day', 'passes'] as const) {
      DAYTIME.save(daytime);
      expect([DAYTIME.load(), data.get('cimulity:daytime')]).toEqual([daytime, daytime]);
    }
    data.set('cimulity:daytime', 'dusk');
    expect(DAYTIME.load()).toBe('passes');
  });
});

describe('the choice of the season', () => {
  it('passes at first and for an unknown value, and keeps each of the five', () => {
    const data = stubStorage();
    expect(SEASON.load()).toBe('passes');
    for (const season of ['winter', 'spring', 'summer', 'autumn', 'passes'] as const) {
      SEASON.save(season);
      expect([SEASON.load(), data.get('cimulity:season')]).toEqual([season, season]);
    }
    data.set('cimulity:season', 'monsoon');
    expect(SEASON.load()).toBe('passes');
  });
});

describe.each([['cimulity:muted', MUTED]] as const)('the choice %s', (key, choice) => {
  it('is off at first, and remembered both ways', () => {
    stubStorage();
    expect(choice.load()).toBe(false);
    choice.save(true);
    expect(choice.load()).toBe(true);
    choice.save(false);
    expect(choice.load()).toBe(false);
  });

  it('writes only its own key, so the city save is untouched', () => {
    const data = stubStorage({ 'cimulity:save:v21': 'city' });
    choice.save(true);
    expect([...data]).toEqual([['cimulity:save:v21', 'city'], [key, '1']]);
  });

  it('is off for an unknown value', () => {
    stubStorage({ [key]: 'yes' });
    expect(choice.load()).toBe(false);
  });

  it('holds until the page reloads when storage is blocked, full or missing', () => {
    const fail = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
    expect(choice.load()).toBe(false);
    choice.save(true);
    expect(choice.load()).toBe(true);
    vi.stubGlobal('localStorage', undefined);
    choice.save(false);
    expect(choice.load()).toBe(false);
    choice.save(true);
    expect(choice.load()).toBe(true);
    // Once storage works again it decides, so a later choice in another tab counts.
    const data = stubStorage();
    choice.save(true);
    data.set(key, '0');
    expect(choice.load()).toBe(false);
  });
});
