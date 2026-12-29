/** Which water freezes in winter: lakes that lie wholly on the map. What reaches its edge is a river or the sea, and all ships come from there. Pure. */

import { SEA_LEVEL } from '../core/Terrain';
import type { TerrainView } from './cityView';

/** The share of the winter at which there is the first ice, when the first snow lies, and at which the deepest lake is under it. */
export const FREEZE = { from: 0.2, to: 0.9 } as const;

/** 0..1, for a boat that has to be ashore before the first ice. `snow`: how much of the winter is there. */
export const beforeIce = (snow: number): number => Math.max(0, Math.min(1, 1 - snow / FREEZE.from));

/** For each corner of the tiles, row by row: 1 in a lake that freezes. */
export function frozenCorners(terrain: TerrainView): Uint8Array {
  const [across, down] = [terrain.getWidth() + 1, terrain.getHeight() + 1];
  const isWet = Uint8Array.from({ length: across * down }, (_, n) => (terrain.getVertexHeight(n % across, Math.floor(n / across)) <= SEA_LEVEL ? 1 : 0));
  const frozen = Uint8Array.from(isWet);
  // From the edge inwards.
  const open = Array.from(isWet.keys()).filter((n) => isWet[n] === 1 && (n % across === 0 || n % across === across - 1 || n < across || n >= across * (down - 1)));
  for (const n of open) frozen[n] = 0;
  for (const n of open) {
    const x = n % across;
    // Also where two corners of a tile meet: the drawn water runs through there.
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const next = n + dy * across + dx;
      if (x + dx < 0 || x + dx >= across || next < 0 || next >= frozen.length || frozen[next] === 0) continue;
      frozen[next] = 0;
      open.push(next);
    }
  }
  return frozen;
}
