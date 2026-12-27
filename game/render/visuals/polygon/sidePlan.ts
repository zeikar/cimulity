/**
 * Of a building with four different sides, which does not turn towards the viewer: a turn of the map walks round it. It is planned
 * in its own tiles, 0..`size` both ways, with the front at y = `size`. Pure.
 */

import { SIDES, type PictureSide } from '@/game/render/streetSides';
import type { Axis, Wall, Walls } from './buildingKit';
import { fracToLocal, type FracRect, type Point } from './massingGeometry';

/** Tiles along each side of all but the airport. */
export const SQUARE = 3;

export type PlanSide = 'front' | 'left' | 'back' | 'right';
/** As SIDES: the order in which a quarter turn takes each to the place of the next one. */
export const PLAN_SIDES: readonly PlanSide[] = ['front', 'left', 'back', 'right'];

export const rect = (x0: number, y0: number, x1: number, y1: number): FracRect => ({ x0, y0, x1, y1 });

/** From the plan of such a building to the picture. */
export class Plan {
  private readonly quarters: number;
  private readonly middle: number;

  constructor(front: PictureSide, size = SQUARE) {
    this.quarters = SIDES.indexOf(front);
    this.middle = size / 2;
  }

  at(x: number, y: number): [number, number] {
    let [dx, dy] = [x - this.middle, y - this.middle];
    for (let i = 0; i < this.quarters; i++) [dx, dy] = [-dy, dx];
    return [this.middle + dx, this.middle + dy];
  }

  rect({ x0, y0, x1, y1 }: FracRect): FracRect {
    const [[ax, ay], [bx, by]] = [this.at(x0, y0), this.at(x1, y1)];
    return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
  }

  axis(axis: Axis): Axis {
    return this.quarters % 2 === 0 ? axis : axis === 'x' ? 'y' : 'x';
  }

  point(x: number, y: number, z: number): Point {
    return fracToLocal(...this.at(x, y), z);
  }

  /** The wall on this side, or null if it looks away from the viewer. */
  wall({ sw, se }: Walls, side: PlanSide): Wall | null {
    const seen = SIDES[(PLAN_SIDES.indexOf(side) + this.quarters) % 4];
    return seen === 'SW' ? sw : seen === 'SE' ? se : null;
  }

  /** For `onRound`: the angle at which this side of a round body is seen, or null behind it. */
  angle(side: PlanSide): number | null {
    const seen = SIDES[(PLAN_SIDES.indexOf(side) + this.quarters) % 4];
    return seen === 'SW' ? 0.75 : seen === 'SE' ? 0.25 : null;
  }
}

/** `on`: the ground it stands on, in the plan, that no other part shares. Of a flat one beside the round dome only a part. */
export interface Part { on: FracRect; draw: () => void }

/** Back parts first. One is behind another if it ends where the other begins, or before; side by side on the screen they may come in any order. */
export function paint(plan: Plan, parts: readonly Part[]): void {
  const left = parts.map(({ on, draw }) => ({ on: plan.rect(on), draw }));
  const ends = (a: FracRect, b: FracRect, axis: Axis) => (axis === 'x' ? a.x1 <= b.x0 + 1e-6 : a.y1 <= b.y0 + 1e-6);
  const isBehind = (a: FracRect, b: FracRect) => (ends(a, b, 'x') || ends(a, b, 'y')) && !ends(b, a, 'x') && !ends(b, a, 'y');
  while (left.length > 0) {
    const next = left.findIndex(({ on }) => !left.some((other) => isBehind(other.on, on)));
    left.splice(Math.max(0, next), 1)[0].draw();
  }
}
