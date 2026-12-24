/**
 * The scaffolding round a building that goes up: what it stands round, how it is drawn, and how high it stands when.
 *
 * It is made of lifts, one storey high, and all lifts of one size share a drawing. Pure.
 */

import { CRATE, WOOD, WOOD_DARK } from '../visuals/style/sharedColors';
import { inShade, ink, LIGHT } from '../visuals/style/tone';
import type { Mass, Shape } from '../visuals/polygon/buildingKit';
import { fracToLocal, type FracRect, type Point } from '../visuals/polygon/massingGeometry';
import { clamp01 } from './quadWriter';

/** Height of a lift. */
export const LIFT_PX = 13;
/** What is lower than this gets no scaffolding of its own: parked cars, a roof only so much above another. */
const LOWEST_PX = 10;
/** Nor does what is thinner, in tiles: round a chimney it would only be a tangle. */
const THINNEST = 0.27;
/** From the wall to the poles, how deep the planks are, and from one pole to the next, all in tiles. */
const ROOM = 0.11;
const DECK = 0.07;
const BAY = 0.42;

/** One storey of scaffolding: the ground it takes, and the height it begins at in px. */
export interface Lift {
  rect: FracRect;
  z: number;
  /** It only carries those above it, up through a lower part of the building, whose walls then hide it. */
  inside: boolean;
}

type Group = { rect: FracRect; masses: Mass[] };

const around = (a: FracRect, b: FracRect): FracRect => ({
  x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
});

/** Those that stand too close together for scaffolding between them share one. */
function groupsOf(masses: readonly Mass[]): Group[] {
  const near = 2 * ROOM;
  let groups: Group[] = [];
  for (const mass of masses) {
    let own: Group = { rect: mass.rect, masses: [mass] };
    // A group that has grown can reach another one.
    for (let count = -1; count !== groups.length;) {
      count = groups.length;
      groups = groups.filter(({ rect: r, masses: others }) => {
        const { rect } = own;
        if (r.x0 > rect.x1 + near || rect.x0 > r.x1 + near || r.y0 > rect.y1 + near || rect.y0 > r.y1 + near) return true;
        own = { rect: around(rect, r), masses: [...others, ...own.masses] };
        return false;
      });
    }
    groups.push(own);
  }
  return groups;
}

/**
 * The lifts round a building. They step in where the building does, and part where its towers do. A tower on a roof `from` px
 * high has its own from the ground up, because that roof is not there yet while they go up.
 */
export function liftsRound(masses: readonly Mass[], from = 0): Lift[] {
  const high = masses.filter(({ rect: { x0, y0, x1, y1 }, top }) => top - from >= LOWEST_PX && Math.min(x1 - x0, y1 - y0) >= THINNEST);
  return groupsOf(high).flatMap(({ rect: { x0, y0, x1, y1 }, masses: group }) => {
    const lowest = Math.min(...group.map(({ top }) => top));
    const top = Math.max(...group.map((mass) => mass.top).filter((other) => other < lowest + LOWEST_PX));
    const count = Math.max(1, Math.round((top - from) / LIFT_PX));
    const rect = { x0: x0 - ROOM, y0: y0 - ROOM, x1: x1 + ROOM, y1: y1 + ROOM };
    // A little closer together, so that they end at the roof.
    const under = Math.ceil(from / LIFT_PX);
    return [
      ...Array.from({ length: under }, (_, i) => ({ rect, z: (i * from) / under, inside: true })),
      ...Array.from({ length: count }, (_, i) => ({ rect, z: from + i * LIFT_PX, inside: false })),
      ...liftsRound(group, top),
    ];
  });
}

/** The part of the time after which it stands, and the one after which it comes down. In between the building rises. */
export const SCAFFOLD_UP = 0.3;
export const SCAFFOLD_DOWN = 0.7;

/**
 * How far a lift is in its place, 0..1, when the part `t` of the time has gone and the scaffolding is `top` px high in the end.
 * It goes up from the ground at one pace and comes down from the top, so a lift always stands on the one below.
 */
export function liftStands({ z }: Lift, top: number, t: number): number {
  const reached = top * Math.min(t / SCAFFOLD_UP, (1 - t) / (1 - SCAFFOLD_DOWN));
  return clamp01((reached - z) / LIFT_PX);
}

const POLE = WOOD;
const POLE_EDGE = ink(WOOD);
const PLANK = CRATE;
const BRACE = WOOD_DARK;
/** Dust sheets: they keep what goes on behind them from the street, and hide that the building there is only stretched. */
const SHEET = { color: 0x7cc6be, alpha: 0.6 } as const;
/** Light on the walls, as in the building kit: to the right, to the left, and the inside of those behind. */
const SHADE = { right: LIGHT.right, left: LIGHT.left, back: LIGHT.slopeBack } as const;

/** A lift of `w` by `d` tiles whose back corner is at 0,0, in two drawings: what stands behind the building and what stands in front of it. */
export function liftShapes(w: number, d: number): { back: Shape[]; front: Shape[] } {
  /** `at`: tiles along the side, tiles in from it towards the wall, px up. */
  const side = (length: number, shade: number, front: boolean, at: (along: number, inward: number, z: number) => Point): Shape[] => {
    const bays = Math.max(1, Math.round(length / BAY));
    const bay = length / bays;
    const paint = (points: Point[], color: number, more: Partial<Shape>): Shape => ({ points, color: inShade(color, shade), ...more });
    const shapes: Shape[] = [];
    if (front) {
      shapes.push(paint([at(0, 0, 0), at(length, 0, 0), at(length, 0, LIFT_PX), at(0, 0, LIFT_PX)], SHEET.color, { alpha: SHEET.alpha }));
      for (let i = 0; i < bays; i += 2) shapes.push(paint([at(i * bay, 0, 0), at((i + 1) * bay, 0, LIFT_PX)], BRACE, { line: 1 }));
    }
    const under = LIFT_PX - 1.5;
    shapes.push(paint(
      [at(DECK, DECK, LIFT_PX), at(length - DECK, DECK, LIFT_PX), at(length, 0, LIFT_PX), at(length, 0, under), at(0, 0, under), at(0, 0, LIFT_PX)],
      PLANK, { outline: true },
    ));
    for (let i = 0; i <= bays; i++) {
      // A little higher than the planks: seen only on top, where no lift follows.
      const pole = [at(i * bay, 0, 0), at(i * bay, 0, LIFT_PX + 3)];
      shapes.push(paint(pole, POLE_EDGE, { line: 2.4 }), paint(pole, POLE, { line: 1.3 }));
    }
    return shapes;
  };
  return {
    back: [
      ...side(d, SHADE.left, false, (along, inward, z) => fracToLocal(inward, along, z)),
      ...side(w, SHADE.back, false, (along, inward, z) => fracToLocal(along, inward, z)),
    ],
    front: [
      ...side(w, SHADE.left, true, (along, inward, z) => fracToLocal(along, d - inward, z)),
      ...side(d, SHADE.right, true, (along, inward, z) => fracToLocal(w - inward, d - along, z)),
    ],
  };
}
