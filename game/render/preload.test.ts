import { afterEach, expect, it, vi } from 'vitest';
import { openingSeasons } from './preload';

afterEach(() => vi.unstubAllGlobals());

it('fetches the season of a new city, and after it the one that the saved city opens in', () => {
  expect(openingSeasons(null)).toEqual(['spring']);
  expect(openingSeasons(2)).toEqual(['spring']);
  expect(openingSeasons(9)).toEqual(['spring', 'autumn']);
  expect(openingSeasons(12)).toEqual(['spring', 'winter']);
});

it('fetches only the season that the player holds', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'winter' });
  expect(openingSeasons(9)).toEqual(['winter']);
});
