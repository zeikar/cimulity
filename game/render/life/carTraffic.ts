/**
 * Where the cars are. They only decorate: nothing in the simulation knows them, and they have random numbers of their own.
 *
 * There is no list of trips. A car wanders along roads that carry commuters, more likely into the busier ones, until its
 * trip is over and it turns into a building. How many there are follows `TrafficMap`, so the busy roads look busy.
 *
 * They drive on the tiles of core, so they go on when the city is turned; `seenCar` puts them into the picture.
 */

import type { World } from '../../core/World';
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
import { CAR_KINDS, type CarPose } from './carShape';

/** What the cars need to know about the city. Every question may be asked about cells outside the map. */
export interface Streets {
  width: number;
  height: number;
  isRoad(x: number, y: number): boolean;
  /** Congestion, 0..255. */
  traffic(x: number, y: number): number;
  /** Someone lives or works on this cell. */
  isAddress(x: number, y: number): boolean;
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
}

type Turn = { to: Side; arriving: boolean };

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

/** Must a car that is about to go from `ahead.from` to `ahead.to` over a tile wait for `other`, which is on it? */
function inTheWay(ahead: { from: Side; to: Side }, other: Car): boolean {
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

  constructor(seed = 1) {
    this.random = createRng(seed);
  }

  /** Move everything on by `seconds`: 0 while the game is paused, when the map can still be moved. `people`: only those who walk on too, or the cars would wait for them for ever. */
  step(seconds: number, streets: Streets, view: View, turn: MapTurn, people = NOBODY): void {
    this.people = people;
    const busy = this.look(streets, view, turn);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const { x, y } = this.cars[i];
      // One whose road is gone fades where it stands, but in a paused game nothing would ever fade.
      if (this.inView[y * streets.width + x] !== 1 || (seconds === 0 && !streets.isRoad(x, y))) this.cars.splice(i, 1);
    }

    const wanted = busy.reduce((sum, tile) => sum + tile.share, 0);
    const scale = Math.min(1, MAX_CARS / Math.max(1, wanted));
    // Ground that just came into view has its cars already; nobody sees them appear.
    for (const { x, y, share, fresh } of busy) {
      if (fresh && this.cars.length < MAX_CARS && this.random() < share * scale) this.placeOnRoad(x, y, streets);
    }
    if (seconds === 0) return;

    const target = wanted * scale;
    // Half of the missing cars per second, and rarely two at once.
    if (this.random() < ((target - this.cars.length) / 2) * seconds) this.depart(busy, wanted, streets);
    this.drive(seconds, streets, this.cars.length > target * 1.2 + 1);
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

  /** Without those that people walk past now. */
  private addressesAt(x: number, y: number, streets: Streets): Side[] {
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

  private add(x: number, y: number, from: Side, departing: boolean, share: number, streets: Streets): void {
    const tilesLeft = 12 + Math.floor(this.random() * 40);
    const turn = this.turnAt(x, y, from, false, streets);
    const path = this.pathAt(x, y, from, turn, streets, departing);
    const done = path.length * share;
    const front = pointOn(path, done);
    const rear = pointOn(path, done - AXLE_DISTANCE);
    this.cars.push({
      x, y, from, ...turn, departing, path, done, tilesLeft,
      next: this.nextTurn(x, y, turn, tilesLeft, streets),
      speed: departing ? 0 : roadSpeed(streets.traffic(x, y)),
      waited: 0,
      gaveUp: 0,
      front: { x: x + front.x, y: y + front.y },
      rear: { x: x + rear.x, y: y + rear.y },
      kind: this.pick(CAR_KINDS.map((_, i) => i), (i) => CAR_KINDS[i].share),
      color: Math.floor(this.random() * CAR_COLORS.length),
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

    const gone = new Set<Car>();
    for (const car of this.cars) {
      const [x, y] = [car.x + STEP[car.to].x, car.y + STEP[car.to].y];
      const cut = !car.arriving && !streets.isRoad(x, y);
      if (car.gaveUp > 0 || !streets.isRoad(car.x, car.y) || ((cut || car.waited > GIVE_UP) && isAtTileEnd(car))) {
        car.gaveUp += seconds;
        if (car.gaveUp > FADE_SECONDS) gone.add(car);
        continue;
      }
      // To another building then: waiting on the road for a gap would hold up the cars behind.
      if (car.next.arriving && isAtTileEnd(car) && this.people.isOnPavement(x, y, car.next.to)) car.next = this.nextTurn(car.x, car.y, car, car.tilesLeft, streets);
      const room = Math.min(this.roomFor(car, at, streets), roomForPeople(car, this.people), cut ? car.path.length - car.done - 0.05 : Infinity);
      const free = roadSpeed(streets.traffic(car.x, car.y)) * (car.path.bent ? TURN_SPEED : 1);
      const speed = Math.min(free, Math.max(0, room) * 3);
      car.speed += Math.max(-4 * seconds, Math.min(1.5 * seconds, speed - car.speed));
      const way = Math.max(0, Math.min(car.speed * seconds, room));
      if (way < 0.02 * seconds) car.waited += seconds;
      if (car.waited > PATIENCE && isAtTileEnd(car)) this.takeFreeWay(car, at, streets);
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
    // Look again: the city may have changed since the turn was chosen.
    const { x: dx, y: dy } = STEP[car.next.to];
    const stands = car.next.arriving ? streets.isAddress(x + dx, y + dy) : streets.isRoad(x + dx, y + dy);
    const turn = stands ? car.next : this.turnAt(x, y, from, car.tilesLeft <= 1, streets);
    car.done -= car.path.length;
    car.tilesLeft = crowded ? 0 : car.tilesLeft - 1;
    car.path = this.pathAt(x, y, from, turn, streets, false);
    car.next = this.nextTurn(x, y, turn, car.tilesLeft, streets);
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
      else if (other.to === car.to && otherLeft < left) room = Math.min(room, left - otherLeft - HEADWAY);
    }
    if (car.arriving) return room;
    const ahead = { from: opposite(car.to), to: car.next.to };
    const [x, y] = [car.x + STEP[car.to].x, car.y + STEP[car.to].y];
    for (const other of at(x, y)) {
      // One that turns round comes back towards whoever follows it.
      if (other.from === ahead.from) room = Math.min(room, other.to === other.from ? left - 0.05 : left + other.done - HEADWAY);
      else if (inTheWay(ahead, other)) room = Math.min(room, left - 0.05);
    }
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

/** How far a car can go before it stands at a crossing with people on it. */
function roomForPeople({ x, y, to, arriving, path, done }: Car, people: OnFoot): number {
  const left = path.length - done;
  if (arriving) return Infinity;
  if (left >= STOP_LINE && people.isCrossed(x, y, to)) return left - STOP_LINE;
  return people.isCrossed(x + STEP[to].x, y + STEP[to].y, opposite(to)) ? left - 0.05 : Infinity;
}

/** 0..1: cars fade in and out at the building where they start and end, and where they give up. */
export function carOpacity({ departing, arriving, done, path, gaveUp }: Car): number {
  const since = departing ? done / FADE : 1;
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
  return { ...car, ...turn.tile(car), to: ((car.to + turn.direction) % 4) as Side, front: turn.point(car.front), rear: turn.point(car.rear) };
}

/** In the lane away from the viewer, behind a pillar in the middle of the road: the right one of those who drive south or west. */
export function isInFarLane({ to }: Pick<Car, 'to'>): boolean {
  return to === 2 || to === 3;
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
  };
}
