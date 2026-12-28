/** What a sailing boat looks like: a hull, two sails and someone at the tiller, in the clear colours, shades and outline of the cars. */

import type { ScreenCoord } from '../../types/coordinates';
import { shadowBeside } from '../visuals/lighting';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { FOAM } from '../visuals/style/groundColors';
import { CAR_COLORS, WOOD } from '../visuals/style/sharedColors';
import { DARK_INK, SHADOW_COLOR } from '../visuals/style/tone';
import type { BoatPlace } from './boatTrips';
import { wallShade } from './carShape';
import type { QuadWriter } from './quadWriter';
import { HAIRS, SKINS } from './walkerShape';

const [WHITE, RED, BLUE, YELLOW, TEAL] = CAR_COLORS;
const [SKIN, HAIR] = [SKINS[1], HAIRS[2]];
/** Hull, and jib. */
export const PAINTS = [[RED, WHITE], [WHITE, RED], [BLUE, YELLOW], [TEAL, WHITE], [WHITE, BLUE]] as const;

export const BOAT_SWATCHES: readonly number[] = [WHITE, RED, BLUE, YELLOW, TEAL, SKIN, HAIR, WOOD, FOAM, DARK_INK, SHADOW_COLOR];

/** Lengths in tiles, heights in px. */
const LENGTH = 0.3;
const WIDTH = 0.085;
const RIM = 3.6;
const MAST = { along: 0.05, top: 23 };
const BOOM = { length: 0.29, height: 6 };
/** At the water the hull is so much narrower and shorter. */
const KEEL = 0.8;
const LINE = 0.55;
/** From the bow round the left side to the stern: along the boat, and half of its width there. */
const PLAN = [[1, 0], [0.45, 0.8], [-0.2, 1], [-1, 0.72]] as const;

/** Beside its middle and how strong the foam is there: a bright line on each side and little between them. */
const WAKE = [[-1, 0], [-0.72, 1], [-0.3, 0.25], [0.3, 0.25], [0.72, 1], [1, 0]] as const;
const WAKE_STEP = 0.16;
const WAKE_STEPS = 9;

/** `place`: where the boat is, or the water some tiles behind it, in the tiles of the picture. `wind`: the way it blows there. `paint`: any whole number. */
export function drawBoat(out: QuadWriter, place: (behind: number) => BoatPlace, wind: ScreenCoord, paint: number, opacity: number): void {
  drawWake(out, place, opacity, LENGTH * 0.4, 0.07);
  const { x, y, dir } = place(0);
  // The sails stand out to the side away from the wind and the boat leans there, less and less until it turns through the wind.
  const lee = dir.x * wind.y - dir.y * wind.x;
  const at = (along: number, right: number, z: number): ScreenCoord => {
    const beside = right + z * 0.0025 * lee;
    return fracToLocal(x + dir.x * along - dir.y * beside, y + dir.y * along + dir.x * beside, z);
  };
  const [hull, jib] = PAINTS[paint % PAINTS.length];

  const plan = (wide: number, z: number, scale = 1) => {
    const side = (sign: number) => PLAN.map(([along, half]) => at((along * LENGTH + Math.sign(along) * wide) * scale, sign * (half * WIDTH + wide) * scale, z));
    return { left: side(-1), right: side(1) };
  };
  const deck = (wide: number, z: number, paint: number, solid: number) => {
    const { left, right } = plan(wide, z);
    for (let i = 1; i < PLAN.length; i++) out.quad([left[i - 1], left[i], right[i], right[i - 1]], paint, 1, solid);
  };
  const walls = (wide: number, low: number, high: number, paint: number, solid: number) => {
    const [top, foot] = [plan(wide, high), plan(wide, low, KEEL)];
    /** `ahead` and `right`: the way it faces, on the boat. */
    const wall = (p: ScreenCoord, q: ScreenCoord, r: ScreenCoord, s: ScreenCoord, ahead: number, right: number) => {
      const long = Math.hypot(ahead, right);
      const [nx, ny] = [(dir.x * ahead - dir.y * right) / long, (dir.y * ahead + dir.x * right) / long];
      if (nx + ny > 0) out.quad([p, q, r, s], paint, wallShade(nx, ny), solid);
    };
    const last = PLAN.length - 1;
    wall(top.left[last], top.right[last], foot.right[last], foot.left[last], -1, 0);
    for (let i = 1; i <= last; i++) {
      const [ahead, right] = [(PLAN[i][1] - PLAN[i - 1][1]) * WIDTH, (PLAN[i - 1][0] - PLAN[i][0]) * LENGTH];
      wall(top.left[i], top.left[i - 1], foot.left[i - 1], foot.left[i], ahead, -right);
      wall(top.right[i], top.right[i - 1], foot.right[i - 1], foot.right[i], ahead, right);
    }
  };

  const shadow = plan(0, 0);
  const { dx, dy } = shadowBeside(3);
  for (let i = 1; i < PLAN.length; i++) {
    const quad = [shadow.left[i - 1], shadow.left[i], shadow.right[i], shadow.right[i - 1]];
    out.quad(quad.map((p) => ({ x: p.x + dx, y: p.y + dy })), SHADOW_COLOR, 1, 0.22 * opacity);
  }
  const lined = LINE * opacity ** 3;
  walls(0.014, -0.6, RIM + 0.5, DARK_INK, lined);
  deck(0.014, RIM + 0.5, DARK_INK, lined);
  walls(0, 0, RIM, hull, opacity);
  deck(0, RIM, hull, opacity);
  // Inside the rim.
  const well = [at(-0.24, -0.045, RIM), at(0.02, -0.06, RIM), at(0.02, 0.06, RIM), at(-0.24, 0.045, RIM)];
  out.quad(well, WOOD, 0.85, opacity);

  const boom = lee * 0.9;
  const clew = { along: MAST.along - BOOM.length * Math.cos(boom), right: BOOM.length * Math.sin(boom) };
  const sailor = () => {
    const [foot, neck] = [at(-0.19, -0.035 * Math.sign(lee), RIM), at(-0.19, -0.035 * Math.sign(lee), RIM + 4.2)];
    const block = (from: ScreenCoord, half: number, low: number, high: number, paint: number, solid: number) =>
      out.quad([{ x: from.x - half, y: from.y - high }, { x: from.x + half, y: from.y - high }, { x: from.x + half, y: from.y - low }, { x: from.x - half, y: from.y - low }], paint, 1, solid);
    block(foot, 2, -0.4, 7.9, DARK_INK, lined);
    block(foot, 1.5, 0, 4.4, YELLOW, opacity);
    block(neck, 1.4, 0, 2.3, SKIN, opacity);
    block(neck, 1.4, 2.1, 3.3, HAIR, opacity);
  };
  const sails = () => {
    // The wind makes them round.
    const sail = (top: ScreenCoord, tack: ScreenCoord, corner: ScreenCoord, paint: number, facing: ScreenCoord) => {
      const bend = { x: (top.x + corner.x) / 2 + (corner.x - tack.x) * 0.12, y: (top.y + corner.y) / 2 + (corner.y - tack.y) * 0.12 };
      const middle = { x: (top.x + tack.x + corner.x) / 3, y: (top.y + tack.y + corner.y) / 3 };
      const larger = [top, tack, corner, bend].map((p) => {
        const far = Math.hypot(p.x - middle.x, p.y - middle.y) || 1;
        return { x: p.x + ((p.x - middle.x) * 0.9) / far, y: p.y + ((p.y - middle.y) * 0.9) / far };
      });
      const s = facing.x + facing.y >= 0 ? 1 : -1;
      out.quad(larger, DARK_INK, 1, lined);
      // Light comes through the cloth.
      out.quad([top, tack, corner, bend], paint, (1 + wallShade(facing.x * s, facing.y * s)) / 2, opacity);
    };
    const across = (angle: number): ScreenCoord => {
      const [along, right] = [Math.sin(angle), Math.cos(angle)];
      return { x: dir.x * along - dir.y * right, y: dir.y * along + dir.x * right };
    };
    const main = () => sail(at(MAST.along, 0, MAST.top), at(MAST.along, 0, BOOM.height), at(clew.along, clew.right, BOOM.height), WHITE, across(boom));
    const front = () => sail(at(MAST.along + 0.02, 0, MAST.top - 4), at(LENGTH, 0, RIM + 1), at(MAST.along + 0.03, 0.07 * lee, BOOM.height), jib, across(lee * 0.4));
    const mast = () => {
      const [foot, top] = [at(MAST.along, 0, RIM), at(MAST.along, 0, MAST.top + 1)];
      out.quad([{ x: top.x - 0.45, y: top.y }, { x: top.x + 0.45, y: top.y }, { x: foot.x + 0.6, y: foot.y }, { x: foot.x - 0.6, y: foot.y }], DARK_INK, 1, 0.8 * opacity);
    };
    const parts = [front, mast, main];
    for (const part of dir.x + dir.y > 0 ? parts.reverse() : parts) part();
  };
  // The sailor sits to the side of the wind.
  const isBehind = (-dir.y + dir.x) * lee > 0;
  for (const part of isBehind ? [sailor, sails] : [sails, sailor]) part();
}

/** It begins `from` tiles behind the middle, with half the width `half`. */
export function drawWake(out: QuadWriter, place: (behind: number) => BoatPlace, opacity: number, from: number, half: number): void {
  const line = Array.from({ length: WAKE_STEPS + 1 }, (_, i) => {
    const { x, y, dir } = place(from + i * WAKE_STEP);
    const wide = half + 0.024 * i;
    return { fade: 0.75 * (1 - i / WAKE_STEPS), points: WAKE.map(([side]) => fracToLocal(x - dir.y * side * wide, y + dir.x * side * wide, 0)) };
  });
  for (let i = 1; i < line.length; i++) for (let j = 1; j < WAKE.length; j++) {
    const [near, far] = [line[i - 1], line[i]];
    const [a, b] = [WAKE[j - 1][1] * opacity, WAKE[j][1] * opacity];
    out.quad([near.points[j - 1], near.points[j], far.points[j], far.points[j - 1]], FOAM, 1, [a * near.fade, b * near.fade, b * far.fade, a * far.fade]);
  }
}
