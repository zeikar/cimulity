/**
 * What is painted on a road tile: kerb, asphalt, dashes and crossings, as flat shapes in tile space, back to front. Roads bend
 * round in a quarter ring, end in a half circle and have round corners where they meet. Pure.
 */

import { isStructureType } from '@/game/core/StructureMap';
import { SEA_LEVEL } from '@/game/core/Terrain';
import { TileType, isZoneType } from '@/game/core/Tile';
import type { TileCoord } from '@/game/types/coordinates';
import type { RoadDescriptor } from '../../roadAutoTile';
import type { TilePoint } from '../../roadSurface';
import { PAVEMENT, ROAD, SQUARE } from '../style/groundColors';
import { decoHash } from './decorationPlacement';
import type { Prop } from './yardPropFrames';

export interface RoadShape {
  points: TilePoint[];
  color: number;
}

/** In tiles. The asphalt is 0.56 wide, and the cars drive 0.12 beside its middle. */
export const HALF = 0.28;
const KERB = 0.035;
/** Of the pavement where two roads meet. */
const CORNER = 0.14;
/** Where the pavements of a street end. */
const PAVEMENT_CORNER = 0.2;
const JOINT = 0.008;
const DASH = { length: 0.2, half: 0.021 };
/** Along the road from the edge of the tile, and across it. */
export const CROSSING = { from: 0.05, to: 0.25, stripes: 5, stripe: 0.062 };
const ARC_STEPS = 6;

const SIDES = ['N', 'E', 'S', 'W'] as const;
/** From each tile to the next, by side. */
const STEP = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const CROSSING_SALT = 5;

/** `turns` quarter turns to the right round the middle of the tile: what is drawn for the north side serves all four. */
function turned([u, v]: TilePoint, turns: number): TilePoint {
  switch (turns & 3) {
    case 0: return [u, v];
    case 1: return [1 - v, u];
    case 2: return [1 - u, 1 - v];
    default: return [v, 1 - u];
  }
}

const arc = (cx: number, cy: number, r: number, from: number, to: number, steps = ARC_STEPS): TilePoint[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  });

/** The road with `half` of its width. `corner`: radius of the pavement's corners. */
function outline({ kind, arms }: RoadDescriptor, half: number, corner: number): TilePoint[] {
  const [low, high] = [0.5 - half, 0.5 + half];
  const sides = arms.map((arm) => SIDES.indexOf(arm));
  const on = (turns: number, points: TilePoint[]) => points.map((point) => turned(point, turns));

  switch (kind) {
    case 'straight':
      return on(sides[0], [[low, 0], [high, 0], [high, 1], [low, 1]]);
    case 'diagonal':
      return sides.flatMap((side) => on(side, [[low, 0], [high, 0]]));
    case 'corner': {
      // The side whose right neighbour is the other one; the middle of the bend is the corner of the tile between them.
      const first = sides.includes((sides[0] + 1) % 4) ? sides[0] : sides[1];
      return on(first, [...arc(1, 0, low, Math.PI, Math.PI / 2), ...arc(1, 0, high, Math.PI / 2, Math.PI, ARC_STEPS + 2)]);
    }
    case 'end':
      return on(sides[0], [[low, 0], [high, 0], ...arc(0.5, 0.5, half, 0, Math.PI, ARC_STEPS + 4)]);
    case 'isolated':
      return [0, 1, 2, 3].flatMap((turns) => on(turns, arc(high - corner, low + corner, corner, -Math.PI / 2, 0, 4)));
    default:
      return [0, 1, 2, 3].flatMap((side) => {
        const [here, next] = [sides.includes(side), sides.includes((side + 1) % 4)];
        return on(side, [
          ...(here ? [[low, 0], [high, 0]] as TilePoint[] : []),
          ...(here && next ? arc(high + corner, low - corner, corner, Math.PI, Math.PI / 2, 4) : [[high, low]] as TilePoint[]),
        ]);
      });
  }
}

const block = (u0: number, v0: number, u1: number, v1: number): TilePoint[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

/** Is something so on the tile `dx`, `dy` tiles from here in the picture? */
type Probe = (dx: number, dy: number) => boolean;
/** The place in core (see `Turn.place`) of the tile that lies there. What is chosen by a place is chosen by this, so that it is the same from every side. */
export type PlaceAt = (dx: number, dy: number) => TileCoord;

const none: Probe = () => false;

/** Is there a crossing on this straight tile, just before the junction on its side `side`? Only asks about the tiles round it. */
export function hasCrossing(placeAt: PlaceAt, side: number, isRoad: Probe): boolean {
  const [dx, dy] = STEP[side];
  if (!isRoad(dx, dy) || !isRoad(dx + dy, dy + dx) || !isRoad(dx - dy, dy - dx)) return false;
  // Not on every arm: half of the junctions have them along one road only.
  const junction = placeAt(dx, dy);
  const kind = decoHash(junction.x, junction.y, CROSSING_SALT) % 4;
  return kind > 1 || (kind === 0) === (junction.x === placeAt(0, 0).x);
}

function markings(placeAt: PlaceAt, { kind, arms }: RoadDescriptor, paved: boolean, isRoad: Probe): TilePoint[][] {
  const sides = arms.map((arm) => SIDES.indexOf(arm));
  if (kind === 'straight') {
    return sides.flatMap((side) => {
      if (!paved || !hasCrossing(placeAt, side, isRoad)) {
        return [block(0.5 - DASH.half, 0.25 - DASH.length / 2, 0.5 + DASH.half, 0.25 + DASH.length / 2)].map((points) => points.map((point) => turned(point, side)));
      }
      const pitch = (2 * HALF) / CROSSING.stripes;
      return Array.from({ length: CROSSING.stripes }, (_, i) => {
        const middle = 0.5 - HALF + pitch * (i + 0.5);
        return block(middle - CROSSING.stripe / 2, CROSSING.from, middle + CROSSING.stripe / 2, CROSSING.to).map((point) => turned(point, side));
      });
    });
  }
  if (kind === 'corner') {
    const first = sides.includes((sides[0] + 1) % 4) ? sides[0] : sides[1];
    const half = DASH.length;
    return [Math.PI * 0.625, Math.PI * 0.875].map((angle) =>
      [...arc(1, 0, 0.5 - DASH.half, angle - half, angle + half, 2), ...arc(1, 0, 0.5 + DASH.half, angle + half, angle - half, 2)].map((point) => turned(point, first)));
  }
  if (kind === 'diagonal') {
    const [a, b] = sides.map((side) => turned([0.5, 0], side));
    const [du, dv] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(du, dv);
    const across: TilePoint = [(-dv / length) * DASH.half, (du / length) * DASH.half];
    const at = (t: number, s: number): TilePoint => [a[0] + du * t + across[0] * s, a[1] + dv * t + across[1] * s];
    const half = DASH.length / 2 / length;
    return [[at(0.5 - half, -1), at(0.5 + half, -1), at(0.5 + half, 1), at(0.5 - half, 1)]];
  }
  if (kind === 'end') {
    return [block(0.5 - DASH.half, 0.25 - DASH.length / 2, 0.5 + DASH.half, 0.25 + DASH.length / 2).map((point) => turned(point, sides[0]))];
  }
  return [];
}

/** The ends of a side, clockwise round the tile. */
const endsOf = (side: number): [TilePoint, TilePoint] => [turned([0, 0], side), turned([1, 0], side)];

/** Which road tiles are bridges, for `height` of the corners of the ground from the top corner of the tile: those with a corner in the water. */
export const bridges = (isRoad: Probe, height: (dx: number, dy: number) => number): Probe =>
  (dx, dy) => isRoad(dx, dy) && [[0, 0], [1, 0], [1, 1], [0, 1]].some(([cx, cy]) => height(dx + cx, dy + cy) <= SEA_LEVEL);

/** A side of a bridge under which the water, or the bank down to it, shows. */
export interface BridgeSide {
  /** Both are set for one across the tile. */
  towards: readonly [number, number];
  ends: [TilePoint, TilePoint];
  /** Which ends stand in the water. The bank meets the other one. */
  wet: [boolean, boolean];
}

export function bridgeSides(road: RoadDescriptor, isRoad: Probe, height: (dx: number, dy: number) => number): BridgeSide[] {
  const open = [0, 1, 2, 3].filter((side) => !isRoad(STEP[side][0], STEP[side][1]));
  const sides: Omit<BridgeSide, 'wet'>[] = open.map((side) => ({ towards: STEP[side], ends: endsOf(side) }));
  if (road.kind === 'diagonal') {
    const first = open.includes((open[0] + 1) % 4) ? open[0] : open[1];
    const [a, b] = [first, (first + 1) % 4];
    sides.splice(0, 2, { towards: [STEP[a][0] + STEP[b][0], STEP[a][1] + STEP[b][1]], ends: [endsOf(a)[0], endsOf(b)[1]] });
  }
  return sides.flatMap(({ towards, ends }) => {
    const [a, b] = ends.map(([u, v]) => height(u, v) <= SEA_LEVEL);
    return a || b ? [{ towards, ends, wet: [a, b] }] : [];
  });
}

/** A zone, or anything the player placed: roads beside it have pavements. */
export function isDevelopedLand(type: TileType): boolean {
  return isZoneType(type) || isStructureType(type);
}

/** So far a road looks for factories: over a small park or a fire station between them, and no further than changed tiles draw roads again. */
const PLANT_REACH = 3;

/** Does a street run among factories, away from homes and shops? */
export function isAmongPlants(typeAt: (dx: number, dy: number) => TileType | undefined): boolean {
  let found = false;
  for (let dy = -PLANT_REACH; dy <= PLANT_REACH; dy++) for (let dx = -PLANT_REACH; dx <= PLANT_REACH; dx++) {
    const type = typeAt(dx, dy);
    if (type === TileType.ZONE_RESIDENTIAL || type === TileType.ZONE_COMMERCIAL) return false;
    found ||= type === TileType.ZONE_INDUSTRIAL;
  }
  return found;
}

/** Is any of the eight tiles round a road developed? Then it has pavements; at a junction only the corners may be. */
function touchesDevelopedLand(isDeveloped: Probe): boolean {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx !== 0 || dy !== 0) && isDeveloped(dx, dy)) return true;
  return false;
}

/**
 * Has the road tile `dx`, `dy` tiles from here a pavement? Where a street ends, its last tile keeps that of the one before. A
 * bridge has one from wall to wall, in town or out of it.
 */
export function isPaved(isRoad: Probe, isDeveloped: Probe, dx = 0, dy = 0, isBridge = none): boolean {
  const touches = (x: number, y: number) => touchesDevelopedLand((ox, oy) => isDeveloped(x + ox, y + oy));
  if (!isRoad(dx, dy)) return false;
  if (touches(dx, dy) || isBridge(dx, dy)) return true;
  const next = STEP.filter(([sx, sy]) => isRoad(dx + sx, dy + sy));
  return next.length === 1 && touches(dx + next[0][0], dy + next[0][1]);
}

/**
 * The ground of a paved road from edge to edge, with joints, and round where the pavement ends. Nothing out of town. Where a street
 * runs diagonally over the map, that of a bridge is only the half of the tile between its two arms, or its walls would be a row of steps.
 */
export function pavementShapes(road: RoadDescriptor, isRoad: Probe, isDeveloped: Probe | undefined, isBridge = none, colors: { base: number; joint: number } = PAVEMENT): RoadShape[] {
  if (!isDeveloped || !isPaved(isRoad, isDeveloped, 0, 0, isBridge)) return [];
  const { kind } = road;
  if (kind === 'diagonal' && isBridge(0, 0)) {
    const leads = STEP.map(([dx, dy]) => isRoad(dx, dy));
    return [{ points: [0, 1, 2, 3].filter((side) => leads[side] || leads[(side + 1) % 4]).map((side) => turned([1, 0], side)), color: colors.base }];
  }
  const goesOn = STEP.map(([dx, dy]) => isPaved(isRoad, isDeveloped, dx, dy, isBridge));
  const open = STEP.map(([dx, dy], side) => !goesOn[side] && !isDeveloped(dx, dy));
  const r = PAVEMENT_CORNER;
  const ground = [0, 1, 2, 3].flatMap((side) => {
    const next = (side + 1) % 4;
    // Between a street that goes on and a lot, a round corner would be a hole in the pavement. So it would be on a bridge.
    const isRound = !isBridge(0, 0) && !goesOn[side] && !goesOn[next] && (open[side] || open[next]);
    return (isRound ? arc(1 - r, r, r, -Math.PI / 2, 0, 4) : [[1, 0]] as TilePoint[]).map((point) => turned(point, side));
  });
  const joints = kind !== 'straight' && kind !== 'tee' && kind !== 'end' ? [] : STEP.flatMap(([dx, dy], side) => (isRoad(dx, dy) ? []
    : [0.25, 0.75].map((at) => ({ points: block(at - JOINT, 0, at + JOINT, 0.5 - HALF - KERB).map((point) => turned(point, side)), color: colors.joint }))));
  return [{ points: ground, color: colors.base }, ...joints];
}

/** What stands beside a street: a garden of a home, a home with its door in the middle of the tile, a building with its doors anywhere, or a shop. */
export type Front = 'home' | 'door' | 'open' | 'shop';

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

/** Do two streets cross with shops at two corners or more? On a tee the paving would reach over the kerb. */
export const isSquare = ({ kind }: RoadDescriptor, front: (dx: number, dy: number) => Front | null): boolean =>
  kind === 'cross' && CORNERS.filter(([dx, dy]) => front(dx, dy) === 'shop').length > 1;

/** Of the pavement, in tiles, at its outer side. */
const VERGE = 0.1;
/** Of the way to a door, in tiles, between two short pieces of hedge. The recipes for homes keep to it. */
export const WAY = [0.31, 0.69] as const;
/** Out of 100 pieces of hedge, how many are left out, so that one can walk through. */
const GAPS = 20;
const VERGE_SALT = 12;

/** A thing of yard-props.png on a road tile. */
export interface StreetThing { prop: Extract<Prop, `${'hedge' | 'hedge-short' | 'trough'}-${'x' | 'y'}`>; u: number; v: number }

/**
 * A strip of lawn along the pavement in front of homes and public buildings, with a clipped hedge where that hides no door, and flower
 * boxes in front of every second shop. All of it is so low that it covers nothing.
 */
export function streetGreen(placeAt: PlaceAt, { kind, arms }: RoadDescriptor, isRoad: Probe, front: (dx: number, dy: number) => Front | null): { lawn: TilePoint[][]; things: StreetThing[] } {
  const lawn: TilePoint[][] = [];
  const things: StreetThing[] = [];
  const here = placeAt(0, 0);
  STEP.forEach(([dx, dy]) => {
    const lies = isRoad(dx, dy) ? null : front(dx, dy);
    if (lies === null) return;
    const axis = dx === 0 ? 'x' : 'y';
    /** `along` the lower end first, `inwards` from the edge of the tile. */
    const at = (along: number, inwards: number): { u: number; v: number } =>
      (axis === 'x' ? { u: along, v: dy < 0 ? inwards : 1 - inwards } : { u: dx < 0 ? inwards : 1 - inwards, v: along });
    if (lies === 'shop') {
      if (kind === 'straight' && (here.x + here.y) % 2 === 0) things.push({ prop: `trough-${axis}`, ...at(0.5, 0.115) });
      return;
    }
    const [beside, next] = [placeAt(dx, dy), axis === 'x' ? placeAt(1, 0) : placeAt(0, 1)];
    const strips = lies === 'door' ? [[0, WAY[0]], [WAY[1], 1]] : [[0, 1]];
    for (const [from, to] of strips) lawn.push([at(from, 0), at(to, 0), at(to, VERGE), at(from, VERGE)].map(({ u, v }): TilePoint => [u, v]));
    if (lies === 'open') return;
    for (const half of [0, 1] as const) {
      // The way over the crossing.
      const arm = SIDES[axis === 'x' ? (half ? 1 : 3) : half ? 2 : 0];
      if (kind === 'straight' && arms.includes(arm) && hasCrossing(placeAt, SIDES.indexOf(arm), isRoad)) continue;
      // Which of the two it is in core.
      const end = (next.x - here.x + next.y - here.y) * (half ? 1 : -1);
      if (decoHash(here.x, here.y, beside.x - here.x, beside.y - here.y, end, VERGE_SALT) % 100 < GAPS) continue;
      things.push(lies === 'door' ? { prop: `hedge-short-${axis}`, ...at(half ? WAY[1] : 0, VERGE * 0.55) } : { prop: `hedge-${axis}`, ...at(half / 2, VERGE * 0.55) });
    }
  });
  return { lawn, things };
}

/** Of the round paving in the middle of a square, in tiles: asphalt stays in sight all round it. */
const ROUND = 0.33;

/** Paving of two colours: a rim, eight rays and a ring in the middle. */
function squareShapes(): RoadShape[] {
  const disc = (r: number, color: number): RoadShape => ({ points: arc(0.5, 0.5, r, 0, 2 * Math.PI, 24).slice(1), color });
  const rays = Array.from({ length: 8 }, (_, i): RoadShape => {
    const at = (r: number, turn: number): TilePoint => [0.5 + r * Math.cos(turn), 0.5 + r * Math.sin(turn)];
    const middle = (i * Math.PI) / 4;
    return { points: [at(0.1, middle), at(0.2, middle - 0.16), at(ROUND - 0.035, middle), at(0.2, middle + 0.16)], color: SQUARE.tile };
  });
  return [disc(ROUND, SQUARE.tile), disc(ROUND - 0.035, SQUARE.stone), ...rays, disc(0.12, SQUARE.tile), disc(0.085, SQUARE.stone)];
}

/** `paved`: the land beside it is developed. */
export function roadShapes(placeAt: PlaceAt, road: RoadDescriptor, paved: boolean, isRoad: Probe, square = false): RoadShape[] {
  return [
    { points: outline(road, HALF + KERB, CORNER - KERB), color: ROAD.kerb },
    { points: outline(road, HALF, CORNER), color: ROAD.asphalt },
    ...(square ? squareShapes() : []),
    ...markings(placeAt, road, paved, isRoad).map((points) => ({ points, color: ROAD.mark })),
  ];
}
