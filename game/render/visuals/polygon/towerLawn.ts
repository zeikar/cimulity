/**
 * What lies on the lawn round a tower of homes: a way to each door at a street, a pool and a playground. Pure.
 *
 * It is drawn with the ground, like a yard, because the shadow of the tower has to fall on it. The ways belong to the doors, and
 * those stay where they are on the screen when the city is turned. Pool and playground are places of the map: they are planned
 * once in its tiles, clear of the tower as it stands from every side.
 */

import type { Building } from '@/game/core/Building';
import type { TileCoord } from '@/game/types/coordinates';
import type { Street } from '@/game/render/streetSides';
import { Turn, type Direction } from '@/game/render/turn';
import { POOL } from '../style/sharedColors';
import { PARASOLS, PLAYGROUND, TERRACE } from '../style/yardColors';
import { hash01 } from './buildingKit';
import { TREE_ROOM, towerFeet } from './homeTowers';
import type { FracRect } from './massingGeometry';
import type { Beyond, YardFlat, YardPlan, YardThing } from './yardPlan';

const HALF_WAY = 0.13;
/** Of a pool or playground from the wall and from the edge of the lot. */
const MARGIN = 0.07;
const LONGEST = 1.2;
/** Of one in a corner. */
const SQUARE = 0.7;
/** Anything smaller is a stripe. */
const NARROWEST = 0.28;

const box = ({ x0, y0, x1, y1 }: FracRect, color: number): YardFlat => ({ points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], color, alpha: 1 });

/** The ways from the doors, in tiles of the picture from the back corner of the lot. */
export function towerWays(w: number, h: number, flip: boolean, street: Street): YardFlat[] {
  const feet = towerFeet(w, h, flip);
  const ways: FracRect[] = [];
  for (const foot of feet) {
    const [x, y] = [(foot.x0 + foot.x1) / 2, (foot.y0 + foot.y1) / 2];
    // Of two towers in a row only the first one has its door at the street.
    if (street.includes('SW') && !feet.some((other) => other.y0 > foot.y1)) ways.push({ x0: x - HALF_WAY, x1: x + HALF_WAY, y0: foot.y1, y1: h });
    if (street.includes('SE') && !feet.some((other) => other.x0 > foot.x1)) ways.push({ x0: foot.x1, x1: w, y0: y - HALF_WAY, y1: y + HALF_WAY });
  }
  return ways.map((way) => box(way, TERRACE.base));
}

/** Where the towers of a lot stand from any of the four sides, in tiles of the map from its first corner. */
function feetFromEverySide(w: number, h: number, flip: boolean): FracRect[] {
  return ([0, 1, 2, 3] as Direction[]).flatMap((direction) => {
    const turn = new Turn(direction, w, h);
    return towerFeet(turn.width, turn.height, flip).map((foot) => {
      const [a, b] = [turn.corePoint({ x: foot.x0, y: foot.y0 }), turn.corePoint({ x: foot.x1, y: foot.y1 })];
      return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
    });
  });
}

/** Of the map, each opposite to the one after the next. */
const SIDES = [[0, -1, 'N'], [1, 0, 'E'], [0, 1, 'S'], [-1, 0, 'W']] as const;
/** Between a side and the one after it. */
const CORNERS = [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const;

/** `cells`: the tiles on which things stand, in the order of their `cell`. `origin`: that of the World. */
export function planTowerLawn({ structureRect: { x, y, w, h }, frontage, abandoned }: Pick<Building, 'structureRect' | 'frontage' | 'abandoned'>, flip: boolean, beyondAt: (x: number, y: number) => Beyond, origin: TileCoord = { x: 0, y: 0 }): YardPlan & { cells: TileCoord[] } {
  const plan = { flats: [] as YardFlat[], things: [] as YardThing[], cells: [] as TileCoord[] };
  if (abandoned) return plan;
  const feet = feetFromEverySide(w, h, flip);
  const atStreet = SIDES.map(([dx, dy, side]) => side === frontage || Array.from({ length: dx === 0 ? w : h }, (_, i) => (
    dx === 0 ? beyondAt(x + i, dy < 0 ? y - 1 : y + h) : beyondAt(dx < 0 ? x - 1 : x + w, y + i))).includes('road'));

  /** Between two corners with a tree, along a side without a street. */
  const strips = SIDES.map(([dx, dy], side): FracRect | null => {
    const depth = Math.min(...feet.map((foot) => (dx === 0 ? (dy < 0 ? foot.y0 : h - foot.y1) : dx < 0 ? foot.x0 : w - foot.x1))) - 2 * MARGIN;
    const length = dx === 0 ? w : h;
    if (atStreet[side] || depth < NARROWEST || length - 2 * TREE_ROOM < 1) return null;
    const half = Math.min(LONGEST, length - 2 * TREE_ROOM) / 2;
    const across = dx + dy < 0 ? [MARGIN, MARGIN + depth] : [(dx === 0 ? h : w) - MARGIN - depth, (dx === 0 ? h : w) - MARGIN];
    return dx === 0
      ? { x0: length / 2 - half, x1: length / 2 + half, y0: across[0], y1: across[1] }
      : { x0: across[0], x1: across[1], y0: length / 2 - half, y1: length / 2 + half };
  });
  /** On large lots the towers can stand at any side, but never in the corners. */
  const corners = CORNERS.map(([dx, dy], side): FracRect | null => {
    const [x0, y0] = [dx < 0 ? MARGIN : w - MARGIN - SQUARE, dy < 0 ? MARGIN : h - MARGIN - SQUARE];
    const square = { x0, y0, x1: x0 + SQUARE, y1: y0 + SQUARE };
    const isFree = feet.every((foot) => foot.x0 >= square.x1 + MARGIN || foot.x1 <= square.x0 - MARGIN || foot.y0 >= square.y1 + MARGIN || foot.y1 <= square.y0 - MARGIN);
    return !atStreet[side] && !atStreet[(side + 1) % 4] && isFree ? square : null;
  });

  const places = strips.some(Boolean) ? strips : corners;
  // Two that lie opposite: from every side one of them is before the tower.
  const pair = [0, 1].map((i) => [places[i], places[i + 2]]).find(([a, b]) => a && b) ?? places;
  const [px, py] = [x - origin.x, y - origin.y];
  const swapped = hash01(px, py, 310) < 0.5 ? 1 : 0;
  pair.filter((place) => place !== null).slice(0, 2).forEach((place, i) => {
    const area = { x0: x + place.x0, y0: y + place.y0, x1: x + place.x1, y1: y + place.y1 };
    // Of a square the rounding of these sums decides, so they have to be those of the place.
    const isAlongX = px + place.x1 - (px + place.x0) >= py + place.y1 - (py + place.y0);
    if ((i + swapped) % 2 === 0) pool(plan, area, isAlongX);
    else playground(plan, area, isAlongX);
  });
  return plan;
}

/** Points of `area` given along its longer side and across it. */
function within({ x0, y0, x1, y1 }: FracRect, isAlongX: boolean) {
  const [length, depth] = isAlongX ? [x1 - x0, y1 - y0] : [y1 - y0, x1 - x0];
  const at = (a: number, b: number): [number, number] => (isAlongX ? [x0 + a, y0 + b] : [x0 + b, y0 + a]);
  const rect = (a0: number, b0: number, a1: number, b1: number, color: number): YardFlat => ({ points: [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)], color, alpha: 1 });
  return { length, depth, at, rect, way: isAlongX ? 0 as const : 1 as const };
}

/** With two loungers on the deck at one end. */
function pool({ flats }: YardPlan, area: FracRect, isAlongX: boolean): void {
  const { length, depth, rect } = within(area, isAlongX);
  const rim = 0.06;
  flats.push(box(area, TERRACE.base), rect(rim, rim, length - 0.3, depth - rim, POOL));
  for (const [i, b] of [0.28, 0.72].entries()) flats.push(rect(length - 0.24, depth * b - 0.045, length - 0.06, depth * b + 0.045, PARASOLS[i * 2]));
}

/** Sand with a sandpit, and a swing where nothing cuts off its top, or two round mats. */
function playground(plan: YardPlan & { cells: TileCoord[] }, area: FracRect, isAlongX: boolean): void {
  const { length, depth, at, way } = within(area, isAlongX);
  const cut = 0.1;
  plan.flats.push({
    points: ([[cut, 0], [length - cut, 0], [length, cut], [length, depth - cut], [length - cut, depth], [cut, depth], [0, depth - cut], [0, cut]] as const).map(([a, b]) => at(a, b)),
    color: PLAYGROUND, alpha: 1,
  });
  const put = (prop: YardThing['prop'], a: number, b: number) => {
    const [x, y] = at(a, b);
    const tile = { x: Math.floor(x), y: Math.floor(y) };
    let cell = plan.cells.findIndex((known) => known.x === tile.x && known.y === tile.y);
    if (cell < 0) cell = plan.cells.push(tile) - 1;
    plan.things.push({ prop, x, y, way, cell });
  };
  if (depth >= 0.5) {
    put('swing', length * 0.45, depth * 0.35);
    put('sandpit', length * 0.62, depth * 0.72);
    return;
  }
  put('sandpit', length * 0.2, depth / 2);
  for (const [i, part] of [0.52, 0.8].entries()) {
    const points = Array.from({ length: 8 }, (_, j) => at(length * part + 0.11 * Math.cos((j * Math.PI) / 4), depth / 2 + 0.11 * Math.sin((j * Math.PI) / 4)));
    plan.flats.push({ points, color: PARASOLS[i * 2], alpha: 1 });
  }
}
