/**
 * Back-to-front draw order for buildings and structures of any rectangle size.
 *
 * One sort key per rectangle cannot be right once sides differ: a long building beside a
 * small one needs a different key for each neighbour. Instead every cell waits for its -x
 * and -y neighbours. Empty cells take part, so the order also holds across a road.
 */

import type { World } from '../core/World';
import type { Rect } from '../core/buildingFootprint';
import { structureFootprintSize } from '../core/StructureMap';

/** Rank per cell, row by row. All cells of one rectangle share a rank. */
export function depthRanks(width: number, height: number, rects: Iterable<Rect>): Int32Array {
  const owner = Int32Array.from({ length: width * height }, (_, i) => i);
  const rectAt = new Map<number, Rect>();
  for (const rect of rects) {
    const root = rect.y * width + rect.x;
    rectAt.set(root, rect);
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      owner.fill(root, y * width + rect.x, y * width + rect.x + rect.w);
    }
  }

  const waiting = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x > 0 && owner[i - 1] !== owner[i]) waiting[owner[i]]++;
      if (y > 0 && owner[i - width] !== owner[i]) waiting[owner[i]]++;
    }
  }

  const ranks = new Int32Array(width * height);
  const ready = [0];
  const release = (i: number) => {
    if (--waiting[owner[i]] === 0) ready.push(owner[i]);
  };
  for (let rank = 0; rank < ready.length; rank++) {
    const root = ready[rank];
    const { x, y, w, h } = rectAt.get(root) ?? { x: root % width, y: Math.floor(root / width), w: 1, h: 1 };
    for (let cy = y; cy < y + h; cy++) ranks.fill(rank, cy * width + x, cy * width + x + w);
    if (x + w < width) for (let cy = y; cy < y + h; cy++) release(cy * width + x + w);
    if (y + h < height) for (let cx = x; cx < x + w; cx++) release((y + h) * width + cx);
  }
  return ranks;
}

/** The ranks of the current city. TileRenderer updates it; the other renderers read it. */
export class DepthOrder {
  private width = 0;
  private ranks: Int32Array = new Int32Array(0);

  update(world: World): void {
    const map = world.getMap();
    const rects: Rect[] = [];
    for (const { structureRect } of map.getBuildings().iterBuildings()) rects.push(structureRect);
    for (const { type, anchor } of world.getStructureMap().iterStructures()) {
      rects.push({ ...anchor, ...structureFootprintSize(type) });
    }
    this.width = map.getWidth();
    this.ranks = depthRanks(this.width, map.getHeight(), rects);
  }

  zIndexAt(x: number, y: number): number {
    return this.ranks[y * this.width + x];
  }
}
