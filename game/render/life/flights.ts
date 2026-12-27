/**
 * The planes of the airports: they land, taxi to a stand before the terminal, and take off again. A plan like that of the building
 * (`airportBuilding.ts`): the terminal is at the front, the runway along the back, and all planes go round the same way. Pure.
 */

import { workingAirports } from '../../core/airport';
import { structureFootprintSize } from '../../core/StructureMap';
import type { World } from '../../core/World';
import type { ScreenCoord, TileCoord } from '../../types/coordinates';
import { frontOf } from '../streetSides';
import { Plan } from '../visuals/polygon/sidePlan';
import { clamp01 } from './quadWriter';

/** On the plan, in tiles: the middle of the runway and of the taxiway, and the two stands. */
export const RUNWAY = 0.55;
export const TAXIWAY = 1.55;
export const STANDS: readonly ScreenCoord[] = [{ x: 1.3, y: 2.5 }, { x: 2.9, y: 2.5 }];
/** From either end of the runway to the middle of the way between it and the taxiway. */
export const LINK = 0.575;
/** Of a curve on the ground. */
const BEND = (TAXIWAY - RUNWAY) / 2;
/** Along the runway: where the wheels come down and where they leave the ground. */
const TOUCH = 1, LIFT = 3.7;
/** Tiles that a plane is seen before the one and after the other. */
const FAR = 15;
/** Px that it falls or climbs on every tile, once it is well off the ground. */
const FALL = 26, CLIMB = 28;
/** Tiles a second in the air, on the taxiway, and backwards from a stand. */
const FLY = 2.8, TAXI = 0.55, PUSH = 0.3;
const FADE = 3;
/** Seconds at a stand and out of sight. */
const PARKED = 26, AWAY = 14;
const STEP = 0.1;

export interface Flight {
  route: FlightRoute;
  /** `out` begins backwards from the stand and ends in the air. */
  state: 'parked' | 'out' | 'away' | 'in';
  /** Seconds in this state. */
  since: number;
  /** Counts all planes that ever came. */
  number: number;
}

/** One stand of one airport, and the way there and back in tiles of core. */
export interface FlightRoute { anchor: TileCoord; stand: number; in: Leg; out: Leg }

/** Points close together, and the seconds at which it is at each. */
interface Leg { points: readonly Point[]; at: readonly number[] }
/** `z`: px above the ground of the airport. `dir`: where the nose points. */
interface Point extends ScreenCoord { dir: ScreenCoord; z: number; opacity: number }

export interface PlanePlace extends Point { /** Px that the nose is higher, for each tile. */ pitch: number }

/** Of a plane `d` tiles before or after the place where its wheels touch the ground: flat there, and soon as steep as `slope`. */
const heightAt = (d: number, slope: number): number => (d <= 0 ? 0 : (slope * d * d) / (d + 2));

/** A way on the plan, made of parts, with the speed at the end of each. */
class Way {
  readonly points: (ScreenCoord & { dir: ScreenCoord })[];
  readonly at = [0];

  constructor(x: number, y: number, private dir: ScreenCoord, private speed: number, private readonly isBackwards = false) {
    this.points = [{ x, y, dir }];
  }

  private go(length: number, speed: number, place: (t: number) => ScreenCoord & { dir: ScreenCoord }): this {
    const n = Math.ceil(length / STEP), seconds = (2 * length) / (this.speed + speed), start = this.at[this.at.length - 1];
    for (let i = 1; i <= n; i++) {
      // Even acceleration: how long it takes to get so far.
      const done = i / n, gain = speed ** 2 - this.speed ** 2;
      const v = Math.sqrt(this.speed ** 2 + gain * done);
      this.points.push(place(done));
      this.at.push(start + (Math.abs(gain) < 1e-9 ? seconds * done : (seconds * (v - this.speed)) / (speed - this.speed)));
    }
    this.speed = speed;
    this.dir = this.points[this.points.length - 1].dir;
    return this;
  }

  straight(length: number, speed: number): this {
    const { x, y } = this.points[this.points.length - 1], { dir } = this, sign = this.isBackwards ? -1 : 1;
    return this.go(length, speed, (t) => ({ x: x + sign * dir.x * length * t, y: y + sign * dir.y * length * t, dir }));
  }

  /** `angle`: how far the nose turns, clockwise on the plan. */
  turn(angle: number, speed: number): this {
    const { x, y } = this.points[this.points.length - 1], { dir } = this, side = Math.sign(angle) * (this.isBackwards ? -1 : 1);
    const middle = { x: x - dir.y * BEND * side, y: y + dir.x * BEND * side };
    return this.go(Math.abs(angle) * BEND, speed, (t) => {
      const [cos, sin] = [Math.cos(angle * t), Math.sin(angle * t)];
      const nose = { x: dir.x * cos - dir.y * sin, y: dir.y * cos + dir.x * sin };
      return { x: middle.x + nose.y * BEND * side, y: middle.y - nose.x * BEND * side, dir: nose };
    });
  }

  then(next: Way): Way {
    const last = this.at[this.at.length - 1];
    this.points.push(...next.points.slice(1));
    this.at.push(...next.at.slice(1).map((at) => last + at));
    return this;
  }
}

const RIGHT = { x: 1, y: 0 }, LEFT = { x: -1, y: 0 }, FRONT = { x: 0, y: 1 };
const LENGTH = structureFootprintSize('airport').w;

function legsOf({ x, y }: ScreenCoord): { in: Way; out: Way } {
  const end = LENGTH - BEND - LINK, begin = BEND + LINK, aside = y - TAXIWAY - BEND;
  return {
    in: new Way(TOUCH - FAR, RUNWAY, RIGHT, FLY).straight(FAR, FLY).straight(end - TOUCH, TAXI).turn(Math.PI, TAXI)
      .straight(end - x - BEND, TAXI).turn(-Math.PI / 2, TAXI).straight(aside, 0.05),
    out: new Way(x, y, FRONT, PUSH, true).straight(aside, PUSH).turn(Math.PI / 2, PUSH)
      .then(new Way(x + BEND, TAXIWAY, LEFT, PUSH).straight(x + BEND - begin, TAXI).turn(Math.PI, TAXI)
        .straight(LIFT - begin, FLY).straight(FAR, FLY * 1.3)),
  };
}

export function flightRoutes(world: World): FlightRoute[] {
  return workingAirports(world).flatMap(({ anchor }) => {
    const plan = new Plan(frontOf(world, { ...anchor, ...structureFootprintSize('airport') }), LENGTH);
    const [ox, oy] = plan.at(0, 0);
    const leg = ({ points, at }: Way, isOut: boolean): Leg => ({ at, points: points.map(({ x, y, dir }) => {
      const [px, py] = plan.at(x, y), [dx, dy] = plan.at(dir.x, dir.y);
      const d = isOut ? x - LIFT : TOUCH - x;
      return { x: anchor.x + px, y: anchor.y + py, dir: { x: dx - ox, y: dy - oy }, z: heightAt(d, isOut ? CLIMB : FALL), opacity: clamp01((FAR - d) / FADE) };
    }) });
    return STANDS.map((stand, i) => {
      const legs = legsOf(stand);
      return { anchor, stand: i, in: leg(legs.in, false), out: leg(legs.out, true) };
    });
  });
}

export const secondsOf = ({ at }: Leg): number => at[at.length - 1];

/** Null while it is away. */
export function planePlace({ route, state, since }: Pick<Flight, 'route' | 'state' | 'since'>): PlanePlace | null {
  if (state === 'away') return null;
  if (state === 'parked') return { ...route.out.points[0], pitch: 0 };
  const { points, at } = route[state];
  let i = 0;
  while (i < points.length - 2 && at[i + 1] <= since) i++;
  const [a, b] = [points[i], points[i + 1]], t = clamp01((since - at[i]) / (at[i + 1] - at[i]));
  const mix = (from: number, to: number) => from + (to - from) * t;
  const dir = { x: mix(a.dir.x, b.dir.x), y: mix(a.dir.y, b.dir.y) }, long = Math.hypot(dir.x, dir.y);
  const climb = (b.z - a.z) / Math.hypot(b.x - a.x, b.y - a.y);
  // It comes in with its nose up too.
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), dir: { x: dir.x / long, y: dir.y / long }, z: mix(a.z, b.z), opacity: mix(a.opacity, b.opacity), pitch: state === 'out' ? climb * 0.7 : Math.min(4, -climb) };
}

export class Flights {
  planes: Flight[] = [];
  private launched = 0;

  /** The airports have changed. A plane whose way is still the same goes on; at any other airport one stands before the terminal and one is on its way. */
  plan(routes: readonly FlightRoute[]): void {
    const keyOf = ({ anchor, stand, in: { points } }: FlightRoute) => JSON.stringify([anchor, stand, points[0]]);
    const before = new Map(this.planes.map((plane) => [keyOf(plane.route), plane]));
    this.planes = routes.map((route) => before.get(keyOf(route)) ?? { route, state: route.stand === 0 ? 'parked' : 'away', since: 0, number: this.launched++ });
  }

  /** An airport has one runway, so only one of its planes is under way at a time. */
  step(seconds: number): void {
    for (const plane of this.planes) {
      plane.since += seconds;
      if ((plane.state === 'in' || plane.state === 'out') && plane.since >= secondsOf(plane.route[plane.state])) this.enter(plane, plane.state === 'in' ? 'parked' : 'away');
    }
    const waited = ({ state, since }: Flight) => since - (state === 'parked' ? PARKED : AWAY);
    const busy = new Set(this.planes.filter(({ state }) => state === 'in' || state === 'out').map(({ route }) => route.anchor));
    for (const plane of [...this.planes].sort((a, b) => waited(b) - waited(a))) {
      if (waited(plane) < 0) break;
      if (busy.has(plane.route.anchor)) continue;
      busy.add(plane.route.anchor);
      this.enter(plane, plane.state === 'parked' ? 'out' : 'in');
    }
  }

  private enter(plane: Flight, state: Flight['state']): void {
    if (state === 'in') plane.number = this.launched++;
    plane.state = state;
    plane.since = 0;
  }
}
