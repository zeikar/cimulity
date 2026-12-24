import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVENING, MUTED } from './storedChoice';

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

describe.each([['cimulity:muted', MUTED], ['cimulity:evening', EVENING]] as const)('the choice %s', (key, choice) => {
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
