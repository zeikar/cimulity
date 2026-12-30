/** The kinds of land a new city can have. Each reshapes the noise of the seed before heights and water are made of it. */

export const MAP_KINDS = ['lakes', 'river', 'coast', 'plains', 'hills'] as const;
export type MapKind = (typeof MAP_KINDS)[number];

export function isMapKind(value: unknown): value is MapKind {
  return (MAP_KINDS as readonly unknown[]).includes(value);
}

/** For any place, also beyond the edges of the map. */
interface Land {
  /** What the land makes of the noise `value` there. */
  shape: (value: number, x: number, y: number) => number;
  /** Share of the map that is made lakes, besides `isWet`. More becomes water, because one low corner is enough for a tile. */
  lakes: number;
  /** River or sea, whatever the noise says there. */
  isWet: (x: number, y: number) => boolean;
}

const DRY = () => false;
/** Tiles over which the land rises from a river or the sea to its full height. */
const RISE = 9;

/** A smooth line across the map: a value for every step along it, around 0 and mostly within 1. */
function winding(length: number, rng: () => number): (along: number) => number {
  const [turns, phase, ripplePhase] = [0.8 + rng() * 0.6, rng(), rng()];
  return (along) => {
    const t = along / length;
    return 0.8 * Math.sin(2 * Math.PI * (turns * t + phase)) + 0.25 * Math.sin(2 * Math.PI * (3.3 * t + ripplePhase));
  };
}

/** Low beside the water, so that the shore is a beach and no cliff. */
function sinkTowards(distance: (x: number, y: number) => number): Land['shape'] {
  return (value, x, y) => {
    const t = Math.min(1, Math.max(0, distance(x, y)) / RISE);
    return value * (0.4 + 0.6 * t * t * (3 - 2 * t));
  };
}

export function shapeLand(kind: MapKind, noise: number[][], rng: () => number): Land {
  const height = noise.length;
  const width = noise[0].length;
  switch (kind) {
    case 'lakes':
      return { shape: (value) => value, lakes: 0.12, isWet: DRY };
    case 'plains':
      return { shape: (value) => 0.3 + (value - 0.3) * 0.5, lakes: 0.05, isWet: DRY };
    case 'hills': {
      // Around the mean of the map: a plain factor would turn half of a high map into mountains. With more than 1.4 a few
      // seeds get a slope that the terrain tools could not make.
      const mean = noise.flat().reduce((sum, value) => sum + value, 0) / (width * height);
      return { shape: (value) => Math.min(1, Math.max(0, 0.53 + (value - mean) * 1.4)), lakes: 0.05, isWet: DRY };
    }
    case 'river': {
      const upright = rng() < 0.5;
      const [length, across] = upright ? [height, width] : [width, height];
      const wind = winding(length, rng);
      const middle = across * (0.4 + rng() * 0.2);
      const course = (along: number) => middle + across * 0.15 * wind(along);
      const distance = (x: number, y: number) => {
        const [along, at] = upright ? [y, x] : [x, y];
        // Where the river runs aslant, the tiles straight across it are further from it than they seem.
        return Math.abs(at - course(along)) / Math.hypot(1, course(along + 0.5) - course(along - 0.5));
      };
      return { shape: sinkTowards(distance), lakes: 0.02, isWet: (x, y) => distance(x, y) < 1.2 };
    }
    case 'coast': {
      const side = Math.floor(rng() * 4);
      const upright = side % 2 === 0;
      const wind = winding(upright ? height : width, rng);
      const across = upright ? width : height;
      const depth = across * (0.17 + rng() * 0.05);
      const distance = (x: number, y: number) => {
        const [along, at] = upright ? [y, x] : [x, y];
        return (side < 2 ? at : across - 1 - at) - depth - across * 0.06 * wind(along);
      };
      return { shape: sinkTowards(distance), lakes: 0.02, isWet: (x, y) => distance(x, y) < 0 };
    }
  }
}
