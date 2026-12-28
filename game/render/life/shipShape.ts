/** What a ship looks like: a hull with a coloured foot and what stands on its deck, in the flat colours, shades and outline of the cars. */

import type { ScreenCoord } from '../../types/coordinates';
import { shadowBeside } from '../visuals/lighting';
import { hash01 } from '../visuals/polygon/buildingKit';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { FERRY, HARBOUR, TRAIN } from '../visuals/style/buildingColors';
import { METAL, POOL, WHITE } from '../visuals/style/sharedColors';
import { DARK_INK, SHADOW_COLOR } from '../visuals/style/tone';
import { drawWake } from './boatShape';
import type { BoatPlace } from './boatTrips';
import { wallShade } from './carShape';
import type { QuadWriter } from './quadWriter';
import { SHIPS, type ShipKind } from './shipTrips';

const { containers, crane: ORANGE } = HARBOUR;
const FOOT = 0xb9473c;
const HULLS = [0x3f6b9c, 0x4a4f63, 0x3c8079] as const;
/** Foot and funnel of the white ships. */
const LIVERY = [FERRY.roof, FERRY.band, FERRY.coach] as const;
export const SHIP_SWATCHES: readonly number[] = [...new Set([...containers, ORANGE, FOOT, ...HULLS, ...LIVERY, METAL, POOL, WHITE, TRAIN.window, DARK_INK, SHADOW_COLOR])];

/** On the ship, in tiles: along it from the middle, and to the right. */
interface Deck { from: number; to: number; left: number; right: number }
interface Pen {
  box(on: Deck, low: number, high: number, paint: number): void;
  /** On both long sides of a box. */
  sides(on: Deck, low: number, high: number, paint: number): void;
  /** On these and on its end ahead. */
  band(on: Deck, low: number, high: number, paint: number): void;
  /** The dark line round a box, before it. */
  outline(on: Deck, low: number, high: number): void;
}
/** What stands on the deck and shares no ground with any other. */
interface Block { on: Deck; draw(pen: Pen): void }
interface Shape { deck: number; foot: number; hull: number; floor: number; blocks: Block[] }

const LOAD_LINE = 2.5;
const LINE = 0.55;
/** From the bow to the stern: along the ship, and half of its width there. */
const PLAN = [[1, 0], [0.88, 0.55], [0.68, 1], [-0.9, 1], [-1, 0.75]] as const;

/** Containers in bays along the ship, one to three high, and a cabin at the stern. All heights in px above the water. */
function containerShip(number: number): Shape {
  const { length } = SHIPS.container, deck = 8, high = 5.5, top = 27;
  const loads = [0.62, 0.3, -0.02, -0.34].flatMap((to, bay) => [-1, 1].map((side): Block => {
    const count = 1 + Math.floor(hash01(number, bay, side) * 2.99);
    const on = { from: (to - 0.29) * length, to: to * length, left: side < 0 ? -0.19 : 0.005, right: side < 0 ? -0.005 : 0.19 };
    return { on, draw: ({ box, outline }) => {
      outline(on, deck, deck + count * high);
      for (let i = 0; i < count; i++) box(on, deck + i * high, deck + (i + 1) * high, containers[Math.floor(hash01(number, bay, side, i) * containers.length)]);
    } };
  }));
  const on = { from: -0.9 * length, to: -0.62 * length, left: -0.17, right: 0.17 };
  const cabin: Block = { on, draw: ({ box, band, outline }) => {
    outline(on, deck, top);
    box(on, deck, top, WHITE);
    for (const z of [13, 18.5]) band(on, z, z + 2.4, TRAIN.window);
    band(on, 23, top, ORANGE);
  } };
  return { deck, foot: FOOT, hull: HULLS[number % HULLS.length], floor: METAL, blocks: [...loads, cabin] };
}

/** Decks with rows of windows, each no larger than the one below it, a funnel, and what `roof` puts on top. */
function whiteShip(kind: ShipKind, paint: number, deck: number, tiers: readonly (readonly [from: number, to: number, half: number])[], high: number, roof: (pen: Pen, z: number) => void): Shape {
  const { length } = SHIPS[kind];
  const decks = tiers.map(([from, to, half]): Deck => ({ from: from * length, to: to * length, left: -half, right: half }));
  return { deck, foot: paint, hull: WHITE, floor: METAL, blocks: [{ on: decks[0], draw: (pen) => {
    decks.forEach((on, i) => {
      const z = deck + i * high;
      pen.outline(on, z, z + high);
      pen.box(on, z, z + high, WHITE);
      pen.band(on, z + high * 0.36, z + high * 0.78, TRAIN.window);
    });
    roof(pen, deck + tiers.length * high);
  } }] };
}

function ferry(number: number): Shape {
  const paint = LIVERY[number % LIVERY.length];
  return whiteShip('ferry', paint, 6.5, [[-0.78, 0.5, 0.16], [-0.6, 0.36, 0.14]], 6, ({ box, outline }, z) => {
    const funnel = { from: -0.26, to: -0.1, left: -0.05, right: 0.05 };
    outline(funnel, z, z + 7);
    box(funnel, z, z + 7, paint);
  });
}

function cruiseShip(number: number): Shape {
  const paint = LIVERY[number % LIVERY.length];
  const lifeboats = { from: -0.95, to: 0.62, left: -0.262, right: 0.262 };
  return whiteShip('cruise', paint, 9, [[-0.86, 0.6, 0.26], [-0.84, 0.56, 0.24], [-0.8, 0.5, 0.24], [-0.74, 0.42, 0.21]], 5.5, ({ box, sides, band, outline }, z) => {
    for (let i = 0; i < 6; i++) sides({ ...lifeboats, from: lifeboats.from + i * 0.27, to: lifeboats.from + i * 0.27 + 0.17 }, 14.2, 16.4, ORANGE);
    box({ from: 0.02, to: 0.36, left: -0.1, right: 0.1 }, z, z + 0.6, POOL);
    const funnel = { from: -0.66, to: -0.4, left: -0.08, right: 0.08 };
    outline(funnel, z, z + 11);
    box(funnel, z, z + 11, paint);
    band(funnel, z + 6, z + 8, WHITE);
  });
}

const SHAPES: Record<ShipKind, (number: number) => Shape> = { container: containerShip, ferry, cruise: cruiseShip };

/** `place` and `opacity` as for a boat; `wake`: the strength of the foam. `number`: which ship of its kind. */
export function drawShip(out: QuadWriter, place: (behind: number) => BoatPlace, wake: number, kind: ShipKind, number: number, opacity: number): void {
  const SHIP = SHIPS[kind], { deck: DECK, foot, hull: paintOfHull, floor, blocks } = SHAPES[kind](number);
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

  const { dx, dy } = shadowBeside(4);
  deck(0.02, 0, SHADOW_COLOR, 0.22 * opacity, { x: dx, y: dy });
  hull(0.02, -0.8, DECK + 0.6, DARK_INK, lined);
  deck(0.02, DECK + 0.6, DARK_INK, lined);
  hull(0, 0, LOAD_LINE, foot);
  hull(0, LOAD_LINE, DECK, paintOfHull);
  deck(0, DECK, paintOfHull);
  deck(-0.035, DECK, floor);

  const sides = ({ from, to, left, right }: Deck, low: number, high: number, paint: number, solid = opacity) => {
    wall([from, left], [to, left], low, high, 0, -1, paint, solid);
    wall([from, right], [to, right], low, high, 0, 1, paint, solid);
  };
  const band = (on: Deck, low: number, high: number, paint: number, solid = opacity) => {
    wall([on.to, on.left], [on.to, on.right], low, high, 1, 0, paint, solid);
    sides(on, low, high, paint, solid);
  };
  const box = (on: Deck, low: number, high: number, paint: number, solid = opacity) => {
    const { from, to, left, right } = on;
    band(on, low, high, paint, solid);
    wall([from, left], [from, right], low, high, -1, 0, paint, solid);
    out.quad([at(from, left, high), at(to, left, high), at(to, right, high), at(from, right, high)], paint, 1, solid);
  };
  const pen: Pen = {
    box,
    sides,
    band,
    outline: ({ from, to, left, right }, low, high) => box({ from: from - 0.014, to: to + 0.014, left: left - 0.014, right: right + 0.014 }, low, high + 0.6, DARK_INK, lined),
  };
  /** Nothing of them lies over another, so what is nearer to the viewer comes later. */
  const near = ({ on: { from, to, left, right } }: Block) => ((from + to) / 2) * (dir.x + dir.y) + ((left + right) / 2) * (dir.x - dir.y);
  for (const { draw } of [...blocks].sort((a, b) => near(a) - near(b))) draw(pen);
}
