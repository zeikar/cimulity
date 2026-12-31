/**
 * How the level floor of a lot lies in the ground round it: where a wall holds it up, where one holds the hill back, and what
 * of it a rise before it hides. In tiles of the picture and steps of height. Pure.
 */

import { contains, lotBboxOf, type Frontage, type Rect } from '../core/buildingFootprint';
import type { BuildingType } from '../core/Building';
import { ELEVATION_HEIGHT, MAX_ELEVATION, roadHeight } from '../core/Terrain';
import { TileType, isZoneType } from '../core/Tile';
import type { TileCoord } from '../types/coordinates';
import { coreOf, padAt, padOf, turnOf, type BuildingView, type CityView } from './cityView';
import type { Horizon } from './horizon';
import { tileToScreen } from './IsoTransform';
import type { Point } from './visuals/polygon/massingGeometry';

/** The sides of a tile with their ends from left to right on the screen. The two at the front show their face, that of `sun` to the light. */
export const LOT_SIDES = [
  { name: 'NE', dx: 0, dy: -1, a: [0, 0], b: [1, 0], light: 'shade', isFront: false },
  { name: 'NW', dx: -1, dy: 0, a: [0, 1], b: [0, 0], light: 'sun', isFront: false },
  { name: 'SE', dx: 1, dy: 0, a: [1, 1], b: [1, 0], light: 'sun', isFront: true },
  { name: 'SW', dx: 0, dy: 1, a: [0, 1], b: [1, 1], light: 'shade', isFront: true },
] as const;
export type LotSide = (typeof LOT_SIDES)[number];

/** What lies beyond an edge: another lot, a street, open land on which a bank can end, or anything else. */
export type BeyondEdge = BuildingType | 'street' | 'open' | 'other';

/** One side of one tile on the rim of a lot. */
export interface LotEdge {
  readonly tile: TileCoord;
  readonly side: LotSide;
  /** Height beyond the left and the right end. */
  readonly outer: readonly [number, number];
  readonly beyond: BeyondEdge;
  /** Whether the wall goes on past the left and the right end in the same line. That of a home and that of a shop or plant never do: only a bank stands out from its lot. */
  readonly joins: readonly [boolean, boolean];
  /** Where on it the way from the street to the door comes in, from left to right. */
  readonly door: number | null;
}

export interface LotRelief {
  readonly pad: number;
  /** Those with other ground beyond them, from the back to the front. */
  readonly edges: readonly LotEdge[];
  /** Something behind it lies deeper, so that its floor hides what stands there. */
  readonly isRaised: boolean;
  readonly horizon: Horizon | null;
  /** The same for lots that look the same. */
  readonly key: string;
}

/** So many tiles before a lot the highest land can still hide some of its floor. */
export const RELIEF_REACH = Math.ceil((MAX_ELEVATION * ELEVATION_HEIGHT) / 32);

/** From a lot to its street, in core. */
const STREET: Record<Frontage, readonly [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

/** Height of the ground at a corner of a tile that is not a lot: a bridge is as high as the lowest land. */
function groundAt(city: CityView, x: number, y: number, [cx, cy]: readonly [number, number]): number {
  const height = city.getTerrain().getVertexHeight(x + cx, y + cy);
  return city.getMap().getTile(x, y)?.type === TileType.ROAD ? roadHeight(height) : height;
}

function beyondAt(city: CityView, x: number, y: number): BeyondEdge {
  const building = city.getMap().getBuildings().getBuildingAt(x, y);
  if (building) return building.type;
  const type = city.getMap().getTile(x, y)?.type;
  if (type === TileType.ROAD) return 'street';
  return type !== undefined && (type === TileType.GRASS || isZoneType(type)) && !city.isWater(x, y) && !city.getRails().has(x, y) ? 'open' : 'other';
}

export function lotRelief(city: CityView, building: Pick<BuildingView, 'id' | 'footprint' | 'frontage'>): LotRelief {
  const core = coreOf(city);
  const lot = lotBboxOf(building.footprint);
  const pad = padOf(core, core.getMap().getBuildings().getBuilding(building.id)!);
  const door = doorOf(city, building.frontage, lot);

  const isHome = beyondAt(city, lot.x, lot.y) === 'residential';
  const edges: LotEdge[] = [];
  for (const side of LOT_SIDES) for (const tile of sideTiles(lot, side)) {
    const [x, y] = [tile.x + side.dx, tile.y + side.dy];
    const other = padAt(city, x, y);
    const outer = other !== null ? [other, other] as const : [groundAt(city, x, y, facing(side, side.a)), groundAt(city, x, y, facing(side, side.b))] as const;
    if (outer[0] === pad && outer[1] === pad) continue;
    const along = { x: side.b[0] - side.a[0], y: side.b[1] - side.a[1] };
    const joins = ([-1, 1] as const).map((step) => {
      const next = { x: tile.x + along.x * step, y: tile.y + along.y * step };
      return contains(lot, next) || (padAt(city, next.x, next.y) === pad && (beyondAt(city, next.x, next.y) === 'residential') === isHome && padAt(city, next.x + side.dx, next.y + side.dy) !== pad);
    }) as [boolean, boolean];
    const isAtDoor = door.side.dx === side.dx && door.side.dy === side.dy;
    // From left to right the y of the sun side falls, and all others go up with theirs.
    const t = isAtDoor ? (side.dx > 0 ? tile.y + 1 - door.at : door.at - tile.x) : -1;
    edges.push({ tile, side, outer, beyond: beyondAt(city, x, y), joins, door: side.isFront && t > 0 && t <= 1 ? Math.min(t, 0.99) : null });
  }
  const isRaised = edges.some(({ side, outer }) => !side.isFront && Math.min(...outer) < pad);
  const horizon = horizonBefore(city, lot, pad, edges);
  const key = [
    // A bank goes round a corner only on open land.
    pad, isRaised, ...[[-1, -1], [lot.w, -1], [lot.w, lot.h], [-1, lot.h]].map(([dx, dy]) => beyondAt(city, lot.x + dx, lot.y + dy) === 'open'), ...edges.map(({ tile, side, outer, beyond, joins, door }) => [tile.x - lot.x, tile.y - lot.y, side.name, ...outer, beyond, ...joins, door].join()),
    ...(horizon ?? []).map(({ x, y }) => `${x},${y}`),
  ].join(' ');
  return { pad, edges, isRaised, horizon, key };
}

/** The same corner, counted from the tile beyond the edge. */
const facing = ({ dx, dy }: LotSide, [x, y]: readonly [number, number]) => [x - dx, y - dy] as const;

function sideTiles({ x, y, w, h }: Rect, { dx, dy }: LotSide): TileCoord[] {
  return dx === 0
    ? Array.from({ length: w }, (_, i) => ({ x: x + i, y: dy < 0 ? y : y + h - 1 }))
    : Array.from({ length: h }, (_, i) => ({ x: dx < 0 ? x : x + w - 1, y: y + i }));
}

/** The street side in the picture, and the middle of it along its axis. */
function doorOf(city: CityView, frontage: Frontage, lot: Rect): { side: { dx: number; dy: number }; at: number } {
  const way = turnOf(city).way({ x: STREET[frontage][0], y: STREET[frontage][1] });
  return { side: { dx: way.x, dy: way.y }, at: way.x === 0 ? lot.x + lot.w / 2 : lot.y + lot.h / 2 };
}

/** Px between two places at which the horizon is measured; the corners of all tiles are among them. */
const STEP = 4;
/** What hangs over the edge of the floor, like the steps of a door, is seen where the edge or the wall below it is. */
const BELOW_EDGE_PX = 60;
/** So far a hedge at the end of a lot reaches beyond it. A whole number of steps. */
const BESIDE_PX = 12;
/** So far the shadow of its house reaches beyond its left end, a whole number of steps, and below it. */
const SHADOW_PX = 64, SHADOW_DOWN_PX = 24;

/** Rises only count on ground that is not a lot: a floor hides what is behind it by being drawn over it. */
function horizonBefore(city: CityView, lot: Rect, pad: number, edges: readonly LotEdge[]): Horizon | null {
  const map = city.getMap();
  const walls = edges.filter(({ side, outer }) => side.isFront && Math.min(...outer) < pad);
  const lowest = Math.min(pad, ...walls.flatMap(({ outer }) => outer));
  /** Upper edges of the tiles that rise above the floor or the foot of its walls, as lines on the screen. */
  const lines: (readonly [Point, Point])[] = [];
  /** Those of tiles that lie higher as a whole. No shadow falls up on them, but on a bank that only begins to rise there is one. */
  const higher: typeof lines = [];
  // A shadow goes to the left at the front, so also over the row beside the lot.
  for (let y = lot.y; y < lot.y + lot.h + RELIEF_REACH; y++) for (let x = lot.x - 1; x < lot.x + lot.w + RELIEF_REACH; x++) {
    if (contains(lot, { x, y }) || map.getTile(x, y) === null || city.getTerrain().getRenderHeight(x, y) <= lowest || map.getBuildings().getBuildingAt(x, y) !== null) continue;
    const heights = CORNERS.map((corner) => groundAt(city, x, y, corner));
    const [top, right, bottom, left] = CORNERS.map(([cx, cy], i) => onScreen({ x: x + cx, y: y + cy }, heights[i]));
    const outline: typeof lines = [[left, top], [top, right], [left, bottom], [bottom, right]];
    if (x >= lot.x) lines.push(...outline);
    if (Math.min(...heights) > pad) higher.push(...outline);
  }
  if (lines.length + higher.length === 0) return null;

  const [left, front, right] = [[lot.x, lot.y + lot.h], [lot.x + lot.w, lot.y + lot.h], [lot.x + lot.w, lot.y]].map(([x, y]) => onScreen({ x, y }, pad));
  const feet = walls.map(({ tile, side, outer }) => [side.a, side.b].map(([cx, cy], end) => onScreen({ x: tile.x + cx, y: tile.y + cy }, outer[end])) as [Point, Point]);
  /** Where the floor and its walls end. */
  const endAt = (beside: number) => {
    const x = Math.min(right.x, Math.max(left.x, beside));
    return Math.max(x <= front.x ? on([left, front], x) : on([front, right], x), ...feet.map((line) => on(line, x)).filter(Number.isFinite));
  };
  const horizon: Point[] = [];
  let wasHidden = false;
  for (let x = left.x - SHADOW_PX; x < right.x + BESIDE_PX; x += STEP) {
    const next = x + STEP;
    const isShadow = x < left.x - BESIDE_PX;
    // Those over this piece, because a rise can begin or end straight at a corner of its tile.
    const over = (isShadow ? higher : lines).filter(([a, b]) => a.x <= x && b.x >= next);
    const [from, to] = [x, next].map((end) => Math.min(...over.map((line) => on(line, end))));
    const isHidden = isShadow ? Math.min(from, to) < left.y + SHADOW_DOWN_PX : from < endAt(x) - 0.3 || to < endAt(next) - 0.3;
    if (isHidden !== wasHidden) horizon.push({ x, y: endAt(x) + BELOW_EDGE_PX });
    const last = horizon.at(-1);
    if (isHidden && (last?.x !== x || Math.abs(last.y - from) > 0.01)) horizon.push({ x, y: from });
    if (isHidden) horizon.push({ x: next, y: to });
    wasHidden = isHidden;
  }
  if (horizon.length === 0) return null;
  return horizon.filter((p, i) => {
    const [a, b] = [horizon[i - 1], horizon[i + 1]];
    return !a || !b || Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) > 0.01;
  });
}

const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

const onScreen = (point: Point, height: number): Point => {
  const { x, y } = tileToScreen(point);
  return { x, y: y - height * ELEVATION_HEIGHT };
};

/** Height on the screen of a line at `x`, Infinity beyond its ends. */
const on = ([a, b]: readonly [Point, Point], x: number): number => (x < a.x || x > b.x ? Infinity : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
