/** What a car looks like: a few boxes in the flat colours, shades and outline of the buildings, turned any way. */

import type { ScreenCoord } from '../../types/coordinates';
import { shadowBeside } from '../visuals/lighting';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { BUS } from '../visuals/style/buildingColors';
import { CAR_COLORS, CAR_GLASS } from '../visuals/style/sharedColors';
import { DARK_INK, SHADOW_COLOR } from '../visuals/style/tone';
import type { QuadWriter } from './quadWriter';

/** Lengths and widths are half of the whole, in tiles; heights in px. The patrol car at the police station is as big. */
interface CarKind {
  share: number;
  length: number;
  width: number;
  /** Back to front: from and to along the car (-1..1), bottom, top, and what it is. */
  boxes: readonly { from: number; to: number; bottom: number; top: number; paint: 'body' | 'glass' | 'load' | 'bus' }[];
}

const TIRE = 0x4a4048;
const LOAD = 0xfaf4e8;
const OUTLINE = DARK_INK;
const HEADLIGHT = 0xfff2c0;
const TAILLIGHT = 0xe25a45;

/** They have a light of their own. */
export const CAR_LAMPS: readonly number[] = [HEADLIGHT, TAILLIGHT];
export const CAR_SWATCHES: readonly number[] = [...CAR_COLORS, CAR_GLASS, TIRE, LOAD, OUTLINE, SHADOW_COLOR, BUS.body, BUS.roof, BUS.window, ...CAR_LAMPS];

export const CAR_KINDS: readonly CarKind[] = [
  {
    share: 6,
    length: 0.17,
    width: 0.082,
    boxes: [
      { from: -1, to: 1, bottom: 1, top: 4, paint: 'body' },
      { from: -0.7, to: 0.35, bottom: 4, top: 6.5, paint: 'glass' },
    ],
  },
  {
    share: 2,
    length: 0.18,
    width: 0.086,
    boxes: [
      { from: -1, to: 1, bottom: 1, top: 4.5, paint: 'body' },
      { from: -0.95, to: 0.6, bottom: 4.5, top: 8, paint: 'glass' },
    ],
  },
  {
    share: 1,
    length: 0.22,
    width: 0.092,
    boxes: [
      { from: -1, to: 0.35, bottom: 1.5, top: 10.5, paint: 'load' },
      { from: 0.42, to: 1, bottom: 1.5, top: 7.5, paint: 'body' },
    ],
  },
  // As wide as the van and hardly longer, because all of them keep one distance and turn round in one circle.
  { share: 0, length: 0.23, width: 0.092, boxes: [{ from: -1, to: 1, bottom: 1.5, top: 12, paint: 'bus' }] },
];
export const BUS_KIND = CAR_KINDS.length - 1;
/** Of its windows: how many along a side, and from where to where in px. */
const PANES = { count: 4, bottom: 6, top: 10.2 } as const;

/** A car on the ground: `x`, `y` in tiles of the map, `dir` a unit vector, `lift`, `pitch` and `roll` in px (per tile). */
export interface CarPose {
  x: number;
  y: number;
  dir: ScreenCoord;
  /** Height of the ground under its middle, and its rise forwards and to the right. */
  lift: number;
  pitch: number;
  roll: number;
}

/**
 * The light on a wall by the way it faces, from 0.74 on the left to 1 on the right. The mesh only multiplies colours with it,
 * so this is no `LIGHT.left`: `inShade` takes that number and leaves paint about three quarters as light.
 */
export const wallShade = (nx: number, ny: number): number => 0.74 + 0.26 * Math.min(1, Math.max(0, (nx - ny + 1) / 2));

export function drawCar(out: QuadWriter, kind: number, color: number, pose: CarPose, opacity: number): void {
  const { length, width, boxes } = CAR_KINDS[kind];
  const { dir } = pose;
  const at = (along: number, right: number, z: number) =>
    fracToLocal(
      pose.x + dir.x * along - dir.y * right,
      pose.y + dir.y * along + dir.x * right,
      pose.lift + pose.pitch * along + pose.roll * right + z,
    );
  // Which end and which long side face the viewer, and how bright they are.
  const front = dir.x + dir.y >= 0 ? 1 : -1;
  const side = dir.x - dir.y >= 0 ? 1 : -1;
  const endShade = wallShade(dir.x * front, dir.y * front);
  const sideShade = wallShade(-dir.y * side, dir.x * side);

  const box = (a0: number, a1: number, w: number, z0: number, z1: number, walls: number, roof: number, solid = opacity) => {
    const end = front === 1 ? a1 : a0;
    const long = w * side;
    out.quad([at(end, -w, z1), at(end, w, z1), at(end, w, z0), at(end, -w, z0)], walls, endShade, solid);
    out.quad([at(a0, long, z1), at(a1, long, z1), at(a1, long, z0), at(a0, long, z0)], walls, sideShade, solid);
    out.quad([at(a0, -w, z1), at(a1, -w, z1), at(a1, w, z1), at(a0, w, z1)], roof, 1, solid);
  };

  const shadow = [at(-length, -width, 0), at(length, -width, 0), at(length, width, 0), at(-length, width, 0)];
  const { dx, dy } = shadowBeside(2.4);
  out.quad(shadow.map(({ x, y }) => ({ x: x + dx, y: y + dy })), SHADOW_COLOR, 1, 0.35 * opacity);

  // What is farther from the viewer first.
  const ordered = front === 1 || boxes.length === 1 || boxes[1].bottom > boxes[0].bottom ? boxes : [...boxes].reverse();
  for (const { from, to, bottom, top, paint } of ordered) {
    const [a0, a1] = [from * length, to * length];
    const w = paint === 'glass' ? width * 0.84 : width;
    box(a0 - 0.012, a1 + 0.012, w + 0.012, bottom - 0.6, top + 0.6, OUTLINE, OUTLINE, 0.55 * opacity ** 3);
    if (paint !== 'glass') box(a0, a1, w * 0.96, 0, bottom, TIRE, TIRE);
    const walls = paint === 'body' ? color : paint === 'load' ? LOAD : paint === 'bus' ? BUS.body : CAR_GLASS;
    box(a0, a1, w, bottom, top, walls, paint === 'glass' ? color : paint === 'bus' ? BUS.roof : walls);
    if (paint !== 'bus') continue;
    const pane = (points: ScreenCoord[], shade: number) => out.quad(points, BUS.window, shade, opacity);
    for (let i = 0; i < PANES.count; i++) {
      const [p0, p1] = [0.08, 0.92].map((part) => a0 + ((a1 - a0) * (i + part)) / PANES.count);
      pane([at(p0, w * side, PANES.top), at(p1, w * side, PANES.top), at(p1, w * side, PANES.bottom), at(p0, w * side, PANES.bottom)], sideShade);
    }
    const end = length * front;
    pane([at(end, -w * 0.86, PANES.top), at(end, w * 0.86, PANES.top), at(end, w * 0.86, PANES.bottom - 1), at(end, -w * 0.86, PANES.bottom - 1)], endShade);
  }

  const end = length * front;
  const lamp = front === 1 ? HEADLIGHT : TAILLIGHT;
  for (const right of [-0.72, 0.72]) {
    const [r0, r1] = [(right - 0.2) * width, (right + 0.2) * width];
    out.quad([at(end, r0, 3.4), at(end, r1, 3.4), at(end, r1, 2), at(end, r0, 2)], lamp, 1, opacity);
  }
}
