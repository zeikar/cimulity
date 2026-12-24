/** Towers one can see through, because they hide the tile that a tool is about to change. Pure but for the function that sets the opacity. */

import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { covers, type PickTarget } from './buildingPick';
import type { Resize } from './life/construction';

/** Lower ones hide a tile or two, and would flicker all the way along a drag. */
export const TOWER_PX = 80;
export const SEE_THROUGH = 0.25;

/** A building as it is drawn now, and what sets its opacity; null while it is being built. */
export type FadeTarget = PickTarget & { resize: Resize | null };

export class SeeThrough {
  private faded = new Set<Resize>();

  isFaded({ resize }: FadeTarget): boolean {
    return resize !== null && this.faded.has(resize);
  }

  /**
   * `points`: what of the tile in hand must be seen, such as the middle of its ground; none without a tool. `own`: the tile
   * that stands for the building on it, which stays solid. True if one sees through others than before.
   */
  render(targets: () => Iterable<FadeTarget>, points: readonly ScreenCoord[], own: TileCoord | null): boolean {
    if (points.length === 0 && this.faded.size === 0) return false;
    const before = this.faded;
    this.faded = new Set();
    let changed = false;
    for (const target of targets()) {
      const { resize, tile, silhouette } = target;
      if (resize === null) continue;
      const isOwn = tile.x === own?.x && tile.y === own.y;
      const hides = !isOwn && -silhouette.minY >= TOWER_PX && points.some((point) => covers(target, point));
      if (hides) this.faded.add(resize);
      if (hides === before.has(resize)) continue;
      resize(1, hides ? SEE_THROUGH : 1);
      changed = true;
    }
    return changed;
  }
}
