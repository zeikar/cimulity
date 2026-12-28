/** What a plane looks like: a white body with a coloured tail, in the flat colours, shades and outline of the cars. */

import type { ScreenCoord } from '../../types/coordinates';
import { shadowBeside } from '../visuals/lighting';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { AIRPORT, TRAIN } from '../visuals/style/buildingColors';
import { CAR_GLASS, METAL, WHITE } from '../visuals/style/sharedColors';
import { DARK_INK, SHADOW_COLOR } from '../visuals/style/tone';
import { wallShade } from './carShape';
import type { PlanePlace } from './flights';
import type { QuadWriter } from './quadWriter';

const { liveries } = AIRPORT;
export const PLANE_SWATCHES: readonly number[] = [...new Set([...liveries, CAR_GLASS, METAL, WHITE, TRAIN.window, DARK_INK, SHADOW_COLOR])];

/** Half of its length and of its body in tiles, and where along it the wings end. */
export const PLANE = { length: 0.48, width: 0.066, wing: 0.45 } as const;
/** Px above its wheels: the belly, the widest part, and the back. */
const BELLY = 4, SIDE = 9.5, BACK = 13;
const FIN = 25;
const LINE = 0.55;
/** From the nose to the tail: along it, and half of its width there. */
const BODY = [[1, 0.3], [0.88, 0.75], [0.66, 1], [-0.45, 1], [-1, 0.3]] as const;
/** So far up its shadow is gone. */
const SHADOW_PX = 30;

/** `lift`: px that the ground of the airport is high. */
export function drawPlane(out: QuadWriter, { x, y, dir, z: height, pitch }: PlanePlace, lift: number, number: number, opacity: number): void {
  const { length, width, wing } = PLANE;
  const paint = liveries[number % liveries.length];
  const ground = (along: number, right: number, z: number): ScreenCoord => fracToLocal(x + dir.x * along - dir.y * right, y + dir.y * along + dir.x * right, lift + z);
  const at = (along: number, right: number, z: number): ScreenCoord => ground(along, right, height + pitch * along + z);
  const lined = LINE * opacity ** 3;
  /** The side to the right of it that faces the viewer. */
  const near = dir.x - dir.y >= 0 ? 1 : -1;
  type Spot = readonly [along: number, right: number, z: number];
  const quad = (spots: readonly Spot[], color: number, shade = 1, solid = opacity) => out.quad(spots.map((spot) => at(...spot)), color, shade, solid);
  const wings = (side: number, wide: number): Spot[] => [[0.14 + wide, 0, 6.5], [-0.16 + wide, side * (wing + wide), 8.5], [-0.27 - wide, side * (wing + wide), 8.5], [-0.12 - wide, 0, 6.5]];
  const tail = (side: number, wide: number): Spot[] => [[-0.4 + wide, 0, 11.5], [-0.5 + wide, side * (0.2 + wide), 12], [-0.57 - wide, side * (0.2 + wide), 12], [-0.52 - wide, 0, 11.5]];
  const body = (wide: number, low: number, high: number, color: number, solid = opacity) => {
    const spots = BODY.map(([along, half]) => [along * length + Math.sign(along) * wide, half * width + wide] as const);
    for (const side of [-near, near]) for (let i = 1; i < spots.length; i++) {
      const [[a, ra], [b, rb]] = [spots[i - 1], spots[i]];
      // Which way this piece looks, on the map.
      const [ahead, beside] = [rb - ra, (a - b) * side], long = Math.hypot(ahead, beside);
      const [nx, ny] = [(dir.x * ahead - dir.y * beside) / long, (dir.y * ahead + dir.x * beside) / long];
      if (nx + ny > 0) quad([[a, ra * side, high], [b, rb * side, high], [b, rb * side, low], [a, ra * side, low]], color, wallShade(nx, ny), solid);
    }
    const nose = dir.x + dir.y > 0 ? spots[0] : spots[spots.length - 1];
    quad([[nose[0], -nose[1], high], [nose[0], nose[1], high], [nose[0], nose[1], low], [nose[0], -nose[1], low]], color, 0.9, solid);
  };
  const back = (wide: number, share: number, z: number, color: number, solid = opacity) => {
    const spot = ([along, half]: (typeof BODY)[number], side: number): Spot => [along * length + Math.sign(along) * wide, side * (half * width * share + wide), z];
    for (let i = 1; i < BODY.length; i++) quad([spot(BODY[i - 1], -1), spot(BODY[i], -1), spot(BODY[i], 1), spot(BODY[i - 1], 1)], color, 1, solid);
  };
  const engine = (side: number) => {
    const [r0, r1] = [side * 0.21 - 0.04, side * 0.21 + 0.04], [a0, a1] = [-0.08, 0.12], [low, high] = [2.8, 7], outer = near > 0 ? r1 : r0;
    quad([[a0, outer, high], [a1, outer, high], [a1, outer, low], [a0, outer, low]], METAL, wallShade(-dir.y * near, dir.x * near));
    if (dir.x + dir.y > 0) quad([[a1, r0, high], [a1, r1, high], [a1, r1, low], [a1, r0, low]], DARK_INK);
    quad([[a0, r0, high], [a1, r0, high], [a1, r1, high], [a0, r1, high]], paint);
  };

  const shade = 0.28 * opacity * Math.max(0, 1 - height / SHADOW_PX);
  if (shade > 0) {
    const { dx, dy } = shadowBeside(3);
    const flat = (spots: readonly (readonly [number, number])[]) => out.quad(spots.map(([along, right]) => { const p = ground(along, right, 0); return { x: p.x + dx, y: p.y + dy }; }), SHADOW_COLOR, 1, shade);
    flat([[length, -0.03], [length, 0.03], [-length, 0.05], [-length, -0.05]]);
    for (const side of [-1, 1]) flat([[0.14, side * 0.04], [-0.16, side * wing], [-0.27, side * wing], [-0.12, side * 0.04]]);
  }
  // The wheels are down near the ground.
  if (height < 30) for (const [along, right] of [[0.36, 0], [-0.08, -0.07], [-0.08, 0.07]]) quad([[along - 0.03, right, 5], [along + 0.03, right, 5], [along + 0.03, right, 0], [along - 0.03, right, 0]], DARK_INK);

  const half = (side: number) => {
    quad(wings(side, 0.016), DARK_INK, 1, lined);
    engine(side);
    quad(wings(side, 0), WHITE, side === near ? 0.97 : 0.92);
  };
  half(-near);
  quad(tail(-near, 0.012), DARK_INK, 1, lined);
  quad(tail(-near, 0), WHITE, 0.92);
  body(0.014, BELLY - 0.7, SIDE + 1.5, DARK_INK, lined);
  back(0.014, 1, SIDE + 2, DARK_INK, lined);
  body(0, BELLY, SIDE, WHITE);
  back(0, 1, SIDE, WHITE);
  back(0, 0.8, SIDE + 2, WHITE);
  back(0, 0.5, BACK, WHITE);
  // A stripe, the windows over it, and the glass before the pilots.
  const wall = (from: number, to: number, low: number, high: number, color: number) => quad([[from, near * (width + 0.002), high], [to, near * (width + 0.002), high], [to, near * (width + 0.002), low], [from, near * (width + 0.002), low]], color, wallShade(-dir.y * near, dir.x * near));
  wall(-0.25, 0.37, 7, 9, TRAIN.window);
  wall(-0.25, 0.37, 4.6, 5.8, paint);
  quad([[0.5, -0.05, SIDE - 0.5], [0.5, 0.05, SIDE - 0.5], [0.41, 0.055, BACK - 1], [0.41, -0.055, BACK - 1]], CAR_GLASS);
  half(near);
  const fin = (wide: number, color: number, solid = opacity) => quad([[-0.32 + wide * 2, 0, BACK - 1.5], [-0.47 + wide, 0, FIN + wide * 40], [-0.58 - wide, 0, FIN + wide * 40], [-0.54 - wide, 0, BACK - 2]], color, wallShade(-dir.y * near, dir.x * near), solid);
  fin(0.014, DARK_INK, lined);
  fin(0, paint);
  quad(tail(near, 0.012), DARK_INK, 1, lined);
  quad(tail(near, 0), WHITE, 0.97);
}
