/** Where people walk in parks: along the middle of the paths that `parkDrawing.ts` draws, and round what they lead to. In the tiles of core. Pure. */

import type { TileCoord } from '../../types/coordinates';
import { pathThrough, ringOf, type ParkGround } from '../visuals/polygon/parkDrawing';
import type { Spot } from '../visuals/polygon/parkPlan';

export interface ParkTile extends ParkGround, TileCoord {}

/** One way over a tile, or over a whole scene, `size` tiles long and wide, whose first tile `x`, `y` is. */
export interface Stroll extends TileCoord {
  size: number;
  /** Names of its two ends. One goes on there to any that ends there too, but for those on the same tile or scene. */
  ends: readonly [string, string];
  /** From the corner of the first tile. */
  line: readonly Spot[];
  /** So far to the side there is room, in tiles. */
  sway: number;
  /** What stands in the middle of a ring, from the corner too, and how near to it there is room for people: they stop to look at it. Null for a way that only leads up to something. */
  sight: { at: Spot; near: number } | null;
}

/** Name of a point of the map. */
export const placeName = (x: number, y: number): string => `${x},${y}`;

/** On a path, from its middle. */
const SWAY = 0.045;
/** Half of what a person needs on the ground, in tiles. */
const FEET = 0.04;

/** From each of the `starts` to each other round the middle; there and back if there is only one, and past both sides of what stands there if it lies just between. */
function waysRound(starts: readonly Spot[], [mx, my]: Spot, from: number, to: number): Spot[][] {
  const radius = (from + to) / 2;
  const at = (angle: number, far: number): Spot => [mx + Math.cos(angle) * far, my + Math.sin(angle) * far];
  const route = (a: Spot, b: Spot, turn: number): Spot[] => {
    const [begin, sign] = [Math.atan2(a[1] - my, a[0] - mx), Math.sign(turn)];
    // On the paving they leave the path and go straight to where the ring begins.
    const lead = Math.min(Math.acos(radius / to), Math.abs(turn) / 2) * sign;
    const steps = Math.ceil(Math.abs(turn - 2 * lead) / 0.3) || 1;
    return [a, at(begin, to), ...Array.from({ length: steps + 1 }, (_, i) => at(begin + lead + ((turn - 2 * lead) * i) / steps, radius)), at(begin + turn, to), b];
  };
  if (starts.length === 1) return [route(starts[0], starts[0], 2 * Math.PI)];
  return starts.flatMap((a, i) => starts.slice(i + 1).flatMap((b) => {
    const turn = Math.atan2((a[0] - mx) * (b[1] - my) - (a[1] - my) * (b[0] - mx), (a[0] - mx) * (b[0] - mx) + (a[1] - my) * (b[1] - my));
    return Math.abs(turn) > Math.PI - 1e-6 ? [route(a, b, Math.PI), route(a, b, -Math.PI)] : [route(a, b, turn)];
  }));
}

type Way = Pick<Stroll, 'line' | 'sway' | 'sight'>;

function waysOn(ground: ParkGround): Way[] {
  const { look, part, ways = [], spurs = [] } = ground;
  const stroll = (line: readonly Spot[], sway: number, sight: Stroll['sight'] = null): Way => ({ line, sway, sight });
  const ring = ringOf(look);
  const round = (starts: readonly Spot[], middle: Spot): Way[] =>
    (!ring || starts.length === 0 ? [] : waysRound(starts, middle, ring.from, ring.to).map((line) => stroll(line, Math.max(0, (ring.to - ring.from) / 2 - FEET), { at: middle, near: ring.from + FEET })));
  if (!part) {
    const through = pathThrough(ground);
    if (through) return [stroll(through.map(({ at }) => at), SWAY)];
    // Where a path ends there is a bench and no bed.
    return look === 'walk' && ways.length === 1 ? [stroll([ways[0], [0.5, 0.5]], 0)] : round(ways, [0.5, 0.5]);
  }
  // Each tile of a scene has all paths into it.
  if (part.x + part.y > 0 || spurs.length === 0) return [];
  const middle = spurs[0][1];
  const canEnter = ([u, v]: Spot) => ring !== undefined && (!ring.onlyStraight || u === middle[0] || v === middle[1]);
  const inside = round(spurs.map(([from]) => from).filter(canEnter), middle);
  // Between two tiles the path begins half a tile before the scene, and one can go that far to look at a lake or a game.
  // Not quite to its edge, or they would count as being on it.
  const near = (at: number) => Math.min(part.size + 0.02, Math.max(-0.02, at));
  const before = spurs.map(([from]) => from).filter((from) => !canEnter(from) && [0, 1].some((axis) => from[axis] < 0 || from[axis] > part.size));
  return [...inside, ...before.map((from) => stroll([from, [near(from[0]), near(from[1])]], 0))];
}

/** Tiles that look the same have the same `line`s, not only like ones: in a large park that saves most of the work. */
export function strollsOf(parks: readonly ParkTile[]): Stroll[] {
  const known = new Map<string, Way[]>();
  return parks.flatMap((ground) => {
    const { x, y, look, part, halfway = [], ways = [], spurs = [] } = ground;
    let key = `${look} ${part?.x} ${part?.y} ${part?.size} ${halfway[0]} ${halfway[1]}`;
    for (const [u, v] of ways) key += ` ${u} ${v}`;
    for (const [[u, v], [toU, toV]] of spurs) key += `|${u} ${v} ${toU} ${toV}`;
    const own = known.get(key) ?? waysOn(ground);
    known.set(key, own);
    return own.map((way): Stroll => {
      const [first, last] = [way.line[0], way.line[way.line.length - 1]].map(([u, v]) => placeName(x + u, y + v));
      return { x, y, size: part?.size ?? 1, ends: [first, last], ...way };
    });
  });
}
