/**
 * The railway as it is drawn: a viaduct above the ground, whatever lies there. Everything is in world px, like the ground.
 *
 * The deck crosses every tile edge at the middle of the edge, a fixed height above the mean of its two corners, and as wide
 * and turned the same way on both sides. So neighbouring decks meet on every slope, and no slope needs a rule of its own.
 */

import { ORTHOGONAL } from '../core/roadGraph';
import { ELEVATION_HEIGHT, roadHeight, type Terrain } from '../core/Terrain';
import type { RailLine } from '../core/railway';
import type { TileCoord } from '../types/coordinates';
import type { Turn } from './turn';
import { roadAutoTile } from './roadAutoTile';
import { shadowOffsetScreen } from './visuals/lighting';
import type { Shape } from './visuals/polygon/buildingKit';
import { wallArch } from './visuals/polygon/centralStationGeometry';
import { LOW_BLOCK_PX } from './visuals/polygon/lowBlock';
import { fracToLocal, massingBoxFaces, type Point } from './visuals/polygon/massingGeometry';
import { RAIL as RAIL_COLORS, STATION } from './visuals/style/buildingColors';
import { inShade, ink, LIGHT } from './visuals/style/tone';

/** Heights in px, widths in tiles from the middle of the track. */
const DECK_TOP = 26;
const DECK_THICK = 4;
export const DECK_HALF = 0.17;
const BED_HALF = 0.135;
const SLEEPER_HALF = 0.11;
const RAIL_AT = 0.075;
const SLEEPERS_PER_TILE = 6;
const PILLAR_HALF = 0.05;
/** The wide top of a pillar. */
const CAP = { half: 0.095, height: 3 };
const PLATFORM_WIDTH = 0.23;
/** A loose end reaches past the pillar in the middle of its tile. */
const OVERHANG = 0.12;
const BUFFER_PX = 5;

const GATE = { deep: 0.34, wide: 0.48, above: 17 };

const { concrete: CONCRETE, bed: BED, sleeper: SLEEPER, rail: RAIL, buffer: BUFFER, post: BUFFER_POST } = RAIL_COLORS;
const { wall: BRICK, roof: ROOF, trim: TRIM, hand: MOUTH } = STATION;

type Side = (typeof ORTHOGONAL)[number];

/** A point of the middle of the track: tiles of the map, and px above sea level. `nx`, `ny` lead one tile to its side. */
export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
}

/** The track over one tile, in the order of the line. */
export interface TrackTile extends TileCoord {
  points: TrackPoint[];
  /** The line ends in the middle of this tile, before its first or after its last point. */
  looseStart: boolean;
  looseEnd: boolean;
}

/** A gatehouse on the tile `x`, `y` of a station, open towards `side`. */
export interface Gate extends TileCoord {
  side: Side;
  /** Height of its ground, in px. */
  ground: number;
}

export interface Track {
  tiles: TrackTile[];
  ring: boolean;
  /** Indices into `tiles`, one for each station on the line. */
  stops: number[];
  gates: Gate[];
  /** On the side of the track where a station lies that the line passes: 1 is where `nx`, `ny` lead, -1 the other one. */
  platforms: { tile: TrackTile; side: 1 | -1 }[];
}

const isOpposite = (a: Side, b: Side) => a.dx === -b.dx && a.dy === -b.dy;
const back = (side: Side) => ORTHOGONAL.find((other) => isOpposite(side, other))!;

/** The way of a line over its tiles. It bends in a quarter circle, and cuts straight through a staircase. */
export function layTrack({ tiles: cells, ring, stops }: RailLine, width: number, terrain: Terrain): Track {
  const at = cells.map((cell) => ({ x: cell % width, y: Math.floor(cell / width) }));
  const last = at.length - 1;
  const stationsBeside = ({ x, y }: TileCoord) => ORTHOGONAL.filter(({ dx, dy }) =>
    stops.some(({ station }) => station.footprint.some((cell) => cell.x === x + dx && cell.y === y + dy)));
  const towards = (from: TileCoord, to: TileCoord) => ORTHOGONAL.find(({ dx, dy }) => from.x + dx === to.x && from.y + dy === to.y)!;

  // The sides through which the line comes into every tile and leaves it: null at a loose end.
  const into: (Side | null)[] = at.map((tile, i) => (i > 0 ? towards(tile, at[i - 1]) : ring ? towards(tile, at[last]) : null));
  const out: (Side | null)[] = at.map((tile, i) => (i < last ? towards(tile, at[i + 1]) : ring ? towards(tile, at[0]) : null));
  const gates: Gate[] = [];
  if (!ring) {
    // An end leads into a station beside it, straight on if it can.
    const pick = (sides: Side[], from: Side | null) => sides.find((side) => from !== null && isOpposite(side, from)) ?? sides[0] ?? null;
    const sides = stationsBeside(at[0]);
    into[0] = last > 0 ? pick(sides, out[0]) : sides.find((a) => sides.some((b) => isOpposite(a, b))) ?? pick(sides, null);
    out[last] = pick(stationsBeside(at[last]).filter((side) => last > 0 || side !== into[0]), into[last]);
    for (const [tile, side] of [[at[0], into[0]], [at[last], out[last]]] as const) {
      if (side === null) continue;
      const [x, y] = [tile.x + side.dx, tile.y + side.dy];
      gates.push({ x, y, side: back(side), ground: terrain.getVertexHeight(x, y) * ELEVATION_HEIGHT });
    }
  }

  /** 1 or -1 where the line turns, to the one side or the other. */
  const turn = (i: number) => {
    const [a, b] = ring ? [into[(i + at.length) % at.length], out[(i + at.length) % at.length]] : [into[i], out[i]];
    return a && b ? a.dy * b.dx - a.dx * b.dy : 0;
  };
  // Over water it runs as high as over a road, which there is a bridge.
  const height = (x: number, y: number) => roadHeight(terrain.getVertexHeight(x, y)) * ELEVATION_HEIGHT;
  /** Where the track crosses a side of a tile. */
  const crossing = ({ x, y }: TileCoord, { dx, dy }: Side) => {
    const [ex, ey] = [x + (dx === 1 ? 1 : 0), y + (dy === 1 ? 1 : 0)];
    const corners = dx !== 0 ? height(ex, y) + height(ex, y + 1) : height(x, ey) + height(x + 1, ey);
    return { x: x + 0.5 + dx / 2, y: y + 0.5 + dy / 2, z: corners / 2 + DECK_TOP };
  };
  /** `dx`, `dy` is the way ahead, one tile long. */
  const point = (x: number, y: number, z: number, dx: number, dy: number): TrackPoint => ({ x, y, z, nx: -dy, ny: dx });

  const tiles = at.map((tile, i): TrackTile => {
    const { x, y } = tile;
    const [a, b] = [into[i], out[i]];
    const loose = { looseStart: a === null, looseEnd: b === null };
    if (a === null || b === null) {
      // A track of one tile that touches nothing lies along x, with two ends.
      const way = a !== null ? back(a) : b ?? ORTHOGONAL.find(({ dx }) => dx === 1)!;
      const [start, end] = [a ?? back(way), b ?? way].map((side) => crossing(tile, side));
      const tip = (sign: number, z: number) => point(x + 0.5 + sign * OVERHANG * way.dx, y + 0.5 + sign * OVERHANG * way.dy, z, way.dx, way.dy);
      const middle = (start.z + end.z) / 2;
      return {
        x, y, ...loose,
        points: [
          a === null ? tip(-1, middle) : point(start.x, start.y, start.z, way.dx, way.dy),
          b === null ? tip(1, middle) : point(end.x, end.y, end.z, way.dx, way.dy),
        ],
      };
    }
    const [start, end] = [crossing(tile, a), crossing(tile, b)];
    if (turn(i) === 0 || turn(i - 1) === -turn(i) || turn(i + 1) === -turn(i)) {
      const [dx, dy] = [end.x - start.x, end.y - start.y];
      const length = Math.hypot(dx, dy);
      return { x, y, ...loose, points: [start, end].map((p) => point(p.x, p.y, p.z, dx / length, dy / length)) };
    }
    const points = [0, 1, 2, 3, 4, 5, 6].map((n) => {
      const [sin, cos] = [Math.sin((n * Math.PI) / 12), Math.cos((n * Math.PI) / 12)];
      return point(
        x + 0.5 + (a.dx * (1 - sin) + b.dx * (1 - cos)) / 2,
        y + 0.5 + (a.dy * (1 - sin) + b.dy * (1 - cos)) / 2,
        start.z + ((end.z - start.z) * n) / 6,
        b.dx * sin - a.dx * cos,
        b.dy * sin - a.dy * cos,
      );
    });
    return { x, y, ...loose, points };
  });

  // Two tiles meet along one line, also where a staircase begins and their ways differ.
  tiles.forEach(({ points }, i) => {
    if (i === last && !ring) return;
    const [p, q] = [points[points.length - 1], tiles[(i + 1) % tiles.length].points[0]];
    const [nx, ny] = [p.nx + q.nx, p.ny + q.ny];
    const stretch = 2 / (nx * nx + ny * ny);
    p.nx = q.nx = nx * stretch;
    p.ny = q.ny = ny * stretch;
  });

  const entered = (footprint: readonly TileCoord[]) => gates.some((gate) => footprint.some(({ x, y }) => x === gate.x && y === gate.y));
  const platforms = stops.filter(({ station }) => !entered(station.footprint)).map(({ station, at: i }): Track['platforms'][number] => {
    const tile = tiles[i];
    const { dx, dy } = ORTHOGONAL.find((side) => station.footprint.some(({ x, y }) => x === tile.x + side.dx && y === tile.y + side.dy))!;
    const { nx, ny } = middleOf(tile);
    return { tile, side: nx * dx + ny * dy > 0 ? 1 : -1 };
  });
  return { tiles, ring, stops: stops.map(({ at: i }) => i), gates, platforms };
}

/** The same track in the tiles of the picture. */
export function turnedTrack(track: Track, turn: Turn): Track {
  if (turn.direction === 0) return track;
  const tiles = track.tiles.map((tile): TrackTile => ({
    ...tile,
    ...turn.tile(tile),
    points: tile.points.map((point) => {
      const n = turn.way({ x: point.nx, y: point.ny });
      return { ...point, ...turn.point(point), nx: n.x, ny: n.y };
    }),
  }));
  return {
    ...track,
    tiles,
    gates: track.gates.map((gate) => {
      const way = turn.way({ x: gate.side.dx, y: gate.side.dy });
      return { ...gate, ...turn.tile(gate), side: ORTHOGONAL.find(({ dx, dy }) => dx === way.x && dy === way.y)! };
    }),
    platforms: track.platforms.map(({ tile, side }) => ({ tile: tiles[track.tiles.indexOf(tile)], side })),
  };
}

/** The middle of the track over a tile; at a loose end the middle of the tile. */
function middleOf({ x, y, points, looseStart, looseEnd }: TrackTile): TrackPoint {
  if (looseStart || looseEnd) return { ...points[looseStart ? 0 : points.length - 1], x: x + 0.5, y: y + 0.5 };
  if (points.length % 2 === 1) return points[(points.length - 1) / 2];
  const [a, b] = points;
  return { ...a, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

/** The screen point `aside` tiles beside a point of the track and `above` px above it. */
const beside = ({ x, y, z, nx, ny }: TrackPoint, aside: number, above = 0): Point => fracToLocal(x + nx * aside, y + ny * aside, z + above);

/** Of a wall that faces `nx`, `ny`: darker on the left of the screen than on the right, like all walls. */
const wallColor = (nx: number, ny: number) => inShade(CONCRETE, 0.6 + 0.24 * Math.min(1, Math.max(0, (nx - ny + 1) / 2)));

/** A slab along the track from `from` to `to` beside its middle: the walls that face the viewer, and its top. */
function slab({ points, looseStart, looseEnd }: TrackTile, from: number, to: number, outline: boolean): Shape[] {
  const shapes: Shape[] = [];
  for (const [aside, sign] of [[from, -1], [to, 1]] as const) {
    let edge: Point[] = [];
    const close = () => {
      if (outline && edge.length > 0) shapes.push({ points: edge, color: ink(CONCRETE), line: 0.8 });
      edge = [];
    };
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const [nx, ny] = [(-(b.y - a.y) / length) * sign, ((b.x - a.x) / length) * sign];
      if (nx + ny < 0.01) {
        close();
        continue;
      }
      const wall = [beside(a, aside), beside(b, aside), beside(b, aside, -DECK_THICK), beside(a, aside, -DECK_THICK)];
      shapes.push({ points: wall, color: wallColor(nx, ny) });
      edge.push(...(edge.length === 0 ? [wall[3]] : []), wall[2]);
    }
    close();
  }
  for (const [loose, end, sign] of [[looseStart, points[0], -1], [looseEnd, points[points.length - 1], 1]] as const) {
    const [nx, ny] = [end.ny * sign, -end.nx * sign];
    if (!loose || nx + ny < 0.01) continue;
    shapes.push({
      points: [beside(end, from), beside(end, to), beside(end, to, -DECK_THICK), beside(end, from, -DECK_THICK)],
      color: wallColor(nx, ny),
      outline,
    });
  }
  shapes.push({ points: band(points, from, to), color: CONCRETE, outline });
  return shapes;
}

const band = (points: readonly TrackPoint[], from: number, to: number, above = 0): Point[] =>
  [...points.map((p) => beside(p, from, above)), ...points.map((p) => beside(p, to, above)).reverse()];

/** The deck over one tile, with its track and a buffer at a loose end. */
export function deckShapes(tile: TrackTile): Shape[] {
  const { points, looseStart, looseEnd } = tile;
  const shapes = slab(tile, -DECK_HALF, DECK_HALF, true);
  shapes.push({ points: band(points, -BED_HALF, BED_HALF), color: BED });
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) * SLEEPERS_PER_TILE));
    for (let n = 0; n < count; n++) {
      const t = (n + 0.5) / count;
      const mix = (key: keyof TrackPoint) => a[key] + (b[key] - a[key]) * t;
      const p = { x: mix('x'), y: mix('y'), z: mix('z'), nx: mix('nx'), ny: mix('ny') };
      shapes.push({ points: [beside(p, -SLEEPER_HALF), beside(p, SLEEPER_HALF)], color: SLEEPER, line: 1.1 });
    }
  }
  for (const aside of [-RAIL_AT, RAIL_AT]) shapes.push({ points: points.map((p) => beside(p, aside)), color: RAIL, line: 0.9 });
  for (const [loose, end] of [[looseStart, points[0]], [looseEnd, points[points.length - 1]]] as const) {
    if (!loose) continue;
    for (const aside of [-SLEEPER_HALF, SLEEPER_HALF]) {
      shapes.push({ points: [beside(end, aside), beside(end, aside, BUFFER_PX)], color: BUFFER_POST, line: 1 });
    }
    shapes.push({ points: [beside(end, -SLEEPER_HALF - 0.02, BUFFER_PX), beside(end, SLEEPER_HALF + 0.02, BUFFER_PX)], color: BUFFER, line: 3 });
  }
  return shapes;
}

/** The middle of the deck as it is drawn, from end to end. */
export const middleLine = ({ points }: TrackTile): Point[] => points.map((point) => beside(point, 0));

/** Snow on both sides of the track, clear but in winter. */
export function snowShapes({ points }: TrackTile): Shape[] {
  return [-1, 1].map((side) => {
    const [a, b] = [side * (BED_HALF + 0.004), side * (DECK_HALF - 0.012)];
    return { points: band(points, Math.min(a, b), Math.max(a, b)), color: 0xfbf6ee, snow: 3 };
  });
}

/** The deck without anything that would lie over another part of it, so that it can be drawn half clear. */
export function plainDeckShapes(tile: TrackTile): Shape[] {
  return slab(tile, -DECK_HALF, DECK_HALF, false);
}

export function platformShapes({ tile, side }: Track['platforms'][number], outline: boolean): Shape[] {
  const [near, far] = [DECK_HALF * side, (DECK_HALF + PLATFORM_WIDTH) * side];
  return slab(tile, Math.min(near, far), Math.max(near, far), outline);
}

/** What the deck over one tile leaves dark on the ground. */
export function trackShadow({ points }: TrackTile): Point[] {
  const { dx, dy } = shadowOffsetScreen(DECK_TOP / ELEVATION_HEIGHT);
  return band(points, -DECK_HALF, DECK_HALF, -DECK_TOP).map(({ x, y }) => ({ x: x + dx, y: y + dy }));
}

/** Cars drive on both sides of a pillar on a straight road; anywhere else on a road they would drive through it. */
export function hasPillar(tile: TrackTile, isRoad: (x: number, y: number) => boolean): boolean {
  if (!isRoad(tile.x, tile.y)) return true;
  const { x, y } = middleOf(tile);
  return x === tile.x + 0.5 && y === tile.y + 0.5 && roadAutoTile((dx, dy) => isRoad(tile.x + dx, tile.y + dy)).kind === 'straight';
}

export const pillarShapes = (tile: TrackTile): Shape[] => pillarAt(middleOf(tile), 0);

/** Below a point of the track, on something `foot` px high. */
function pillarAt({ x, y, z }: TrackPoint, foot: number): Shape[] {
  const rect = { x0: x - PILLAR_HALF, y0: y - PILLAR_HALF, x1: x + PILLAR_HALF, y1: y + PILLAR_HALF };
  const under = z - DECK_THICK - CAP.height;
  const post = massingBoxFaces(rect, z - DECK_TOP + foot, DECK_TOP - DECK_THICK - CAP.height - foot);
  // It widens below the deck.
  const cap = massingBoxFaces({ x0: x - CAP.half, y0: y - CAP.half, x1: x + CAP.half, y1: y + CAP.half }, under, CAP.height);
  return [post, cap].flatMap(({ left, right }): Shape[] => [
    { points: left, color: inShade(CONCRETE, 0.66), outline: true },
    { points: right, color: inShade(CONCRETE, 0.9), outline: true },
  ]);
}

/** In place of a gatehouse, which would tower over a low block: the end of the track, on a pillar that stands on the block. */
export function pierShapes({ x, y, side: { dx, dy }, ground }: Gate, deck: (tile: TrackTile) => Shape[]): Shape[] {
  // Short, or it would cover the sign on the block.
  const at = (inwards: number): TrackPoint => (
    { x: x + 0.5 + dx * (0.5 - inwards), y: y + 0.5 + dy * (0.5 - inwards), z: ground + DECK_TOP, nx: dy, ny: -dx });
  return [...pillarAt(at(0.24), LOW_BLOCK_PX), ...deck({ x, y, looseStart: false, looseEnd: true, points: [at(0), at(0.36)] })];
}

export function gateShapes({ x, y, side: { dx, dy }, ground }: Gate): Shape[] {
  const { deep, wide, above } = GATE;
  /** From and to along one axis: just inside the edge that it opens to, and in the middle across. */
  const extent = (corner: number, d: number) =>
    d === 0 ? [corner + 0.5 - wide / 2, corner + 0.5 + wide / 2] : d > 0 ? [corner + 0.98 - deep, corner + 0.98] : [corner + 0.02, corner + 0.02 + deep];
  const [[x0, x1], [y0, y1]] = [extent(x, dx), extent(y, dy)];
  const { top, left, right } = massingBoxFaces({ x0, y0, x1, y1 }, ground, DECK_TOP + above);
  const shapes: Shape[] = [
    { points: left, color: inShade(BRICK, LIGHT.left), outline: true },
    { points: right, color: BRICK, outline: true },
    { points: top, color: ROOF, outline: true },
  ];
  // On the other two sides the mouth is hidden behind the walls.
  const wall = dx === 1 ? right : dy === 1 ? left : null;
  if (wall !== null) {
    shapes.push(
      { points: wallArch(wall, 0.12, 0.88, 2, above, 6), color: inShade(TRIM, dx === 1 ? 1 : LIGHT.left) },
      { points: wallArch(wall, 0.2, 0.8, 3.5, above, 5), color: MOUTH },
    );
  }
  return shapes;
}
