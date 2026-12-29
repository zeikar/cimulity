/**
 * The cut through the land along the two map edges that face the viewer. Pure: no Pixi.
 */

import { ELEVATION_HEIGHT, SEA_LEVEL } from '../core/Terrain';
import type { TerrainView } from './cityView';
import type { ScreenCoord } from '../types/coordinates';
import { projectTileCornerScreen } from './IsoTransform';
import type { Quad } from './quadMesh';
import { decoHash, noise } from './visuals/polygon/decorationPlacement';
import { ROCK_MIN_HEIGHT } from './visuals/polygon/shoreLine';

/** World px from sea level down to the lower edge of the cut, and to the bed of water cut open. */
export const EDGE_DEPTH = 40;
const WATER_DEPTH = 14;

export interface EdgeFace {
  side: 'south' | 'east';
  ground: 'earth' | 'water';
  /** Two corners on the land, left one first, then the two below them. */
  points: [ScreenCoord, ScreenCoord, ScreenCoord, ScreenCoord];
}

/** One face of earth for each tile along the two edges, and one of water over it where the tile's side is submerged. */
export function edgeFaces(terrain: TerrainView): EdgeFace[] {
  const width = terrain.getWidth();
  const height = terrain.getHeight();
  const faces: EdgeFace[] = [];
  const add = (side: EdgeFace['side'], ...vertices: [[number, number], [number, number]]) => {
    const heights = vertices.map(([vx, vy]) => terrain.getVertexHeight(vx, vy));
    const at = (i: 0 | 1, elevation: number, below: number): ScreenCoord => {
      const { x, y } = projectTileCornerScreen({ x: vertices[i][0], y: vertices[i][1] }, 'top', elevation);
      return { x, y: y + below };
    };
    // Measured from sea level, not from the land: so the lower edge runs straight along the map.
    const face = (ground: EdgeFace['ground'], depth: number) =>
      faces.push({ side, ground, points: [at(0, heights[0], 0), at(1, heights[1], 0), at(1, SEA_LEVEL, depth), at(0, SEA_LEVEL, depth)] });
    face('earth', EDGE_DEPTH);
    if (Math.max(...heights) <= SEA_LEVEL) face('water', WATER_DEPTH);
  };
  for (let x = 0; x < width; x++) add('south', [x, height], [x + 1, height]);
  for (let y = height; y > 0; y--) add('east', [width, y], [width, y - 1]);
  return faces;
}

/** What the cut is drawn with, from the first to the last. */
export const EDGE_LAYERS = ['earth', 'lower', 'lowest', 'root', 'stoneLine', 'stone', 'stoneLight', 'line', 'rockLine', 'rock', 'soil', 'grass', 'sand', 'water'] as const;
export type EdgeLayer = (typeof EDGE_LAYERS)[number];

/** Of the upper edges of the two deeper layers: px above the lower edge, how much more for each px that the land is higher, and how far up and down they wave. */
const LAYERS = { lower: { up: 21, more: 0.3, wave: 4, size: 1.9 }, lowest: { up: 8, more: 0.1, wave: 2.5, size: 1.3 } } as const;
const FLOOR = { wave: 2.4, size: 1.1, line: 1.5 } as const;
/** Grass hangs over the edge in so many tufts a tile, by `least` px and up to `more`, and `shade` px of dark soil show below it. */
const GRASS = { tufts: 2, least: 2, more: 6.5, shade: 2.2 } as const;
/** Px of rock on top of the earth, as thick as a ledge is high, and of the line below it. */
const ROCK = { thick: 9, line: 1.4 } as const;
/** Thickness of the sand under water and at the foot of a beach, and how many steps of land it reaches up to. */
const SAND = { thick: 4.5, to: 0.55 } as const;
/** One in so many tiles has them. */
const [STONES, ROOTS] = [0.3, 0.2];
/** The edge of a tile is drawn in so many pieces; the grass in more, for its tufts to be round. */
const [PIECES, FINE] = [4, 14];

const ramp = (from: number, to: number, value: number): number => Math.min(1, Math.max(0, (value - from) / (to - from)));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The cut as it is drawn. The two edges are one line of tiles, from the left corner of the map to the right one, and all that is uneven
 * follows from the place on it, so nothing moves while the land stays as it is. `first`: the tile of the line at which that of the
 * map began that the city began on, see `Turn.began`.
 */
export function edgeQuads(faces: readonly EdgeFace[], first = 0): Record<EdgeFace['side'], Record<EdgeLayer, Quad[]>> {
  const none = () => Object.fromEntries(EDGE_LAYERS.map((layer) => [layer, []])) as unknown as Record<EdgeLayer, Quad[]>;
  const sides = { south: none(), east: none() };
  const earth = faces.filter((face) => face.ground === 'earth');
  const wetAt = new Set(faces.filter((face) => face.ground === 'water').map((face) => face.points[0].x));
  const wet = earth.map((face) => wetAt.has(face.points[0].x));
  const roll = (i: number, salt: number) => (decoHash(i, salt) % 1000) / 1000;
  const wave = (along: number, size: number, salt: number) => 2 * noise(along, 0, size, salt) - 1;
  /** Tiles from each end of the water; it does not end at the edge of the map. */
  const run = (i: number, step: 1 | -1) => {
    let n = 0;
    while (wet[i + n * step]) n++;
    return i + n * step in wet ? n : Infinity;
  };
  /** Where each tuft begins, in tiles, and how far it hangs down. */
  const tufts = Array.from({ length: earth.length * GRASS.tufts + 2 }, (_, tuft) => ({ from: (tuft - 0.5 + 0.4 * (roll(tuft - first * GRASS.tufts, 1) - 0.5)) / GRASS.tufts, px: (0.35 + 0.65 * roll(tuft - first * GRASS.tufts, 5)) * GRASS.more }));

  earth.forEach(({ side, points: [a, b, c, d] }, index) => {
    const i = index - first;
    const quads = sides[side];
    const slope = (c.y - d.y) / (c.x - d.x);
    /** `y`: of the land. `high`: px above the sea. `low`: of the straight lower edge. */
    const at = (u: number) => {
      const [y, low] = [mix(a.y, b.y, u), mix(d.y, c.y, u)];
      return { x: mix(a.x, b.x, u), y, high: low - EDGE_DEPTH - y, low };
    };
    type Place = ReturnType<typeof at>;
    const floor = ({ low }: Place, u: number) => low + FLOOR.wave * wave(i + u, FLOOR.size, 2);
    const band = (layer: EdgeLayer, pieces: number, top: (place: Place, u: number) => number, bottom: (place: Place, u: number) => number) => {
      const cuts = Array.from({ length: pieces + 1 }, (_, n) => {
        const place = at(n / pieces);
        return { x: place.x, top: top(place, n / pieces), bottom: bottom(place, n / pieces) };
      });
      for (let n = 0; n < pieces; n++) {
        const [l, r] = [cuts[n], cuts[n + 1]];
        if (l.bottom > l.top || r.bottom > r.top) quads[layer].push([{ x: l.x, y: l.top }, { x: r.x, y: r.top }, { x: r.x, y: r.bottom }, { x: l.x, y: l.bottom }]);
      }
    };

    band('earth', PIECES, ({ y }) => y, floor);
    (['lower', 'lowest'] as const).forEach((layer, n) => {
      const { up, more, wave: by, size } = LAYERS[layer];
      band(layer, PIECES, (place, u) => floor(place, u) - up - more * place.high - by * wave(i + u, size, 3 + n), floor);
    });
    band('line', PIECES, (place, u) => floor(place, u) - FLOOR.line, floor);

    const rock = ({ high }: Place, u: number) => (ROCK.thick + 1.5 * wave(i + u, 0.7, 16)) * ramp(ROCK_MIN_HEIGHT, ROCK_MIN_HEIGHT + 0.25, high / ELEVATION_HEIGHT);
    if (Math.max(at(0).high, at(1).high) > ROCK_MIN_HEIGHT * ELEVATION_HEIGHT) for (const [layer, more] of [['rockLine', ROCK.line], ['rock', 0]] as const) {
      band(layer, 2 * PIECES, ({ y }) => y, (place, u) => place.y + rock(place, u) + (rock(place, u) > 0 ? more : 0));
    }

    // Rock and sand have no turf.
    const grown = ({ high }: Place) => ramp(0.45, 0.9, high / ELEVATION_HEIGHT) * (1 - ramp(ROCK_MIN_HEIGHT - 0.2, ROCK_MIN_HEIGHT + 0.3, high / ELEVATION_HEIGHT));
    const hangs = Array.from({ length: FINE + 1 }, (_, n) => {
      const share = grown(at(n / FINE));
      if (share === 0) return { grass: 0, soil: 0 };
      const along = index + n / FINE;
      let next = index * GRASS.tufts + 1;
      while (tufts[next].from <= along) next++;
      const [tuft, end] = [tufts[next - 1], tufts[next].from];
      const across = 2 * ((along - tuft.from) / (end - tuft.from)) - 1;
      const grass = share * (GRASS.least + tuft.px * Math.sqrt(Math.max(0, 1 - across * across)));
      return { grass, soil: grass + GRASS.shade * share };
    });
    for (const layer of ['soil', 'grass'] as const) band(layer, FINE, ({ y }) => y, ({ y }, u) => y + hangs[Math.round(u * FINE)][layer]);

    const [before, after] = [run(index, -1), run(index, 1)];
    /** The bed rises to the beach at both ends. */
    const bed = (u: number) => (wet[index] ? (WATER_DEPTH + 1.5 * wave(i + u, 1.2, 6)) * (1 - (1 - ramp(0, 1.1, Math.min(before - 1 + u, after - u))) ** 2) : 0);
    if (wet[index] || Math.min(at(0).high, at(1).high) < SAND.to * ELEVATION_HEIGHT) band('sand', 2 * PIECES, ({ y }, u) => y + bed(u), ({ y, high }, u) => y + bed(u) + (SAND.thick + wave(i + u, 0.8, 7)) * (1 - ramp(0, SAND.to, high / ELEVATION_HEIGHT)));
    if (wet[index]) band('water', 2 * PIECES, ({ y }) => y, ({ y }, u) => y + bed(u));

    const hasRoot = roll(i, 13) < ROOTS && grown(at(0.5)) === 1;
    if (!hasRoot && roll(i, 8) < STONES) {
      const u = 0.2 + 0.6 * roll(i, 9);
      const [{ x, y, low }, size] = [at(u), 2.4 + 2.6 * roll(i, 10)];
      const [top, bottom] = [y + (wet[index] ? WATER_DEPTH + SAND.thick : GRASS.more + GRASS.shade) + size + 2, low - size - FLOOR.wave - 1];
      if (bottom > top) {
        const middle = { x, y: mix(top, bottom, roll(i, 11)) };
        const stone = (layer: EdgeLayer, r: number, dx = 0, dy = 0) => {
          // Eight corners, none like the other, in the plane of the cut.
          const corners = Array.from({ length: 8 }, (_, n) => {
            const far = r * (0.86 + 0.28 * roll(8 * i + n, 12));
            const px = dx + 1.25 * far * Math.cos((n * Math.PI) / 4);
            return { x: middle.x + px, y: middle.y + dy + 0.85 * far * Math.sin((n * Math.PI) / 4) + px * slope };
          });
          for (const n of [1, 3, 5]) quads[layer].push([corners[0], corners[n], corners[n + 1], corners[n + 2]]);
        };
        stone('stoneLine', size + 1);
        stone('stone', size);
        stone('stoneLight', size * 0.5, size * 0.2, -size * 0.3);
      }
    }

    if (hasRoot) {
      const { x, y, high, low } = at(0.5);
      const long = Math.min(low - y - 14, 14 + 0.25 * high + 8 * roll(i, 14));
      const root = (from: ScreenCoord, down: number, side: number, wide: number): ScreenCoord[] => {
        const line = Array.from({ length: 6 }, (_, n) => ({ x: from.x + side * down * 0.32 * (n / 5) + 1.4 * Math.sin(n * 1.7 + i), y: from.y + down * (n / 5) }));
        for (let n = 0; n < 5; n++) {
          const [l, r] = [wide * (1 - n / 5.5), wide * (1 - (n + 1) / 5.5)];
          quads.root.push([{ x: line[n].x - l, y: line[n].y }, { x: line[n].x + l, y: line[n].y }, { x: line[n + 1].x + r, y: line[n + 1].y }, { x: line[n + 1].x - r, y: line[n + 1].y }]);
        }
        return line;
      };
      const to = roll(i, 15) < 0.5 ? -1 : 1;
      const main = root({ x, y: y + GRASS.least }, long, to, 1.5);
      root(main[2], long * 0.45, -2 * to, 0.9);
    }
  });
  return sides;
}
