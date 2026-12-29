/** Which water freezes in winter: lakes that lie wholly on the map. What reaches its edge is a river or the sea, and all ships come from there. Pure. */

import { SEA_LEVEL } from '../core/Terrain';
import type { TerrainView } from './cityView';

/** The share of the winter at which there is the first ice, when the first snow lies, and at which the deepest lake is under it. */
export const FREEZE = { from: 0.2, to: 0.9 } as const;

/** 0..1, for a boat that has to be ashore before the first ice. `snow`: how much of the winter is there. */
export const beforeIce = (snow: number): number => Math.max(0, Math.min(1, 1 - snow / FREEZE.from));

/** For each corner of the tiles, row by row: 1 in a lake that freezes. */
export function frozenCorners(terrain: TerrainView): Uint8Array {
  const [w, h] = [terrain.getWidth(), terrain.getHeight()];
  const across = w + 1;
  const frozen = new Uint8Array(across * (h + 1));
  for (let y = 0, n = 0; y <= h; y++) for (let x = 0; x <= w; x++, n++) frozen[n] = terrain.getVertexHeight(x, y) <= SEA_LEVEL ? 1 : 0;
  // By tiles, because water is drawn on those with four wet corners: a row of wet corners between two lakes is a beach.
  const water = new Uint8Array(w * h);
  for (let y = 0, n = 0; y < h; y++) for (let x = 0; x < w; x++, n++) {
    const at = y * across + x;
    water[n] = frozen[at] & frozen[at + 1] & frozen[at + across] & frozen[at + across + 1];
  }
  const open: number[] = [];
  const reach = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h || water[y * w + x] === 0) return;
    water[y * w + x] = 0;
    open.push(y * w + x);
  };
  // From the edge inwards.
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) reach(x, y);
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) reach(x, y);
  for (const n of open) {
    const [x, y] = [n % w, Math.floor(n / w)];
    for (const at of [y * across + x, (y + 1) * across + x]) frozen[at] = frozen[at + 1] = 0;
    // Also where two tiles only meet at a corner: the drawn water runs through there.
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) reach(x + dx, y + dy);
  }
  // A puddle of a few wet corners there has no such tile.
  for (let x = 0; x <= w; x++) frozen[x] = frozen[h * across + x] = 0;
  for (let y = 0; y <= h; y++) frozen[y * across] = frozen[y * across + w] = 0;
  return frozen;
}
