/**
 * Between which trees, benches and scenes of the parks the people are drawn. Pure.
 *
 * Each layer of people parts what is behind it from what is in front for the card, also with nobody on it. One between any two things
 * would double the draw calls of a view full of parks. So those share one who can: whoever walks far enough beside a thing may as well be drawn
 * before it as behind it.
 */

import type { ScreenCoord } from '../../types/coordinates';
import { depthOfFeet, type DepthOrder } from '../depthOrder';
import { tileToScreen } from '../IsoTransform';
import type { Turn } from '../turn';
import { pointOn, type Walker } from './footTraffic';

/** Something that stands among the buildings. `sides`: how far it reaches to the left and right on the screen; without them it is in everybody's way. */
export interface Thing { z: number; sides?: () => readonly [number, number] }
/** A place where people walk: across the screen, and from back to front. */
export interface Step { x: number; z: number }

/** To each side of a step: half a person, with a child or a dog that is led and the way to the next step. */
const BESIDE = 9;
/** Steps are only told apart by so many px. */
const COLUMN = 4;
const columnOf = (x: number): number => Math.floor(x / COLUMN);

/** On the ground, in tiles. */
const HALF_PERSON = 0.05;
/** So many tiles apart a way is asked for what stands beside it. */
const STEP_BETWEEN = 0.15;

/** The tile of the picture with somebody at the point `x`, `y` of it, on a way in a park. */
function tileInPark({ x, y }: ScreenCoord, { x: left, y: top, stroll }: Walker['piece'], turn: Turn): ScreenCoord {
  const { size, sight } = stroll!;
  const middle = turn.point({ x: left + size / 2, y: top + size / 2 });
  // What people walk round on the four tiles of a scene stands on the front one, and before it they are there too. To the side of it they stay behind the trees of their own tile.
  const isInFront = sight !== null && x + y > middle.x + middle.y && Math.abs(x - middle.x - y + middle.y) < Math.SQRT2 * (sight.near + HALF_PERSON);
  // Not over the line to the next tile where a way ends on it.
  const [own, front] = [{ x: x + (middle.x - x) * 1e-3, y: y + (middle.y - y) * 1e-3 }, middle].map((at) => ({ x: Math.floor(at.x), y: Math.floor(at.y) }));
  return isInFront ? { x: Math.max(own.x, front.x), y: Math.max(own.y, front.y) } : own;
}

/** Where somebody at this point of the picture is from back to front, among the trees and scenes. */
export function zInPark(at: ScreenCoord, way: Walker['piece'], turn: Turn, depth: DepthOrder): number {
  const tile = tileInPark(at, way, turn);
  return depth.zIndexAt(tile.x, tile.y) + depthOfFeet(tile, at);
}

/** All places on these ways where anybody can be. */
export function stepsOf(ways: readonly Walker['piece'][], turn: Turn, depth: DepthOrder): Step[] {
  /** From the tile of the way, because many have the same path. */
  const known = new Map<Walker['piece']['path'], { x: number; tile: ScreenCoord; z: number }[]>();
  return ways.flatMap((way) => {
    const { path } = way;
    const own = turn.tile(way);
    const left = tileToScreen(own).x;
    const count = Math.ceil(path.length / STEP_BETWEEN);
    const steps = known.get(path) ?? Array.from({ length: 2 * count + 2 }, (_, i) => {
      const { x, y } = pointOn(path, (path.length * (i >> 1)) / count, i % 2);
      const at = turn.point({ x: way.x + x, y: way.y + y });
      const tile = tileInPark(at, way, turn);
      return { x: tileToScreen(at).x - left, tile: { x: tile.x - own.x, y: tile.y - own.y }, z: depthOfFeet(tile, at) };
    });
    known.set(path, steps);
    return steps.map(({ x, tile, z }) => ({ x: left + x, z: depth.zIndexAt(own.x + tile.x, own.y + tile.y) + z }));
  });
}

export class ParkLayers {
  /** From back to front. */
  private zs: number[] = [];
  /** The z-index of the layer for those before so many of them. */
  private layerAt: number[] = [];

  /** The z-indices of all layers that are needed. */
  plan(things: readonly Thing[], steps: readonly Step[]): Set<number> {
    this.zs = [];
    this.layerAt = [];
    /** Those with one place, as a fir and its lights nearly have. */
    const at: Thing[][] = [];
    for (const thing of [...things].sort((a, b) => a.z - b.z)) {
      if (thing.z - this.zs[at.length - 1] < 1e-5) at[at.length - 1].push(thing);
      else {
        this.zs.push(thing.z);
        at.push([thing]);
      }
    }
    /** By place, the columns of the screen where anybody walks there. */
    const walked = new Map<number, Set<number>>();
    for (const { x, z } of steps) {
      const place = this.placeOf(z);
      const columns = walked.get(place) ?? new Set();
      walked.set(place, columns.add(columnOf(x)));
    }
    const meets = (place: number, columns: ReadonlySet<number>): boolean => at[place].some(({ sides }) => {
      if (!sides) return true;
      const [left, right] = sides();
      for (let column = columnOf(left - BESIDE); column <= columnOf(right + BESIDE); column++) if (columns.has(column)) return true;
      return false;
    });

    // Those who share a layer: where they walk, and the last of their places. Before the things from `most` on not all of them can be drawn.
    let columns = new Set<number>(), last = -1, most = Infinity;
    const close = () => {
      const place = Math.min(last, most);
      const behind = this.zs[place - 1] ?? (this.zs[place] ?? 1) - 1;
      const z = (behind + (this.zs[place] ?? behind + 1)) / 2;
      while (this.layerAt.length <= last) this.layerAt.push(z);
    };
    for (const [place, own] of [...walked].sort(([a], [b]) => a - b)) {
      if (last >= 0) for (let i = last; i < place && most === Infinity; i++) if (meets(i, columns)) most = i;
      let canJoin = true;
      for (let i = place - 1; i >= most && canJoin; i--) canJoin = !meets(i, own);
      if (!canJoin) {
        close();
        [columns, most] = [new Set(), Infinity];
      }
      for (const column of own) columns.add(column);
      last = place;
    }
    close();
    return new Set(this.layerAt);
  }

  /** The z-index of the layer for whoever is at `z`. */
  layerOf(z: number): number {
    return this.layerAt[Math.min(this.placeOf(z), this.layerAt.length - 1)] ?? z;
  }

  /** Before how many things. */
  private placeOf(z: number): number {
    let [from, to] = [0, this.zs.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (this.zs[middle] < z) from = middle + 1;
      else to = middle;
    }
    return from;
  }
}
