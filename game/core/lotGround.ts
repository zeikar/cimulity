/**
 * The ground of a lot. A lot stands on a PAD: a level floor at the height of its street side, so the door meets the
 * pavement. The ground itself does not move; a retaining wall carries the pad where it is above the ground and holds the
 * hill back where it is below. A pad follows from the ground, the lot and its frontage alone, so nothing of it is saved.
 *
 * It never changes while the building stands: the ground under a road and a lot is held, and a lot grows away from its
 * street. Only a join, which makes another building, can give another pad.
 */

import type { Building } from './Building';
import type { Frontage, Rect } from './buildingFootprint';
import { SEA_LEVEL, tileVertices } from './Terrain';

export type HeightAt = (vx: number, vy: number) => number;

/** How far a corner of a lot may be above or below its pad, in steps of height: the highest wall. */
export const WALL_MAX_STEPS = 2;

/** Height of the pad of a lot, in halves of a step: halfway between the highest and the lowest corner of its side at the street. */
export function padHeight({ x, y, w, h }: Rect, frontage: Frontage, heightAt: HeightAt): number {
  let low = Infinity, high = -Infinity;
  const alongX = frontage === 'N' || frontage === 'S';
  for (let i = 0; i <= (alongX ? w : h); i++) {
    const height = alongX ? heightAt(x + i, frontage === 'N' ? y : y + h) : heightAt(frontage === 'W' ? x : x + w, y + i);
    low = Math.min(low, height);
    high = Math.max(high, height);
  }
  return (low + high) / 2;
}

/** The same for a building that stands: its house begins at the street, over the whole width of the lot. */
export const padOfBuilding = ({ structureRect, frontage }: Pick<Building, 'structureRect' | 'frontage'>, heightAt: HeightAt): number =>
  padHeight(structureRect, frontage, heightAt);

/** Whether a tile can be land of a lot with this pad: dry, and no corner further from it than WALL_MAX_STEPS. */
export function standsOnPad(x: number, y: number, pad: number, heightAt: HeightAt): boolean {
  return tileVertices(x, y).every(([vx, vy]) => {
    const height = heightAt(vx, vy);
    return height > SEA_LEVEL && Math.abs(height - pad) <= WALL_MAX_STEPS;
  });
}
