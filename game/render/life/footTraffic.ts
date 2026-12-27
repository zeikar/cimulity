/**
 * Where the people in the streets are. They only decorate, as the cars do: nothing in the simulation knows them, nobody is counted,
 * and they have random numbers of their own. All in the tiles of core; `carTraffic.ts` tells how the cars wait for them.
 *
 * A road tile has one piece of pavement between each of its arms and the next one round to the right: round the corner of a block,
 * along its side, round the outside of a bend or round the end of a street. So whoever walks on goes round a block, and gets to
 * another one only over a crossing that is drawn.
 */

import type { World } from '../../core/World';
import type { Building } from '../../core/Building';
import { hasPowerBeside, isBuildingPowered } from '../../core/PowerMap';
import { isPowerPlant, structureFootprintSize, type StructureType } from '../../core/StructureMap';
import { TileType } from '../../core/Tile';
import { createRng } from '../../core/prng';
import type { ScreenCoord } from '../../types/coordinates';
import { tileToScreen } from '../IsoTransform';
import { roadAutoTile } from '../roadAutoTile';
import { endlessHeights } from '../terrain/tileCornerHeights';
import type { Turn } from '../turn';
import { MAX_TERRAIN_LIFT_PX } from '../viewportCulling';
import { CROSSING, bridges, hasCrossing, isDevelopedLand, isPaved } from '../visuals/polygon/roadDrawing';
import type { View } from './carTraffic';
import { clamp01 } from './quadWriter';
import { CHILDREN, GROWN_UPS, type Look } from './walkerShape';

/** What people need to know about the city. Every question may be asked about tiles outside the map. */
export interface Pavements {
  width: number;
  height: number;
  isRoad(x: number, y: number): boolean;
  isPaved(x: number, y: number): boolean;
  /** People on the pavement beside this tile by day. Null where everybody turns back: a building that is abandoned or has no power. */
  appeal(x: number, y: number): number | null;
}

type Side = 0 | 1 | 2 | 3;
const STEP = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }] as const;
const turnedBy = (side: number, quarters: number) => ((side + quarters) % 4) as Side;

/** From the outer edge of the pavement, in tiles: between what stands there and the kerb. */
export const WALK = { from: 0.148, to: 0.183 } as const;

// ---- how many ----

const HOMES = [0.5, 0.6, 0.65] as const;
const SHOPS = 1;
const WORK = 0.2;
const PLACES: Partial<Record<StructureType, number>> = { park: 0.7, central_station: 1.3, school: 0.5, hospital: 0.4, botanical_garden: 0.9, sky_tower: 1, water_tower: 0, power_plant: 0.1 };
const OTHER_PLACE = 0.25;
/** Of what lies round the tile, but not beside this pavement. */
const ACROSS = 0.08;
/** So many people in the window look lively. Above that, four times as many who should be there are only twice as many shown: most of a big city is behind its towers, and each of them costs time in every frame. */
const LIVELY = 300;

/** Of the people by day, how many are out at an hour and with this share of snow. */
export function peopleOut(hour: number, snow: number): number {
  // The clock can stand at 22.4, see dayClock.ts.
  const table = [[0, 0.06], [5, 0.06], [7.2, 1], [19.4, 1], [21.2, 0.7], [22.4, 0.12], [24, 0.06]];
  const next = Math.max(1, table.findIndex(([at]) => at > hour));
  const [[h0, n0], [h1, n1]] = [table[next - 1], table[next]];
  return (n0 + ((n1 - n0) * (hour - h0)) / (h1 - h0)) * (1 - 0.35 * snow);
}

const appealOf = ({ type, density }: Building): number => (type === 'residential' ? HOMES[density] : type === 'commercial' ? SHOPS : WORK);

export function pavementsOf(world: World): Pavements {
  const map = world.getMap();
  const power = world.getPowerMap();
  const structures = world.getStructureMap();
  const buildings = map.getBuildings();
  const heightAt = endlessHeights(world.getTerrain());
  const isRoad = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD;
  const isDeveloped = (x: number, y: number) => {
    const type = map.getTile(x, y)?.type;
    return type !== undefined && isDevelopedLand(type);
  };
  return {
    width: map.getWidth(),
    height: map.getHeight(),
    isRoad,
    isPaved: (x, y) => {
      const isRoadAt = (dx: number, dy: number) => isRoad(x + dx, y + dy);
      return isPaved(isRoadAt, (dx, dy) => isDeveloped(x + dx, y + dy), 0, 0, bridges(isRoadAt, (dx, dy) => heightAt(x + dx, y + dy)));
    },
    appeal: (x, y) => {
      const building = buildings.getBuildingAt(x, y);
      if (building !== null) return building.abandoned || !isBuildingPowered(building, power) ? null : appealOf(building);
      const structure = structures.getStructureAt(x, y);
      if (structure === null) return 0;
      const isLit = isPowerPlant(structure.type) || hasPowerBeside(power, { ...structure.anchor, ...structureFootprintSize(structure.type) });
      // Nobody needs light in a park.
      return isLit || structure.type === 'park' ? PLACES[structure.type] ?? OTHER_PLACE : null;
    },
  };
}

// ---- ways along the pieces of a tile ----

/** Points at both edges of the way, and the distance of each pair from the first along the middle. */
interface Path { inner: ScreenCoord[]; outer: ScreenCoord[]; at: number[]; length: number }

/** From the north arm to the one `quarters` further to the right, `inset` from the outer edge. */
function pointsTo(quarters: number, diagonal: boolean, inset: number): ScreenCoord[] {
  const arc = (cx: number, cy: number, r: number, from: number, to: number, steps: number) => Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  });
  const start = { x: 1 - inset, y: 0 };
  switch (quarters) {
    case 1: return diagonal ? [start, { x: 1, y: inset }] : arc(1, 0, inset, Math.PI, Math.PI / 2, 6);
    case 2: return [start, { x: 1 - inset, y: 1 }];
    case 3: return diagonal ? [start, { x: 0, y: 1 - inset }] : arc(0, 0, 1 - inset, 0, Math.PI / 2, 10);
    default: return [start, ...arc(0.5, 0.5, 0.5 - inset, 0, Math.PI, 12), { x: inset, y: 0 }];
  }
}

function buildPath(from: number, quarters: number, diagonal: boolean): Path {
  const turned = (point: ScreenCoord) => {
    let { x, y } = point;
    for (let i = 0; i < from; i++) [x, y] = [1 - y, x];
    return { x, y };
  };
  const [outer, inner] = [WALK.from, WALK.to].map((inset) => pointsTo(quarters, diagonal, inset).map(turned));
  const at = [0];
  for (let i = 1; i < outer.length; i++) {
    const long = (points: ScreenCoord[]) => Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    at.push(at[i - 1] + (long(outer) + long(inner)) / 2);
  }
  return { inner, outer, at, length: at[at.length - 1] };
}

const PATHS = [false, true].map((diagonal) => [0, 1, 2, 3].map((from) => [0, 1, 2, 3].map((quarters) => buildPath(from, quarters, diagonal))));

/** `lane`: 0 at the kerb, 1 at the outer edge. */
function pointOn({ inner, outer, at }: Path, distance: number, lane: number): ScreenCoord {
  let i = 1;
  while (i < at.length - 1 && at[i] < distance) i++;
  const t = (distance - at[i - 1]) / (at[i] - at[i - 1]);
  const along = (points: ScreenCoord[], axis: 'x' | 'y') => points[i - 1][axis] + (points[i][axis] - points[i - 1][axis]) * t;
  return { x: along(inner, 'x') * (1 - lane) + along(outer, 'x') * lane, y: along(inner, 'y') * (1 - lane) + along(outer, 'y') * lane };
}

/** The pavement between the arm at `from` and the next one to the right, which is at `to`. */
interface Piece {
  x: number;
  y: number;
  from: Side;
  to: Side;
  path: Path;
  /** People by day. */
  share: number;
  /** The junction with a crossing before it is at this side; only on straight tiles. */
  crossing: Side | null;
  /** On the screen, and there for each side from which the city is seen. */
  middle: ScreenCoord;
  inView: boolean;
}

function planPieces(streets: Pavements): Map<number, Piece> {
  const pieces = new Map<number, Piece>();
  const { width, height } = streets;
  const appeals = Float32Array.from({ length: width * height }, (_, i) => streets.appeal(i % width, Math.floor(i / width)) ?? -1);
  const appealAt = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : appeals[y * width + x]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!streets.isRoad(x, y)) continue;
      let around = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) around += Math.max(0, appealAt(x + dx, y + dy));
      if (around === 0 || !streets.isPaved(x, y)) continue;
      const isRoadAt = (dx: number, dy: number) => streets.isRoad(x + dx, y + dy);
      const { kind } = roadAutoTile(isRoadAt);
      const arms = ([0, 1, 2, 3] as const).filter((side) => isRoadAt(STEP[side].x, STEP[side].y));
      const crossing = kind !== 'straight' ? null : arms.find((side) => hasCrossing((dx, dy) => ({ x: x + dx, y: y + dy }), side, isRoadAt)) ?? null;
      arms.forEach((from, i) => {
        const to = arms[(i + 1) % arms.length];
        const quarters = (to - from + 4) % 4;
        const beside = [];
        for (let q = 1; q < (quarters || 4); q++) beside.push(appealAt(x + STEP[turnedBy(from, q)].x, y + STEP[turnedBy(from, q)].y));
        if (quarters === 1) beside.push(appealAt(x + STEP[from].x + STEP[to].x, y + STEP[from].y + STEP[to].y));
        if (beside.some((appeal) => appeal < 0)) return;
        const share = Math.min(1.5, beside.reduce((sum, appeal) => sum + appeal, 0) * (quarters === 1 ? 0.3 : 1) + ACROSS * around);
        const path = PATHS[kind === 'diagonal' ? 1 : 0][from][quarters];
        pieces.set((y * width + x) * 4 + from, { x, y, from, to, path, share, crossing, middle: { x: 0, y: 0 }, inView: false });
      });
    }
  }
  return pieces;
}

// ---- the people ----

export interface Walker {
  piece: Piece;
  /** Along the piece, from its beginning. */
  done: number;
  /** To the right round the tile, from the beginning of the piece to its end. */
  forward: boolean;
  lane: number;
  /** In tiles per second. */
  pace: number;
  /** Distance come in all, by which the legs move. */
  walked: number;
  /** On the way to the other side of the road, or waiting for the cars before it. `over`: 0..1 of the way. */
  crossing: { to: Piece; over: number; isWalking: boolean } | null;
  waited: number;
  /** Seconds until the end of the way. */
  left: number;
  age: number;
  /** Seconds since they began to fade away, 0 before. */
  leaving: number;
  look: Look;
  /** A child by the hand, or a dog by the place of its colour. It is led like the rear axle of a car. */
  led: Look | number | null;
  /** In tiles of the map. */
  at: ScreenCoord;
  ledAt: ScreenCoord;
  /** The way they look, a unit vector. */
  dir: ScreenCoord;
  /** Before this place of a crossing piece they have decided already. */
  asked: boolean;
}

const LED_DISTANCE = 0.1;
const FADE_SECONDS = 0.7;
const MARGIN = 40;
/** Before the end of a pavement, which is round. */
const TURN_BACK = 0.08;
/** Where on the stripes they go, from the edge of the tile. */
const OVER = (CROSSING.from + CROSSING.to) / 2;
const CROSS_CHANCE = 0.4;
const PATIENCE = 5;
/** On a crossing people hurry. */
const HURRY = 1.35;

export class FootTraffic {
  readonly walkers: Walker[] = [];
  private pieces = new Map<number, Piece>();
  private inView: Piece[] = [];
  private wanted = 0;
  private width = 0;
  private turn: Turn | null = null;
  private seen: View | null = null;
  private readonly random: () => number;
  private readonly crossed = new Set<number>();

  constructor(seed = 1) {
    this.random = createRng(seed);
  }

  /** The city has changed. What is new now fills slowly, as nobody steps out of a wall. Who stands where nobody can walk now fades away there. */
  plan(streets: Pavements): void {
    const before = this.pieces;
    this.width = streets.width;
    this.pieces = planPieces(streets);
    for (const [key, piece] of this.pieces) piece.inView = before.get(key)?.inView ?? this.seen !== null;
    for (const walker of this.walkers) {
      const { piece, crossing } = walker;
      const [now, to] = [this.pieceAt(piece, piece.from), crossing && this.pieceAt(crossing.to, crossing.to.from)];
      if (now?.path !== piece.path || (crossing && (!to || now.crossing !== piece.crossing))) walker.leaving ||= 1e-3;
      else {
        walker.piece = now;
        if (crossing) crossing.to = to!;
      }
    }
    this.turn = null;
  }

  /** `out`: share of the people by day who are out now. `isClear`: no car is on this crossing or too near to stop before it. */
  step(seconds: number, view: View, turn: Turn, out: number, isClear: (x: number, y: number, side: number) => boolean = () => true): void {
    const fresh = this.look(view, turn);
    const wanted = this.wanted * out;
    const share = out * Math.min(1, Math.sqrt(LIVELY / Math.max(1, wanted)));
    // What just came into view has its people already.
    for (const piece of fresh) {
      for (let n = piece.share * share; n > 0; n--) if (this.random() < n) this.add(piece, false);
    }
    const isGone = ({ piece, leaving }: Walker) => !piece.inView || leaving > FADE_SECONDS || (seconds === 0 && this.pieceAt(piece, piece.from) !== piece);
    if (seconds > 0) {
      let going = 0;
      for (const { leaving } of this.walkers) if (leaving > 0) going++;
      const missing = this.wanted * share - (this.walkers.length - going);
      for (let n = Math.abs(missing) * Math.min(1, seconds / 2); n > 0; n--) {
        if (this.random() >= n) continue;
        if (missing > 0) this.add(this.pick(), true);
        else this.walkers[Math.floor(this.random() * this.walkers.length)].left = 0;
      }
      for (const walker of this.walkers) this.walk(walker, seconds, isClear);
    }
    if (this.walkers.some(isGone)) this.walkers.splice(0, this.walkers.length, ...this.walkers.filter((walker) => !isGone(walker)));
    this.crossed.clear();
    for (const { crossing, piece } of this.walkers) if (crossing?.isWalking) this.crossed.add((piece.y * this.width + piece.x) * 4 + piece.crossing!);
  }

  /** Is anybody on the crossing at this side of the tile? */
  isCrossed(x: number, y: number, side: number): boolean {
    return this.crossed.has((y * this.width + x) * 4 + side);
  }

  /** Is anybody on the piece of pavement along this side of the tile, where no road is? */
  isOnPavement(x: number, y: number, side: number): boolean {
    return this.walkers.some(({ piece }) => piece.x === x && piece.y === y && (side - piece.from + 4) % 4 < ((piece.to - piece.from + 4) % 4 || 4));
  }

  /** What came into view with this step. */
  private look(view: View, turn: Turn): Piece[] {
    if (turn === this.turn && this.seen && view.left === this.seen.left && view.top === this.seen.top && view.right === this.seen.right && view.bottom === this.seen.bottom) return [];
    if (turn !== this.turn) for (const piece of this.pieces.values()) piece.middle = tileToScreen(turn.point({ x: piece.x + 0.5, y: piece.y + 0.5 }));
    this.turn = turn;
    this.seen = view;
    const fresh: Piece[] = [];
    this.inView = [];
    this.wanted = 0;
    for (const piece of this.pieces.values()) {
      const { x, y } = piece.middle;
      const was = piece.inView;
      piece.inView = x > view.left - MARGIN && x < view.right + MARGIN && y > view.top - MARGIN && y < view.bottom + MARGIN + MAX_TERRAIN_LIFT_PX;
      if (!piece.inView) continue;
      this.inView.push(piece);
      this.wanted += piece.share;
      if (!was) fresh.push(piece);
    }
    return fresh;
  }

  private pieceAt({ x, y }: { x: number; y: number }, from: number): Piece | undefined {
    return x < 0 || y < 0 || x >= this.width ? undefined : this.pieces.get((y * this.width + x) * 4 + from);
  }

  private pick(): Piece {
    let rest = this.random() * this.wanted;
    return this.inView.find(({ share }) => (rest -= share) < 0) ?? this.inView[0];
  }

  private add(piece: Piece, fades: boolean): void {
    const { random } = this;
    const { length } = piece.path;
    const led = random();
    const one = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    const isChild = random() < 0.12;
    const walker: Walker = {
      piece,
      done: TURN_BACK + random() * (length - 2 * TURN_BACK),
      forward: random() < 0.5,
      lane: random(),
      pace: 0.17 + random() * 0.08,
      walked: random(),
      crossing: null, waited: 0, asked: false,
      left: 30 + random() * 80,
      age: fades ? 0 : FADE_SECONDS,
      leaving: 0,
      look: one(isChild ? CHILDREN : GROWN_UPS),
      led: isChild ? null : led < 0.1 ? one(CHILDREN) : led < 0.17 ? Math.floor(random() * 3) : null,
      at: { x: 0, y: 0 }, ledAt: { x: 0, y: 0 }, dir: { x: 0, y: 0 },
    };
    this.place(walker);
    // Behind them, or it would turn round in the first steps.
    const { x, y } = pointOn(piece.path, walker.done + (walker.forward ? -0.01 : 0.01), walker.lane);
    const [dx, dy] = [walker.at.x - piece.x - x, walker.at.y - piece.y - y].map((d) => d / 0.01);
    walker.dir = { x: dx, y: dy };
    walker.ledAt = { x: walker.at.x - dx * LED_DISTANCE, y: walker.at.y - dy * LED_DISTANCE };
    this.walkers.push(walker);
  }

  private walk(walker: Walker, seconds: number, isClear: (x: number, y: number, side: number) => boolean): void {
    walker.age += seconds;
    walker.left -= seconds;
    if (walker.leaving > 0) {
      walker.leaving += seconds;
      return;
    }
    const { crossing, piece } = walker;
    // Nobody vanishes in the middle of the road.
    if (walker.left <= 0 && !crossing) walker.leaving = seconds;
    const before = walker.at;
    if (crossing?.isWalking) {
      const width = 1 - WALK.from - WALK.to;
      crossing.over += (walker.pace * HURRY * seconds) / width;
      if (crossing.over >= 1) {
        const { to } = crossing;
        walker.piece = to;
        // Pieces of a straight tile run against each other.
        walker.done = to.path.length - walker.done;
        walker.crossing = null;
        walker.forward = this.random() < 0.5;
      }
    } else if (crossing) {
      walker.waited += seconds;
      if (walker.waited > PATIENCE) walker.crossing = null;
      else crossing.isWalking = isClear(piece.x, piece.y, piece.crossing!);
      if (walker.crossing) return;
    } else this.goOn(walker, walker.pace * seconds);
    this.place(walker);
    const [dx, dy] = [walker.at.x - before.x, walker.at.y - before.y];
    const way = Math.hypot(dx, dy);
    if (way < 1e-6) return;
    walker.walked += way;
    walker.dir = { x: dx / way, y: dy / way };
    const [lx, ly] = [walker.at.x - walker.ledAt.x, walker.at.y - walker.ledAt.y];
    const pull = Math.min(1, LED_DISTANCE / Math.max(1e-6, Math.hypot(lx, ly)));
    walker.ledAt = { x: walker.at.x - lx * pull, y: walker.at.y - ly * pull };
  }

  private goOn(walker: Walker, way: number): void {
    const { piece, forward } = walker;
    const { length } = piece.path;
    walker.done += forward ? way : -way;
    if (piece.crossing !== null) {
      const place = piece.from === piece.crossing ? OVER : length - OVER;
      const isPast = (forward ? walker.done - place : place - walker.done) > -1e-6;
      if (!isPast) walker.asked = false;
      else if (!walker.asked) {
        walker.asked = true;
        const to = this.pieceAt(piece, piece.to);
        // Not one who began beyond it.
        if (to && Math.abs(walker.done - place) <= way + 1e-6 && this.random() < CROSS_CHANCE) {
          walker.crossing = { to, over: 0, isWalking: false };
          walker.waited = 0;
          // Looks over the road.
          walker.dir = { x: -STEP[turnedBy(piece.from, 1)].x, y: -STEP[turnedBy(piece.from, 1)].y };
          return;
        }
      }
    }
    const left = forward ? length - walker.done : walker.done;
    if (left > TURN_BACK) return;
    const side = forward ? piece.to : piece.from;
    const tile = { x: piece.x + STEP[side].x, y: piece.y + STEP[side].y };
    const next = forward ? this.pieceAt(tile, turnedBy(side, 2)) : this.pieceBefore(tile, turnedBy(side, 2));
    if (!next) walker.forward = !forward;
    else if (left <= 0) {
      // Back to where more is going on, or the crowd before the shops would be gone after a while.
      if (this.random() * piece.share > next.share && this.random() < 0.5) {
        walker.forward = !forward;
        walker.done = forward ? length : 0;
        return;
      }
      walker.piece = next;
      walker.done = forward ? -left : next.path.length + left;
      walker.asked = false;
    }
  }

  /** The piece that ends at an arm. */
  private pieceBefore(tile: { x: number; y: number }, to: Side): Piece | undefined {
    for (const quarters of [3, 2, 1, 0]) {
      const piece = this.pieceAt(tile, turnedBy(to, quarters));
      if (piece?.to === to) return piece;
    }
    return undefined;
  }

  private place(walker: Walker): void {
    const { piece, done, lane, crossing } = walker;
    let { x, y } = pointOn(piece.path, done, lane);
    if (crossing) {
      const there = pointOn(crossing.to.path, crossing.to.path.length - done, lane);
      x += (there.x - x) * crossing.over;
      y += (there.y - y) * crossing.over;
    }
    walker.at = { x: piece.x + x, y: piece.y + y };
  }
}

/** 0..1: people fade in where they begin and out where they end, or where the player takes their street. */
export const walkerOpacity = ({ age, leaving }: Walker): number => clamp01(Math.min(age, FADE_SECONDS - leaving) / FADE_SECONDS);
