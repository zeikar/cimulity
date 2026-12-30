/** What lies and grows on the heath of the heights, thinly: its colour (see `HEATH_TEXTURE`) is only a hint, and this tells it from the meadows. Looks only. */

import type { TileCoord } from '../types/coordinates';
import type { MeadowPlant } from './meadows';
import type { TilePoint } from './roadSurface';
import { decoHash, noise, type DecoKind } from './visuals/polygon/decorationPlacement';
import { HEATH_MIN_HEIGHT, type VertexHeight } from './visuals/polygon/shoreLine';
import { HEATH, MEADOW } from './visuals/style/groundColors';

const SALT = 47;

/** Uneven round patches, half as high as wide, 1 px to each side. */
const PATCHES = Array.from({ length: 5 }, (_, k) => {
  const at = (i: number) => {
    const far = 0.72 + ((decoHash(k, i % 7, SALT) % 100) / 100) * 0.36;
    return [far * Math.cos((i / 7) * 2 * Math.PI), 0.5 * far * Math.sin((i / 7) * 2 * Math.PI)];
  };
  // Through the middles of its sides, so that it has no corners.
  return Array.from({ length: 7 }, (_, i) => [0.25, 0.75, 1.25].map((t, part) => {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    const [from, to, by] = part < 2 ? [a, b, t] : [b, c, 0];
    return [from[0] + (to[0] - from[0]) * by, from[1] + (to[1] - from[1]) * by] as const;
  }).slice(0, 2)).flat();
});
type Piece = Pick<MeadowPlant, 'color' | 'shape'>;
/** What can lie or grow at one place, in its pieces from the back to the front. */
type Thing = readonly Piece[];
const piece = (color: number, shape: Piece['shape'], size = 1, dx = 0, dy = 0, high = 1): Piece => ({ color, shape: shape.map(([x, y]) => [x * size + dx, y * size * high + dy] as const) });

const PEBBLES = [[-4.4, 1.2, 1.9], [1.9, -1.6, 1.4], [4.8, 1.5, 2.2], [-0.8, 2.8, 1.2]] as const;
const HEATHER = [[-4, -1], [-1.4, -2.9], [1.8, -3], [4.2, -1.2], [-1.6, -0.4], [1.6, -0.6], [0, 1.2]] as const;
const CUSHION = [[-1.6, -0.9], [1.2, -1.9], [2.2, 0.3]] as const;

/** Drawn once for each of the patches: all tiles share them, or they would fill the memory. */
const THINGS = PATCHES.map((patch) => ({
  /** Bare earth with pebbles in and round it, each of a shade and a light. */
  gravel: [piece(HEATH.gravel, patch, 9), ...PEBBLES.flatMap(([dx, dy, r]) => [piece(HEATH.stoneShade, patch, r, dx, dy, 1.7), piece(HEATH.stone, patch, r * 0.72, dx + r * 0.22, dy - r * 0.26, 1.6)])] satisfies Thing,
  heather: [piece(HEATH.heath, patch, 6, 0, 0, 1.3), ...HEATHER.map(([dx, dy]) => piece(HEATH.heather, patch, 1.45, dx, dy, 1.7))] satisfies Thing,
  // Its few small flowers tell it from a pebble.
  cushion: [piece(HEATH.cushionShade, patch, 4.8, 0, 0, 1.2), piece(HEATH.cushion, patch, 3.9, 0.5, -0.6, 1.15), ...CUSHION.map(([dx, dy]) => piece(MEADOW.flowers[0], patch, 0.75, dx, dy, 1.7))] satisfies Thing,
}));
const FLOWERS = [HEATH.gentian, MEADOW.flowers[0]].map((color): Thing => [piece(color, MEADOW.bloom, 0.75), piece(MEADOW.heart, MEADOW.heartShape, 0.75)]);
const [STALK, TUFT] = [HEATH.stalk, HEATH.tuft].map((color): Thing => [piece(color, MEADOW.blades)]);

/** So many places on a tile where something may be. */
const PLACES = 7;

type HeathPlant = MeadowPlant & { from: number };
const plants = new Map<string, readonly HeathPlant[]>();

/** What lies and grows on the tile at a place where so much of the ground (`from`) is heath: patches of gravel, tufts, cushions, heather and a few flowers. */
export function heathPlants({ x, y }: TileCoord): readonly HeathPlant[] {
  const key = `${x},${y}`;
  let found = plants.get(key);
  if (found !== undefined) return found;
  found = Array.from({ length: PLACES }, (_, i) => {
    const part = (salt: number) => (decoHash(x, y, i, SALT, salt) % 1000) / 1000;
    const { gravel, heather, cushion } = THINGS[decoHash(x, y, i, 1) % THINGS.length];
    const at: TilePoint = [0.08 + part(2) * 0.84, 0.08 + part(3) * 0.84];
    const [scale, pick, from] = [0.8 + part(4) * 0.45, part(5), 0.25 + 0.65 * part(6)];
    const thing = (): Thing => {
      // With two, three or four of its pebbles.
      if (i === 0) return pick > 0.14 ? [] : gravel.slice(0, 5 + 2 * Math.floor(part(7) * 3));
      // Heather and cushions grow in groups, straw everywhere.
      const group = noise(x + at[0], y + at[1], 2.6, SALT + 3);
      if (group > 0.62 && pick < 0.36) return heather;
      if (group < 0.34 && pick < 0.14) return cushion;
      if (pick > 0.95) return FLOWERS[part(8) < 0.5 ? 0 : 1];
      // Straw stands thickly here and hardly at all there.
      if (noise(x + at[0], y + at[1], 1.6, SALT + 4) < 0.45) return [];
      return pick < 0.2 ? STALK : pick < 0.5 ? TUFT : [];
    };
    return thing().map((piece) => ({ at, ...piece, scale, from }));
  }).flat();
  plants.set(key, found);
  return found;
}

/** So many steps between the corners of a tile are a steep slope, and more than the second number a wall, on which no stone would stay. */
const [STEEP, WALL] = [2, 4];
/** The top of a hill has nothing higher so many tiles around. */
const SUMMIT = 3;
/** On so many of 100 tiles of each sort something lies: most of it where a steep slope ends at the top. */
const LOW_THINGS = { brink: 34, steep: 9, summit: 12, other: 6 } as const;
const AROUND = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const));

/**
 * What lies on a slope of the heath without a tree: grey stone that breaks through where it is steep or at the brink of the highest ground, so
 * that height is felt, and here and there boulders or a dwarf pine elsewhere. The stones at the top are the largest. Nothing on level ground,
 * where goats graze, nor beside whatever is built. `height` counts from the top corner of the tile, and the place is in tiles.
 */
export function heathObject(x: number, y: number, isBuilt: (x: number, y: number) => boolean, height: VertexHeight): { kind: DecoKind; scale: number; u: number; v: number } | null {
  /** 0..100. */
  const dice = (dx: number, dy: number) => (decoHash(x + dx, y + dy, SALT, 7) / 2 ** 32) * 100;
  const pick = (channel: number) => decoHash(x, y, channel, SALT, 7) % 100;
  // Most tiles end here, before anything is worked out.
  const own = dice(0, 0);
  if (own >= LOW_THINGS.brink) return null;
  const corners = [height(0, 0), height(1, 0), height(1, 1), height(0, 1)];
  const [low, high] = [Math.min(...corners), Math.max(...corners)];
  if (high <= HEATH_MIN_HEIGHT || low === high || high - low > WALL || isBuilt(x + 1, y) || isBuilt(x - 1, y) || isBuilt(x, y + 1) || isBuilt(x, y - 1)) return null;
  const isSummit = () => {
    for (let dy = -SUMMIT; dy <= SUMMIT + 1; dy++) for (let dx = -SUMMIT; dx <= SUMMIT + 1; dx++) if (height(dx, dy) > high) return false;
    return true;
  };
  const [isSteep, isTop] = [high - low >= STEEP, isSummit()];
  if (own >= LOW_THINGS[isTop ? (isSteep ? 'brink' : 'summit') : isSteep ? 'steep' : 'other']) return null;
  // Never two side by side: the one with the lower dice stays.
  if (AROUND.some(([dx, dy]) => dice(dx, dy) < own)) return null;
  const at = { u: 0.25 + pick(1) / 200, v: 0.25 + pick(2) / 200 };
  const kind = !isTop && !isSteep ? (pick(3) < 40 ? 'boulders' : 'dwarf-pine') : pick(3) < 45 ? 'outcrop' : pick(3) < 80 ? 'crag' : 'boulders';
  return { kind, scale: (isTop ? 1 : 0.6) + pick(4) / 250, ...at };
}
