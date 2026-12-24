/** Where one sign speaks for many tiles that lack the same thing. Pure. */

import type { TileCoord } from '@/game/types/coordinates';

/** An area of more tiles than one block of this side has gets a sign in every such block. */
const BLOCK = 4;

/** The tile nearest to the middle of `tiles`, if possible one that is `free`. */
function middleOf(tiles: readonly TileCoord[], free: (tile: TileCoord) => boolean): TileCoord {
  const mean = (of: (tile: TileCoord) => number) => tiles.reduce((sum, tile) => sum + of(tile), 0) / tiles.length;
  const [x, y] = [mean((tile) => tile.x), mean((tile) => tile.y)];
  const far = (tile: TileCoord) => Math.hypot(tile.x - x, tile.y - y);
  const open = tiles.filter(free);
  return (open.length > 0 ? open : tiles).reduce((best, tile) => (far(tile) < far(best) - 1e-9 ? tile : best));
}

/** One tile per connected area, or per block of a large one. `free`: a sign there covers nothing. */
export function signPlaces(tiles: readonly TileCoord[], free: (tile: TileCoord) => boolean = () => true): TileCoord[] {
  const keyOf = (x: number, y: number) => `${x},${y}`;
  const left = new Map(tiles.map((tile) => [keyOf(tile.x, tile.y), tile]));
  const places: TileCoord[] = [];
  for (const first of tiles) {
    if (!left.delete(keyOf(first.x, first.y))) continue;
    const area = [first];
    for (const { x, y } of area) {
      for (const [nx, ny] of [[x + 1, y], [x, y + 1], [x - 1, y], [x, y - 1]]) {
        const next = left.get(keyOf(nx, ny));
        if (next === undefined) continue;
        left.delete(keyOf(nx, ny));
        area.push(next);
      }
    }
    if (area.length <= BLOCK * BLOCK) {
      places.push(middleOf(area, free));
      continue;
    }
    const blocks = new Map<string, TileCoord[]>();
    for (const tile of area) {
      const key = keyOf(Math.floor(tile.x / BLOCK), Math.floor(tile.y / BLOCK));
      blocks.set(key, [...(blocks.get(key) ?? []), tile]);
    }
    // A strip at the edge of a block belongs to the sign next to it.
    const whole = [...blocks.values()].filter((block) => block.length > BLOCK);
    places.push(...(whole.length > 0 ? whole : [area]).map((block) => middleOf(block, free)));
  }
  return places;
}
