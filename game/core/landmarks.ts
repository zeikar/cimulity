/**
 * What a city must be like on the day a landmark is placed. Asked for only then: what stands, stays, also when the city changes.
 * Pure rules; ToolActions enforces them and the interface shows how far the city is.
 *
 * Both count people and not a share or a number of buildings, so that a city that grows never loses what it has earned while
 * its player saves for the price: new homes push a share down, and skyscrapers that merge are one.
 */

import { doorOf, isSkyscraper } from './Building';
import { buildingCapacity } from './buildingCapacity';
import { PARK_RADIUS } from './LandValueMap';
import type { GameMap } from './Map';
import type { LandmarkType, Structures } from './StructureMap';

/** In the order of the toolbar. */
export const LANDMARKS: readonly LandmarkType[] = ['botanical_garden', 'sky_tower'];

/** For the Sky Tower: jobs in skyscrapers. One of 3 by 3 tiles or more, or two smaller ones. */
export const SKYSCRAPER_JOBS_NEEDED = 400;
/** For the Botanical Garden: residents within PARK_RADIUS of a park. */
export const PARK_RESIDENTS_NEEDED = 2000;

export interface LandmarkProgress {
  readonly skyscraperJobs: number;
  readonly parkResidents: number;
}

export const NO_LANDMARK_PROGRESS: LandmarkProgress = { skyscraperJobs: 0, parkResidents: 0 };

export function landmarkProgress(map: GameMap, structures: Structures): LandmarkProgress {
  const parks = [...structures.iterStructures()].filter(({ type }) => type === 'park');
  let skyscraperJobs = 0;
  let parkResidents = 0;
  for (const building of map.getBuildings().iterBuildings()) {
    if (building.abandoned) continue;
    if (isSkyscraper(building)) skyscraperJobs += buildingCapacity(building);
    if (building.type !== 'residential') continue;
    const { x, y } = doorOf(building);
    if (parks.some(({ anchor }) => Math.max(Math.abs(anchor.x - x), Math.abs(anchor.y - y)) <= PARK_RADIUS)) parkResidents += buildingCapacity(building);
  }
  return { skyscraperJobs, parkResidents };
}

export function landmarkReady(type: LandmarkType, { skyscraperJobs, parkResidents }: LandmarkProgress): boolean {
  return type === 'sky_tower' ? skyscraperJobs >= SKYSCRAPER_JOBS_NEEDED : parkResidents >= PARK_RESIDENTS_NEEDED;
}
