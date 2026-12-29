/**
 * Pure building kit: parts (box, gable, sawtooth, round body, awning...) that append flat-colour
 * polygons to a display list in anchor-local screen px. No Pixi, so recipes are testable in Node.
 * The order of the calls is the painter's order: back parts first.
 */

import { BOARD, DUST, DUSTY_GLASS, HOLE, NO_POWER_GLASS } from '../style/buildingColors';
import { LAMPLIGHT, LAMP_GROUPS, LIT_SHARE, isEarly, isLeafy } from '../style/daylight';
import { CREAM, LEAF, WHITE } from '../style/sharedColors';
import { DETAIL_LINE, FOLD_LINE as FOLD, LIGHT, OUTLINE_ALPHA, glassInShade, inShade, ink } from '../style/tone';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { SNOW_GROUPS, snowIn } from '../style/seasons';
import type { Street } from '@/game/render/streetSides';
import { fracToLocal, massingBoxFaces, massingGableFaces, type FracRect, type Point } from './massingGeometry';

export type Shape = {
  points: Point[];
  color: number;
  outline?: boolean;
  line?: number;
  alpha?: number;
  /** Only there with one of these streets: see `atStreet`. */
  front?: readonly Street[];
  /** It has a light of its own, which the night does not dim. */
  lit?: true;
  /** Glass with a lamp behind it, over the same glass by day: only there while the lamps of this group are on. */
  lamp?: number;
  /** Snow over the roof below it: only there while it lies on the roofs of this group. */
  snow?: number;
  /** On the water of a lake that freezes: gone while there is ice. */
  afloat?: true;
  /** A pane, which gives back a low sun. */
  glass?: true;
  /** Towards the sun or away from it, for a pane and half of a round body. Those have so many forms that `isAway` cannot tell. */
  side?: 'sun' | 'shade';
  /** From back to front it is where this point of the ground is: see `standing`. */
  foot?: Point;
};
/** A ground rect and the height of what stands on it. `round`: the radius of its corners in tiles, half its width for a circle; `hangs`: it does not touch the ground. */
export type Mass = { rect: FracRect; top: number; round?: number; hangs?: true };
/** What turns round `hub`, a point in anchor-local px; the shapes are round their own middle, as they stand still. */
export type Rotor = { hub: Point; shapes: Shape[] };
/** Middle of the opening in anchor-local px, and half its width. */
export type Chimney = Point & { radius: number };
export type Condition = 'normal' | 'unpowered' | 'derelict';
/** Tile axis a ridge or a row of teeth runs along. */
export type Axis = 'x' | 'y';

export type Side = 'SW' | 'SE';
/** Px² of the smallest top that gets snow. */
const LEAST_SNOW = 24;
const areaOf = (points: readonly Point[]): number => Math.abs(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;

/** The streets that a wall on this side looks at. */
const STREETS: Record<Side, readonly Street[]> = { SW: ['SW', 'SW+SE'], SE: ['SE', 'SW+SE'] };

/** A visible wall: u in 0..1 left to right on screen, z in px above its base, out in tiles from it. */
export type Wall = {
  side: Side;
  at: (u: number, z: number, out?: number) => Point;
  /** Where `u` is on its axis of the lot, in tiles. */
  along: (u: number) => number;
  tiles: number;
  h: number;
  shade: number;
};
export type Walls = { sw: Wall; se: Wall };

export type WindowStyle = {
  lit: number;
  dark: number;
  /** Width of one window module in px, and the part of it that is glass. */
  pitch?: number;
  fill?: number;
  /** Share of lit windows. */
  share?: number;
  u0?: number;
  u1?: number;
  /** Colour of a rim round each pane, for walls about as light as the glass. */
  frame?: number;
};

/** [z in px, radius in tiles, colour of the section above] */
export type RoundSection = readonly [number, number, number];

export type Sawtooth = { h: number; teeth: number; rise: number; wall: number; roof: number; glass: number };

/** A small gable that faces the street, cut into the front slope of a `gable`. */
export type FrontGable = {
  /** Extent along the long wall, and how far it stands out from it, in tiles. */
  from: number;
  to: number;
  out: number;
  /** Eave height and rise of this gable, and the rise of the main roof, in px. */
  eave: number;
  rise: number;
  mainRise: number;
  wall: number;
  roof: number;
};

const EAVE_TRIM = CREAM;
const EAVE_TRIM_SHADED = inShade(CREAM, 0.85);

export type DrumStyle = { wall: number; roof: number; glass: number; dark: number; lit: number; fill?: number };

/** Flat strips that make up a barrel roof. */
const VAULT_STRIPS = 6;
/** How far a gable roof reaches over its walls, in tiles. */
const EAVE = 0.04;
/** Screen radii of a ground circle one tile in radius. */
export const CIRCLE_X = 45.25;
export const CIRCLE_Y = 22.6;
/** Of a building itself. */
const OUTLINE = { px: OUTLINE_PX, alpha: OUTLINE_ALPHA };
/** Of the panes of an abandoned building; the others are dusty. All holes, and a tower of glass would be nearly black. */
const BOARDED = 0.25;
const BROKEN = 0.2;
/** Where the shaded part of a round body begins, from its right end (0) round the front to its left end (1). */
export const ROUND_SHADE_FROM = 0.62;
const ROUND_SHADE_ANGLE = Math.PI * ROUND_SHADE_FROM;

export function mix(a: number, b: number, t: number): number {
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t) << shift;
  return channel(16) | channel(8) | channel(0);
}

/** Stable pseudo-random number in 0..1 for a list of integers. */
export function hash01(...n: number[]): number {
  let h = 0x27d4eb2f;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 0x45d9f3b);
    h ^= h >>> 15;
  }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const inset = (r: FracRect, d: number): FracRect => ({
  x0: r.x0 + d,
  y0: r.y0 + d,
  x1: r.x1 - d,
  y1: r.y1 - d,
});

export const both = ({ sw, se }: Walls): Wall[] => [sw, se];

/** Width in px as a part of the wall, for `u` coordinates. */
export const wallPx = (w: Wall, px: number): number => px / (w.tiles * 32);

const wallRect = (w: Wall, u0: number, u1: number, z0: number, z1: number): Point[] => [
  w.at(u0, z1),
  w.at(u1, z1),
  w.at(u1, z0),
  w.at(u0, z0),
];

export const circle = (c: Point, rx: number, ry: number, n: number): Point[] =>
  Array.from({ length: n }, (_, i) => {
    const angle = (i / n) * 2 * Math.PI;
    return { x: c.x + Math.cos(angle) * rx, y: c.y + Math.sin(angle) * ry };
  });

export class BuildingKit {
  readonly shapes: Shape[] = [];
  /** Ground rect and top of every mass, for the drop shadow. */
  readonly masses: Mass[] = [];
  /** Highest point drawn. */
  top = 0;
  /** Middle of the highest roof in anchor-local px: where a status badge sits. Only `roof` moves it. */
  badge: Point = { x: 0, y: 0 };
  /** Those of the `shapes` that lie flat on the ground, above the shadow of the building. */
  readonly onGround: Shape[] = [];
  /** Mouths of the chimneys, for the smoke. */
  readonly chimneys: Chimney[] = [];
  /** The colour of the lamps behind its windows. */
  lamplight: number = LAMPLIGHT;
  /** Not among the `shapes`. Null for nearly all: only a wind turbine has one. */
  rotor: Rotor | null = null;
  private roofZ = 0;
  private hasLamps = false;
  private isMouth = false;

  /** All colours are those of the day; the light of `paintFaces` changes them. */
  constructor(readonly condition: Condition, readonly seed: number) {}

  private tone(color: number): number {
    return this.condition === 'derelict' ? inShade(mix(color, DUST, 0.72), 0.82) : color;
  }

  private roof(r: FracRect, z: number): void {
    this.top = Math.max(this.top, z);
    if (z <= this.roofZ) return;
    this.roofZ = z;
    this.moveBadge((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
  }

  /** A part of a building that is drawn face by face: it has a shadow, and its roof can carry the badge. */
  mass(rect: FracRect, top: number, round = 0): void {
    this.masses.push({ rect, top, round });
    this.roof(rect, top);
  }

  /** Put the badge elsewhere on the highest roof. */
  moveBadge(x: number, y: number): void {
    this.badge = fracToLocal(x, y, this.roofZ);
  }

  /**
   * What is only there if the wall on one side looks at a street, or only with some streets, and nothing that has a mass or a
   * roof. Every building of the city draws such a part of its own again after a turn, so let it be small: a door that hides a window.
   */
  atStreet(on: Side | readonly Street[], draw: () => void): void {
    const from = this.shapes.length;
    const { hasLamps } = this;
    draw();
    // It is not there from every side.
    this.hasLamps = hasLamps;
    const front = typeof on === 'string' ? STREETS[on] : on;
    for (const shape of this.shapes.slice(from)) shape.front = front;
  }

  /** What has a light of its own at night, in the colours of the day: a beacon, a sign. Snow on it has none: it comes and goes with the season. */
  shining(draw: () => void): void {
    const from = this.shapes.length;
    draw();
    if (this.condition === 'normal') for (const shape of this.shapes.slice(from)) if (shape.snow === undefined) shape.lit = true;
  }

  /** What people pass behind in a park. It is drawn by itself, not with the ground below them, and all of it is where this point is from back to front. */
  standing(x: number, y: number, draw: () => void): void {
    const from = this.shapes.length;
    draw();
    const foot = fracToLocal(x, y, 0);
    for (const shape of this.shapes.slice(from)) shape.foot = foot;
  }

  /** Is there a lamp at night behind a window with this `roll` in 0..1? Behind all that are bright by day, the first `share` of them, and others until `LIT_SHARE` are lit. */
  hasLamp(roll: number, share = 0): boolean {
    return this.condition === 'normal' && roll < Math.max(share, LIT_SHARE);
  }

  /** Glass with a lamp behind it, for as long as it is on. */
  lampPoly(points: Point[], shade: number, roll = 1): void {
    const groupOf = (half: 0 | 0.5) => Math.floor((hash01(this.seed, 31) * 0.999 + half) * LAMP_GROUPS) % LAMP_GROUPS;
    let lamp = groupOf(roll < 0.5 ? 0.5 : 0);
    // The first one is on all night, or a building with few windows would look like one without power.
    if (!this.hasLamps && isEarly(lamp)) lamp = groupOf(roll < 0.5 ? 0 : 0.5);
    this.hasLamps = true;
    this.shapes.push({ points, color: inShade(this.lamplight, 0.9 + 0.1 * shade), lamp });
  }

  // ---- plain shapes ----

  /** A point `z` px above the ground, for free lines. */
  point(x: number, y: number, z: number): Point {
    return fracToLocal(x, y, z);
  }

  poly(points: Point[], color: number, outline = false): void {
    this.shapes.push({ points, color: this.tone(color), outline });
  }

  /** A face of a roof with so much `light` on it. In winter snow lies on it, except on tops too small to be seen as roofs. */
  topPoly(points: Point[], color: number, light: number, outline = false): void {
    this.poly(points, color, outline);
    this.snow(points, light);
  }

  /** Only needed by itself over lines on a roof that has its snow already. */
  snow(points: Point[], light: number): void {
    if (areaOf(points) >= LEAST_SNOW) this.snowCap(this.snowOn(points, light === LIGHT.slopeBack), light);
  }

  /** Exactly these points, for something long and thin that has the shape of the snow already. */
  snowCap(points: Point[], light: number): void {
    this.shapes.push({ points, color: snowIn(light), snow: Math.floor(hash01(this.seed, 41) * SNOW_GROUPS) });
  }

  /** A plant that is too brown to take the colour of the season, as on an abandoned building: snow lies on it as on a roof. */
  snowOnPlant(points: Point[], color: number): void {
    if (!isLeafy(this.tone(color))) this.snow(points, 1);
  }

  /** It ends a little above the lower edge, so that the eaves keep the colour of the roof. At the `back` that edge is the ridge, and snow would stand out over the thin face. */
  private snowOn(points: Point[], back: boolean): Point[] {
    const ys = points.map(({ y }) => y);
    const [low, high] = [Math.max(...ys), Math.min(...ys)];
    const cut = back ? 0 : Math.min(2.6, (low - high) * 0.3);
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    return points.map(({ x, y }) => ({ x: x + Math.sign(cx - x) * Math.min(1, Math.abs(cx - x) * 0.2), y: y - cut * ((y - high) / (low - high || 1)) ** 2 + 0.4 }));
  }

  /**
   * The faces of one solid. Its silhouette gets the outline; an edge between two of its faces gets one thin line, because the
   * faces differ in lightness already, and two outlines side by side look like a gap.
   */
  solid(faces: ReadonlyArray<readonly [Point[], number, number?]>, rim: { px: number; alpha: number } = OUTLINE): void {
    const isSame = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
    const edges = faces.map(([points]) => points.map((a, i) => [a, points[(i + 1) % points.length]] as const));
    const folds: Shape[] = [];
    const rims: Shape[] = [];
    faces.forEach(([points, color], face) => {
      const line = ink(this.tone(color));
      const twin = edges[face].map(([a, b]) => edges.findIndex((others, other) => other !== face && others.some(([c, d]) => (isSame(a, d) && isSame(b, c)) || (isSame(a, c) && isSame(b, d)))));
      edges[face].forEach((edge, i) => {
        if (twin[i] > face) folds.push({ points: [...edge], color: line, line: FOLD.px, alpha: FOLD.alpha });
      });
      // One line for as many edges as follow each other, so that their corners are pointed. It starts after a shared edge.
      const n = points.length;
      const start = twin.findIndex((other) => other >= 0) + 1;
      let run: Point[] = [];
      for (let k = 0; k <= n; k++) {
        const i = (start + k) % n;
        if (k < n && twin[i] < 0) {
          if (run.length === 0) run.push(edges[face][i][0]);
          run.push(edges[face][i][1]);
        } else if (run.length > 0) {
          rims.push({ points: run, color: line, line: rim.px, alpha: rim.alpha });
          run = [];
        }
      }
    });
    for (const [points, color, light] of faces) if (light === undefined) this.poly(points, color); else this.topPoly(points, color, light);
    this.shapes.push(...folds, ...rims);
  }

  line(points: Point[], color: number, width = 1): void {
    this.shapes.push({ points, color: this.tone(color), line: width });
  }

  /** Rect on a horizontal surface. */
  flat(r: FracRect, z: number, color: number, outline = false): void {
    const { top } = massingBoxFaces(r, z, 0);
    this.poly(top, color, outline);
    if (isLeafy(color)) this.snowOnPlant(top, color);
  }

  /** Flat ellipse on a horizontal surface. */
  disc(cx: number, cy: number, z: number, r: number, color: number): void {
    this.poly(circle(fracToLocal(cx, cy, z), r * CIRCLE_X, r * CIRCLE_Y, 14), color);
  }

  /** Lit from above, `r` in px. */
  ball(cx: number, cy: number, z: number, r: number, color: number, shade = inShade(color, 0.5)): void {
    const c = fracToLocal(cx, cy, z + r * 0.8);
    this.poly(circle(c, r, r * 0.92, 10), shade);
    this.poly(circle({ x: c.x + r * 0.1, y: c.y - r * 0.18 }, r * 0.76, r * 0.76 * 0.92, 10), color);
  }

  /** A `ball` that snow lies on in winter. */
  bush(cx: number, cy: number, z: number, r: number, color: number = LEAF.light): void {
    // Yellow-green in the common shade would turn to olive.
    this.ball(cx, cy, z, r, color, color === LEAF.light ? LEAF.shade : undefined);
    this.snowOnPlant(circle(fracToLocal(cx, cy, z + r * 0.8), r, r * 0.92, 10), color);
  }

  /** On top of a flat-roofed box: a raised rim round a sunken deck. `width` in tiles: under 2 px on the screen it would break into dots at zoom 1. */
  rim(r: FracRect, z: number, rim: number, deck: number, width = 0.08): void {
    const inner = inset(r, Math.min(width, (r.x1 - r.x0) * 0.16, (r.y1 - r.y0) * 0.16));
    const P = fracToLocal;
    const [north, east, west] = [P(inner.x0, inner.y0, z), P(inner.x1, inner.y0, z), P(inner.x0, inner.y1, z)];
    const below = (p: Point): Point => ({ x: p.x, y: p.y + 2 });
    this.flat(r, z, rim);
    // Only its back edges have a line: one more between the rim and the wall below it is glitter on every roof of the city.
    this.shapes.push({ points: [P(r.x0, r.y1, z), P(r.x0, r.y0, z), P(r.x1, r.y0, z)], color: this.tone(ink(rim)), line: OUTLINE_PX, alpha: OUTLINE_ALPHA });
    this.topPoly(massingBoxFaces(inner, z, 0).top, deck, 1);
    // The inner sides that face the viewer are those at the back.
    this.poly([north, east, below(east), below(north)], inShade(rim, 0.7));
    this.poly([north, west, below(west), below(north)], inShade(rim, 0.84));
  }

  // ---- bodies ----

  walls(r: FracRect, z0: number, h: number): Walls {
    const w = r.x1 - r.x0;
    const d = r.y1 - r.y0;
    return {
      sw: {
        side: 'SW',
        tiles: w,
        h,
        shade: LIGHT.left,
        at: (u, z, out = 0) => fracToLocal(r.x0 + w * u, r.y1 + out, z0 + z),
        along: (u) => r.x0 + w * u,
      },
      se: {
        side: 'SE',
        tiles: d,
        h,
        shade: LIGHT.right,
        at: (u, z, out = 0) => fracToLocal(r.x1 + out, r.y1 - d * u, z0 + z),
        along: (u) => r.y1 - d * u,
      },
    };
  }

  /** Flat-topped box; returns its two visible walls for detailing. */
  box(r: FracRect, z0: number, h: number, wall: number, roof: number): Walls {
    const walls = this.prop(r, z0, h, wall, roof, OUTLINE);
    this.masses.push({ rect: r, top: z0 + h });
    this.roof(r, z0 + h);
    return walls;
  }

  /** A box that is only a detail (roof unit, sign, chimney): no shadow of its own, and no badge on it. */
  prop(r: FracRect, z0: number, h: number, wall: number, roof: number, line = DETAIL_LINE as { px: number; alpha: number }): Walls {
    const faces = massingBoxFaces(r, z0, h);
    this.solid([[faces.left, inShade(wall, LIGHT.left)], [faces.right, wall], [faces.top, roof, 1]], line);
    this.top = Math.max(this.top, z0 + h);
    return this.walls(r, z0, h);
  }

  /** Roof with four slopes: a pyramid on a square, with a ridge along the longer side of anything else. */
  hip(r: FracRect, z: number, rise: number, roof: number, eave = EAVE): void {
    const b = inset(r, -eave);
    const [w, d] = [b.x1 - b.x0, b.y1 - b.y0];
    const half = Math.min(w, d) / 2;
    const P = fracToLocal;
    const from = P(b.x0 + half, b.y0 + half, z + rise);
    const to = P(b.x1 - half, b.y1 - half, z + rise);
    const [n, e, s, west] = [P(b.x0, b.y0, z), P(b.x1, b.y0, z), P(b.x1, b.y1, z), P(b.x0, b.y1, z)];
    // Behind the front slopes where the roof is steep, a strip above them where it is flat.
    this.topPoly([n, e, to, from], inShade(roof, LIGHT.slopeBack), LIGHT.slopeBack);
    this.topPoly([n, west, from], inShade(roof, LIGHT.slopeBack), LIGHT.slopeBack);
    this.solid([[w > d ? [west, s, to, from] : [west, s, to], inShade(roof, LIGHT.slopeSW), LIGHT.slopeSW], [w >= d ? [s, e, to] : [s, e, from, to], roof, 1]]);
    this.masses.push({ rect: r, top: z + rise / 2 });
    // The middle of a pointed roof is its tip.
    this.roof(r, z + rise);
  }

  /** Box whose flat roof slopes: `high` px at the back end of `axis`, `low` px at the front end. Walls are the part under `low`. */
  wedge(r: FracRect, z0: number, low: number, high: number, axis: Axis, wall: number, roof: number): Walls {
    const P = fracToLocal;
    const [zN, zE, zS, zW] = axis === 'x' ? [high, low, low, high] : [high, high, low, low];
    const n = P(r.x0, r.y0, z0 + zN);
    const e = P(r.x1, r.y0, z0 + zE);
    const s = P(r.x1, r.y1, z0 + zS);
    const w = P(r.x0, r.y1, z0 + zW);
    this.solid([
      [[s, w, P(r.x0, r.y1, z0), P(r.x1, r.y1, z0)], inShade(wall, LIGHT.left)],
      [[e, s, P(r.x1, r.y1, z0), P(r.x1, r.y0, z0)], wall],
      [[n, e, s, w], inShade(roof, axis === 'x' ? LIGHT.slopeSE : LIGHT.slopeSW), axis === 'x' ? LIGHT.slopeSE : LIGHT.slopeSW],
    ]);
    this.masses.push({ rect: r, top: z0 + (low + high) / 2 });
    this.roof(r, z0 + (low + high) / 2);
    this.top = Math.max(this.top, z0 + high);
    return this.walls(r, z0, low);
  }

  /** Box that gets narrower by `d` tiles on each side; its walls carry windows like any other. */
  taper(r: FracRect, z0: number, h: number, d: number, wall: number, roof: number): Walls {
    const t = inset(r, d);
    const P = fracToLocal;
    const part = (z: number) => inset(r, (d * z) / h);
    this.solid([
      [[P(t.x1, t.y1, z0 + h), P(t.x0, t.y1, z0 + h), P(r.x0, r.y1, z0), P(r.x1, r.y1, z0)], inShade(wall, LIGHT.left)],
      [[P(t.x1, t.y0, z0 + h), P(t.x1, t.y1, z0 + h), P(r.x1, r.y1, z0), P(r.x1, r.y0, z0)], wall],
      [massingBoxFaces(t, z0 + h, 0).top, roof, 1],
    ]);
    this.masses.push({ rect: r, top: z0 + h });
    this.roof(t, z0 + h);
    const { sw, se } = this.walls(r, z0, h);
    return {
      sw: { ...sw, at: (u, z, out = 0) => { const q = part(z); return P(q.x0 + (q.x1 - q.x0) * u, q.y1 + out, z0 + z); } },
      se: { ...se, at: (u, z, out = 0) => { const q = part(z); return P(q.x1 + out, q.y1 - (q.y1 - q.y0) * u, z0 + z); } },
    };
  }

  /** Hall under a barrel roof whose ridge runs along `axis`. */
  vault(r: FracRect, axis: Axis, z0: number, h: number, rise: number, wall: number, roof: number): Walls {
    const alongX = axis === 'x';
    const [a0, a1] = alongX ? [r.x0, r.x1] : [r.y0, r.y1];
    const [b0, b1] = alongX ? [r.y0, r.y1] : [r.x0, r.x1];
    const P = (a: number, i: number) => {
      const angle = (Math.PI * i) / VAULT_STRIPS;
      const b = (b0 + b1) / 2 + ((b1 - b0) / 2) * Math.cos(angle);
      const z = z0 + h + rise * Math.sin(angle);
      return alongX ? fracToLocal(a, b, z) : fracToLocal(b, a, z);
    };
    const walls = this.walls(r, z0, h);
    const faces = massingBoxFaces(r, z0, h);
    this.solid([[faces.left, inShade(wall, LIGHT.left)], [faces.right, wall]]);
    // From the back eave (the last strip) to the front one.
    for (let i = VAULT_STRIPS - 1; i >= 0; i--) {
      const shade = [0.8, 0.94, 1, 0.9, 0.72, 0.62][i] * (alongX ? 0.95 : 1);
      if (i > 0) this.topPoly([P(a0, i), P(a1, i), P(a1, i + 1), P(a0, i + 1)], inShade(roof, shade), shade); else this.poly([P(a0, i), P(a1, i), P(a1, i + 1), P(a0, i + 1)], inShade(roof, shade));
    }
    const end = Array.from({ length: VAULT_STRIPS + 1 }, (_, i) => P(a1, i));
    this.poly(end, inShade(wall, alongX ? LIGHT.right : LIGHT.left), true);
    this.line([P(a0, 0), P(a1, 0)], ink(roof));
    this.masses.push({ rect: r, top: z0 + h + rise / 2 });
    this.roof(r, z0 + h + rise);
    return walls;
  }

  /** Round body with storeys of glass, `n` panes in sight on each. Its roof carries the badge. */
  drum(cx: number, cy: number, radius: number, z0: number, h: number, floors: number, n: number, style: DrumStyle): void {
    const { wall, roof, glass, dark, lit, fill = 0.62 } = style;
    this.roundBody(cx, cy, [[z0, radius, wall], [z0 + h, radius, 0]], roof);
    const c = fracToLocal(cx, cy, 0);
    const at = (angle: number, z: number): Point => ({
      x: c.x + Math.cos(angle) * radius * CIRCLE_X,
      y: c.y - z + Math.sin(angle) * radius * CIRCLE_Y,
    });
    const storey = h / floors;
    for (let floor = 0; floor < floors; floor++) {
      const z = z0 + floor * storey + storey * (1 - fill) * 0.6;
      for (let i = 0; i < n; i++) {
        const lamp = hash01(this.seed, 7, i, floor);
        const isLit = lamp < 0.36;
        const from = Math.PI * (1 - (i + 0.06) / n);
        const to = Math.PI * (1 - (i + 0.94) / n);
        const shade = (from + to) / 2 > ROUND_SHADE_ANGLE ? LIGHT.left : LIGHT.right;
        const color = isLit ? inShade(lit, 0.9 + 0.1 * shade) : glassInShade(i % 2 ? dark : glass, shade);
        this.glassPoly([at(from, z), at(to, z), at(to, z + storey * fill), at(from, z + storey * fill)], color, shade, hash01(this.seed, 9, i, floor), this.hasLamp(lamp, 0.36));
      }
    }
  }

  /** A `round` that is a building or a part of one: it has a shadow, and its roof can carry the badge. */
  roundBody(cx: number, cy: number, sections: ReadonlyArray<RoundSection>, roof: number): void {
    this.round(cx, cy, sections, roof, 10);
    const [top, radius] = sections[sections.length - 1];
    this.mass({ x0: cx - radius, y0: cy - radius, x1: cx + radius, y1: cy + radius }, top, radius);
  }

  /** Roof band that slopes in by `d` tiles and ends in a flat deck. */
  mansard(r: FracRect, z: number, h: number, d: number, roof: number, deck = roof): void {
    const t = inset(r, d);
    const south = fracToLocal(r.x1, r.y1, z);
    const deckNorth = fracToLocal(t.x0, t.y0, z + h);
    const deckEast = fracToLocal(t.x1, t.y0, z + h);
    const deckSouth = fracToLocal(t.x1, t.y1, z + h);
    const deckWest = fracToLocal(t.x0, t.y1, z + h);
    this.solid([
      [[fracToLocal(r.x0, r.y1, z), south, deckSouth, deckWest], inShade(roof, LIGHT.slopeSW), LIGHT.slopeSW],
      [[south, fracToLocal(r.x1, r.y0, z), deckEast, deckSouth], roof, 1],
      [[deckNorth, deckEast, deckSouth, deckWest], deck, 1],
    ]);
    this.roof(r, z + h);
  }

  /** House with a pitched roof; `h` is the height of its walls. */
  gable(r: FracRect, z0: number, h: number, rise: number, axis: Axis, wall: number, roof: number): Walls {
    const faces = massingGableFaces(r, z0, h, rise, axis);
    if (faces.slopeBack) this.topPoly(faces.slopeBack, inShade(roof, LIGHT.slopeBack), LIGHT.slopeBack, true);
    // The gable is a part of the wall below it.
    const end = [...faces.gable.points, ...(axis === 'x' ? faces.wallSE : faces.wallSW).slice(2)];
    this.solid([[axis === 'x' ? faces.wallSW : end, inShade(wall, LIGHT.left)], [axis === 'x' ? end : faces.wallSE, wall]]);
    this.gableFrontSlope(r, z0 + h, rise, axis, roof);

    const ridge = z0 + h + rise;
    this.masses.push({ rect: r, top: ridge - rise / 2 });
    this.roof(r, ridge);
    return this.walls(r, z0, h);
  }

  /** The front slope overhangs the walls, so it is not the one `massingGableFaces` returns. */
  private gableFrontSlope(r: FracRect, eave: number, rise: number, axis: Axis, roof: number): void {
    const P = fracToLocal;
    const ridge = eave + rise;
    const front = fracToLocal(r.x1 + EAVE, r.y1 + EAVE, eave - 1);
    if (axis === 'x') {
      const mid = (r.y0 + r.y1) / 2;
      const ridgeEnd = P(r.x1 + EAVE, mid, ridge);
      const slope = [P(r.x0 - EAVE, mid, ridge), ridgeEnd, front, P(r.x0 - EAVE, r.y1 + EAVE, eave - 1)];
      this.topPoly(slope, inShade(roof, LIGHT.slopeSW), LIGHT.slopeSW, true);
      this.line([P(r.x1 + EAVE, r.y0, eave), ridgeEnd, front], EAVE_TRIM, 1.5);
    } else {
      const mid = (r.x0 + r.x1) / 2;
      const ridgeEnd = P(mid, r.y1 + EAVE, ridge);
      const slope = [P(mid, r.y0 - EAVE, ridge), ridgeEnd, front, P(r.x1 + EAVE, r.y0 - EAVE, eave - 1)];
      this.topPoly(slope, inShade(roof, LIGHT.slopeSE), LIGHT.slopeSE, true);
      this.line([P(r.x0, r.y1 + EAVE, eave), ridgeEnd, front], EAVE_TRIM_SHADED, 1.5);
    }
  }

  /** `r` and `axis` are those of the `gable` it is cut into. */
  frontGable(r: FracRect, axis: Axis, g: FrontGable): void {
    const alongY = axis === 'y';
    const halfSpan = (alongY ? r.x1 - r.x0 : r.y1 - r.y0) / 2;
    /** a: along the long wall; n: out from it. */
    const P = (a: number, n: number, z: number) =>
      alongY ? fracToLocal(r.x1 + n, a, z) : fracToLocal(a, r.y1 + n, z);

    const mid = (g.from + g.to) / 2;
    const ridgeFront = P(mid, g.out, g.eave + g.rise);
    // Where its ridge runs into the main roof.
    const ridgeBack = P(mid, -(halfSpan * g.rise) / g.mainRise, g.eave + g.rise);
    const farEave = P(g.from, g.out, g.eave);
    const nearEave = P(g.to, g.out, g.eave);
    const nearEaveAtWall = P(g.to, 0, g.eave);
    const nearFoot = P(g.to, g.out, 0);

    this.solid([
      [[ridgeFront, ridgeBack, P(g.from, 0, g.eave), farEave], inShade(g.roof, LIGHT.slopeBack), LIGHT.slopeBack],
      [[P(g.from, g.out, 0), nearFoot, nearEave, ridgeFront, farEave], inShade(g.wall, alongY ? LIGHT.right : LIGHT.left)],
      [[nearFoot, P(g.to, 0, 0), nearEaveAtWall, nearEave], inShade(g.wall, alongY ? LIGHT.left : LIGHT.right)],
      [[ridgeFront, ridgeBack, nearEaveAtWall, nearEave], inShade(g.roof, alongY ? LIGHT.slopeSW : LIGHT.slopeSE), alongY ? LIGHT.slopeSW : LIGHT.slopeSE],
    ]);
    this.line([farEave, ridgeFront, nearEave], EAVE_TRIM, 1.5);
  }

  /** Hall whose roof teeth step along `axis`, glazed faces towards the viewer. */
  sawtooth(r: FracRect, axis: Axis, { h, teeth, rise, wall, roof, glass }: Sawtooth): Walls {
    const alongX = axis === 'x';
    const faces = massingBoxFaces(r, 0, h);
    this.solid([[faces.left, inShade(wall, LIGHT.left)], [faces.right, wall]]);

    /** a: along the axis from the back of the hall; b: across it. */
    const P = (a: number, b: number, z: number) =>
      alongX ? fracToLocal(r.x0 + a, b, z) : fracToLocal(b, r.y0 + a, z);
    const length = alongX ? r.x1 - r.x0 : r.y1 - r.y0;
    const [b0, b1] = alongX ? [r.y0, r.y1] : [r.x0, r.x1];
    const frame = (b1 - b0) * 0.08;
    const shade = alongX ? 1 : 0.85;
    const top = h + rise;

    for (let i = 0; i < teeth; i++) {
      const a0 = (length * i) / teeth;
      const a1 = (length * (i + 1)) / teeth;
      const crestBack = P(a1, b0, top);
      const crestFront = P(a1, b1, top);
      const foot = P(a1, b1, h);
      this.solid([
        [[P(a0, b0, h), crestBack, crestFront, P(a0, b1, h)], roof, 1],
        [[P(a0, b1, h), crestFront, foot], inShade(wall, alongX ? LIGHT.left : LIGHT.right)],
        [[P(a1, b0, h), crestBack, crestFront, foot], inShade(WHITE, alongX ? 1 : 0.8)],
      ]);
      const pane = [
        P(a1, b0 + frame, h + 2),
        P(a1, b0 + frame, top - 1.5),
        P(a1, b1 - frame, top - 1.5),
        P(a1, b1 - frame, h + 2),
      ];
      this.glassPoly(pane, inShade(glass, shade), shade, 1, this.hasLamp(hash01(this.seed, 15, i)));
    }

    this.masses.push({ rect: r, top: h + rise / 2 });
    this.roof(r, h + rise / 2);
    this.top = Math.max(this.top, top);
    return this.walls(r, 0, h);
  }

  /** Round body with an open top that smokes while the building is at work. */
  chimney(cx: number, cy: number, sections: ReadonlyArray<RoundSection>, mouth: number, n: number): void {
    this.isMouth = true;
    this.round(cx, cy, sections, mouth, n);
    this.isMouth = false;
    const [top, radius] = sections[sections.length - 1];
    this.chimneys.push({ ...fracToLocal(cx, cy, top), radius: radius * CIRCLE_X });
  }

  /** Round body (stack, silo, tank) from its sections, bottom up; `n` segments per half. */
  round(cx: number, cy: number, sections: ReadonlyArray<RoundSection>, cap: number, n = 6): void {
    const c = fracToLocal(cx, cy, 0);
    const arc = (z: number, r: number, from: number, to: number): Point[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const angle = from + ((to - from) * i) / n;
        return { x: c.x + Math.cos(angle) * r * CIRCLE_X, y: c.y - z + Math.sin(angle) * r * CIRCLE_Y };
      });

    for (let i = 0; i + 1 < sections.length; i++) {
      const [z0, r0, color] = sections[i];
      const [z1, r1] = sections[i + 1];
      const shaded = [...arc(z0, r0, Math.PI, ROUND_SHADE_ANGLE), ...arc(z1, r1, ROUND_SHADE_ANGLE, Math.PI)];
      const lit = [...arc(z0, r0, ROUND_SHADE_ANGLE, 0), ...arc(z1, r1, 0, ROUND_SHADE_ANGLE)];
      const isTop = r0 - r1 > 0.08 && !this.isMouth;
      for (const [points, own, light, side] of [[shaded, inShade(color, LIGHT.left), LIGHT.left, 'shade'], [lit, color, 1, 'sun']] as const) {
        this.shapes.push({ points, color: this.tone(own), side });
        if (isTop) this.snow(points, light);
      }
    }

    const [base] = sections[0];
    const [top, topRadius] = sections[sections.length - 1];
    if (topRadius > 0.1 && !this.isMouth) this.topPoly(arc(top, topRadius, 0, Math.PI * 2), cap, 1, true); else this.poly(arc(top, topRadius, 0, Math.PI * 2), cap, true);
    for (const side of [-1, 1]) {
      const edge = ([z, r]: RoundSection): Point => ({ x: c.x + side * r * CIRCLE_X, y: c.y - z });
      for (let i = 0; i + 1 < sections.length; i++) {
        // One line for as long as the colour stays the same.
        let end = i + 1;
        while (end + 1 < sections.length && sections[end][2] === sections[i][2]) end++;
        this.shapes.push({ points: sections.slice(i, end + 1).map(edge), color: this.tone(ink(sections[i][2])), line: DETAIL_LINE.px, alpha: OUTLINE_ALPHA });
        i = end - 1;
      }
    }

    // Only a body that stands on the ground has a shadow of its own.
    if (base === 0) {
      const r = Math.max(...sections.map(([, radius]) => radius));
      this.masses.push({ rect: { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r }, top: top * 0.8, round: r });
    }
    this.top = Math.max(this.top, top);
  }

  // ---- wall details ----

  /**
   * The one place that knows what a window looks like in each condition. `color` is what it has as a rule, already in its light;
   * `roll` in 0..1 picks which panes of an abandoned building are boarded or broken.
   */
  glass(color: number, shade = 1, roll = 1): number {
    if (this.condition === 'unpowered') return glassInShade(NO_POWER_GLASS, shade);
    if (this.condition === 'derelict') return inShade(roll < BOARDED ? BOARD : roll < BOARDED + BROKEN ? HOLE : DUSTY_GLASS, shade);
    return color;
  }

  /** Painted rect on a wall, z in px from its base. */
  patch(w: Wall, u0: number, u1: number, z0: number, z1: number, color: number): void {
    this.poly(wallRect(w, u0, u1, z0, z1), inShade(color, w.shade));
  }

  /** One pane of glass that is always lit or always dark. */
  pane(w: Wall, u0: number, u1: number, z0: number, z1: number, color: number, lit = true): void {
    this.glassPoly(wallRect(w, u0, u1, z0, z1), (lit ? inShade : glassInShade)(color, w.shade), w.shade, 1, lit && this.hasLamp(0));
  }

  /** Glass of any form; see `glass`. `lamp`: one is behind it, which shows at night. */
  glassPoly(points: Point[], color: number, shade = 1, roll = 1, lamp = false): void {
    const own = this.glass(color, shade, roll);
    this.shapes.push({ points, color: own, ...(own === color && { glass: true, side: shade > 0.85 ? 'sun' : 'shade' }) });
    if (lamp) this.lampPoly(points, shade, roll);
  }

  /** One storey of separate windows; `row` picks which of them are lit. */
  windows(w: Wall, z0: number, z1: number, row: number, style: WindowStyle): void {
    const { lit: litColor, dark, pitch = 11, fill = 0.56, share = 0.5, u0 = 0, u1 = 1, frame } = style;
    const n = Math.max(1, Math.round((w.tiles * (u1 - u0) * 32) / pitch));
    const du = (u1 - u0) / n;
    for (let i = 0; i < n; i++) {
      const side = w.side === 'SW' ? 1 : 2;
      const lamp = hash01(this.seed, side, i, row);
      const lit = lamp < share;
      const a = u0 + du * (i + (1 - fill) / 2);
      if (frame !== undefined) this.patch(w, a - wallPx(w, 0.9), a + du * fill + wallPx(w, 0.9), z0 - 1, z1 + 0.8, frame);
      // Lit glass glows: the shaded wall does not dim it fully.
      const color = lit ? inShade(litColor, 0.9 + 0.1 * w.shade) : inShade(dark, w.shade);
      this.glassPoly(wallRect(w, a, a + du * fill, z0, z1), color, w.shade, hash01(this.seed, side + 10, i, row), this.hasLamp(lamp, share));
    }
  }

  /** Striped canopy hung on a wall at height `z`. */
  awning(w: Wall, u0: number, u1: number, z: number, stripeA: number, stripeB: number): void {
    const drop = 4;
    const out = 0.11;
    const n = Math.max(3, Math.round((w.tiles * (u1 - u0) * 32) / 6.5));
    for (let i = 0; i < n; i++) {
      const s = u0 + ((u1 - u0) * i) / n;
      const e = u0 + ((u1 - u0) * (i + 1)) / n;
      this.poly(
        [w.at(s, z), w.at(e, z), w.at(e, z - drop, out), w.at(s, z - drop, out)],
        inShade(i % 2 ? stripeB : stripeA, w.shade),
      );
    }
  }
}
