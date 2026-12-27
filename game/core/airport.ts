/** What an airport does: shops all over the city can grow denser, and its noise takes land value from homes nearby. Pure. */

import { touchesRoad } from './roadGraph';
import type { Structure } from './StructureMap';
import type { World } from './World';

/** How far its noise reaches, which takes land value from homes as industry does: the Chebyshev distance in tiles from its nearest tile. */
export const NOISE_RADIUS = 6;

/** Those that a road touches. For the shops one is enough, wherever it stands. */
export const workingAirports = (world: World): Structure[] =>
  [...world.getStructureMap().iterStructures()].filter(({ type, footprint }) => type === 'airport' && touchesRoad(world.getMap(), footprint));
