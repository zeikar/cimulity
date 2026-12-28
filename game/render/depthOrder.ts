/**
 * Back-to-front draw order for buildings and structures of any rectangle size.
 *
 * One sort key per rectangle cannot be right once sides differ: a long building beside a
 * small one needs a different key for each neighbour. Instead every cell waits for its -x
 * and -y neighbours. Empty cells take part, so the order also holds across a road.
 *
 * What moves on roads must not change this order all the time, because that is slow. So the cells also
 * lie in layers: a new one begins wherever a road follows something else, and everything on the
 * roads of a layer can be drawn at once, after all earlier layers and before the rest of its own.
 * A track counts as a road here, because trains run on it.
 */

import { quayOf } from '../core/harbour';
import { turnOf, type CityView } from './cityView';
import type { Rect } from '../core/buildingFootprint';
import { isHarbour, structureFootprintSize, type Structure } from '../core/StructureMap';
import { TileType } from '../core/Tile';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { ISO_CONFIG, tileToScreen } from './IsoTransform';

/**
 * Rank per cell, row by row: its layer times the number of cells, plus its place among all cells.
 * All cells of one rectangle share a rank.
 */
export function depthRanks(
  width: number,
  height: number,
  rects: Iterable<Rect>,
  isRoad: (x: number, y: number) => boolean = () => false,
): Int32Array {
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
  const layers = new Int32Array(width * height);
  const ready = [0];
  for (let place = 0; place < ready.length; place++) {
    const root = ready[place];
    const { x, y, w, h } = rectAt.get(root) ?? { x: root % width, y: Math.floor(root / width), w: 1, h: 1 };
    const fromRoad = isRoad(x, y);
    const release = (cx: number, cy: number) => {
      const next = owner[cy * width + cx];
      layers[next] = Math.max(layers[next], layers[root] + (!fromRoad && isRoad(cx, cy) ? 1 : 0));
      if (--waiting[next] === 0) ready.push(next);
    };
    const rank = layers[root] * width * height + place;
    for (let cy = y; cy < y + h; cy++) ranks.fill(rank, cy * width + x, cy * width + x + w);
    if (x + w < width) for (let cy = y; cy < y + h; cy++) release(x + w, cy);
    if (y + h < height) for (let cx = x; cx < x + w; cx++) release(cx, y + h);
  }
  return ranks;
}

/** The quay lies beside the ground of its harbour, and cranes stand on it. */
function withQuay(world: CityView, rect: Rect, way: Structure['way']): Rect {
  const turn = turnOf(world);
  const cells = [rect, ...quayOf({ anchor: turn.coreRect(rect), way }).map((cell) => ({ ...turn.tile(cell), w: 1, h: 1 }))];
  const x = Math.min(...cells.map((cell) => cell.x)), y = Math.min(...cells.map((cell) => cell.y));
  return { x, y, w: Math.max(...cells.map((cell) => cell.x + cell.w)) - x, h: Math.max(...cells.map((cell) => cell.y + cell.h)) - y };
}

/**
 * For each px that something on a tile stands farther down on the screen than the middle of the tile: what stands on one tile sorts by
 * its feet. That is 0.16 at most, far inside the whole-number step between ranks, so it never reorders distinct tiles.
 */
export const WITHIN_TILE_DEPTH = 0.01;

/** The same for a point of the ground, from the rank of its tile. */
export const depthOfFeet = (tile: TileCoord, { x, y }: ScreenCoord): number => (tileToScreen({ x: x - tile.x, y: y - tile.y }).y - ISO_CONFIG.TILE_HEIGHT / 2) * WITHIN_TILE_DEPTH;

/** The ranks of the current city. TileRenderer updates it; the other renderers read it. */
export class DepthOrder {
  private width = 0;
  private ranks: Int32Array = new Int32Array(0);
  /** Counts the changes of the city. */
  revision = 0;

  update(world: CityView): void {
    this.revision++;
    const map = world.getMap();
    const rects: Rect[] = [];
    for (const { structureRect } of map.getBuildings().iterBuildings()) rects.push(structureRect);
    for (const { type, anchor, way } of world.getStructureMap().iterStructures()) {
      const rect = { ...anchor, ...structureFootprintSize(type) };
      rects.push(isHarbour(type) ? withQuay(world, rect, way) : rect);
    }
    this.width = map.getWidth();
    const rails = world.getRails();
    const isWay = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD || rails.has(x, y);
    this.ranks = depthRanks(this.width, map.getHeight(), rects, isWay);
  }

  zIndexAt(x: number, y: number): number {
    return this.ranks[y * this.width + x];
  }

  /** Of a tree or the like of a tile, at a point of the ground. In the middle of a scene of a park it is on the corner of four tiles and counts to the front one, as all that is drawn there. */
  zIndexOf(tile: TileCoord, point: ScreenCoord): number {
    const on = point.x % 1 === 0 && point.y % 1 === 0 ? point : tile;
    return this.zIndexAt(on.x, on.y) + depthOfFeet(on, point);
  }

  layerAt(x: number, y: number): number {
    return Math.floor(this.zIndexAt(x, y) / this.ranks.length);
  }

  /** Of everything that drives on the roads of `layer`: between the layer before it and the rest of its own. */
  roadZIndex(layer: number): number {
    return layer * this.ranks.length - 0.5;
  }
}
