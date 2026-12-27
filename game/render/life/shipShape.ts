/** What a container ship looks like: a hull with a red foot, its load and a cabin at the stern, in the flat colours, shades and outline of the cars. */

import type { ScreenCoord } from '../../types/coordinates';
import { hash01 } from '../visuals/polygon/buildingKit';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { HARBOUR, TRAIN } from '../visuals/style/buildingColors';
import { METAL, WHITE } from '../visuals/style/sharedColors';
import { DARK_INK } from '../visuals/style/tone';
import { drawWake } from './boatShape';
import type { BoatPlace } from './boatTrips';
import { wallShade } from './carShape';
import type { QuadWriter } from './quadWriter';
import { SHIP } from './shipTrips';

const { containers, crane: ORANGE } = HARBOUR;
const FOOT = 0xb9473c;
const HULLS = [0x3f6b9c, 0x4a4f63, 0x3c8079] as const;
export const SHIP_SWATCHES: readonly number[] = [...containers, ORANGE, FOOT, ...HULLS, METAL, WHITE, TRAIN.window, DARK_INK];

/** Heights in px above the water. */
const DECK = 8;
const LOAD_LINE = 2.5;
const BOX = 5.5;
const LINE = 0.55;
/** From the bow to the stern: along the ship, and half of its width there. */
const PLAN = [[1, 0], [0.88, 0.55], [0.68, 1], [-0.9, 1], [-1, 0.75]] as const;
/** Bays of containers along the ship, in halves of its length. */
const BAYS = [0.62, 0.3, -0.02, -0.34] as const;
const CABIN = { from: -0.9, to: -0.62, top: 27 } as const;

/** `place` and `opacity` as for a boat; `wake`: the strength of the foam. `number`: which ship. */
export function drawShip(out: QuadWriter, place: (behind: number) => BoatPlace, wake: number, number: number, opacity: number): void {
  if (wake > 0) drawWake(out, place, opacity * wake, SHIP.length * 0.8, 0.2);
  const { x, y, dir } = place(0);
  const at = (along: number, right: number, z: number): ScreenCoord => fracToLocal(x + dir.x * along - dir.y * right, y + dir.y * along + dir.x * right, z);
  const lined = LINE * opacity ** 3;
  /** The wall from p to q if it faces the viewer; `ahead` and `right`: the way it faces, on the ship. */
  const wall = (p: readonly [number, number], q: readonly [number, number], low: number, high: number, ahead: number, right: number, paint: number, solid = opacity) => {
    const long = Math.hypot(ahead, right);
    const [nx, ny] = [(dir.x * ahead - dir.y * right) / long, (dir.y * ahead + dir.x * right) / long];
    if (nx + ny > 0) out.quad([at(...p, high), at(...q, high), at(...q, low), at(...p, low)], paint, wallShade(nx, ny), solid);
  };

  const plan = (wide: number) => {
    const side = (sign: number) => PLAN.map(([along, half]) => [along * SHIP.length + Math.sign(along) * wide, sign * (half * SHIP.width + wide)] as const);
    return { left: side(-1), right: side(1) };
  };
  const hull = (wide: number, low: number, high: number, paint: number, solid = opacity) => {
    const { left, right } = plan(wide), last = PLAN.length - 1;
    wall(left[last], right[last], low, high, -1, 0, paint, solid);
    for (let i = 1; i <= last; i++) {
      const [ahead, beside] = [(PLAN[i][1] - PLAN[i - 1][1]) * SHIP.width, (PLAN[i - 1][0] - PLAN[i][0]) * SHIP.length];
      wall(left[i], left[i - 1], low, high, ahead, -beside, paint, solid);
      wall(right[i], right[i - 1], low, high, ahead, beside, paint, solid);
    }
  };
  const deck = (wide: number, z: number, paint: number, solid = opacity, shift = { x: 0, y: 0 }) => {
    const { left, right } = plan(wide);
    const p = ([along, beside]: readonly [number, number]) => { const q = at(along, beside, z); return { x: q.x + shift.x, y: q.y + shift.y }; };
    for (let i = 1; i < PLAN.length; i++) out.quad([p(left[i - 1]), p(left[i]), p(right[i]), p(right[i - 1])], paint, 1, solid);
  };

  deck(0.02, 0, DARK_INK, 0.22 * opacity, { x: 4, y: 2 });
  hull(0.02, -0.8, DECK + 0.6, DARK_INK, lined);
  deck(0.02, DECK + 0.6, DARK_INK, lined);
  hull(0, 0, LOAD_LINE, FOOT);
  hull(0, LOAD_LINE, DECK, HULLS[number % HULLS.length]);
  deck(0, DECK, HULLS[number % HULLS.length]);
  deck(-0.035, DECK, METAL);

  interface Block { from: number; to: number; left: number; right: number; draw(box: (low: number, high: number, paint: number, wide?: number, solid?: number) => void): void }
  const outlined = (high: number, draw: Block['draw']): Block['draw'] => (box) => { box(DECK, high + 0.6, DARK_INK, 0.014, lined); draw(box); };
  const loads = BAYS.flatMap((to, bay) => [-1, 1].map((side): Block => {
    const count = 1 + Math.floor(hash01(number, bay, side) * 2.99);
    return {
      from: (to - 0.29) * SHIP.length, to: to * SHIP.length, left: side < 0 ? -0.19 : 0.005, right: side < 0 ? -0.005 : 0.19,
      draw: outlined(DECK + count * BOX, (box) => {
        for (let i = 0; i < count; i++) box(DECK + i * BOX, DECK + (i + 1) * BOX, containers[Math.floor(hash01(number, bay, side, i) * containers.length)]);
      }),
    };
  }));
  const [cabinFrom, cabinTo] = [CABIN.from * SHIP.length, CABIN.to * SHIP.length];
  const cabin: Block = {
    from: cabinFrom, to: cabinTo, left: -0.17, right: 0.17,
    draw: outlined(CABIN.top, (box) => {
      box(DECK, CABIN.top, WHITE);
      for (const z of [13, 18.5]) box(z, z + 2.4, TRAIN.window);
      box(23, CABIN.top, ORANGE);
    }),
  };
  /** Nothing of them lies over another, so what is nearer to the viewer comes later. */
  const near = ({ from, to, left, right }: Block) => ((from + to) / 2) * (dir.x + dir.y) + ((left + right) / 2) * (dir.x - dir.y);
  for (const { from, to, left, right, draw } of [...loads, cabin].sort((a, b) => near(a) - near(b))) {
    draw((low, high, paint, wide = 0, solid = opacity) => {
      const [a0, a1, b0, b1] = [from - wide, to + wide, left - wide, right + wide];
      wall([a1, b0], [a1, b1], low, high, 1, 0, paint, solid);
      wall([a0, b0], [a0, b1], low, high, -1, 0, paint, solid);
      wall([a0, b0], [a1, b0], low, high, 0, -1, paint, solid);
      wall([a0, b1], [a1, b1], low, high, 0, 1, paint, solid);
      out.quad([at(a0, b0, high), at(a1, b0, high), at(a1, b1, high), at(a0, b1, high)], paint, 1, solid);
    });
  }
}
