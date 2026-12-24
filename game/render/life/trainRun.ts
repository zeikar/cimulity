/**
 * Where the train of a line is, and what it looks like. Nothing is remembered or saved: it follows from the clock and the
 * line, so a longer line has its train somewhere along it at once.
 *
 * One train a line, because two on a single track would pass through each other.
 */

import type { TileCoord } from '../../types/coordinates';
import type { Track } from '../railGeometry';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { wallShade } from './carShape';
import type { QuadWriter } from './quadWriter';

/** Tiles. Three carriages are 1.9 long. */
export const CARRIAGE = 0.58;
export const COUPLING = 0.08;
const MAX_CARRIAGES = 3;
const HALF_WIDTH = 0.115;

/** Tiles a second, and a second squared. */
export const TRAIN_SPEED = 2.2;
const ACCELERATION = 2.4;
export const STOP_SECONDS = 2;

/** On the middle of the track: tiles of the map, and px above sea level. */
interface Place {
  x: number;
  y: number;
  z: number;
}

export interface TrainRun {
  ring: boolean;
  /** The way, and how far along it every point is. */
  points: Place[];
  at: number[];
  length: number;
  carriages: number;
  /** One round: the middle of the train stands at `from` for `wait` seconds, then goes to `to`. */
  legs: { from: number; to: number; wait: number; seconds: number }[];
  seconds: number;
}

/** From standstill to standstill. */
function travelSeconds(way: number): number {
  const ramps = TRAIN_SPEED ** 2 / ACCELERATION;
  return way < ramps ? 2 * Math.sqrt(way / ACCELERATION) : (way + ramps) / TRAIN_SPEED;
}

/** How far it has come on such a way after `t` seconds. */
function travelled(way: number, t: number): number {
  const total = travelSeconds(way);
  if (t > total / 2) return way - travelled(way, total - t);
  const ramp = Math.min(t, TRAIN_SPEED / ACCELERATION);
  return (ACCELERATION * ramp ** 2) / 2 + TRAIN_SPEED * (t - ramp);
}

/** Null for a line that joins no two stations: it has no train. */
export function trainRun({ tiles, ring, stops }: Track): TrainRun | null {
  if (stops.length < 2) return null;
  const points: Place[] = [];
  const at: number[] = [];
  const middles = tiles.map((tile) => {
    const start = at[at.length - 1] ?? 0;
    tile.points.forEach(({ x, y, z }, i) => {
      // It is the last point of the tile before.
      if (i === 0 && points.length > 0) return;
      const last = points[points.length - 1];
      at.push(last === undefined ? 0 : at[at.length - 1] + Math.hypot(x - last.x, y - last.y));
      points.push({ x, y, z });
    });
    return (start + at[at.length - 1]) / 2;
  });
  const length = at[at.length - 1];

  let carriages = MAX_CARRIAGES;
  const trainLength = () => carriages * (CARRIAGE + COUPLING) - COUPLING;
  while (carriages > 1 && trainLength() > length / 2) carriages--;

  // The middle of the train keeps half of it away from both ends of a chain.
  const [low, high] = [trainLength() / 2, length - trainLength() / 2];
  const halts = new Set(stops.map((i) => (ring ? middles[i] : Math.min(high, Math.max(low, middles[i])))));
  const sorted = (places: Iterable<number>) => [...new Set(places)].sort((a, b) => a - b);
  let round: number[];
  if (ring) {
    const places = sorted(halts);
    round = [...places, places[0] + length];
  } else {
    const places = sorted([low, ...halts, high]);
    round = [...places, ...places.slice(0, -1).reverse()];
  }
  const legs = round.slice(1).map((to, i) => {
    const from = round[i];
    return { from, to, wait: halts.has(from) ? STOP_SECONDS : 0, seconds: travelSeconds(Math.abs(to - from)) };
  });
  return { ring, points, at, length, carriages, legs, seconds: legs.reduce((sum, { wait, seconds }) => sum + wait + seconds, 0) };
}

/** How far along the line the middle of the train is. */
export function trainMiddle({ legs, seconds }: TrainRun, clock: number): number {
  let t = clock % seconds;
  for (const { from, to, wait, seconds: travel } of legs) {
    if (t < wait + travel) return from + Math.sign(to - from) * travelled(Math.abs(to - from), Math.max(0, t - wait));
    t -= wait + travel;
  }
  return legs[0].from;
}

function placeAt({ ring, points, at, length }: TrainRun, distance: number): Place {
  const d = ring ? ((distance % length) + length) % length : distance;
  let i = 1;
  while (i < points.length - 1 && at[i] < d) i++;
  const [a, b] = [points[i - 1], points[i]];
  const t = (d - at[i - 1]) / (at[i] - at[i - 1]);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

/** The part of a carriage that is above one tile. */
export interface CarriagePart {
  tile: TileCoord;
  /** Its two ends. */
  a: Place;
  b: Place;
  /** From and to along it, 0..1. */
  from: number;
  to: number;
  /** Which of its ends is an end of the train. */
  cabs: { a: boolean; b: boolean };
}

/**
 * The train at this time, back to front. A deck in front of a carriage may be drawn later than the one behind it, with
 * houses between them, so a carriage that is above two tiles comes in two parts, each to be drawn above its own deck.
 */
export function trainParts(run: TrainRun, clock: number): CarriagePart[] {
  const { carriages } = run;
  const rear = trainMiddle(run, clock) - (carriages * (CARRIAGE + COUPLING) - COUPLING) / 2;
  const parts: CarriagePart[] = [];
  for (let i = 0; i < carriages; i++) {
    const start = rear + i * (CARRIAGE + COUPLING);
    const [a, b] = [placeAt(run, start), placeAt(run, start + CARRIAGE)];
    const cabs = { a: i === 0, b: i === carriages - 1 };
    const [ta, tb] = [a, b].map(({ x, y }) => ({ x: Math.floor(x), y: Math.floor(y) }));
    // It is shorter than a tile, so it crosses at most one edge.
    const axis = ta.x !== tb.x ? 'x' : 'y';
    const cut = ta[axis] === tb[axis] ? 1 : (Math.max(ta[axis], tb[axis]) - a[axis]) / (b[axis] - a[axis]);
    if (cut > 1e-6) parts.push({ tile: ta, a, b, from: 0, to: cut, cabs });
    if (cut < 1 - 1e-6) parts.push({ tile: tb, a, b, from: cut, to: 1, cabs });
  }
  const depth = ({ a, b, from, to }: CarriagePart) => a.x + a.y + (b.x + b.y - a.x - a.y) * ((from + to) / 2);
  return parts.sort((p, q) => depth(p) - depth(q));
}

const BODY = 0xf1efe6;
const ROOF = 0xd5d8d4;
/** The green of the station's roof, a little brighter. */
const BAND = 0x2f7f6a;
const WINDOW = 0x24323a;
const UNDERSIDE = 0x1d1b1a;
const OUTLINE = 0x000000;
export const TRAIN_SWATCHES: readonly number[] = [BODY, ROOF, BAND, WINDOW, UNDERSIDE, OUTLINE];

/** In px above the deck. */
const FLOOR = 2;
const TOP = 13;
const WINDOWS = 4;

export function drawCarriage(out: QuadWriter, { a, b, from, to, cabs }: CarriagePart, opacity: number): void {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  /** `along` from 0 to 1 between its ends, `right` in tiles. */
  const at = (along: number, right: number, z: number) =>
    fracToLocal(a.x + (b.x - a.x) * along - dir.y * right, a.y + (b.y - a.y) * along + dir.x * right, a.z + (b.z - a.z) * along + z);
  // Which end and which long side face the viewer, and how bright they are.
  const front = dir.x + dir.y >= 0 ? 1 : 0;
  const side = dir.x - dir.y >= 0 ? 1 : -1;
  const sign = front === 1 ? 1 : -1;
  const endShade = wallShade(dir.x * sign, dir.y * sign);
  const sideShade = wallShade(-dir.y * side, dir.x * side);
  const showsEnd = front === 1 ? to === 1 : from === 0;

  const strip = (t0: number, t1: number, z0: number, z1: number, color: number, shade: number, w = HALF_WIDTH, solid = opacity) => {
    const [u0, u1] = [Math.max(from, t0), Math.min(to, t1)];
    if (u0 < u1) out.quad([at(u0, w * side, z1), at(u1, w * side, z1), at(u1, w * side, z0), at(u0, w * side, z0)], color, shade, solid);
  };
  const face = (w: number, z0: number, z1: number, color: number, shade: number, end: number = front, solid = opacity) => {
    if (showsEnd) out.quad([at(end, -w, z1), at(end, w, z1), at(end, w, z0), at(end, -w, z0)], color, shade, solid);
  };
  const roof = (t0: number, t1: number, w: number, z: number, color: number, solid = opacity) =>
    out.quad([at(t0, -w, z), at(t1, -w, z), at(t1, w, z), at(t0, w, z)], color, 1, solid);

  // A dark box that is a little bigger is its outline. It must not darken the part behind it where the carriage is cut.
  const rim = 0.014;
  const inset = 0.045;
  const t0 = (from === 0 ? -rim : from * length + (front === 1 ? inset : 0)) / length;
  const t1 = (to === 1 ? length + rim : to * length - (front === 1 ? 0 : inset)) / length;
  const soft = 0.6 * opacity ** 3;
  const wide = HALF_WIDTH + rim;
  const long = wide * side;
  out.quad([at(t0, long, TOP + 0.7), at(t1, long, TOP + 0.7), at(t1, long, 0), at(t0, long, 0)], OUTLINE, 1, soft);
  face(wide, 0, TOP + 0.7, OUTLINE, 1, front === 1 ? t1 : t0, soft);
  roof(t0, t1, wide, TOP + 0.7, OUTLINE, soft);

  strip(0.04, 0.96, 0, FLOOR, UNDERSIDE, 1, HALF_WIDTH * 0.9);
  face(HALF_WIDTH * 0.9, 0, FLOOR, UNDERSIDE, 1);
  strip(0, 1, FLOOR, TOP, BODY, sideShade);
  face(HALF_WIDTH, FLOOR, TOP, BODY, endShade);
  strip(0, 1, FLOOR, 5.5, BAND, sideShade);
  face(HALF_WIDTH, FLOOR, 5.5, BAND, endShade);
  for (let i = 0; i < WINDOWS; i++) {
    const middle = (i + 0.5) / WINDOWS;
    strip(middle - 0.08, middle + 0.08, 7, 11, WINDOW, 1);
  }
  if (front === 1 ? cabs.b : cabs.a) face(HALF_WIDTH * 0.75, 6.8, 11.6, WINDOW, 1);
  roof(from, to, HALF_WIDTH, TOP, ROOF);
}
