/** Every sentence the home screen says about a saved city. */

import { MILESTONES } from '@/game/core/milestones';
import { formatSeed } from '@/game/core/seed';
import type { SavedCity } from '@/game/core/worldStore';

export interface CitySummary {
  title: string;
  stats: string;
  /** Seed and last opened, as far as they are known; may be empty. */
  origin: string;
  deleteQuestion: string;
}

export function citySummary({ number, world, seed, opened }: SavedCity): CitySummary {
  if (world === null) {
    return {
      title: `City ${number}`,
      stats: 'This city is damaged and cannot be loaded.',
      origin: '',
      deleteQuestion: `Delete City ${number}? It is damaged and cannot be loaded. This cannot be undone.`,
    };
  }
  const tier = MILESTONES[world.getMilestone()].name;
  const { year, month } = world.getDate();
  const population = world.getPopulation().toLocaleString('en-US');
  return {
    title: `City ${number} · ${tier}`,
    stats: `Population ${population} · Year ${year}, Month ${month}`,
    origin: [
      seed === null ? '' : `Seed ${formatSeed(seed)}`,
      opened === null ? '' : `Opened ${new Date(opened).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
    ].filter(Boolean).join(' · '),
    deleteQuestion: `Delete City ${number} (${tier}, population ${population})? This cannot be undone.`,
  };
}
