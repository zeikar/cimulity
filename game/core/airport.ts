/** What an airport does: shops round it can grow denser, and its noise takes land value from homes nearby. Pure. */

import { touchesRoad } from './roadGraph';
import type { Structure } from './StructureMap';
import type { World } from './World';

/** Chebyshev distance in tiles, from the nearest tile of the airport. */
export const AIRPORT_RADIUS = 16;
/** The same for its noise, which takes land value from homes as industry does. */
export const NOISE_RADIUS = 6;

/** Those that a road touches. */
export const workingAirports = (world: World): Structure[] =>
  [...world.getStructureMap().iterStructures()].filter(({ type, footprint }) => type === 'airport' && touchesRoad(world.getMap(), footprint));
