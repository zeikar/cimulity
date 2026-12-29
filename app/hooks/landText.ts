// landText: every sentence about the land beside a city, and where each side lies on the screen.

import { SIDES } from '@/game/core/openLand';
import type { Side, Tract } from '@/game/core/openLand';
import type { Direction } from '@/game/render/turn';

/** Clockwise, from where the north of core lies before any turn. */
const CORNERS = ['Upper right', 'Lower right', 'Lower left', 'Upper left'] as const;

/** Where the player sees `side` while the map is turned by `direction`. */
export function cornerOf(side: Side, direction: Direction): string {
  return CORNERS[(SIDES.indexOf(side) + direction) % 4];
}

const WATER = { coast: 'a coast', river: 'a river', lakes: 'lakes' } as const;

/** What lies on that side, or why it cannot be opened. */
export function tractText({ hasHills, water, closed }: Pick<Tract, 'hasHills' | 'water' | 'closed'>): string {
  if (closed === 'sea') return 'Open sea.';
  if (closed === 'ships') return 'Your ships come from here.';
  return `${hasHills ? 'Hills' : 'Flat land'}${water === null ? '' : ` and ${WATER[water]}`}.`;
}

/** Before a side is chosen. */
export function chooseText(tracts: readonly Pick<Tract, 'closed'>[]): string {
  return tracts.every(({ closed }) => closed !== null) ? 'No side can be opened now.' : 'Choose a side to see what is there.';
}
