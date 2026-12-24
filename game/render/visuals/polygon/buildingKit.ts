/**
 * Pure building kit: parts (box, gable, sawtooth, round body, awning...) that append flat-colour
 * polygons to a display list in anchor-local screen px. No Pixi, so recipes are testable in Node.
 * The order of the calls is the painter's order: back parts first.
 */

import { shadeColor } from './cubePalette';
import { fracToLocal, massingBoxFaces, massingGableFaces, type FracRect, type Point } from './massingGeometry';

export type Shape = { points: Point[]; color: number; outline?: boolean; line?: number; alpha?: number };
/** A ground rect and the height of what stands on it. */
export type Mass = { rect: FracRect; top: number };
/** Middle of the opening in anchor-local px, and half its width. */
export type Chimney = Point & { radius: number };
export type Condition = 'normal' | 'unpowered' | 'derelict';
/** Tile axis a ridge or a row of teeth runs along. */
export type Axis = 'x' | 'y';

/** A visible wall: u in 0..1 left to right on screen, z in px above its base, out in tiles from it. */
export type Wall = {
  side: 'SW' | 'SE';
  at: (u: number, z: number, out?: number) => Point;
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

/** Brightness per surface of everything drawn with the kit. The central station has its own, close to these. */
const SHADE = { left: 0.74, right: 1, slopeSW: 0.86, slopeSE: 1, slopeBack: 0.66 } as const;
const DUST = 0x77716a;
const BOARD = 0xb79b72;
const HOLE = 0x1d1b1a;
const DARK_GLASS = 0x1c242c;
const EAVE_TRIM = 0xfff4dc;
const EAVE_TRIM_SHADED = 0xe8dcc4;
const ROUND_EDGE = 0x2b2622;
const SAWTOOTH_FRAME = 0xf3efe2;
const BUSH = 0x4f9a3c;

export type DrumStyle = { wall: number; roof: number; glass: number; dark: number; lit: number; fill?: number };

/** Flat strips that make up a barrel roof. */
const VAULT_STRIPS = 6;
/** How far a gable roof reaches over its walls, in tiles. */
const EAVE = 0.04;
/** Screen radii of a ground circle one tile in radius. */
const CIRCLE_X = 45.25;
const CIRCLE_Y = 22.6;
/** Angle where the shaded part of a round body ends. */
const ROUND_SHADE_ANGLE = Math.PI * 0.62;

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

const circle = (c: Point, rx: number, ry: number, n: number): Point[] =>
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
  /** Mouths of the chimneys, for the smoke. */
  readonly chimneys: Chimney[] = [];
  private roofZ = 0;

  constructor(readonly condition: Condition, readonly seed: number) {}

  private tone(color: number): number {
    return this.condition === 'derelict' ? shadeColor(mix(color, DUST, 0.72), 0.82) : color;
  }

  private roof(r: FracRect, z: number): void {
    this.top = Math.max(this.top, z);
    if (z <= this.roofZ) return;
    this.roofZ = z;
    this.moveBadge((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
  }

  /** Put the badge elsewhere on the highest roof. */
  moveBadge(x: number, y: number): void {
    this.badge = fracToLocal(x, y, this.roofZ);
  }

  // ---- plain shapes ----

  /** A point `z` px above the ground, for free lines. */
  point(x: number, y: number, z: number): Point {
    return fracToLocal(x, y, z);
  }

  poly(points: Point[], color: number, outline = false): void {
    this.shapes.push({ points, color: this.tone(color), outline });
  }

  line(points: Point[], color: number, width = 1): void {
    this.shapes.push({ points, color: this.tone(color), line: width });
  }

  /** Rect on a horizontal surface. */
  flat(r: FracRect, z: number, color: number, outline = false): void {
    this.poly(massingBoxFaces(r, z, 0).top, color, outline);
  }

  /** Flat ellipse on a horizontal surface. */
  disc(cx: number, cy: number, z: number, r: number, color: number): void {
    this.poly(circle(fracToLocal(cx, cy, z), r * CIRCLE_X, r * CIRCLE_Y, 14), color);
  }

  /** Round bush with `r` in px. */
  bush(cx: number, cy: number, z: number, r: number, color = BUSH): void {
    const c = fracToLocal(cx, cy, z + r * 0.8);
    const lightSide = { x: c.x + r * 0.12, y: c.y - r * 0.18 };
    this.poly(circle(c, r, r * 0.9, 9), shadeColor(color, 0.7));
    this.poly(circle(lightSide, r * 0.74, r * 0.74 * 0.9, 9), color);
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
        shade: SHADE.left,
        at: (u, z, out = 0) => fracToLocal(r.x0 + w * u, r.y1 + out, z0 + z),
      },
      se: {
        side: 'SE',
        tiles: d,
        h,
        shade: SHADE.right,
        at: (u, z, out = 0) => fracToLocal(r.x1 + out, r.y1 - d * u, z0 + z),
      },
    };
  }

  /** Flat-topped box; returns its two visible walls for detailing. */
  box(r: FracRect, z0: number, h: number, wall: number, roof: number): Walls {
    const walls = this.prop(r, z0, h, wall, roof);
    this.masses.push({ rect: r, top: z0 + h });
    this.roof(r, z0 + h);
    return walls;
  }

  /** A box that is only a detail (roof unit, sign, chimney): no shadow of its own, and no badge on it. */
  prop(r: FracRect, z0: number, h: number, wall: number, roof: number): Walls {
    const faces = massingBoxFaces(r, z0, h);
    this.poly(faces.left, shadeColor(wall, SHADE.left), true);
    this.poly(faces.right, wall, true);
    this.poly(faces.top, roof, true);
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
    this.poly([n, e, to, from], shadeColor(roof, SHADE.slopeBack));
    this.poly([n, west, from], shadeColor(roof, SHADE.slopeBack));
    this.poly(w >= d ? [west, s, to, from] : [west, s, to], shadeColor(roof, SHADE.slopeSW), true);
    this.poly(w >= d ? [s, e, to] : [s, e, from, to], roof, true);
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
    this.poly([s, w, P(r.x0, r.y1, z0), P(r.x1, r.y1, z0)], shadeColor(wall, SHADE.left), true);
    this.poly([e, s, P(r.x1, r.y1, z0), P(r.x1, r.y0, z0)], wall, true);
    this.poly([n, e, s, w], shadeColor(roof, axis === 'x' ? SHADE.slopeSE : SHADE.slopeSW), true);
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
    this.poly([P(t.x1, t.y1, z0 + h), P(t.x0, t.y1, z0 + h), P(r.x0, r.y1, z0), P(r.x1, r.y1, z0)], shadeColor(wall, SHADE.left), true);
    this.poly([P(t.x1, t.y0, z0 + h), P(t.x1, t.y1, z0 + h), P(r.x1, r.y1, z0), P(r.x1, r.y0, z0)], wall, true);
    this.poly(massingBoxFaces(t, z0 + h, 0).top, roof, true);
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
    this.poly(faces.left, shadeColor(wall, SHADE.left), true);
    this.poly(faces.right, wall, true);
    // From the back eave (the last strip) to the front one.
    for (let i = VAULT_STRIPS - 1; i >= 0; i--) {
      const shade = [0.8, 0.94, 1, 0.9, 0.72, 0.62][i] * (alongX ? 0.95 : 1);
      this.poly([P(a0, i), P(a1, i), P(a1, i + 1), P(a0, i + 1)], shadeColor(roof, shade));
    }
    const end = Array.from({ length: VAULT_STRIPS + 1 }, (_, i) => P(a1, i));
    this.poly(end, shadeColor(wall, alongX ? SHADE.right : SHADE.left), true);
    this.line([P(a0, 0), P(a1, 0)], ROUND_EDGE);
    this.masses.push({ rect: r, top: z0 + h + rise / 2 });
    this.roof(r, z0 + h + rise);
    return walls;
  }

  /** Round body with storeys of glass, `n` panes in sight on each. Its roof carries the badge. */
  drum(cx: number, cy: number, radius: number, z0: number, h: number, floors: number, n: number, style: DrumStyle): void {
    const { wall, roof, glass, dark, lit, fill = 0.62 } = style;
    this.round(cx, cy, [[z0, radius, wall], [z0 + h, radius, 0]], roof, 10);
    const c = fracToLocal(cx, cy, 0);
    const at = (angle: number, z: number): Point => ({
      x: c.x + Math.cos(angle) * radius * CIRCLE_X,
      y: c.y - z + Math.sin(angle) * radius * CIRCLE_Y,
    });
    const storey = h / floors;
    for (let floor = 0; floor < floors; floor++) {
      const z = z0 + floor * storey + storey * (1 - fill) * 0.6;
      for (let i = 0; i < n; i++) {
        const isLit = hash01(this.seed, 7, i, floor) < 0.36;
        const from = Math.PI * (1 - (i + 0.06) / n);
        const to = Math.PI * (1 - (i + 0.94) / n);
        const shade = (from + to) / 2 > ROUND_SHADE_ANGLE ? SHADE.left : SHADE.right;
        const color = shadeColor(this.glass(isLit, lit, i % 2 ? dark : glass), isLit ? 0.9 + 0.1 * shade : shade);
        this.shapes.push({ points: [at(from, z), at(to, z), at(to, z + storey * fill), at(from, z + storey * fill)], color });
      }
    }
    const rect = { x0: cx - radius * 0.88, y0: cy - radius * 0.88, x1: cx + radius * 0.88, y1: cy + radius * 0.88 };
    this.masses.push({ rect, top: z0 + h });
    this.roof(rect, z0 + h);
  }

  /** Roof band that slopes in by `d` tiles and ends in a flat deck. */
  mansard(r: FracRect, z: number, h: number, d: number, roof: number, deck = roof): void {
    const t = inset(r, d);
    const south = fracToLocal(r.x1, r.y1, z);
    const deckNorth = fracToLocal(t.x0, t.y0, z + h);
    const deckEast = fracToLocal(t.x1, t.y0, z + h);
    const deckSouth = fracToLocal(t.x1, t.y1, z + h);
    const deckWest = fracToLocal(t.x0, t.y1, z + h);
    this.poly([fracToLocal(r.x0, r.y1, z), south, deckSouth, deckWest], shadeColor(roof, SHADE.slopeSW), true);
    this.poly([south, fracToLocal(r.x1, r.y0, z), deckEast, deckSouth], roof, true);
    this.poly([deckNorth, deckEast, deckSouth, deckWest], deck, true);
    this.roof(r, z + h);
  }

  /** House with a pitched roof; `h` is the height of its walls. */
  gable(r: FracRect, z0: number, h: number, rise: number, axis: Axis, wall: number, roof: number): Walls {
    const faces = massingGableFaces(r, z0, h, rise, axis);
    if (faces.slopeBack) this.poly(faces.slopeBack, shadeColor(roof, SHADE.slopeBack), true);
    this.poly(faces.wallSW, shadeColor(wall, SHADE.left), true);
    this.poly(faces.wallSE, wall, true);
    this.poly(faces.gable.points, shadeColor(wall, axis === 'x' ? SHADE.right : SHADE.left));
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
      this.poly(slope, shadeColor(roof, SHADE.slopeSW), true);
      this.line([P(r.x1 + EAVE, r.y0, eave), ridgeEnd, front], EAVE_TRIM, 1.5);
    } else {
      const mid = (r.x0 + r.x1) / 2;
      const ridgeEnd = P(mid, r.y1 + EAVE, ridge);
      const slope = [P(mid, r.y0 - EAVE, ridge), ridgeEnd, front, P(r.x1 + EAVE, r.y0 - EAVE, eave - 1)];
      this.poly(slope, shadeColor(roof, SHADE.slopeSE), true);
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

    this.poly([ridgeFront, ridgeBack, P(g.from, 0, g.eave), farEave], shadeColor(g.roof, SHADE.slopeBack), true);
    this.poly(
      [P(g.from, g.out, 0), nearFoot, nearEave, ridgeFront, farEave],
      shadeColor(g.wall, alongY ? SHADE.right : SHADE.left),
      true,
    );
    this.poly(
      [nearFoot, P(g.to, 0, 0), nearEaveAtWall, nearEave],
      shadeColor(g.wall, alongY ? SHADE.left : SHADE.right),
      true,
    );
    this.poly(
      [ridgeFront, ridgeBack, nearEaveAtWall, nearEave],
      shadeColor(g.roof, alongY ? SHADE.slopeSW : SHADE.slopeSE),
      true,
    );
    this.line([farEave, ridgeFront, nearEave], EAVE_TRIM, 1.5);
  }

  /** Hall whose roof teeth step along `axis`, glazed faces towards the viewer. */
  sawtooth(r: FracRect, axis: Axis, { h, teeth, rise, wall, roof, glass }: Sawtooth): Walls {
    const alongX = axis === 'x';
    const faces = massingBoxFaces(r, 0, h);
    this.poly(faces.left, shadeColor(wall, SHADE.left), true);
    this.poly(faces.right, wall, true);

    /** a: along the axis from the back of the hall; b: across it. */
    const P = (a: number, b: number, z: number) =>
      alongX ? fracToLocal(r.x0 + a, b, z) : fracToLocal(b, r.y0 + a, z);
    const length = alongX ? r.x1 - r.x0 : r.y1 - r.y0;
    const [b0, b1] = alongX ? [r.y0, r.y1] : [r.x0, r.x1];
    const frame = (b1 - b0) * 0.08;
    const glassColor = shadeColor(this.glass(true, glass, glass), alongX ? 1 : 0.85);
    const top = h + rise;

    for (let i = 0; i < teeth; i++) {
      const a0 = (length * i) / teeth;
      const a1 = (length * (i + 1)) / teeth;
      const crestBack = P(a1, b0, top);
      const crestFront = P(a1, b1, top);
      const foot = P(a1, b1, h);
      this.poly([P(a0, b0, h), crestBack, crestFront, P(a0, b1, h)], roof, true);
      this.poly([P(a0, b1, h), crestFront, foot], shadeColor(wall, alongX ? SHADE.left : SHADE.right), true);
      this.poly([P(a1, b0, h), crestBack, crestFront, foot], shadeColor(SAWTOOTH_FRAME, alongX ? 1 : 0.8), true);
      const pane = [
        P(a1, b0 + frame, h + 2),
        P(a1, b0 + frame, top - 1.5),
        P(a1, b1 - frame, top - 1.5),
        P(a1, b1 - frame, h + 2),
      ];
      this.shapes.push({ points: pane, color: glassColor });
    }

    this.masses.push({ rect: r, top: h + rise / 2 });
    this.roof(r, h + rise / 2);
    this.top = Math.max(this.top, top);
    return this.walls(r, 0, h);
  }

  /** Round body with an open top that smokes while the building is at work. */
  chimney(cx: number, cy: number, sections: ReadonlyArray<RoundSection>, mouth: number, n: number): void {
    this.round(cx, cy, sections, mouth, n);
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
      this.poly(shaded, shadeColor(color, SHADE.left));
      this.poly([...arc(z0, r0, ROUND_SHADE_ANGLE, 0), ...arc(z1, r1, 0, ROUND_SHADE_ANGLE)], color);
    }

    const [base] = sections[0];
    const [top, topRadius] = sections[sections.length - 1];
    this.poly(arc(top, topRadius, 0, Math.PI * 2), cap, true);
    for (const side of [-1, 1]) {
      this.line(sections.map(([z, r]) => ({ x: c.x + side * r * CIRCLE_X, y: c.y - z })), ROUND_EDGE);
    }

    // Only a body that stands on the ground has a shadow of its own.
    if (base === 0) {
      const r = Math.max(...sections.map(([, radius]) => radius));
      this.masses.push({ rect: { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r }, top: top * 0.8 });
    }
    this.top = Math.max(this.top, top);
  }

  // ---- wall details ----

  /** The one place that knows what a window looks like in each condition. */
  private glass(lit: boolean, litColor: number, darkColor: number): number {
    if (this.condition === 'unpowered') return DARK_GLASS;
    if (this.condition === 'derelict') return lit ? BOARD : HOLE;
    return lit ? litColor : darkColor;
  }

  /** Painted rect on a wall, z in px from its base. */
  patch(w: Wall, u0: number, u1: number, z0: number, z1: number, color: number): void {
    this.poly(wallRect(w, u0, u1, z0, z1), shadeColor(color, w.shade));
  }

  /** One pane of glass that is always lit or always dark. */
  pane(w: Wall, u0: number, u1: number, z0: number, z1: number, color: number, lit = true): void {
    const points = wallRect(w, u0, u1, z0, z1);
    this.shapes.push({ points, color: shadeColor(this.glass(lit, color, color), w.shade) });
  }

  /** Glass that is not on an upright wall. */
  glassPoly(points: Point[], lit: boolean, litColor: number, darkColor: number): void {
    this.shapes.push({ points, color: this.glass(lit, litColor, darkColor) });
  }

  /** One storey of separate windows; `row` picks which of them are lit. */
  windows(w: Wall, z0: number, z1: number, row: number, style: WindowStyle): void {
    const { lit: litColor, dark, pitch = 11, fill = 0.56, share = 0.5, u0 = 0, u1 = 1 } = style;
    const n = Math.max(1, Math.round((w.tiles * (u1 - u0) * 32) / pitch));
    const du = (u1 - u0) / n;
    for (let i = 0; i < n; i++) {
      const lit = hash01(this.seed, w.side === 'SW' ? 1 : 2, i, row) < share;
      const a = u0 + du * (i + (1 - fill) / 2);
      // Lit glass glows: the shaded wall does not dim it fully.
      const shade = lit && this.condition === 'normal' ? 0.9 + 0.1 * w.shade : w.shade;
      const color = shadeColor(this.glass(lit, litColor, dark), shade);
      this.shapes.push({ points: wallRect(w, a, a + du * fill, z0, z1), color });
    }
  }

  /** Striped canopy hung on a wall at height `z`. */
  awning(w: Wall, u0: number, u1: number, z: number, stripeA: number, stripeB: number): void {
    const drop = 4;
    const out = 0.11;
    const n = Math.max(3, Math.round((w.tiles * (u1 - u0) * 32) / 5));
    for (let i = 0; i < n; i++) {
      const s = u0 + ((u1 - u0) * i) / n;
      const e = u0 + ((u1 - u0) * (i + 1)) / n;
      this.poly(
        [w.at(s, z), w.at(e, z), w.at(e, z - drop, out), w.at(s, z - drop, out)],
        shadeColor(i % 2 ? stripeB : stripeA, w.shade),
      );
    }
  }
}
