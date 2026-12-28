/**
 * What stands on and below the slim deck of a long bridge: the trusses, the pylons with their stays, or the towers with their
 * cables, and the piers. In px of the picture; pure.
 *
 * Every tile of the bridge has the part above it, once behind the traffic and once in front of it, so that the draw order of the
 * tiles holds for a bridge of any length.
 */

import type { BridgeSpan } from '../core/bridgeSpans';
import { ELEVATION_HEIGHT, roadHeight } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import type { Turn } from './turn';
import type { Shape } from './visuals/polygon/buildingKit';
import { fracToLocal, type Point } from './visuals/polygon/massingGeometry';
import { BRIDGE_STEEL } from './visuals/style/buildingColors';
import { LIGHT, inShade, ink } from './visuals/style/tone';

export interface BridgePiece {
  /** In the picture, like all else here. */
  tile: TileCoord;
  back: Shape[];
  front: Shape[];
}

/** Of the road above the water, in px. */
const DECK = roadHeight(0) * ELEVATION_HEIGHT;
/** Tiles from the middle of the road to the edge of the deck: half a tile, and in a staircase half the way across it. */
const HALF = { straight: 0.5, diagonal: Math.SQRT2 / 4 } as const;
/** Tiles from the edge of the deck to the middle of what stands on it. */
const INSET = 0.05;

const TRUSS_PX = 21;
/** Px above the deck of the lowest beam over the road, which clears a lorry. */
const CLEAR_PX = 20;
/** By the length of the bridge in tiles, up to a highest one. */
const pylonPx = (length: number): number => Math.min(78, 34 + 4.2 * length);
const towerPx = (length: number): number => Math.min(84, 34 + 2.8 * length);
/** Tiles between two stays and between two hangers. */
const STAY_STEP = 0.75;
const HANGER_STEP = 1 / 3;
/** Px of the lowest point of the main cable above the deck. */
const SAG_PX = 7;
/** Tiles of a tower along and across the road. */
const POST = { along: 0.11, across: 0.075 } as const;
/** The coloured head of a tower: from px below the top of its cables to px above it, and tiles wider than the post on each side. */
const CAP = { below: 11, above: 5, wider: 0.03 } as const;

/** A place on the bridge: tiles from its start, tiles from the middle of the road, and px above the road. */
type Place = readonly [along: number, across: number, up: number];

class Frame {
  readonly length: number;
  /** Of the way from start to end, one tile long. */
  private readonly way: Point;
  /** Of one tile of the road. */
  readonly tile: number;
  readonly edge: number;
  private readonly from: Point;
  readonly tiles: TileCoord[];

  constructor(span: BridgeSpan, turn: Turn) {
    this.tiles = span.tiles.map((tile) => turn.tile(tile));
    this.from = turn.point(span.from);
    const to = turn.point(span.to);
    const [dx, dy] = [to.x - this.from.x, to.y - this.from.y];
    this.length = Math.hypot(dx, dy);
    this.way = { x: dx / this.length, y: dy / this.length };
    this.tile = this.length / span.tiles.length;
    this.edge = (dx === 0 || dy === 0 ? HALF.straight : HALF.diagonal) - INSET;
  }

  at([along, across, up]: Place): Point {
    return fracToLocal(this.from.x + this.way.x * along - this.way.y * across, this.from.y + this.way.y * along + this.way.x * across, DECK + up);
  }

  /** Is what stands on this side of the road behind the traffic? On a bridge that goes straight up the screen neither side is. */
  isBehind(side: 1 | -1): boolean {
    return side * (this.way.x - this.way.y) < -0.01;
  }

  /** The index of the tile at a place along the bridge. */
  indexAt(along: number): number {
    return Math.min(this.tiles.length - 1, Math.max(0, Math.floor(along / this.tile + 1e-6)));
  }

  /** The light on a wall that faces along the road (1) or back (-1), or to a side of it; null where it faces away from the viewer. */
  facing(along: number, across: number): number | null {
    const [nx, ny] = [this.way.x * along - this.way.y * across, this.way.y * along + this.way.x * across];
    return nx + ny < 0.01 ? null : LIGHT.left + ((LIGHT.right - LIGHT.left) / 2) * (nx - ny + 1);
  }
}

/** A bar from one place to another, with a dark edge, cut at the borders of the tiles. */
interface Bar { a: Place; b: Place; color: number; px: number; edge?: boolean }

const between = (a: Place, b: Place, t: number): Place => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function piecesOf(frame: Frame) {
  const perTile = () => frame.tiles.map(() => ({ back: [] as Shape[], beams: [] as Shape[], front: [] as Shape[] }));
  const [bars, edges, solids] = [perTile(), perTile(), perTile()];

  /** `beams` are those that lead across the road, above the traffic. */
  const bar = (layer: 'back' | 'beams' | 'front', { a, b, color, px, edge = true }: Bar) => {
    const [first, last] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const isUpright = first === last;
    // One that ends on the border of a tile does not go on to the next. An upright one there still needs a tile.
    for (let i = frame.indexAt(first); i <= frame.indexAt(isUpright ? last : last - 1e-3); i++) {
      const cut = (along: number) => (Math.min(last, Math.max(first, along)) - a[0]) / (b[0] - a[0]);
      const points = (isUpright ? [a, b] : [between(a, b, cut(i * frame.tile)), between(a, b, cut((i + 1) * frame.tile))]).map((place) => frame.at(place));
      if (edge) edges[i][layer].push({ points, color: ink(color), line: px + 1.3, alpha: 0.75 });
      bars[i][layer].push({ points, color, line: px });
    }
  };

  /** A square post that can lean across the road, on the tile of its middle. */
  const post = (layer: 'back' | 'front', along: number, [low, high]: readonly [Place, Place], half: { along: number; across: number }, color: number) => {
    const corner = ([, across, up]: Place, u: number, v: number) => frame.at([along + u * half.along, across + v * half.across, up]);
    const into = solids[frame.indexAt(along)][layer];
    for (const [u, v] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const light = frame.facing(u, v);
      if (light === null) continue;
      const [p, q] = u === 0 ? [[-1, v], [1, v]] : [[u, -1], [u, 1]];
      into.push({ points: [corner(high, p[0], p[1]), corner(high, q[0], q[1]), corner(low, q[0], q[1]), corner(low, p[0], p[1])], color: inShade(color, light), outline: true });
    }
    into.push({ points: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => corner(high, u, v)), color, outline: true });
  };

  const layerOf = (side: 1 | -1) => (frame.isBehind(side) ? 'back' as const : 'front' as const);
  return {
    bar, post, layerOf,
    pieces: (): BridgePiece[] => frame.tiles.map((tile, i) => ({
      tile,
      // What is far away first. The beams end at the posts in front, and the cables hang on the outside of those.
      back: [...solids[i].back, ...edges[i].back, ...bars[i].back],
      front: [...edges[i].beams, ...bars[i].beams, ...solids[i].front, ...edges[i].front, ...bars[i].front],
    })),
  };
}

const SIDES = [-1, 1] as const;
const dimmed = (color: number, isFar: boolean) => (isFar ? inShade(color, 0.82) : color);

/** One below the deck, from edge to edge; only its near end shows. */
function pier(frame: Frame, post: ReturnType<typeof piecesOf>['post'], along: number, half: number): void {
  for (const side of SIDES) {
    if (!frame.isBehind(side)) post('front', along, [[along, side * (frame.edge - 0.02), -DECK], [along, side * (frame.edge - 0.02), -4]], { along: half, across: 0.07 }, BRIDGE_STEEL.pier);
  }
}

function truss(frame: Frame): BridgePiece[] {
  const { bar, post, layerOf, pieces } = piecesOf(frame);
  const { length, edge } = frame;
  // Panels of about half a tile, an even number, so that the diagonals mirror each other.
  const count = 2 * Math.max(3, Math.round(length));
  const panel = length / count;
  const { truss: color } = BRIDGE_STEEL;
  for (const side of SIDES) {
    const layer = layerOf(side);
    const paint = dimmed(color, layer === 'back');
    const low = (i: number): Place => [i * panel, side * edge, 1];
    const high = (i: number): Place => [i * panel, side * edge, TRUSS_PX];
    for (let i = 1; i < count; i++) {
      if (i > 1) bar(layer, { a: high(i - 1), b: high(i), color: paint, px: 2.2 });
      bar(layer, { a: low(i), b: high(i), color: paint, px: 1.1 });
    }
    for (let i = 0; i < count; i++) {
      const isEnd = i === 0 || i === count - 1;
      const [a, b] = i % 2 === 0 ? [low(i), high(i + 1)] : [high(i), low(i + 1)];
      bar(layer, { a, b, color: paint, px: isEnd ? 2.2 : 1.5 });
      bar(layer, { a: low(i), b: low(i + 1), color: paint, px: 1.8 });
    }
  }
  for (let i = 1; i < count; i++) bar('beams', { a: [i * panel, -edge, TRUSS_PX], b: [i * panel, edge, TRUSS_PX], color, px: i === 1 || i === count - 1 ? 2.2 : 1.1 });
  const spans = Math.round(length / 3);
  for (let i = 1; i < spans; i++) pier(frame, post, (length * i) / spans, 0.13);
  return pieces();
}

/** One pylon in the middle, or two for a long one. */
function cableStayed(frame: Frame): BridgePiece[] {
  const { bar, post, layerOf, pieces } = piecesOf(frame);
  const { length, edge } = frame;
  const top = pylonPx(length);
  const joint = top * 0.62;
  const pylons = length < 10 ? [0.5] : [0.25, 0.75];
  const reach = length / pylons.length / 2;
  const half = { along: POST.along, across: 0.06 };
  for (const share of pylons) {
    const along = length * share;
    for (const side of SIDES) {
      const layer = layerOf(side);
      for (let k = 1; k * STAY_STEP < reach - 0.1; k++) {
        for (const way of SIDES) {
          bar(layer, { a: [along + way * k * STAY_STEP, side * edge, 2], b: [along, side * 0.04, joint + (top - joint - 4) * ((k * STAY_STEP) / reach)], color: BRIDGE_STEEL.stay, px: 1, edge: false });
        }
      }
      if (layer === 'front') pier(frame, post, along, half.along + 0.05);
      post(layer, along, [[along, side * edge, 0], [along, side * 0.05, joint]], half, BRIDGE_STEEL.pylon);
    }
    post('front', along, [[along, 0, joint], [along, 0, top]], { along: half.along, across: 0.11 }, BRIDGE_STEEL.pylon);
    const beam = CLEAR_PX / joint;
    const reachOfBeam = edge + (0.05 - edge) * beam;
    bar('beams', { a: [along, -reachOfBeam, CLEAR_PX], b: [along, reachOfBeam, CLEAR_PX], color: BRIDGE_STEEL.pylon, px: 3 });
  }
  return pieces();
}

function suspension(frame: Frame): BridgePiece[] {
  const { bar, post, layerOf, pieces } = piecesOf(frame);
  const { length, edge } = frame;
  const top = towerPx(length);
  const towers = [length * 0.22, length * 0.78] as const;
  /** Px of the main cable above the deck: it hangs between the towers, and falls to the shore behind them. */
  const cable = (along: number): number => {
    if (along < towers[0]) return 2 + (top - 2) * Math.max(0, along / towers[0]) ** 1.35; // Not below 0 by rounding: that has no such power.
    if (along > towers[1]) return cable(length - along);
    return SAG_PX + (top - SAG_PX) * ((along - length / 2) / (length / 2 - towers[0])) ** 2;
  };
  const steps = Math.round(length / HANGER_STEP);
  for (const side of SIDES) {
    const layer = layerOf(side);
    const paint = dimmed(BRIDGE_STEEL.cable, layer === 'back');
    const on = (along: number, up: number): Place => [along, side * edge, up];
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(length * i) / steps, (length * (i + 1)) / steps];
      if (i > 0) bar(layer, { a: on(a, 1), b: on(a, cable(a)), color: paint, px: 0.8, edge: false });
      // Bent at the towers, wherever they stand between two hangers.
      const bends = [a, ...towers.filter((tower) => tower > a && tower < b), b];
      for (let k = 1; k < bends.length; k++) bar(layer, { a: on(bends[k - 1], cable(bends[k - 1])), b: on(bends[k], cable(bends[k])), color: paint, px: 1.9 });
    }
    for (const along of towers) {
      if (layer === 'front') pier(frame, post, along, POST.along + 0.06);
      post(layer, along, [on(along, 0), on(along, top)], POST, BRIDGE_STEEL.tower);
      post(layer, along, [on(along, top - CAP.below), on(along, top + CAP.above)], { along: POST.along + CAP.wider, across: POST.across + CAP.wider }, BRIDGE_STEEL.cap);
    }
  }
  // One large X between the legs of a tower, not a ladder of level beams: with those it looks like a famous real bridge.
  for (const along of towers) {
    for (const side of SIDES) bar('beams', { a: [along, -side * edge, CLEAR_PX], b: [along, side * edge, top - CAP.below], color: BRIDGE_STEEL.cap, px: 3 });
  }
  return pieces();
}

const BUILD = { truss, 'cable-stayed': cableStayed, suspension } as const;

export function bridgePieces(span: BridgeSpan, turn: Turn): BridgePiece[] {
  return BUILD[span.kind](new Frame(span, turn));
}
