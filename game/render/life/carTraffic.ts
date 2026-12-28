/**
 * Where the cars are. They only decorate: nothing in the simulation knows them, and they have random numbers of their own.
 *
 * There is no list of trips. A car wanders along roads that carry commuters, more likely into the busier ones, until its
 * trip is over and it turns into a building. How many there are follows `TrafficMap`, so the busy roads look busy.
 * A bus is one of them with a way: from stop to stop along the roads that join them, for as long as it has riders.
 *
 * They drive on the tiles of core, so they go on when the city is turned; `seenCar` puts them into the picture.
 */

import type { World } from '../../core/World';
import type { Buses } from '../../core/buses';
import { ELEVATION_HEIGHT } from '../../core/Terrain';
import { TileType } from '../../core/Tile';
import { createRng } from '../../core/prng';
import type { ScreenCoord } from '../../types/coordinates';
import type { TerrainView } from '../cityView';
import { tileToScreen } from '../IsoTransform';
import { roadAutoTile } from '../roadAutoTile';
import type { Turn as MapTurn } from '../turn';
import { MAX_TERRAIN_LIFT_PX } from '../viewportCulling';
import { CROSSING } from '../visuals/polygon/roadDrawing';
import { CAR_COLORS } from '../visuals/style/sharedColors';
import { clamp01 } from './quadWriter';
import { BUS_KIND, CAR_KINDS, type CarPose } from './carShape';

/** What the cars need to know about the city. Every question may be asked about cells outside the map. */
export interface Streets {
  width: number;
  height: number;
  isRoad(x: number, y: number): boolean;
  /** Congestion, 0..255. */
  traffic(x: number, y: number): number;
  /** Someone lives or works on this cell. */
  isAddress(x: number, y: number): boolean;
  /** Of the subway. */
  hasEntrance(x: number, y: number): boolean;
  /** Another object whenever anything about them changed. */
  buses: Pick<Buses, 'networks' | 'ways' | 'byStop'>;
}

/** What the cars need to know about the people, each at one side of a tile. */
export interface OnFoot {
  isCrossed(x: number, y: number, side: number): boolean;
  /** Is anybody on the pavement there, over which a car comes out of a building or goes into one? */
  isOnPavement(x: number, y: number, side: number): boolean;
}
const NOBODY: OnFoot = { isCrossed: () => false, isOnPavement: () => false };

/** The part of the map on the screen, in world px. */
export interface View {
  left: number;
  top: number;
  right: number;
  bottom: number;
  zoom: number;
}

/** N, E, S, W: each side of a tile, and the direction out of it. */
type Side = 0 | 1 | 2 | 3;
const SIDES = [0, 1, 2, 3] as const;
const STEP = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }] as const;
const opposite = (side: Side) => ((side + 2) % 4) as Side;
const rightOf = (side: Side) => ((side + 1) % 4) as Side;

export interface Car {
  x: number;
  y: number;
  from: Side;
  to: Side;
  /** `to` leads into a building, where the trip ends. */
  arriving: boolean;
  /** Began at a building, in the tile it is still on. */
  departing: boolean;
  /** Way out of the tile after this one: known early, because it decides who has to wait. */
  next: Turn;
  path: Path;
  /** Distance the front axle has come along `path`, in tiles. */
  done: number;
  speed: number;
  /** Seconds it has stood still on this tile. */
  waited: number;
  /** Seconds since it began to fade away in a jam or where the player took its road, 0 before. */
  gaveUp: number;
  tilesLeft: number;
  /** Axles, in tiles of the map. The rear one is towed, which turns the car smoothly. */
  front: ScreenCoord;
  rear: ScreenCoord;
  kind: number;
  color: number;
  /** Null for all but a bus. */
  service: Service | null;
}

/** What a bus is about to do. */
interface Service {
  /** The cells it will drive over, the one it is on first. Always two more than that. */
  ahead: number[];
  /** The stop at the other end of the way that `ahead` ends with. */
  cameFrom: number;
  /** Seconds it still stands at the stop on this tile, 0 without one. */
  wait: number;
}

/** From stop to stop, with no other one between them. */
interface Leg { to: number; cells: readonly number[] }

type Turn = { to: Side; arriving: boolean };

/** From a cell to the next one. */
const sideTo = (cell: number, next: number): Side => (next === cell + 1 ? 1 : next === cell - 1 ? 3 : next > cell ? 2 : 0);
/** Of a bus, out of the tile it is on or a later one. */
const wayOut = ({ ahead }: Service, tile: number): Turn => ({ to: sideTo(ahead[tile], ahead[tile + 1]), arriving: false });

/** Middle of the lane from the middle of the road. */
export const LANE = 0.12;
export const AXLE_DISTANCE = 0.2;
/** From one front axle to the next in a queue. */
const HEADWAY = 0.5;
export const MAX_CARS = 140;
/** Tiles per second on an empty and on a jammed road. */
const FREE_SPEED = 1;
const JAM_SPEED = 0.35;
const TURN_SPEED = 0.6;
/** Seconds a car waits for its way over a junction before it takes any other that is free. */
const PATIENCE = 3;
/** And before it fades away: full junctions can lock each other, and it must not drive through another car. */
const GIVE_UP = 12;
const FADE_SECONDS = 0.5;
const FADE = 0.3;
/** From the front axle to the bumper. */
const OVERHANG = 0.09;
/** Where the front axle stops before a crossing with people on it, from the edge of the tile. */
const STOP_LINE = CROSSING.to + OVERHANG + 0.03;
const MARGIN = 64;
/** One for every two stops with riders, half as many at night. */
export const MAX_BUSES = 12;
/** Seconds that a bus stands at a stop. */
export const STOP_SECONDS = 2;
/** Where its front axle stands then, as a part of the way through the tile: beside the shelter, and just before it would turn round. */
const STOP_AT = 0.55;

/** Cars per tile of a road with this congestion. */
export function carsPerTile(congestion: number): number {
  return congestion === 0 ? 0 : 0.07 + 0.5 * (congestion / 255) ** 0.75;
}

export function roadSpeed(congestion: number): number {
  return FREE_SPEED + (JAM_SPEED - FREE_SPEED) * (congestion / 255);
}

// ---- ways through one tile, in the right-hand lane ----

interface Path {
  points: ScreenCoord[];
  /** Distance of every point from the first. */
  at: number[];
  length: number;
  bent: boolean;
}

function measure(points: ScreenCoord[], bent: boolean): Path {
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return { points, at, length: at[at.length - 1], bent };
}

/** Where the lane that leaves through `side` crosses the edge of the tile. */
function exitPoint(side: Side): ScreenCoord {
  const out = STEP[side];
  const right = STEP[rightOf(side)];
  return { x: 0.5 + out.x / 2 + right.x * LANE, y: 0.5 + out.y / 2 + right.y * LANE };
}

function entryPoint(side: Side): ScreenCoord {
  const { x, y } = exitPoint(opposite(side));
  return { x: x + STEP[side].x, y: y + STEP[side].y };
}

function buildPath(from: Side, to: Side): Path {
  const start = entryPoint(from);
  const end = exitPoint(to);
  if (to === opposite(from)) return measure([start, end], false);
  const steps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => i / 8);
  if (to === from) {
    // Turn round just past the middle of the tile.
    const { x: outX, y: outY } = STEP[from];
    const middle = { x: (start.x + end.x) / 2 - outX * 0.55, y: (start.y + end.y) / 2 - outY * 0.55 };
    const half = { x: (start.x - end.x) / 2, y: (start.y - end.y) / 2 };
    const arc = steps.map((t) => {
      const angle = Math.PI * t;
      const reach = Math.sin(angle) * LANE;
      return { x: middle.x + half.x * Math.cos(angle) - outX * reach, y: middle.y + half.y * Math.cos(angle) - outY * reach };
    });
    return measure([start, ...arc, end], true);
  }
  // The two lanes cross here.
  const corner = STEP[from].x === 0 ? { x: start.x, y: end.y } : { x: end.x, y: start.y };
  const bend = (a: number, b: number, c: number, t: number) => a * (1 - t) ** 2 + 2 * b * t * (1 - t) + c * t * t;
  return measure(steps.map((t) => ({ x: bend(start.x, corner.x, end.x, t), y: bend(start.y, corner.y, end.y, t) })), true);
}

const PATHS = SIDES.map((from) => SIDES.map((to) => buildPath(from, to)));
/** The road cuts the corner on every tile of a diagonal one. */
const DIAGONAL_PATHS = SIDES.map((from) => SIDES.map((to) => measure([entryPoint(from), exitPoint(to)], false)));

function pointOn({ points, at }: Path, distance: number): ScreenCoord {
  let i = 1;
  while (i < points.length - 1 && at[i] < distance) i++;
  const t = (distance - at[i - 1]) / (at[i] - at[i - 1]);
  const [a, b] = [points[i - 1], points[i]];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Do two ways through one tile meet? They come in from different sides. */
function crosses(a: { from: Side; to: Side }, b: { from: Side; to: Side }): boolean {
  if (a.to === b.to) return true;
  const turnsRight = ({ from, to }: typeof a) => to === rightOf(opposite(from));
  if (turnsRight(a) || turnsRight(b)) return false;
  const straight = ({ from, to }: typeof a) => to === opposite(from);
  return !(straight(a) && straight(b) && a.from === b.to);
}

/** Is it a bus that will turn round on its tile, but still stands or drives in its lane? Then all others pass it. */
const isBeforeTurn = ({ service, from, to, done }: Car): boolean => service !== null && to === from && done <= STOP_AT;

/** Must a car that is about to go from `ahead.from` to `ahead.to` over a tile wait for `other`, which is on it? */
function inTheWay(ahead: { from: Side; to: Side }, other: Car): boolean {
  if (isBeforeTurn(other)) return crosses(ahead, { from: other.from, to: opposite(other.from) });
  // One about to leave has only the lane next to its way out still under its tail.
  const leaves = other.path.length - other.done < 0.15 && ahead.from !== rightOf(other.to);
  return !leaves && crosses(ahead, other);
}

/** Where it waits until it can go on. */
const isAtTileEnd = ({ arriving, done, path }: Car): boolean => !arriving && path.length - done < 0.1;

// ---- the cars ----

export class CarTraffic {
  readonly cars: Car[] = [];
  private readonly random: () => number;
  /** 1 for every tile that was in view in the last step. */
  private inView = new Uint8Array(0);
  private wasInView = new Uint8Array(0);
  private people = NOBODY;
  /** What `legs` was made from. */
  private buses: Streets['buses'] | null = null;
  /** By the stop where they begin, both ways, and only in networks with riders. */
  private legs = new Map<number, Leg[]>();
  /** By the cell of the junction it waits before: a bus cannot take another way, so after a while the others let it go first. */
  private readonly letIn = new Map<number, Car>();
  /** More than the stops in view ask for: so many go out of service at their next stop. */
  private spareBuses = 0;

  constructor(seed = 1) {
    this.random = createRng(seed);
  }

  /** Move everything on by `seconds`: 0 while the game is paused, when the map can still be moved. `people`: only those who walk on too, or the cars would wait for them for ever. `isNight`: half of the buses are out. */
  step(seconds: number, streets: Streets, view: View, turn: MapTurn, people = NOBODY, isNight = false): void {
    this.people = people;
    const busy = this.look(streets, view, turn);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const { x, y } = this.cars[i];
      // One whose road is gone fades where it stands, but in a paused game nothing would ever fade.
      if (this.inView[y * streets.width + x] !== 1 || (seconds === 0 && !streets.isRoad(x, y))) this.cars.splice(i, 1);
    }

    const buses = this.runBuses(seconds, streets, isNight);
    const wanted = busy.reduce((sum, tile) => sum + tile.share, 0);
    const scale = Math.min(1, (MAX_CARS - buses) / Math.max(1, wanted));
    // Ground that just came into view has its cars already; nobody sees them appear.
    for (const { x, y, share, fresh } of busy) {
      if (fresh && this.cars.length < MAX_CARS && this.random() < share * scale && !this.isTaken(x, y)) this.placeOnRoad(x, y, streets);
    }
    if (seconds === 0) return;

    const target = wanted * scale;
    // Half of the missing cars per second, and rarely two at once.
    if (this.random() < ((target - this.cars.length + buses) / 2) * seconds) this.depart(busy, wanted, streets);
    this.drive(seconds, streets, this.cars.length - buses > target * 1.2 + 1);
  }

  private isTaken(x: number, y: number): boolean {
    return this.cars.some((car) => car.x === x && car.y === y);
  }

  /** Bring as many buses on the roads as the stops in view ask for, and say how many there are. */
  private runBuses(seconds: number, streets: Streets, isNight: boolean): number {
    this.readWays(streets.buses);
    const { width } = streets;
    let [stops, count] = [0, 0];
    for (const [stop, riders] of streets.buses.byStop) if (riders > 0 && this.inView[stop] === 1) stops++;
    for (const { service, gaveUp } of this.cars) if (service !== null && gaveUp === 0) count++;
    const byDay = Math.min(MAX_BUSES, Math.ceil(stops / 2));
    const wanted = isNight ? Math.ceil(byDay / 2) : byDay;
    this.spareBuses = Math.max(0, count - wanted);
    if (count >= wanted) return count;

    const start = (from: number, leg: Leg, at: number, departing: boolean) => {
      const service = { ahead: leg.cells.slice(at), cameFrom: from, wait: departing ? STOP_SECONDS : 0 };
      const [x, y] = [leg.cells[at] % width, Math.floor(leg.cells[at] / width)];
      if (this.isTaken(x, y) || !this.goOn(service)) return;
      const to = sideTo(service.ahead[0], service.ahead[1]);
      const roads = this.roadsFrom(x, y, streets).filter((side) => side !== to);
      const behind = at > 0 ? sideTo(leg.cells[at], leg.cells[at - 1]) : roads.includes(opposite(to)) ? opposite(to) : roads[0] ?? to;
      this.add(x, y, behind, departing, 0, streets, service);
      count++;
    };
    for (const [stop, legs] of this.legs) {
      if (count >= wanted) break;
      // Where nobody sees it appear.
      const places = legs.flatMap((leg) => leg.cells.slice(0, -1).flatMap((cell, at) => (this.inView[cell] === 1 && this.wasInView[cell] === 0 ? [{ leg, at }] : [])));
      if (places.length === 0) continue;
      const { leg, at } = this.pick(places);
      start(stop, leg, at, false);
    }
    const seen = [...this.legs.keys()].filter((stop) => this.inView[stop] === 1);
    if (count < wanted && seen.length > 0 && this.random() < seconds) {
      const stop = this.pick(seen);
      start(stop, this.pick(this.legs.get(stop)!), 0, true);
    }
    return count;
  }

  private readWays(buses: Streets['buses']): void {
    if (buses === this.buses) return;
    this.buses = buses;
    this.legs.clear();
    const { networks, ways, byStop } = buses;
    const used = new Set<number | undefined>();
    for (const [stop, riders] of byStop) if (riders > 0) used.add(networks.get(stop));
    for (const { from, to, cells } of ways) {
      if (!used.has(networks.get(from)) || cells.slice(1, -1).some((cell) => networks.has(cell))) continue;
      for (const [stop, leg] of [[from, { to, cells }], [to, { to: from, cells: [...cells].reverse() }]] as const) {
        this.legs.set(stop, [...(this.legs.get(stop) ?? []), leg]);
      }
    }
  }

  /** Give a bus the way after the one it is on, before it needs it. False if there is none any more. */
  private goOn(service: Service): boolean {
    const { ahead } = service;
    while (ahead.length < 3) {
      const stop = ahead[ahead.length - 1];
      const legs = this.legs.get(stop) ?? [];
      // Back where it came from only if no other way is left, and if it can without turning round in the street.
      const others = legs.filter(({ to }) => to !== service.cameFrom);
      const onward = others.filter(({ cells }) => cells[1] !== ahead[ahead.length - 2]);
      const choice = [onward, others, legs].find(({ length }) => length > 0);
      if (choice === undefined) return false;
      service.cameFrom = stop;
      ahead.push(...this.pick(choice).cells.slice(1));
    }
    return true;
  }

  /** Can people go over the crossing at `side` of this tile: is no car on it, and none too near to stop before it? */
  isClear(x: number, y: number, side: number): boolean {
    const [dx, dy] = [x + STEP[side as Side].x, y + STEP[side as Side].y];
    const inwards = opposite(side as Side);
    return !this.cars.some((car) => {
      const left = car.path.length - car.done;
      if (car.x === x && car.y === y) return (car.to === side && left < STOP_LINE + 0.15) || (car.from === side && car.done < STOP_LINE + AXLE_DISTANCE);
      return car.x === dx && car.y === dy && ((car.to === inwards && left < 0.2) || (car.from === inwards && car.done < AXLE_DISTANCE + OVERHANG));
    });
  }

  /** The roads in view that carry anyone. */
  private look(streets: Streets, view: View, turn: MapTurn): { x: number; y: number; share: number; fresh: boolean }[] {
    const { width, height } = streets;
    [this.inView, this.wasInView] = [this.wasInView, this.inView];
    if (this.inView.length !== width * height) {
      this.inView = new Uint8Array(width * height);
      this.wasInView = new Uint8Array(width * height);
    }
    this.inView.fill(0);

    const busy = [];
    const top = view.top - MARGIN;
    const bottom = view.bottom + MARGIN + MAX_TERRAIN_LIFT_PX;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const middle = tileToScreen(turn.point({ x: x + 0.5, y: y + 0.5 }));
        if (middle.x < view.left - MARGIN || middle.x > view.right + MARGIN || middle.y < top || middle.y > bottom) continue;
        const index = y * width + x;
        this.inView[index] = 1;
        if (!streets.isRoad(x, y)) continue;
        const share = carsPerTile(streets.traffic(x, y));
        if (share > 0) busy.push({ x, y, share, fresh: this.wasInView[index] === 0 });
      }
    }
    return busy;
  }

  private roadsFrom(x: number, y: number, streets: Streets): Side[] {
    return SIDES.filter((side) => streets.isRoad(x + STEP[side].x, y + STEP[side].y));
  }

  private busyRoadsFrom(x: number, y: number, streets: Streets): Side[] {
    return this.roadsFrom(x, y, streets).filter((side) => streets.traffic(x + STEP[side].x, y + STEP[side].y) > 0);
  }

  private isBusStop(x: number, y: number, { width }: Streets): boolean {
    return this.buses!.networks.has(y * width + x);
  }

  /** A car that leaves the road there would drive through a shelter or an entrance. */
  private isFurnished(x: number, y: number, streets: Streets): boolean {
    return this.isBusStop(x, y, streets) || streets.hasEntrance(x, y);
  }

  /** Without those that people walk past now. */
  private addressesAt(x: number, y: number, streets: Streets): Side[] {
    if (this.isFurnished(x, y, streets)) return [];
    return SIDES.filter((side) => streets.isAddress(x + STEP[side].x, y + STEP[side].y) && !this.people.isOnPavement(x, y, side));
  }

  private pick<T>(items: readonly T[], weight: (item: T) => number = () => 1): T {
    let rest = this.random() * items.reduce((sum, item) => sum + weight(item), 0);
    return items.find((item) => (rest -= weight(item)) < 0) ?? items[items.length - 1];
  }

  private turnAt(x: number, y: number, from: Side, homeward: boolean, streets: Streets): Turn {
    const addresses = this.addressesAt(x, y, streets).filter((side) => side !== from);
    const busy = this.busyRoadsFrom(x, y, streets);
    // Commuters can change their way while a car is on it; then any road will do until it is home.
    const roads = (busy.length > 0 ? busy : this.roadsFrom(x, y, streets)).filter((side) => side !== from);
    if (addresses.length > 0 && (homeward || roads.length === 0)) return { to: this.pick(addresses), arriving: true };
    if (roads.length === 0) return { to: from, arriving: false };
    const weight = (side: Side) =>
      (8 + streets.traffic(x + STEP[side].x, y + STEP[side].y)) * (side === opposite(from) ? 3 : 1);
    return { to: this.pick(roads, weight), arriving: false };
  }

  private pathAt(x: number, y: number, from: Side, turn: Turn, streets: Streets, departing: boolean): Path {
    const diagonal = !turn.arriving && !departing && turn.to !== from && turn.to !== opposite(from)
      && roadAutoTile((dx, dy) => streets.isRoad(x + dx, y + dy)).kind === 'diagonal';
    return (diagonal ? DIAGONAL_PATHS : PATHS)[from][turn.to];
  }

  private nextTurn(x: number, y: number, turn: Turn, tilesLeft: number, streets: Streets): Turn {
    if (turn.arriving) return turn;
    const { x: dx, y: dy } = STEP[turn.to];
    return this.turnAt(x + dx, y + dy, opposite(turn.to), tilesLeft <= 1, streets);
  }

  private add(x: number, y: number, from: Side, departing: boolean, share: number, streets: Streets, service: Service | null = null): void {
    const tilesLeft = 12 + Math.floor(this.random() * 40);
    const turn = service === null ? this.turnAt(x, y, from, false, streets) : wayOut(service, 0);
    const path = this.pathAt(x, y, from, turn, streets, departing && service === null);
    const done = service === null ? path.length * share : stopAt({ from, to: turn.to, path });
    const front = pointOn(path, done);
    const rear = pointOn(path, done - AXLE_DISTANCE);
    this.cars.push({
      x, y, from, ...turn, departing, path, done, tilesLeft,
      next: service === null ? this.nextTurn(x, y, turn, tilesLeft, streets) : wayOut(service, 1),
      speed: departing ? 0 : roadSpeed(streets.traffic(x, y)),
      waited: 0,
      gaveUp: 0,
      front: { x: x + front.x, y: y + front.y },
      rear: { x: x + rear.x, y: y + rear.y },
      kind: service === null ? this.pick(CAR_KINDS.map((_, i) => i), (i) => CAR_KINDS[i].share) : BUS_KIND,
      color: Math.floor(this.random() * CAR_COLORS.length),
      service,
    });
  }

  private placeOnRoad(x: number, y: number, streets: Streets): void {
    const roads = this.busyRoadsFrom(x, y, streets);
    // In the second half of the tile, so it never stands on one placed on the tile before.
    if (roads.length > 0) this.add(x, y, this.pick(roads), false, 0.5 + this.random() * 0.45, streets);
  }

  /** One more car, out of a building or from beyond the edge of the view. */
  private depart(busy: { x: number; y: number; share: number }[], wanted: number, streets: Streets): void {
    for (let attempt = 0; attempt < 8; attempt++) {
      let rest = this.random() * wanted;
      const tile = busy.find(({ share }) => (rest -= share) < 0);
      if (tile === undefined) return;
      const { x, y } = tile;
      if (this.cars.some((car) => Math.abs(car.x - x) + Math.abs(car.y - y) <= 1)) continue;
      const doors = this.addressesAt(x, y, streets);
      const roads = this.busyRoadsFrom(x, y, streets);
      const beyond = roads.filter((side) => this.inView[(y + STEP[side].y) * streets.width + x + STEP[side].x] === 0);
      if (beyond.length > 0) return this.add(x, y, this.pick(beyond), false, 0, streets);
      if (doors.length > 0 && roads.length > 0) return this.add(x, y, this.pick(doors), true, 0, streets);
    }
  }

  private drive(seconds: number, streets: Streets, crowded: boolean): void {
    const { width } = streets;
    const onTile = new Map<number, Car[]>();
    const at = (x: number, y: number) => onTile.get(y * width + x) ?? [];
    const enter = (car: Car) => onTile.set(car.y * width + car.x, [...at(car.x, car.y), car]);
    this.cars.filter(({ gaveUp }) => gaveUp === 0).forEach(enter);
    this.letIn.clear();
    for (const car of this.cars) {
      if (car.service !== null && car.waited > PATIENCE && isAtTileEnd(car)) this.letIn.set((car.y + STEP[car.to].y) * width + car.x + STEP[car.to].x, car);
    }

    const gone = new Set<Car>();
    for (const car of this.cars) {
      const [x, y] = [car.x + STEP[car.to].x, car.y + STEP[car.to].y];
      const { service } = car;
      const cut = !car.arriving && !streets.isRoad(x, y);
      if (car.gaveUp > 0 || !streets.isRoad(car.x, car.y) || ((cut || car.waited > GIVE_UP) && isAtTileEnd(car)) || (car.waited > GIVE_UP && isBeforeTurn(car))) {
        car.gaveUp += seconds;
        if (car.gaveUp > FADE_SECONDS) gone.add(car);
        continue;
      }
      // To another building then: waiting on the road for a gap would hold up the cars behind.
      if (car.next.arriving && isAtTileEnd(car) && this.people.isOnPavement(x, y, car.next.to)) car.next = this.nextTurn(car.x, car.y, car, car.tilesLeft, streets);
      const room = Math.min(this.roomFor(car, at, streets), roomForPeople(car, this.people), cut ? car.path.length - car.done - 0.05 : Infinity, roomForStop(car, at(car.x, car.y)));
      const free = roadSpeed(streets.traffic(car.x, car.y)) * (car.path.bent ? TURN_SPEED : 1);
      const speed = Math.min(free, Math.max(0, room) * 3);
      car.speed += Math.max(-4 * seconds, Math.min(1.5 * seconds, speed - car.speed));
      const way = Math.max(0, Math.min(car.speed * seconds, room));
      const isAtStop = service !== null && service.wait > 0;
      if (isAtStop && stopAt(car) - car.done < 0.02) {
        service.wait -= seconds;
        if (service.wait <= 0 && this.spareBuses > 0) {
          this.spareBuses--;
          car.gaveUp = seconds;
        }
      }
      if (way < 0.02 * seconds && !isAtStop) car.waited += seconds;
      if (car.waited > PATIENCE && isAtTileEnd(car) && service === null) this.takeFreeWay(car, at, streets);
      car.done += way;

      if (car.done >= car.path.length) {
        if (car.arriving) {
          gone.add(car);
          continue;
        }
        onTile.set(car.y * width + car.x, at(car.x, car.y).filter((other) => other !== car));
        this.enterTile(car, x, y, crowded, streets);
        enter(car);
      }
      this.placeAxles(car);
    }
    if (gone.size > 0) {
      const left = this.cars.filter((car) => !gone.has(car));
      this.cars.splice(0, this.cars.length, ...left);
    }
  }

  private enterTile(car: Car, x: number, y: number, crowded: boolean, streets: Streets): void {
    const from = opposite(car.to);
    const { service } = car;
    // Look again: the city may have changed since the turn was chosen.
    const { x: dx, y: dy } = STEP[car.next.to];
    const stands = car.next.arriving ? streets.isAddress(x + dx, y + dy) && !this.isFurnished(x, y, streets) : streets.isRoad(x + dx, y + dy);
    const turn = stands || service !== null ? car.next : this.turnAt(x, y, from, car.tilesLeft <= 1, streets);
    car.done -= car.path.length;
    car.tilesLeft = crowded ? 0 : car.tilesLeft - 1;
    car.path = this.pathAt(x, y, from, turn, streets, false);
    if (service === null) car.next = this.nextTurn(x, y, turn, car.tilesLeft, streets);
    else {
      service.ahead.shift();
      service.wait = this.isBusStop(x, y, streets) ? STOP_SECONDS : 0;
      if (this.goOn(service)) car.next = wayOut(service, 1);
      else car.gaveUp = 1e-3;
    }
    Object.assign(car, { x, y, from, ...turn, departing: false, waited: 0 });
  }

  /** Turn another way on the tile ahead, one that nobody blocks. */
  private takeFreeWay(car: Car, at: (x: number, y: number) => Car[], streets: Streets): void {
    const [x, y] = [car.x + STEP[car.to].x, car.y + STEP[car.to].y];
    const from = opposite(car.to);
    const ways = this.busyRoadsFrom(x, y, streets).filter((to) => to !== from && !at(x, y).some((other) => inTheWay({ from, to }, other)));
    if (ways.length > 0) car.next = { to: this.pick(ways), arriving: false };
  }

  /** How far a car can go before it is too close to another, or has to let one pass. */
  private roomFor(car: Car, at: (x: number, y: number) => Car[], streets: Streets): number {
    const left = car.path.length - car.done;
    let room = Infinity;
    for (const other of at(car.x, car.y)) {
      if (other === car) continue;
      const otherLeft = other.path.length - other.done;
      if (other.from === car.from && other.done > car.done) room = Math.min(room, other.done - car.done - HEADWAY);
      else if (other.to === car.to && otherLeft < left && !isBeforeTurn(other)) room = Math.min(room, left - otherLeft - HEADWAY);
    }
    if (car.arriving) return room;
    const ahead = { from: opposite(car.to), to: car.next.to };
    const [x, y] = [car.x + STEP[car.to].x, car.y + STEP[car.to].y];
    for (const other of at(x, y)) {
      // One that turns round comes back towards whoever follows it, until it has reached the other lane.
      if (other.from === ahead.from && other.to === other.from) room = other.path.length - other.done < 0.1 ? room : Math.min(room, left - 0.05);
      else if (other.from === ahead.from) room = Math.min(room, left + other.done - HEADWAY);
      else if (inTheWay(ahead, other)) room = Math.min(room, left - 0.05);
    }
    const bus = this.letIn.get(y * streets.width + x);
    if (bus !== undefined && car.service === null && bus.to !== car.to) room = Math.min(room, left - 0.05);
    // Nor does it follow one that turns round, or soon will, on to a junction before that dead end: a queue there would shut
    // it in. Two that turn round at both ends of a short road would wait for each other, so they go on.
    const back = opposite(ahead.to);
    const shutsIn = car.to !== car.from && this.roadsFrom(x, y, streets).length > 2
      && (at(x, y).some(({ to, next }) => to === ahead.to && next.to === back)
        || at(x + STEP[ahead.to].x, y + STEP[ahead.to].y).some(({ from, to }) => from === back && to === back));
    return shutsIn ? Math.min(room, left - 0.05) : room;
  }

  private placeAxles(car: Car): void {
    const { x, y } = pointOn(car.path, car.done);
    car.front = { x: car.x + x, y: car.y + y };
    const [dx, dy] = [car.front.x - car.rear.x, car.front.y - car.rear.y];
    const pull = AXLE_DISTANCE / Math.max(1e-6, Math.hypot(dx, dy));
    car.rear = { x: car.front.x - dx * pull, y: car.front.y - dy * pull };
  }
}

/** Of the front axle of a bus that stands at a stop. */
const stopAt = ({ from, to, path }: Pick<Car, 'from' | 'to' | 'path'>): number => (to === from ? STOP_AT : path.length * STOP_AT);

/** How far a bus can go before it stands at its stop, or has to let others pass before it turns round. */
function roomForStop(car: Car, onTile: readonly Car[]): number {
  if (car.service === null) return Infinity;
  const holds = car.service.wait > 0 || (isBeforeTurn(car) && onTile.some(({ from, path, done }) => from !== car.from && path.length - done > 0.15));
  return holds ? stopAt(car) - car.done : Infinity;
}

/** How far a car can go before it stands at a crossing with people on it. */
function roomForPeople({ x, y, to, arriving, path, done }: Car, people: OnFoot): number {
  const left = path.length - done;
  if (arriving) return Infinity;
  if (left >= STOP_LINE && people.isCrossed(x, y, to)) return left - STOP_LINE;
  return people.isCrossed(x + STEP[to].x, y + STEP[to].y, opposite(to)) ? left - 0.05 : Infinity;
}

/** 0..1: cars fade in and out at the building where they start and end, buses at a stop, and all where they give up. */
export function carOpacity({ departing, arriving, done, path, gaveUp, service }: Car): number {
  const since = !departing ? 1 : service === null ? done / FADE : (STOP_SECONDS - service.wait) / FADE_SECONDS;
  const until = arriving ? (path.length - done) / FADE : 1;
  return clamp01(Math.min(since, until, 1 - gaveUp / FADE_SECONDS));
}

/** Height of the ground at a point of the map, in px. */
export function groundLift(terrain: TerrainView, { x, y }: ScreenCoord): number {
  const [tx, ty] = [Math.floor(x), Math.floor(y)];
  const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(tx, ty);
  const [u, v] = [x - tx, y - ty];
  return ELEVATION_HEIGHT * ((topH * (1 - u) + rightH * u) * (1 - v) + (leftH * (1 - u) + bottomH * u) * v);
}

/** The car on its axles, which stand on the ground. */
export function carPose({ x, y, front, rear }: Car, terrain: TerrainView): CarPose {
  const dir = { x: (front.x - rear.x) / AXLE_DISTANCE, y: (front.y - rear.y) / AXLE_DISTANCE };
  const [frontLift, rearLift] = [groundLift(terrain, front), groundLift(terrain, rear)];
  const { topH, rightH, leftH } = terrain.getTileCornerHeights(x, y);
  return {
    x: (front.x + rear.x) / 2,
    y: (front.y + rear.y) / 2,
    dir,
    lift: (frontLift + rearLift) / 2,
    pitch: (frontLift - rearLift) / AXLE_DISTANCE,
    roll: ELEVATION_HEIGHT * ((leftH - topH) * dir.x - (rightH - topH) * dir.y),
  };
}

/** The car in the tiles of the picture. */
export function seenCar(car: Car, turn: MapTurn): Car {
  if (turn.direction === 0) return car;
  const turned = (side: Side) => ((side + turn.direction) % 4) as Side;
  return { ...car, ...turn.tile(car), from: turned(car.from), to: turned(car.to), front: turn.point(car.front), rear: turn.point(car.rear) };
}

/** In the lane away from the viewer, behind a pillar in the middle of the road: the right one of those who drive south or west. Who turns round changes from it to the other. */
export function isInFarLane({ x, y, from, to, front, rear }: Pick<Car, 'x' | 'y' | 'from' | 'to' | 'front' | 'rear'>): boolean {
  if (to !== from) return to === 2 || to === 3;
  return (to % 2 === 0 ? (front.x + rear.x) / 2 - x : (front.y + rear.y) / 2 - y) < 0.5;
}

export function streetsOf(world: World): Streets {
  const map = world.getMap();
  const buildings = map.getBuildings();
  const traffic = world.getTrafficMap();
  return {
    width: map.getWidth(),
    height: map.getHeight(),
    isRoad: (x, y) => map.getTile(x, y)?.type === TileType.ROAD,
    traffic: (x, y) => traffic.getCongestion(x, y),
    isAddress: (x, y) => buildings.getBuildingAt(x, y)?.abandoned === false,
    hasEntrance: (x, y) => world.getEntrances().has(x, y),
    buses: world.getBuses(),
  };
}
