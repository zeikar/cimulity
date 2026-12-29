/** Every sentence the home screen says about a saved city. */

import { MILESTONES } from '@/game/core/milestones';
import { formatSeed } from '@/game/core/seed';
import type { MapKind } from '@/game/core/mapKinds';
import { MAP_SIZES, type MapSize } from '@/game/core/mapSizes';
import { LAND_FROM } from '@/game/core/openLand';
import type { SavedCity } from '@/game/core/worldStore';

export const MAP_KIND_NAMES: Record<MapKind, string> = {
  lakes: 'Lakes',
  river: 'River',
  coast: 'Coast',
  plains: 'Plains',
  hills: 'Hills',
};

export const MAP_SIZE_NAMES: Record<MapSize, string> = { normal: 'Normal', large: 'Large' };

/** In New Game, about the size that is chosen. */
export const MAP_SIZE_NOTES: Record<MapSize, string> = {
  normal: `New land on one side at ${LAND_FROM.toLocaleString('en-US')} people`,
  large: 'All its land from the start',
};

export interface CitySummary {
  title: string;
  stats: string;
  /** Whether the map is large, kind of land, seed and last opened, as far as they are known; may be empty. */
  origin: string;
  deleteQuestion: string;
}

/** One line where there is room. In a narrow list it breaks after a dot, not inside a date. */
function joined(parts: readonly string[]): string {
  return parts.map((part) => part.replaceAll(' ', '\u00a0')).join('\u00a0· ');
}

export function citySummary({ number, world, seed, kind, opened }: Omit<SavedCity, 'picture'>): CitySummary {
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
    title: `City ${number}`,
    stats: joined([`${tier}, population ${population}`, `Year ${year}, Month ${month}`]),
    origin: joined([
      world.getMap().totalTiles === MAP_SIZES.large ** 2 ? MAP_SIZE_NAMES.large : '',
      kind === null ? '' : MAP_KIND_NAMES[kind],
      seed === null ? '' : `Seed ${formatSeed(seed)}`,
      opened === null ? '' : `Opened ${new Date(opened).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
    ].filter(Boolean)),
    deleteQuestion: `Delete City ${number} (${tier}, population ${population})? This cannot be undone.`,
  };
}
