/**
 * A feast over the city for a new tier, a great number of people or the new year: balloons rise from its streets by day, and rockets burst above
 * it from dusk to dawn. Where each one is follows from its number and its age. Pure.
 */

import { TOWN, peopleToAimFor } from '../../core/milestones';
import { TileType } from '../../core/Tile';
import { DAYS_PER_MONTH, MONTHS_PER_YEAR, type World } from '../../core/World';
import type { ScreenCoord, TileCoord } from '../../types/coordinates';
import { hash01 } from '../visuals/polygon/buildingKit';
import { WHITE } from '../visuals/style/sharedColors';
import { DARK_INK, ink, inShade } from '../visuals/style/tone';
import { clamp01, type QuadWriter } from './quadWriter';

export type Feast = 'tier' | 'people' | 'last' | 'year';
export const FEAST_SECONDS: Record<Feast, number> = { tier: 12, people: 20, last: 40, year: 12 };

export const feastFor = (people: number | null, mapTiles: number): Feast =>
  people === null ? 'tier' : people === peopleToAimFor(mapTiles).at(-1) ? 'last' : 'people';

/**
 * Seconds of play from any feast, or from the opening of the city, to one for the new year. A year takes 360, 180 or 120 at the three
 * speeds: so every year has its feast at the first two, and every second one at the last. Well below 180, because the clock of the
 * frames falls behind that of the city when frames are slow or the map is turned.
 */
export const REST = 150;
const yearOf = (day: number): number => Math.floor(day / (DAYS_PER_MONTH * MONTHS_PER_YEAR));

/** `before` and `now`: days of the city. `rested`: seconds of play since the last feast, or since the city was opened. Nobody has a party in the dark. */
export const isNewYearFeast = (before: number, now: number, milestone: number, rested: number, blackout: boolean): boolean =>
  yearOf(now) > yearOf(before) && milestone >= TOWN && rested >= REST && !blackout;

export interface Launch {
  kind: 'balloon' | 'rocket';
  /** Seconds after the feast has begun. */
  at: number;
  /** Its number: everything about it follows from it. */
  n: number;
}

/** Seconds between two of a kind, and how long one lasts. */
const EVERY = { balloon: 0.35, rocket: 0.9 } as const;
const [RISE, BURST] = [0.9, 1.7];
export const LIFE = { balloon: 7, rocket: RISE + BURST } as const;

/** By day balloons, else rockets, and for the last number of people and the new year both by day, each half as often. The last ones go up in time to be gone soon after its end. */
export function launchesOf(feast: Feast, isDay: boolean): Launch[] {
  const kinds: Launch['kind'][] = !isDay ? ['rocket'] : feast === 'last' || feast === 'year' ? ['balloon', 'rocket'] : ['balloon'];
  return kinds.flatMap((kind) => {
    const every = EVERY[kind] * kinds.length;
    const count = Math.floor((FEAST_SECONDS[feast] - 0.7 * LIFE[kind]) / every) + 1;
    // Not on the beat of a clock.
    return Array.from({ length: count }, (_, n) => ({ kind, n, at: (n + 0.5 * hash01(n, 1, 91)) * every }));
  });
}

/** The roads of the city that something stands beside, in tiles of core. */
export function streetsOf(world: World): TileCoord[] {
  const map = world.getMap(), streets: TileCoord[] = [];
  const isBuilt = (x: number, y: number) => map.getBuildings().getBuildingAt(x, y) !== null || world.getStructureMap().getStructureAt(x, y) !== null;
  for (let y = 0; y < map.getHeight(); y++) for (let x = 0; x < map.getWidth(); x++) {
    if (map.getTile(x, y)!.type === TileType.ROAD && (isBuilt(x - 1, y) || isBuilt(x + 1, y) || isBuilt(x, y - 1) || isBuilt(x, y + 1))) streets.push({ x, y });
  }
  return streets;
}

const middleOf = (points: readonly ScreenCoord[]): ScreenCoord => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
});
/** Of the window: how far the feast spreads from its middle. */
const SPREAD = { x: 0.28, y: 0.2 } as const;
/** Px from there to the edge of the window, so that no burst is cut in half: on a phone it is as wide as two thirds of it. */
const MARGIN = 65;

/**
 * The place of number `n` among `places`, which are streets in px of the window, or null while none is in it. The feast is over the middle of the city,
 * or while that is out of the window, over the part that can be seen. `rise`: px that it is higher than the streets it goes up from.
 */
export function placeOf(n: number, places: readonly ScreenCoord[], { width, height }: { width: number; height: number }, rise: number): number | null {
  const isSeen = ({ x, y }: ScreenCoord) => x >= 0 && x <= width && y >= 0 && y <= height;
  const seen = places.filter(isSeen);
  if (seen.length === 0) return null;
  const all = middleOf(places);
  const middle = isSeen(all) ? all : middleOf(seen);
  const inner = (at: number, size: number, spread: number) => {
    const edge = Math.min(size / 2, size * spread + MARGIN);
    return Math.min(size - edge, Math.max(edge, at));
  };
  // By the golden angle, so that any few in a row lie well apart.
  const far = Math.sqrt((n * 0.618034 + 0.3) % 1), angle = n * 2.399963;
  const x = inner(middle.x, width, SPREAD.x) + Math.cos(angle) * far * SPREAD.x * width;
  const y = inner(middle.y, height, SPREAD.y) + Math.sin(angle) * far * SPREAD.y * height + rise;
  let best: number | null = null, least = Infinity;
  places.forEach((place, i) => {
    const away = Math.hypot(place.x - x, place.y - y);
    if (away < least && isSeen(place)) [best, least] = [i, away];
  });
  return best;
}

const BALLOONS = [0xf0705c, 0xf9c846, 0x3fb8ac, 0xf594b4, 0x5a9ae0, 0xfdf3e2] as const;
const [CORAL, GOLD, TEAL, PALE] = [0xff8468, 0xffd257, 0x58e0cc, 0xfff8e6];
/** Of the outer and of the inner sparks of a rocket. */
const BURSTS = [[CORAL, GOLD], [TEAL, PALE], [GOLD, CORAL], [PALE, TEAL], [CORAL, PALE], [GOLD, TEAL]] as const;
const SHADE = 0.72;
export const FEAST_SWATCHES: readonly number[] = [...new Set([...BALLOONS.flatMap((color) => [color, inShade(color, SHADE), ink(color)]), CORAL, GOLD, TEAL, PALE, WHITE, DARK_INK])];

const CORNERS = 14;
/** Wide at the top and narrow at the knot. */
const EGG = Array.from({ length: CORNERS }, (_, i) => {
  const angle = (i * 2 * Math.PI) / CORNERS, y = Math.sin(angle);
  return { x: Math.cos(angle) * (y > 0 ? 1 - 0.14 * y ** 2 : 1), y: y * (y > 0 ? 1.28 : 1.06) };
});

/** Px at zoom 1. */
const RADIUS = 13;
const LINE = 1.3;
const STRING = 22;

/** `x`, `y`: the street in world px. `scale`: of world px, more when the city is far away. */
export function drawBalloon(out: QuadWriter, n: number, age: number, x: number, y: number, scale: number): void {
  const opacity = Math.min(1, age / 0.5) * clamp01((LIFE.balloon - age) / 1.8);
  if (opacity <= 0) return;
  const size = scale * (0.88 + 0.28 * hash01(n, 2, 91)), color = BALLOONS[n % BALLOONS.length];
  const swing = age * (1.3 + 0.5 * hash01(n, 3, 91)) + n;
  // The wind that takes the smoke along.
  const cx = x + scale * (7 * Math.sin(swing) + 2.2 * age), cy = y - scale * (16 + 34 * age * Math.min(1, 0.5 + age / 3));
  const lean = 0.13 * Math.cos(swing);
  const at = (px: number, py: number): ScreenCoord => ({ x: cx + size * (px - lean * py), y: cy + size * (py + lean * px) });
  const egg = (dx: number, dy: number, radius: number, fill: number, solid: number) => {
    const corners = EGG.map((corner) => at(dx + corner.x * radius, dy + corner.y * radius));
    for (let i = 1; i < CORNERS - 2; i += 2) out.quad([corners[0], corners[i], corners[i + 1], corners[i + 2]], fill, 1, solid);
  };
  const foot = RADIUS * 1.28, tail = (part: number) => 1.6 * Math.sin(part * 4 + swing * 1.4) * part;
  for (const part of [0, 0.5]) {
    const [a, b] = [part, part + 0.5].map((p) => ({ x: tail(p), y: foot + 3 + STRING * p }));
    out.quad([at(a.x - 0.5, a.y), at(a.x + 0.5, a.y), at(b.x + 0.5, b.y), at(b.x - 0.5, b.y)], DARK_INK, 1, 0.75 * opacity);
  }
  const knot = (wide: number, fill: number, solid: number) => out.quad([at(-1 - wide, foot - 2), at(1 + wide, foot - 2), at(2.6 + wide, foot + 2.6 + wide), at(-2.6 - wide, foot + 2.6 + wide)], fill, 1, solid);
  knot(LINE * 0.8, ink(color), opacity ** 3);
  // Gone first, or it would darken a balloon that one sees through.
  egg(0, 0, RADIUS + LINE, ink(color), opacity ** 3);
  knot(0, inShade(color, SHADE), opacity);
  egg(0, 0, RADIUS, inShade(color, SHADE), opacity);
  // Light from the right, as on trees and towers.
  egg(RADIUS * 0.17, -RADIUS * 0.16, RADIUS * 0.8, color, opacity);
  out.quad([at(4.2, -9.4), at(7.4, -7.3), at(8.2, -3), at(5.5, -5.7)], WHITE, 1, 0.8 * opacity);
}

/** Px at zoom 1: how high a rocket goes, how wide it bursts and how far its sparks sink in a second, all more or less. */
export const HEIGHT = 190;
const REACH = 135;
const FALL = 9;
/** Seconds of its way that a spark draws behind it. */
const TRAIL = 0.5;
/** So far a spark has come, of its whole way, after `t` seconds: it is fast, and then the air holds it. */
const out01 = (t: number) => (1 - Math.exp(-2.2 * t)) / (1 - Math.exp(-2.2 * BURST));

/** A drop with a round head at `to` and its end at `from`, in a dark line: before lit windows it would be lost without. */
function drop(out: QuadWriter, from: ScreenCoord, to: ScreenCoord, radius: number, color: number, opacity: number): void {
  const [dx, dy] = [to.x - from.x, to.y - from.y], long = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / long, dy / long];
  const draw = (wide: number, fill: number, solid: number) => {
    const size = radius + wide;
    const at = (ahead: number, beside: number): ScreenCoord => ({ x: to.x + size * (ux * ahead - uy * beside), y: to.y + size * (uy * ahead + ux * beside) });
    const end = long > size ? from : at(-1, 0), tip = at(1, 0);
    for (const side of [-1, 1]) out.quad([end, at(-0.2, 0.98 * side), at(0.65, 0.76 * side), tip], fill, 1, solid);
  };
  draw(1.2, DARK_INK, 0.55 * opacity ** 3);
  draw(0, color, opacity);
}

/** As `drawBalloon`. `glow` 0..1: the light in the air round a burst at night. */
export function drawRocket(out: QuadWriter, n: number, age: number, x: number, y: number, scale: number, glow: number): void {
  if (age >= LIFE.rocket) return;
  const top = { x: x + scale * 26 * (hash01(n, 4, 91) - 0.5), y: y - scale * HEIGHT * (0.85 + 0.3 * hash01(n, 5, 91)) };
  const [outer, inner] = BURSTS[n % BURSTS.length];
  if (age < RISE) {
    const on = (t: number) => {
      const way = 1 - (1 - clamp01(t / RISE)) ** 1.8;
      return { x: x + (top.x - x) * way, y: y + (top.y - y) * way };
    };
    drop(out, on(age - 0.2), on(age), 2.1 * scale, PALE, 1);
    for (const behind of [0.26, 0.34, 0.42]) if (age > behind) drop(out, on(age - behind), on(age - behind), (2.2 - 3 * behind) * scale, GOLD, 1.3 - 2 * behind);
    return;
  }
  const t = age - RISE, reach = scale * REACH * (0.8 + 0.35 * hash01(n, 6, 91));
  // They keep their size for most of the way, and then go out one after the other.
  const last = (i: number) => clamp01((BURST - t - 0.35 * hash01(n, i, 92)) / 0.3);
  if (glow > 0) {
    const round = (i: number) => ({ x: top.x + Math.cos((i * Math.PI) / 12) * reach * 1.3, y: top.y + Math.sin((i * Math.PI) / 12) * reach * 1.3 });
    const light = 0.5 * glow * Math.min(1, t / 0.08) * (1 - t / BURST);
    for (let i = 0; i < 24; i += 2) out.quad([top, round(i), round(i + 1), round(i + 2)], outer, 1, [light, 0, 0, 0]);
  }
  const many = 18 + 2 * Math.floor(4 * hash01(n, 7, 91)), turned = hash01(n, 8, 91);
  const ring = (count: number, far: number, color: number, radius: number) => {
    for (let i = 0; i < count; i++) {
      const angle = ((i + turned) * 2 * Math.PI) / count, size = last(i);
      if (size === 0) continue;
      const on = (s: number) => {
        const way = far * reach * out01(Math.max(0, s));
        return { x: top.x + Math.cos(angle) * way, y: top.y + Math.sin(angle) * way + scale * FALL * Math.max(0, s) ** 2 };
      };
      drop(out, on(t - TRAIL), on(t), radius * scale * (0.4 + 0.6 * size), color, size);
    }
  };
  ring(many / 2, 0.55, inner, 3);
  ring(many, 1, outer, 3.8);
}
