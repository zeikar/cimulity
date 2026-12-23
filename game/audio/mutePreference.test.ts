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

  it('survives blocked, full and missing storage', () => {
    const fail = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
    expect(loadMuted()).toBe(false);
    expect(() => saveMuted(true)).not.toThrow();
    vi.stubGlobal('localStorage', undefined);
    expect(loadMuted()).toBe(false);
    expect(() => saveMuted(true)).not.toThrow();
  });
});
