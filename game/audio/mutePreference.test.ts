import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMuted, saveMuted } from './mutePreference';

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

describe('mute preference', () => {
  it('starts with sound on, and remembers the choice both ways', () => {
    stubStorage();
    expect(loadMuted()).toBe(false);
    saveMuted(true);
    expect(loadMuted()).toBe(true);
    saveMuted(false);
    expect(loadMuted()).toBe(false);
  });

  it('writes only its own key, so the city save is untouched', () => {
    const data = stubStorage({ 'cimulity:save:v21': 'city' });
    saveMuted(true);
    expect([...data]).toEqual([['cimulity:save:v21', 'city'], ['cimulity:muted', '1']]);
  });

  it('treats an unknown value as sound on', () => {
    stubStorage({ 'cimulity:muted': 'yes' });
    expect(loadMuted()).toBe(false);
  });

  it('keeps the choice until the page reloads when storage is blocked, full or missing', () => {
    const fail = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
    expect(loadMuted()).toBe(false);
    saveMuted(true);
    expect(loadMuted()).toBe(true);
    vi.stubGlobal('localStorage', undefined);
    saveMuted(false);
    expect(loadMuted()).toBe(false);
    saveMuted(true);
    expect(loadMuted()).toBe(true);
    // Once storage works again it decides, so a later choice in another tab counts.
    const data = stubStorage();
    saveMuted(true);
    data.set('cimulity:muted', '0');
    expect(loadMuted()).toBe(false);
  });
});
