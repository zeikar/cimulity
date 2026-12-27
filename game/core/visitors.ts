/** People who come to the city by sea, and what they spend in it. Pure. */

import { isBuildingPowered } from './PowerMap';
import { buildingCapacity } from './buildingCapacity';
import { doorOf } from './Building';
import { isNear } from './harbour';
import type { Structure } from './StructureMap';
import type { World } from './World';

/** A month, for every job in the shops that they find. */
export const VISITOR_SPENDING = 3;

/** What the visitors of `terminals` spend in a month. They go to every shop near one that is open, once however many terminals it is near. */
export function visitorSpending(world: World, terminals: readonly Structure[]): number {
  if (terminals.length === 0) return 0;
  let jobs = 0;
  for (const building of world.getMap().getBuildings().iterBuildings()) {
    if (building.type !== 'commercial' || building.abandoned || !isBuildingPowered(building, world.getPowerMap())) continue;
    const { x, y } = doorOf(building);
    if (isNear(terminals, x, y)) jobs += buildingCapacity(building);
  }
  return jobs * VISITOR_SPENDING;
}
