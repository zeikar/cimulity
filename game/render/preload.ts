/** Fetches what a map needs before there is one. All of it goes through the caches that PixiApp.init asks, so nothing is fetched twice. */

import { loadEnvironmentExtensions } from 'pixi.js';
import { SEASON } from '../storedChoice';
import { SeasonClock, seasonAt } from './seasonClock';
import { preloadFaceTextures } from './visuals/polygon/faceTexture';
import { loadSeason } from './visuals/polygon/seasonPictures';
import type { Season } from './visuals/style/seasons';

/** The seasons that a new city and one saved in `month` open in: first what every new city needs. */
export function openingSeasons(month: number | null): Season[] {
  const choice = SEASON.load();
  if (choice !== 'passes') return [choice];
  return [...new Set([1, month ?? 1].map((one) => seasonAt(SeasonClock.ofMonth(one)).from))];
}

/** `month`: of the city that Continue opens, null without one. One after the other, so that what Start needs first comes first. */
export async function preloadMap(month: number | null): Promise<void> {
  await Promise.all([loadEnvironmentExtensions(false), import('./webglRenderer')]);
  await preloadFaceTextures();
  for (const season of openingSeasons(month)) await loadSeason(season);
}
