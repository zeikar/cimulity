/**
 * Where the ships of the harbours are. They only decorate, as the cars do. All in the tiles of core.
 *
 * Every harbour that works has one ship: container ships come to one for goods, and ferries to one for people, with a cruise ship now and then. It comes in from the edge of the map on the lane that lets the harbour work, turns before the
 * quay, moors, and leaves the same way. One ship at a time is under way in the whole city, so none has to look out for another.
 */

import { basinOf, rowOf, seaLanes, wayOf, workingHarbours } from '../../core/harbour';
import { ORTHOGONAL } from '../../core/roadGraph';
import type { HarbourType, Structure, Way } from '../../core/StructureMap';
import type { World } from '../../core/World';
import type { ScreenCoord, TileCoord } from '../../types/coordinates';
import type { BoatPlace } from './boatTrips';
import { clamp01 } from './quadWriter';

export interface ShipRoute {
  /** Of the harbour. */
  type: HarbourType;
  anchor: TileCoord;
  way: Way;
  /** From near the edge of the map to the middle of the basin, close together, and the distance of each from the first. */
  points: ScreenCoord[];
  at: number[];
  /** For a cruise ship to turn: no other quay and no edge of the map close by. */
  hasRoom: boolean;
  /** Tiles that no sailing boat may enter. */
  tiles: TileCoord[];
}

export interface Ship {
  route: ShipRoute;
  /** Resting at the quay or beyond the edge of the map, or on the way to there. */
  state: 'moored' | 'out' | 'away' | 'in';
  /** Seconds in this state. */
  since: number;
  /** Counts all ships that ever came: each has other colours, and a container ship another load. */
  number: number;
  kind: ShipKind;
  /** How many have come to this harbour since the first. */
  visits: number;
}

export type ShipKind = 'container' | 'ferry' | 'cruise';
/** Half of its length and width in tiles, and how many seconds it lies at the quay. The longest one needs a basin of its own to turn in. */
export const SHIPS: Record<ShipKind, { length: number; width: number; moored: number }> = {
  container: { length: 0.92, width: 0.23, moored: 40 },
  ferry: { length: 0.62, width: 0.2, moored: 20 },
  cruise: { length: 1.28, width: 0.3, moored: 60 },
};
/** One of so many ships at a ferry terminal is a cruise ship. */
export const CRUISE_EVERY = 4;
/** Tiles per second, and radians per second in the basin. */
const SPEED = 0.5;
const SPIN = 0.3;
/** Seconds from the basin to the quay, sideways. */
const SLIDE = 7;
/** Tiles before the basin on which it slows down. */
const BRAKE = 2;
const AWAY = 15;
const FADE = 2;
/** Tiles between two basins from which on neither a turning nor a moored ship of any kind reaches one at the other quay. */
const ALONE = 4;
/** From the middle of the harbour to that of a moored ship, and to the middle of the basin. */
const berthOf = (kind: ShipKind) => 2.5 + SHIPS[kind].width + 0.08;
const BASIN = 4;
/** Between two points of a route, and how far before a corner it starts to turn. */
const STEP = 0.2;
const BEND = 2;

/** The shortest way over the lanes, straight wherever they are wide enough. */
function routeOf(world: World, harbour: Structure, lanes: Int32Array): Omit<ShipRoute, 'hasRoom'> {
  const width = world.getMap().getWidth(), height = world.getMap().getHeight();
  const { type, anchor } = harbour as Structure & { type: HarbourType }, way = wayOf(harbour);
  const stepsAt = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? -1 : lanes[y * width + x]);
  const tiles = [basinOf(anchor, way)];
  for (let here = tiles[0]; stepsAt(here.x, here.y) > 0; tiles.push(here)) {
    const { dx, dy } = ORTHOGONAL.find(({ dx, dy }) => stepsAt(here.x + dx, here.y + dy) === stepsAt(here.x, here.y) - 1)!;
    here = { x: here.x + dx, y: here.y + dy };
  }
  const middle = ({ x, y }: TileCoord) => ({ x: x + 0.5, y: y + 0.5 });
  const isStraight = (a: ScreenCoord, b: ScreenCoord) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1);
    return Array.from({ length: n + 1 }, (_, i) => stepsAt(Math.floor(a.x + ((b.x - a.x) * i) / n), Math.floor(a.y + ((b.y - a.y) * i) / n))).every((steps) => steps >= 0);
  };
  const corners = [middle(tiles[0])];
  for (let i = 0; i < tiles.length - 1;) {
    let next = tiles.length - 1;
    while (next > i + 1 && !isStraight(corners[corners.length - 1], middle(tiles[next]))) next--;
    corners.push(middle(tiles[next]));
    i = next;
  }
  const line = rounded(corners.reverse());
  // Its bow and stern do not stand out over the edge.
  const margin = Math.max(...Object.values(SHIPS).map(({ length }) => length)) + 0.05;
  const from = line.findIndex(({ x, y }) => x >= margin && y >= margin && x <= width - margin && y <= height - margin);
  const points = line.slice(from === -1 ? line.length - 1 : from);
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return { type, anchor, way, points, at, tiles: [...tiles, ...[1, 2, 3, 4].flatMap((out) => rowOf(anchor, way, out))] };
}

/** With a curve at every corner, and points close together all the way. */
function rounded(corners: readonly ScreenCoord[]): ScreenCoord[] {
  const between = (a: ScreenCoord, b: ScreenCoord, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const long = (a: ScreenCoord, b: ScreenCoord) => Math.hypot(b.x - a.x, b.y - a.y);
  const points = [corners[0]];
  const lineTo = (to: ScreenCoord) => {
    const from = points[points.length - 1], n = Math.ceil(long(from, to) / STEP - 1e-6);
    for (let i = 1; i <= n; i++) points.push(between(from, to, i / n));
  };
  for (let i = 1; i < corners.length - 1; i++) {
    const [before, corner, after] = [corners[i - 1], corners[i], corners[i + 1]];
    const [a, b] = [long(before, corner), long(corner, after)], cut = Math.min(BEND, a / 2, b / 2);
    const [from, to] = [between(corner, before, cut / a), between(corner, after, cut / b)];
    lineTo(from);
    const n = Math.ceil((2 * cut) / STEP);
    for (let k = 1; k <= n; k++) points.push(between(between(from, corner, k / n), between(corner, to, k / n), k / n));
  }
  if (corners.length > 1) lineTo(corners[corners.length - 1]);
  return points;
}

export function shipRoutes(world: World): ShipRoute[] {
  const harbours = workingHarbours(world);
  if (harbours.length === 0) return [];
  const lanes = seaLanes(world);
  const width = world.getMap().getWidth(), height = world.getMap().getHeight(), long = SHIPS.cruise.length;
  const routes = harbours.map((harbour) => ({ ...routeOf(world, harbour, lanes), basin: basinOf(harbour.anchor, wayOf(harbour)) }));
  return routes.map(({ basin, ...route }, i) => {
    const isAlone = routes.every((other, n) => n === i || Math.hypot(other.basin.x - basin.x, other.basin.y - basin.y) >= ALONE);
    const x = basin.x + 0.5, y = basin.y + 0.5;
    return { ...route, hasRoom: isAlone && x >= long && y >= long && x <= width - long && y <= height - long };
  });
}

/** On the route, `distance` from its beginning; the way ahead is that towards the harbour. */
function onRoute({ points, at, way }: ShipRoute, distance: number): BoatPlace {
  // Without a way to come from, it lies along the quay.
  if (points.length === 1) return { ...points[0], dir: { x: way.y, y: way.x } };
  let i = 0;
  while (i < points.length - 2 && at[i + 1] <= distance) i++;
  const t = clamp01((distance - at[i]) / (at[i + 1] - at[i]));
  const point = (n: number) => points[Math.min(points.length - 1, Math.max(0, n))];
  const [a, b, before, after] = [point(i), point(i + 1), point(i - 1), point(i + 2)];
  const [dx, dy] = [(b.x - before.x) * (1 - t) + (after.x - a.x) * t, (b.y - before.y) * (1 - t) + (after.y - a.y) * t];
  const long = Math.hypot(dx, dy);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dir: { x: dx / long, y: dy / long } };
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const angleBetween = (a: ScreenCoord, b: ScreenCoord): number => Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);

/** What the way in and the way out have in common, seen from the edge of the map: the way out is a way in that runs backwards. */
function legOf(route: ShipRoute, isOut: boolean) {
  const length = route.at[route.at.length - 1];
  const last = onRoute(route, length).dir;
  /** Along the quay, as it comes round the shorter way from the lane. */
  const side = last.x * route.way.y + last.y * route.way.x < 0 ? -1 : 1;
  const berth = { x: route.way.y * side, y: route.way.x * side };
  const bow = isOut ? { x: -last.x, y: -last.y } : last;
  const spin = angleBetween(bow, berth);
  const brake = Math.min(BRAKE, length);
  const sail = (length - brake) / SPEED, slow = (2 * brake) / SPEED, turn = Math.abs(spin) / SPIN;
  return { length, berth, bow, spin, brake, sail, slow, turn, seconds: sail + slow + turn + SLIDE };
}

export const legSeconds = (route: ShipRoute, isOut: boolean): number => legOf(route, isOut).seconds;

/** Where a ship is; `wake`: how strong the foam behind it is, 0..1. Null while it is away. */
export interface ShipPlace extends BoatPlace { wake: number; opacity: number }

/** `behind`: the water some tiles after it. */
export function shipPlace({ route, state, since, kind }: Pick<Ship, 'route' | 'state' | 'since' | 'kind'>, behind = 0): ShipPlace | null {
  if (state === 'away') return null;
  const isOut = state === 'out';
  const leg = legOf(route, isOut);
  const { length, berth, bow, spin, brake, sail, slow, turn, seconds } = leg;
  const { x, y } = route.points[route.points.length - 1];
  const { way } = route, berthing = BASIN - berthOf(kind);
  if (state === 'moored') return { x: x - way.x * berthing, y: y - way.y * berthing, dir: berth, wake: 0, opacity: 1 };
  const t = Math.min(seconds, Math.max(0, isOut ? seconds - since : since));
  const opacity = clamp01(t / FADE);
  if (t >= sail + slow + turn) {
    const near = smooth((t - sail - slow - turn) / SLIDE) * berthing;
    return { x: x - way.x * near, y: y - way.y * near, dir: berth, wake: 0, opacity };
  }
  if (t >= sail + slow) {
    const angle = spin * smooth((t - sail - slow) / turn);
    return { x, y, dir: { x: bow.x * Math.cos(angle) - bow.y * Math.sin(angle), y: bow.y * Math.cos(angle) + bow.x * Math.sin(angle) }, wake: 0, opacity };
  }
  const left = slow === 0 ? 0 : 1 - Math.max(0, t - sail) / slow;
  const distance = t < sail ? t * SPEED : length - brake * left ** 2;
  const at = onRoute(route, distance + (isOut ? behind : -behind));
  return { ...at, dir: isOut ? { x: -at.dir.x, y: -at.dir.y } : at.dir, wake: left, opacity };
}

/** Whether the ship at x, y is so near to the quay that one can hide a part of the other. */
export function isAtQuay({ way, points }: ShipRoute, { x, y }: ScreenCoord): boolean {
  const basin = points[points.length - 1];
  return Math.max(Math.abs(x - basin.x), Math.abs(y - basin.y)) < 3 && (x - basin.x) * way.x + (y - basin.y) * way.y < 2;
}

/** The first cruise ship comes soon after the first ferry has left. */
const kindOf = ({ type, hasRoom }: ShipRoute, visits: number): ShipKind => (type === 'harbour' ? 'container' : hasRoom && visits % CRUISE_EVERY === 1 ? 'cruise' : 'ferry');

export class ShipTrips {
  ships: Ship[] = [];
  private launched = 0;

  /** The harbours or the waters have changed. A ship whose route is still the same goes on; for any other harbour one lies at the quay. */
  plan(routes: readonly ShipRoute[]): void {
    const keyOf = ({ type, anchor, points }: ShipRoute) => JSON.stringify([type, anchor, points]);
    const before = new Map(this.ships.map((ship) => [keyOf(ship.route), ship]));
    this.ships = routes.map((route) => {
      const ship = before.get(keyOf(route));
      if (ship && (ship.kind !== 'cruise' || route.hasRoom)) return { ...ship, route };
      return { route, state: 'moored', since: 0, number: this.launched++, kind: kindOf(route, 0), visits: 0 };
    });
  }

  step(seconds: number): void {
    for (const ship of this.ships) {
      ship.since += seconds;
      if ((ship.state === 'in' || ship.state === 'out') && ship.since >= legSeconds(ship.route, ship.state === 'out')) this.enter(ship, ship.state === 'in' ? 'moored' : 'away');
    }
    if (this.ships.some(({ state }) => state === 'in' || state === 'out')) return;
    const waited = ({ state, since, kind }: Ship) => since - (state === 'moored' ? SHIPS[kind].moored : AWAY);
    const next = this.ships.reduce<Ship | null>((best, ship) => (best === null || waited(ship) > waited(best) ? ship : best), null);
    if (next !== null && waited(next) >= 0) this.enter(next, next.state === 'moored' ? 'out' : 'in');
  }

  private enter(ship: Ship, state: Ship['state']): void {
    if (state === 'in') {
      ship.number = this.launched++;
      ship.kind = kindOf(ship.route, ++ship.visits);
    }
    ship.state = state;
    ship.since = 0;
  }
}
