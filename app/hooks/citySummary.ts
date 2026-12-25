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

/** One line where there is room. In a narrow list it breaks after a dot, not inside a date. */
function joined(parts: readonly string[]): string {
  return parts.map((part) => part.replaceAll(' ', '\u00a0')).join('\u00a0· ');
}

export function citySummary({ number, world, seed, opened }: SavedCity): CitySummary {
  if (world === null) {
    return {
      title: `City ${number}`,
      stats: 'This city is damaged or from a newer version. Reload the page first.',
      origin: '',
      deleteQuestion: `Delete City ${number}? It is damaged or from a newer version. This cannot be undone.`,
    };
  }
  const tier = MILESTONES[world.getMilestone()].name;
  const { year, month } = world.getDate();
  const population = world.getPopulation().toLocaleString('en-US');
  return {
    title: `City ${number} · ${tier}`,
    stats: joined([`Population ${population}`, `Year ${year}, Month ${month}`]),
    origin: joined([
      seed === null ? '' : `Seed ${formatSeed(seed)}`,
      opened === null ? '' : `Opened ${new Date(opened).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
    ].filter(Boolean)),
    deleteQuestion: `Delete City ${number} (${tier}, population ${population})? This cannot be undone.`,
  };
}
