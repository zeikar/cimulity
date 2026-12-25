import { afterEach, expect, it, vi } from 'vitest';
import { openingSeasons, preloadMap } from './preload';

const loaded = vi.hoisted((): string[] => []);
vi.mock('pixi.js', async (original) => ({ ...(await original<typeof import('pixi.js')>()), loadEnvironmentExtensions: async () => { loaded.push('environment'); } }));
vi.mock('./webglRenderer', () => { loaded.push('renderer'); return {}; });
vi.mock('./visuals/polygon/faceTexture', () => ({ preloadFaceTextures: async () => { loaded.push('ground'); } }));
vi.mock('./visuals/polygon/seasonPictures', () => ({ loadSeason: async (season: string) => { loaded.push(season); } }));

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

it('fetches the scripts, then the ground, then the seasons', async () => {
  await preloadMap(9);
  expect(loaded.slice(0, 2).sort()).toEqual(['environment', 'renderer']);
  expect(loaded.slice(2)).toEqual(['ground', 'spring', 'autumn']);
});
