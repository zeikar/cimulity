/** Outline of an area of tiles, with a loop per separate part and per hole. Pure. */

import type { TileCoord } from '../types/coordinates';

/** Corner of a tile clockwise on the screen: 0 top, 1 right, 2 bottom, 3 left. */
export type OutlinePoint = { readonly tile: TileCoord; readonly corner: 0 | 1 | 2 | 3 };

/** Step to the tile across side `i`, which runs from corner `i` to the next one. */
const ACROSS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export function outlineLoops(tiles: ReadonlyArray<TileCoord>): OutlinePoint[][] {
  const area = new Set(tiles.map(({ x, y }) => `${x},${y}`));
  const has = ({ x, y }: TileCoord) => area.has(`${x},${y}`);
  const across = ({ x, y }: TileCoord, side: number): TileCoord => {
    const [dx, dy] = ACROSS[side % 4];
    return { x: x + dx, y: y + dy };
  };

  const done = new Set<string>();
  const loops: OutlinePoint[][] = [];
  for (const first of tiles) {
    for (let firstSide = 0; firstSide < 4; firstSide++) {
      if (has(across(first, firstSide))) continue;
      const loop: OutlinePoint[] = [];
      let tile = first;
      let side = firstSide;
      for (;;) {
        const key = `${tile.x},${tile.y},${side}`;
        if (done.has(key)) break;
        done.add(key);
        loop.push({ tile, corner: side as OutlinePoint['corner'] });
        // Clockwise round the area: turn into the tile's own next side, else go straight on, else
        // turn outwards. Tiles that only touch at a corner so get a loop each.
        const next = across(tile, side + 1);
        if (!has(next)) {
          side = (side + 1) % 4;
        } else if (!has(across(next, side))) {
          tile = next;
        } else {
          tile = across(next, side);
          side = (side + 3) % 4;
        }
      }
      if (loop.length > 0) loops.push(loop);
    }
  }
  return loops;
}
