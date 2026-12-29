/**
 * Now and then a few birds cross the sky over the part of the map in view: gulls, crows in winter, and in autumn wild geese in a V. They
 * only decorate, need no land and touch none, and have random numbers of their own. Pure.
 */

import { createRng } from '../../core/prng';
import type { ScreenCoord } from '../../types/coordinates';
import { screenToTileRaw, tileToScreen } from '../IsoTransform';
import type { Turn } from '../turn';
import { shareOf, type SeasonNow } from '../visuals/style/seasons';
import type { BirdKind } from './birdShape';
import type { View } from './carTraffic';

/** Seconds before the first ones, and between two flocks. */
const FIRST = 5, PAUSE = 24, LONGER = 26;
/** Tiles per second. */
const SPEED: Record<BirdKind, number> = { gull: 1.5, goose: 1.9, crow: 1.4 };
/** Hours of the day in which birds fly. */
const [DAWN, DUSK] = [5.5, 20.5];
/** The way of all geese, in the tiles of core: from the side that a city opens on, across the picture and a little down. */
const SOUTH: ScreenCoord = { x: 0.97, y: -0.24 };
/** Px that a flock begins and ends outside the window. */
export const OUTSIDE = 110;

interface Bird { /** In tiles, ahead of the middle of the flock and to its right. */ along: number; right: number; /** Its place in the beat of its wings, 0..1. */ beat: number }

export interface Flock {
  kind: BirdKind;
  /** Its middle, as a point of core, and the way it flies there. */
  at: ScreenCoord;
  dir: ScreenCoord;
  birds: readonly Bird[];
  /** Seconds that it has flown. */
  age: number;
}

export class Birds {
  flock: Flock | null = null;
  private wait = FIRST;
  private readonly random = createRng(61);

  /** `seconds` at the pace of the game. */
  step(seconds: number, view: View, turn: Turn, { hour, season }: { hour: number; season: SeasonNow }): void {
    const { flock } = this;
    if (flock === null) {
      this.wait -= seconds;
      if (this.wait <= 0 && hour > DAWN && hour < DUSK) this.flock = this.start(view, turn, shareOf('autumn', season) > 0.5 ? 'goose' : shareOf('winter', season) > 0.5 ? 'crow' : 'gull');
      return;
    }
    flock.age += seconds;
    flock.at = { x: flock.at.x + flock.dir.x * SPEED[flock.kind] * seconds, y: flock.at.y + flock.dir.y * SPEED[flock.kind] * seconds };
    const [at, way] = [tileToScreen(turn.point(flock.at)), tileToScreen(turn.way(flock.dir))];
    const isOut = at.x < view.left - OUTSIDE || at.x > view.right + OUTSIDE || at.y < view.top - OUTSIDE || at.y > view.bottom + OUTSIDE;
    if (!isOut || way.x * (at.x - (view.left + view.right) / 2) + way.y * (at.y - (view.top + view.bottom) / 2) <= 0) return;
    this.flock = null;
    this.wait = PAUSE + LONGER * this.random();
  }

  private start(view: View, turn: Turn, kind: BirdKind): Flock {
    const { random } = this;
    const angle = random() * 2 * Math.PI;
    const dir = kind === 'goose' ? SOUTH : { x: Math.cos(angle), y: Math.sin(angle) };
    const way = tileToScreen(turn.way(dir)), long = Math.hypot(way.x, way.y), ahead = { x: way.x / long, y: way.y / long };
    const [wide, high] = [view.right - view.left, view.bottom - view.top];
    // Not quite over the middle, and from there straight back until it is out of sight.
    const aside = (random() - 0.5) * 0.5 * Math.min(wide, high);
    const over = { x: (view.left + view.right) / 2 - ahead.y * aside, y: (view.top + view.bottom) / 2 + ahead.x * aside };
    const room = (from: number, to: number, at: number, sign: number) => (sign > 0 ? at - from : to - at) + OUTSIDE;
    const back = Math.min(room(view.left, view.right, over.x, ahead.x) / Math.max(1e-6, Math.abs(ahead.x)), room(view.top, view.bottom, over.y, ahead.y) / Math.max(1e-6, Math.abs(ahead.y)));
    const at = turn.corePoint(screenToTileRaw(over.x - ahead.x * back, over.y - ahead.y * back));
    const birds = kind === 'goose' ? wedge(7 + Math.floor(random() * 4), random) : swarm(5 + Math.floor(random() * 4), random);
    return { kind, at, dir, birds, age: 0 };
  }
}

/** One in front and two arms behind it, the wings of each beating a little after those of the one before it. */
const wedge = (count: number, random: () => number): Bird[] => Array.from({ length: count }, (_, i) => {
  const [place, side] = [Math.ceil(i / 2), i % 2 ? 1 : -1];
  return { along: 1.3 - place * 0.66 + random() * 0.06, right: side * place * 0.6, beat: place * 0.13 + random() * 0.08 };
});

/** Loosely round the middle, and none close to another one. */
const swarm = (count: number, random: () => number): Bird[] => Array.from({ length: count }, (_, i) => {
  const [angle, far] = [i * 2.4, 0.5 * Math.sqrt(i) + random() * 0.12];
  return { along: 1.3 * far * Math.cos(angle), right: far * Math.sin(angle), beat: random() };
});

/** Every bird as a point of core, with its wings between -1, all the way down, and 1. */
export function flying({ kind, at, dir, birds, age }: Flock): (ScreenCoord & { beat: number })[] {
  return birds.map(({ along, right, beat }, i) => {
    // Geese keep their place, the others drift a little.
    const drift = kind === 'goose' ? 0.03 : 0.14;
    const [a, r] = [along + drift * Math.sin(age * 0.7 + i * 2), right + drift * Math.sin(age * 0.5 + i * 5)];
    // Gulls beat their wings for a while and glide.
    const effort = kind === 'gull' ? Math.min(1, Math.max(0, 0.5 + 1.6 * Math.sin(age * 1.1 + beat * 2 * Math.PI))) : 1;
    const wings = Math.sin(2 * Math.PI * (age * (kind === 'goose' ? 1.7 : 2.3) - beat));
    return { x: at.x + dir.x * a - dir.y * r, y: at.y + dir.y * a + dir.x * r, beat: effort * wings * 0.9 + (1 - effort) * 0.2 };
  });
}
