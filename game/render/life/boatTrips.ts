/**
 * Where the sailing boats are. They only decorate, as the cars do, and they have random numbers of their own. All in the tiles of core.
 *
 * Each boat sails round a closed course that was tested against the shores and against all other courses when it was laid. So nothing
 * has to be looked out for on the way, and the same map always has the same boats.
 */

import { SEA_LEVEL } from '../../core/Terrain';
import type { World } from '../../core/World';
import { createRng } from '../../core/prng';
import type { ScreenCoord, TileCoord } from '../../types/coordinates';
import { beforeIce, frozenCorners } from '../frozenLakes';
import { clamp01 } from './quadWriter';

/** `isOpen` may be asked about tiles outside the map, where no boat can go. */
export interface Waters {
  width: number;
  height: number;
  /** Water in all four corners, no viaduct over it, and no ships on it. */
  isOpen(x: number, y: number): boolean;
  /** Is there ice on it in winter? */
  freezes(x: number, y: number): boolean;
}

export const MAX_BOATS = 4;
const MAX_ON_A_LAKE = 2;
/** Of a course from everything that is not open water, and from other courses, in tiles. A boat is 0.6 long. */
export const CLEAR = 1;
export const APART = 1.4;
/** Tiles per second. */
const SPEED = 0.22;
const FADE_SECONDS = 1;
/** Courses that are tried on each lake. */
const TRIES = 120;
/** Tiles from the middle of the smallest course to its line, and how much longer than that the longest can be. */
const SMALLEST = 1.3;
const LONGER = 6;
/** The tightest bend, in tiles, before the waves in the course. */
const BEND = 1.2;
const CORNERS = 96;

/** Where the wind blows to: always the same way over the map, so that all sails agree from every side. */
export const WIND: ScreenCoord = { x: 0.92, y: -0.39 };

/** A closed one. */
export interface Course {
  points: ScreenCoord[];
  /** Distance of every point from the first, and at the end the whole length. */
  at: number[];
  length: number;
}

export interface Boat {
  course: Course;
  /** Distance come, more than one round after a while. */
  done: number;
  /** Counts all boats of the city: each has the next colours, and every second one stays ashore in winter. */
  number: number;
  /** Its lake does in winter. */
  freezes: boolean;
  age: number;
  /** Seconds since its water was taken from it, 0 before. */
  leaving: number;
}

/** On the water or the ice, with the way ahead as a unit vector. */
export interface BoatPlace extends ScreenCoord {
  dir: ScreenCoord;
}

/** `lanes`: the tiles of the ships, see shipTrips.ts. */
export function watersOf(world: World, lanes: readonly TileCoord[] = []): Waters {
  const taken = new Set(lanes.map(({ x, y }) => `${x},${y}`));
  const terrain = world.getTerrain();
  const rails = world.getRails();
  const frozen = frozenCorners(terrain);
  return {
    width: world.getMap().getWidth(),
    height: world.getMap().getHeight(),
    isOpen: (x, y) => world.isWater(x, y) && !world.isBridge(x, y) && !rails.has(x, y) && !taken.has(`${x},${y}`) && Math.max(...Object.values(terrain.getTileCornerHeights(x, y))) <= SEA_LEVEL,
    freezes: (x, y) => frozen[y * (terrain.getWidth() + 1) + x] === 1,
  };
}

/** Changes when `watersOf` does; to be asked after a change of the city. */
export function watersRevision(world: World): string {
  const bridges = [...world.getMap().iterateTiles()].filter(({ x, y }) => world.isBridge(x, y)).map(({ x, y }) => `${x},${y}`);
  return [world.getTerrainRevision(), world.getRails().revision, ...bridges].join(' ');
}

export function courseOf(points: ScreenCoord[]): Course {
  const at = [0];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    at.push(at[i] + Math.hypot(b.x - a.x, b.y - a.y));
  });
  return { points, at, length: at[points.length] };
}

/** An oval with a few soft waves in it. */
export function layCourse(middle: ScreenCoord, long: number, wide: number, waves: number, random: () => number): Course {
  const [angle, second, third] = [random(), random(), random()].map((n) => n * 2 * Math.PI);
  const way = random() < 0.5 ? 1 : -1;
  const points = Array.from({ length: CORNERS }, (_, i) => {
    const t = (way * i * 2 * Math.PI) / CORNERS;
    const wave = 1 + waves * (Math.cos(2 * t + second) + Math.cos(3 * t + third));
    const [x, y] = [long * wave * Math.cos(t), wide * wave * Math.sin(t)];
    return { x: middle.x + x * Math.cos(angle) - y * Math.sin(angle), y: middle.y + x * Math.sin(angle) + y * Math.cos(angle) };
  });
  return courseOf(points);
}

/** After so many tiles of the way. */
export function courseAt({ points, at, length }: Course, way: number): BoatPlace {
  const distance = ((way % length) + length) % length;
  let i = 0;
  while (i < points.length - 1 && at[i + 1] <= distance) i++;
  const t = (distance - at[i]) / (at[i + 1] - at[i]);
  const point = (n: number) => points[(n + points.length) % points.length];
  const [a, b] = [point(i), point(i + 1)];
  // From corner to corner it turns evenly, or it would twitch.
  const [before, after] = [point(i - 1), point(i + 2)];
  const [dx, dy] = [(b.x - before.x) * (1 - t) + (after.x - a.x) * t, (b.y - before.y) * (1 - t) + (after.y - a.y) * t];
  const far = Math.hypot(dx, dy);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dir: { x: dx / far, y: dy / far } };
}

function isClear({ points }: Course, isOpen: Waters['isOpen']): boolean {
  return points.every((point) => {
    const [tx, ty] = [Math.floor(point.x), Math.floor(point.y)];
    for (let y = ty - CLEAR; y <= ty + CLEAR; y++) for (let x = tx - CLEAR; x <= tx + CLEAR; x++) {
      if (isOpen(x, y)) continue;
      const [dx, dy] = [Math.max(x - point.x, 0, point.x - x - 1), Math.max(y - point.y, 0, point.y - y - 1)];
      if (dx * dx + dy * dy < CLEAR ** 2) return false;
    }
    return true;
  });
}

const areApart = (a: Course, b: Course): boolean => a.points.every((p) => b.points.every((q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 > APART ** 2));

/** Each lake with room to turn, the largest first; `middles` are the tiles round which a boat can. */
function lakesOf(open: Uint8Array, width: number, height: number): { tiles: Set<number>; middles: number[] }[] {
  const hasRoom = (x: number, y: number) => {
    if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) return false;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (open[(y + dy) * width + x + dx] === 0) return false;
    return true;
  };
  const lakes: { tiles: Set<number>; middles: number[] }[] = [];
  const seen = new Uint8Array(open.length);
  for (let start = 0; start < open.length; start++) {
    if (open[start] === 0 || seen[start] === 1) continue;
    seen[start] = 1;
    const lake = [start];
    for (const cell of lake) {
      const [x, y] = [cell % width, Math.floor(cell / width)];
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || open[next] === 0 || seen[next] === 1) continue;
        seen[next] = 1;
        lake.push(next);
      }
    }
    const middles = lake.filter((cell) => hasRoom(cell % width, Math.floor(cell / width)));
    if (middles.length > 0) lakes.push({ tiles: new Set(lake), middles });
  }
  return lakes.sort((a, b) => b.tiles.size - a.tiles.size);
}

export class BoatTrips {
  boats: Boat[] = [];
  private isNew = true;
  private waters: Waters | null = null;
  private launched = 0;

  constructor(private readonly seed = 1) {}

  /** The land or a track has changed. A boat keeps its course as long as that is clear; the others fade away. */
  plan(waters: Waters): void {
    this.waters = waters;
    const { width, height, isOpen, freezes } = waters;
    const isInIce = ({ points: [{ x, y }] }: Course) => freezes(Math.floor(x), Math.floor(y));
    const random = createRng(this.seed);
    // Asked once for each tile, because the courses that are tried ask some hundred thousand times.
    const open = Uint8Array.from({ length: width * height }, (_, i) => (isOpen(i % width, Math.floor(i / width)) ? 1 : 0));
    const isFree = (course: Course) => isClear(course, (x, y) => x >= 0 && y >= 0 && x < width && y < height && open[y * width + x] === 1);
    for (const boat of this.boats) {
      if (!isFree(boat.course)) boat.leaving ||= 1e-3;
      boat.freezes = isInIce(boat.course);
    }

    const sailing = () => this.boats.filter(({ leaving }) => leaving === 0);
    const lakes = lakesOf(open, width, height);
    // Every lake gets one before any gets a second.
    for (let most = 1; most <= MAX_ON_A_LAKE; most++) for (const { tiles, middles } of lakes) {
      if (sailing().length >= MAX_BOATS) break;
      if (sailing().filter(({ course: { points: [{ x, y }] } }) => tiles.has(Math.floor(y) * width + Math.floor(x))).length >= most) continue;
      const courses = Array.from({ length: TRIES }, (_, i) => {
        const cell = middles[Math.floor(random() * middles.length)];
        const middle = { x: (cell % width) + 0.5, y: Math.floor(cell / width) + 0.5 };
        // The first is one that fits on any lake with room.
        const long = i === 0 ? SMALLEST : SMALLEST + random() * LONGER;
        const wide = i === 0 ? SMALLEST : Math.sqrt(BEND * long) + random() * (long - Math.sqrt(BEND * long));
        return layCourse(middle, long, wide, i === 0 ? 0 : random() * 0.06, random);
      });
      const free = courses.filter((course) => isFree(course) && this.boats.every((boat) => areApart(course, boat.course)));
      if (free.length === 0) continue;
      const course = free.reduce((a, b) => (b.length > a.length ? b : a));
      this.boats.push({ course, done: random() * course.length, number: this.launched++, freezes: isInIce(course), age: this.isNew ? FADE_SECONDS : 0, leaving: 0 });
    }
    this.isNew = false;
  }

  /** `seconds` is 0 while the game is paused, when nothing would ever fade: a boat without its water is gone at once. */
  step(seconds: number): void {
    for (const boat of this.boats) {
      boat.done += SPEED * seconds;
      boat.age += seconds;
      if (boat.leaving > 0) boat.leaving += seconds;
    }
    const left = this.boats.filter(({ leaving }) => leaving === 0 || (seconds > 0 && leaving < FADE_SECONDS));
    const isAnyGone = left.length < this.boats.length;
    this.boats = left;
    // New courses had to keep clear of the boats that were fading, which can leave no room on a lake.
    if (isAnyGone && this.waters !== null) this.plan(this.waters);
  }
}

/** The boat, or the water `behind` tiles after it on its course. */
export const boatPlace = ({ course, done }: Boat, behind = 0): BoatPlace => courseAt(course, done - behind);

/** 0..1. `snow`: how much of the winter is there. */
export const boatOpacity = ({ age, leaving, number, freezes }: Boat, snow: number): number =>
  clamp01(Math.min(age, FADE_SECONDS - leaving) / FADE_SECONDS) * (freezes ? beforeIce(snow) : number % 2 === 1 ? 1 - snow : 1);
