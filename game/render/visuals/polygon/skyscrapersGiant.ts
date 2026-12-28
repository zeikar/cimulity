/** Recipes for the two mightiest offices of a city, which only land of 3 by 4 tiles can carry. Pure. */

import { CIRCLE_X, CIRCLE_Y, circle, hash01, mix, wallPx, type Axis, type BuildingKit, type Side, type Wall } from './buildingKit';
import type { FracRect, Point } from './massingGeometry';
import { SHOP_FLOOR, floors, glassOf, shopFront, shopWindows, type Style } from './offices';
import { fountain } from './parkDrawing';
import { onAxis, onCircle, rectOnAxis } from './recipeParts';
import { bed, furnishCourt, tree } from './shopCourts';
import { roundHall, square } from './skyscrapersLarge';
import { archOn, crownLight } from './towerParts';
import { TWINS } from './zoneLooks';
import { COPPER, CROWN_LIGHT, GLASSES, LANDMARK, PETROL, SHOP_WALLS } from '../style/buildingColors';
import { LAWN, LEAF, LEAF_2, WHITE } from '../style/sharedColors';
import { LIGHT, glassInShade, inShade, ink } from '../style/tone';

const GOLD = LANDMARK.gold;
const [LONG, DEEP] = [4, 3];

type Giant = (k: BuildingKit, top: number, axis: Axis, s: Style) => void;

export function giantSkyscraper(k: BuildingKit, style: Style, axis: Axis): void {
  const { quarter, variant } = style;
  const isBronze = style.glass === GLASSES[0][0];
  const own = quarter === 0 ? { ...glassOf(PETROL), wall: SHOP_WALLS[0][(variant % 2) * 2] } : isBronze ? { ...glassOf(GLASSES[quarter]), wall: SHOP_WALLS[quarter][variant % 4] } : {};
  GIANTS[style.form - TWINS](k, style.top, axis, { ...style, ...own, facade: 'piers', storey: 13 });
}

// ---- a square with round corners ----

/** Of the corners, in tiles. */
const ROUND = 0.23;

/** Which way a corner looks: 0 along x, 90 along y, 45 at the viewer. */
type Spot = readonly [x: number, y: number, turn: number];

const FRONT = [[0, 1, 135], [0, 1, 90], [1, 1, 90], [1, 1, 60], [1, 1, 30], [1, 1, 0], [1, 0, 0], [1, 0, -45]] as const;
const BACK = [[1, 0, -90], [0, 0, -90], [0, 0, 225], [0, 0, 180], [0, 1, 180]] as const;

const outline = (r: FracRect, spots: readonly Spot[], round = ROUND * (r.x1 - r.x0)): [number, number][] =>
  spots.map(([x, y, turn]) => [
    (x ? r.x1 - round : r.x0 + round) + round * Math.cos((turn * Math.PI) / 180),
    (y ? r.y1 - round : r.y0 + round) + round * Math.sin((turn * Math.PI) / 180),
  ]);

/** Of the walls between two points of `FRONT`, from the left end of the body to its right one. */
const LIGHTS = [LIGHT.left * 0.95, LIGHT.left, ...[0.25, 0.5, 0.75].map((part) => LIGHT.left + (LIGHT.right - LIGHT.left) * part), LIGHT.right, 0.95];

type Body = { sw: Wall; se: Wall; /** The three round walls between them. */ bow: Wall[] };

function body(k: BuildingKit, r: FracRect, z0: number, z1: number, wall: number, roof: number): Body {
  const front = outline(r, FRONT);
  const P = ([x, y]: [number, number], z: number): Point => k.point(x, y, z);
  const rim = front.map((p) => P(p, z1));
  const foot = front.map((p) => P(p, z0));
  k.poly([...rim, ...[...foot].reverse()], inShade(wall, LIGHT.right), true);
  // Next to each other, so that the outline stays whole at both ends.
  LIGHTS.forEach((shade, i) => { if (i < 5) k.poly([rim[i], rim[i + 1], foot[i + 1], foot[i]], inShade(wall, shade)); });
  k.topPoly([...rim, ...outline(r, BACK).map((p) => P(p, z1))], roof, 1, true);
  const wallOf = (i: number): Wall => {
    const [a, b] = [front[i], front[i + 1]];
    const side: Side = i < 4 ? 'SW' : 'SE';
    return {
      side, shade: LIGHTS[i], h: z1 - z0, tiles: Math.hypot(b[0] - a[0], b[1] - a[1]),
      at: (u, z, out = 0) => k.point(a[0] + (b[0] - a[0]) * u + (i > 2 ? out : 0), a[1] + (b[1] - a[1]) * u + (i < 4 ? out : 0), z0 + z),
      along: (u) => (side === 'SW' ? a[0] + (b[0] - a[0]) * u : a[1] + (b[1] - a[1]) * u),
    };
  };
  return { sw: wallOf(1), se: wallOf(5), bow: [2, 3, 4].map(wallOf) };
}

/** A strip round the bow, `out` tiles before it. */
const bowStrip = (bow: readonly Wall[], z0: number, z1: number, out = 0, out0 = out): Point[] => [
  bow[0].at(0, z1, out), ...bow.map((w) => w.at(1, z1, out)), ...[...bow].reverse().map((w) => w.at(1, z0, out0)), bow[0].at(0, z0, out0),
];

/** Offices behind piers in the two straight walls, and one curved sheet of glass round the corner. */
function offices(k: BuildingKit, { sw, se, bow }: Body, z0: number, z1: number, row: number, s: Style): void {
  floors(k, [sw, se], z0, z1, row, s);
  const { glass, darkGlass, lit } = s;
  const count = Math.max(1, Math.round((z1 - z0) / s.storey));
  const storey = (z1 - z0) / count;
  bow.forEach((w, i) => k.glassPoly([w.at(0, z1), w.at(1, z1), w.at(1, z0), w.at(0, z0)], glassInShade(mix(mix(glass, darkGlass, 0.45), lit, i * 0.16), w.shade), w.shade));
  for (let floor = 0; floor < count; floor++) {
    const z = z0 + storey * floor;
    const roll = hash01(k.seed, 41, row + floor);
    if (k.condition === 'derelict') k.glassPoly(bowStrip(bow, z + 1, z + storey - 1), darkGlass, 0.87, roll);
    else if (k.hasLamp(roll)) k.lampPoly(bowStrip(bow, z + 3, z + storey - 1.6), 0.9, roll);
    if (floor > 0) k.poly(bowStrip(bow, z - 0.8, z + 0.8), inShade(WHITE, 0.92));
  }
}

const LEDGE = 8;
/** A ledge of white stone round a body, with a row of light below it. */
function ledge(k: BuildingKit, r: FracRect, z: number, roof: number): void {
  const out = { x0: r.x0 - 0.03, y0: r.y0 - 0.03, x1: r.x1 + 0.03, y1: r.y1 + 0.03 };
  const { sw, se, bow } = body(k, out, z, z + LEDGE, WHITE, WHITE);
  for (const w of [sw, ...bow, se]) crownLight(k, w, [w.at(0, 5.6), w.at(1, 5.6), w.at(1, 1.6), w.at(0, 1.6)]);
  if (roof !== WHITE) {
    const inner = { x0: r.x0 + 0.05, y0: r.y0 + 0.05, x1: r.x1 - 0.05, y1: r.y1 - 0.05 };
    k.poly([...outline(inner, FRONT), ...outline(inner, BACK)].map(([x, y]) => k.point(x, y, z + LEDGE)), roof);
  }
}

// ---- the foot of a tower ----

const HALL = 47;

/**
 * A hall of glass as high as three floors, with the great door in the bow between its streets, and shops below the windows of both walls.
 * Those that look at the plaza, on the `inner` side, are open whatever streets there are. Its walls run on into those of the shaft: a ledge
 * would make a plinth of it.
 */
function entrance(k: BuildingKit, r: FracRect, { sw, se, bow }: Body, inner: Side, s: Style): void {
  const [low, spring] = [SHOP_FLOOR + 1, HALL - 10];
  for (const w of [sw, se]) {
    k.poly(archOn(w, 0.03, 0.97, low, spring, 9), inShade(WHITE, w.shade));
    k.glassPoly(archOn(w, 0.09, 0.91, low, spring, 7), glassInShade(s.glass, w.shade), w.shade, 1, k.hasLamp(0));
    for (const u of [0.36, 0.64]) k.line([w.at(u, low), w.at(u, spring + 6)], inShade(WHITE, w.shade), 1.4);
    if (w.side !== inner) shopFront(k, [w], SHOP_FLOOR, s);
    else {
      k.patch(w, 0.02, 0.98, SHOP_FLOOR - 4, SHOP_FLOOR - 1, s.sign);
      shopWindows(k, w, SHOP_FLOOR, s);
    }
  }
  k.glassPoly(bowStrip(bow, 0, HALL - 1), glassInShade(s.glass, 0.9), 0.9, 1, k.hasLamp(0));
  k.shining(() => k.glassPoly(bowStrip(bow, 0, 15), CROWN_LIGHT, 0.95));
  for (const [w, u] of [[bow[0], 0], [bow[1], 0], [bow[1], 1], [bow[2], 1]] as const) k.line([w.at(u, 0), w.at(u, HALL - 1)], inShade(WHITE, w.shade), 1.8);
  k.poly(bowStrip(bow, 29, 31), inShade(WHITE, 0.92));
  const front = outline(r, FRONT);
  k.poly([...front.map(([x, y]) => k.point(x, y, HALL + 2.6)), ...[...front].reverse().map(([x, y]) => k.point(x, y, HALL - 1))], inShade(WHITE, 0.92));
  // A canopy over the door.
  k.poly(bowStrip(bow, 14, 19, 0.13, 0.13), s.sign, true);
  k.poly([...bowStrip(bow, 19, 19, 0.13).slice(0, 4), ...bowStrip(bow, 19, 19).slice(0, 4).reverse()], WHITE);
}

// ---- the towers ----

/** Half a tower of the twins, and how far its middle is from that of the lot, along the longer side and across it. */
const HALF = 0.68;
const APART = [1.08, 0.71] as const;
/** Of the three parts of a tower: its side and the part of the height it reaches. */
const STEPS = [[1.36, 0.683], [1.12, 0.848], [0.88, 1]] as const;

const GIANTS: readonly Giant[] = [
  // Twins that step down towards each other like the two sides of a valley, with a garden bridge over the bottom of it and a lantern below the bridge.
  // They stand in the left and the right half of the lot, so that from every side of the city one sees both.
  (k, top, axis, s) => {
    const metal = s.quarter === 1 ? COPPER : GOLD;
    const eave = top - 40;
    const zAt = (part: number): number => Math.round(HALL + (eave - HALL) * part);
    const [mx, my] = onAxis(axis, LONG / 2, DEEP / 2);
    const [dx, dy] = onAxis(axis, ...APART);
    /** Of the left tower the left corner stays where it is from step to step, of the right one the right corner. */
    const stepOf = (isLeft: boolean, side: number): FracRect => {
      const [x0, y1] = [mx - dx - HALF, my + dy + HALF];
      const [x1, y0] = [mx + dx + HALF, my - dy - HALF];
      return isLeft ? { x0, y0: y1 - side, x1: x0 + side, y1 } : { x0: x1 - side, y0, x1, y1: y0 + side };
    };
    const tower = (isLeft: boolean, row: number): void => {
      let z = 0;
      /** On the step below, before the walls of the next one. */
      const garden = (side: number, next: number, at: number): void => {
        const r = stepOf(isLeft, side);
        const width = (side - next) / 2;
        [0.2, 0.5, 0.8].forEach((part, i) => {
          const along = side * part;
          const [x, y] = isLeft ? [r.x1 - width, r.y0 + along] : [r.x0 + along, r.y1 - width];
          if (i === 1) k.bush(x, y, at, 4.4);
          else k.bush(x, y, at, 5.6, i ? LEAF.light : LEAF_2.light);
        });
      };
      STEPS.forEach(([side, part], i) => {
        const r = stepOf(isLeft, side);
        const to = zAt(part);
        const walls = body(k, r, z, to, s.wall, s.roof);
        offices(k, walls, i ? 1 : HALL + 3, to - z - 2, row + i * 20, s);
        if (i === 0) {
          entrance(k, r, walls, isLeft ? 'SE' : 'SW', s);
          lightOn(isLeft ? walls.se : walls.sw, isLeft);
        }
        if (i > 0) garden(STEPS[i - 1][0], side, z);
        ledge(k, r, to, i < 2 ? LAWN : WHITE);
        k.mass(r, to, ROUND * side);
        z = to + LEDGE;
      });
      crown(k, stepOf(isLeft, 0.84), z, top, isLeft, metal);
    };

    /** From the lantern: a warm edge of the wall beside it. */
    const lightOn = (w: Wall, isLeft: boolean): void => {
      const [near, far] = isLeft ? [1, 1 - wallPx(w, 4)] : [0, wallPx(w, 4)];
      const z = hangs - 27;
      glow([w.at(near, z + 44), w.at(far, z + 22), w.at(far, z - 22), w.at(near, z - 44)], CROWN_LIGHT, 0.85);
    };

    // Seen between the towers.
    const back = { x0: mx - 1.2, y0: my - 1.2, x1: mx - 0.55, y1: my - 0.55 };
    bed(k, back);
    for (const [bx, by, r] of [[0.16, 0.2, 9], [0.48, 0.18, 8], [0.18, 0.5, 7.5], [0.48, 0.48, 7]] as const) tree(k, back.x0 + bx, back.y0 + by, r, bx > by ? LEAF : LEAF_2);
    const deck = zAt(STEPS[0][1]) + LEDGE;
    const hangs = deck - 14;
    const glow = lampsOf(k);
    bridge(k, stepOf(true, STEPS[0][0]), stepOf(false, STEPS[0][0]), deck, glow);
    tower(true, 10);
    tower(false, 110);
    k.disc(mx + 0.3, my + 0.3, 0, 0.62, WHITE);
    k.disc(mx + 0.3, my + 0.3, 0, 0.56, s.sign);
    k.disc(mx + 0.3, my + 0.3, 0, 0.5, WHITE);
    for (const [part, alpha] of [[0.82, 0.16], [0.72, 0.26], [0.6, 0.4]]) glow(circle(k.point(mx + 0.3, my + 0.3, 0), part * CIRCLE_X, part * CIRCLE_Y, 18), CROWN_LIGHT, alpha);
    fountain(k, mx + 0.3, my + 0.3, 2.5);
    furnishCourt(k, rectOnAxis(axis, [1.9, LONG - 0.06], [DEEP - 0.42, DEEP - 0.06]), s.variant);
  },
  // Round and broad, with a garden path that winds round it from the hall up to a sloping garden on its top.
  (k, top, axis, s) => {
    const [x, y] = onAxis(axis, 1.5, 1.48);
    spiral(k, x, y, roundHall(k, x, y, s, 1.2), top, s);
    furnishCourt(k, rectOnAxis(axis, [2.98, LONG - 0.06], [0.14, DEEP - 0.06]), s.variant);
  },
];

/** Rounds of the path, and how far from the middle it begins and ends. */
const ROUNDS = 3;
const [WIDE, SLIM] = [1.1, 0.66];
const SEGMENTS = 9;
const FLOOR = 13;
/** So much higher is the right end of the roof than the left one. */
const SLOPE = 40;

/** Each round of offices stands back from the one below it, by as much as the path is wide. In front the path rises from the left to the right, and the roof with it. */
function spiral(k: BuildingKit, x: number, y: number, z0: number, top: number, s: Style): void {
  // The roof begins where the path has come round to the left end.
  const pitch = (top - SLOPE - z0) / ROUNDS;
  /** `way`: rounds from the foot. */
  const radius = (way: number): number => WIDE - (WIDE - SLIM) * Math.min(1, Math.max(0, way) / (ROUNDS - 0.5));
  const height = (way: number): number => z0 + pitch * Math.max(0, way);
  /** `part` 0 is the left end, 1 the right one. */
  const at = (part: number, r: number, z: number): Point => onCircle(x, y, r)(1 - part, z);
  const roofAt = (part: number): number => top - SLOPE * (1 + Math.cos(Math.PI * part)) / 2;
  const parts = Array.from({ length: SEGMENTS + 1 }, (_, i) => i / SEGMENTS);
  const pane = mix(s.glass, s.darkGlass, 0.55);
  // For the shadow and the scaffolding.
  for (let round = 0; round < ROUNDS; round++) k.masses.push({ rect: square(x, y, radius(round)), top: height(round + 0.75), round: radius(round) });
  for (let round = -1; round < ROUNDS; round++) {
    const wayAt = (part: number): number => round + part / 2;
    const rAt = (part: number): number => radius(wayAt(part));
    if (round >= 0) k.topPoly([...parts.map((part) => at(part, radius(wayAt(part) - 1), height(wayAt(part)))), ...[...parts].reverse().map((part) => at(part, rAt(part), height(wayAt(part))))], LAWN, 1);
    const foot = parts.map((part) => height(wayAt(part)));
    const head = parts.map((part) => (round === ROUNDS - 1 ? roofAt(part) : height(wayAt(part) + 1)));
    const strip = (low: (i: number) => number, high: (i: number) => number, from = 0, to = SEGMENTS, gap = 0): Point[] => {
      const along = parts.map((_, i) => i).slice(from, to + 1);
      const on = (i: number, z: number): Point => { const p = at(parts[i], rAt(parts[i]), z); return { x: p.x + (i === from ? gap : i === to ? -gap : 0), y: p.y }; };
      return [...along.map((i) => on(i, high(i))), ...[...along].reverse().map((i) => on(i, low(i)))];
    };
    k.poly(strip((i) => foot[i], (i) => head[i]), inShade(WHITE, 0.92), true);
    // Glass up to the rail of the path above it.
    const [sill, lintel] = [(i: number) => foot[i] + 2.5, (i: number) => head[i] - 8];
    for (let i = 0; i < SEGMENTS; i++) {
      // Where the path begins, the wall is too low for a window.
      if (lintel(i) - sill(i) < FLOOR) continue;
      const shade = LIGHT.left + (1 - LIGHT.left) * Math.min(1, i / (SEGMENTS * 0.55));
      k.glassPoly(strip(sill, lintel, i, i + 1, 0.9), glassInShade(mix(pane, s.lit, [0, 0.12, 0.4, 0.06][(i + round * 3 + 8) % 4]), shade), shade);
      for (let z = z0 + FLOOR * Math.floor((sill(i) - z0) / FLOOR); z < lintel(i + 1); z += FLOOR) {
        // What the slope of the path leaves of a floor.
        const [low, high] = [(j: number) => Math.max(sill(j), Math.min(lintel(j), z + 1.4)), (j: number) => Math.max(sill(j), Math.min(lintel(j), z + FLOOR - 0.6))];
        if (Math.min(high(i) - low(i), high(i + 1) - low(i + 1)) < 3) continue;
        // Three panes in a row belong to one office: single ones at random would look like a chequerboard.
        const row = Math.round((z - z0) / FLOOR);
        const roll = hash01(k.seed, 43, round, row, Math.floor((i + row) / 3));
        if (k.hasLamp(roll)) k.lampPoly(strip(low, high, i, i + 1, 0.9), shade, roll);
        else if (k.condition === 'derelict') k.glassPoly(strip(low, high, i, i + 1, 0.9), pane, shade, hash01(k.seed, 44, round, row, i));
      }
    }
    for (let z = z0 + FLOOR; z < top; z += FLOOR) {
      const on = parts.flatMap((_, i) => (z > sill(i) && z < lintel(i) && lintel(i) - sill(i) > FLOOR ? [i] : []));
      if (on.length > 1) k.line(on.map((i) => at(parts[i], rAt(parts[i]), z)), glassInShade(mix(pane, WHITE, 0.6), 0.92), 1.3);
    }
    // The rail of the path above it, which shines at night.
    const isLow = (i: number): boolean => head[i] - foot[i] < 7;
    const from = parts.findIndex((_, i) => !isLow(i));
    k.shining(() => k.glassPoly(strip((i) => head[i] - 6, (i) => head[i] - 2, from), CROWN_LIGHT));
    if (round < 0) continue;
    [0.1, 0.28, 0.46, 0.64, 0.82, 0.96].forEach((part, i) => {
      const [px, py] = spot(part, (radius(wayAt(part)) + radius(wayAt(part) - 1)) / 2 + 0.03);
      k.bush(px, py, height(wayAt(part)), [4.6, 3.4, 4][(i + round) % 3], (i + round) % 2 ? LEAF.light : LEAF_2.light);
    });
  }
  /** On the ground, as `at` on the screen. */
  function spot(part: number, r: number): [number, number] {
    const [cos, sin] = [Math.cos(Math.PI * (1 - part)), Math.sin(Math.PI * (1 - part))];
    return [x + (r * (sin + cos)) / Math.SQRT2, y + (r * (sin - cos)) / Math.SQRT2];
  }
  // A lawn on the slope, in a white rim.
  const around = Array.from({ length: SEGMENTS * 2 }, (_, i) => i / SEGMENTS);
  const roof = (r: number, down = 0): Point[] => around.map((part) => at(part, r, roofAt(part) - down));
  k.topPoly(roof(SLIM), WHITE, 1, true);
  k.topPoly(roof(SLIM - 0.09, 1), LAWN, 1);
  for (const [part, r, size] of [[1.62, 0.36, 8.5], [0.9, 0.34, 7], [0.24, 0.3, 6]] as const) {
    const from = k.shapes.length;
    tree(k, ...spot(part, r), size, size > 8 ? LEAF : LEAF_2);
    const up = top - (SLOPE * (1 + (r / SLIM) * Math.cos(Math.PI * part))) / 2;
    for (const shape of k.shapes.slice(from)) shape.points = shape.points.map((p) => ({ x: p.x, y: p.y - up }));
  }
  k.top = Math.max(k.top, top);
  k.mass(square(x, y, SLIM * 0.8), top);
}

/** Light of one lamp on what is round it: by night only, all on and off together. */
type Glow = (points: Point[], color: number, alpha?: number) => void;
function lampsOf(k: BuildingKit): Glow {
  let group: number | undefined;
  return (points, color, alpha = 1) => {
    if (!k.hasLamp(0)) return;
    // The first lamp of a building is on all night.
    k.lampPoly(points, 1, 0);
    const shape = k.shapes[k.shapes.length - 1];
    group ??= shape.lamp;
    Object.assign(shape, { color, alpha, lamp: group });
  };
}

/** A house of light under a roof that falls in one curve to the same side as the steps. */
function crown(k: BuildingKit, r: FracRect, z: number, top: number, isLeft: boolean, metal: number): void {
  const span = r.x1 - r.x0 + r.y1 - r.y0;
  const curve = (x: number, y: number): number => {
    const inwards = isLeft ? (x - y - r.x0 + r.y1) / span : 1 - (x - y - r.x0 + r.y1) / span;
    return z + 7 + (top - z - 7) * Math.sqrt(Math.max(0, 1 - inwards ** 2.2));
  };
  /** With more points on the straight walls, or the curve would have corners. */
  const finer = (points: [number, number][]): [number, number][] =>
    points.flatMap((p, i) => { const q = points[i + 1]; return q && Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.2 ? [p, ...[1, 2, 3].map((n): [number, number] => [p[0] + ((q[0] - p[0]) * n) / 4, p[1] + ((q[1] - p[1]) * n) / 4])] : [p]; });
  const front = finer(outline(r, FRONT));
  const end = outline(r, FRONT.slice(-1))[0];
  const back = finer([end, ...outline(r, BACK), front[0]]).slice(1, -1);
  const P = ([x, y]: [number, number], down = 0): Point => k.point(x, y, curve(x, y) - down);
  const foot = ([x, y]: [number, number]): Point => k.point(x, y, z);
  k.poly([...front.map((p) => P(p)), ...front.map(foot).reverse()], inShade(WHITE, 0.92), true);
  // Two panes in each straight wall and one round the bow.
  const posts = [1, 3, 5, 8, 10, 12];
  posts.slice(1).forEach((to, i) => {
    const part = front.slice(posts[i], to + 1);
    const shade = [0.8, 0.8, 0.92, 1, 1][i];
    k.shining(() => k.glassPoly([...part.map((p) => P(p, 5)), ...part.map(foot).reverse().map(({ x, y }) => ({ x, y: y - 2 }))], inShade(CROWN_LIGHT, shade), shade));
  });
  for (const i of posts) k.line([{ ...foot(front[i]), y: foot(front[i]).y - 1 }, P(front[i], 3)], inShade(WHITE, 0.95), 2.4);
  const roof = [...front, ...back].map((p) => P(p));
  const light = isLeft ? 1 : LIGHT.slopeSW;
  k.shining(() => {
    k.topPoly(roof, inShade(metal, light), light);
    // Seams along the fall of the roof, over the snow too.
    const [cx, cy, a, round] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2, ROUND * (r.x1 - r.x0)];
    for (const part of [-0.62, -0.21, 0.21, 0.62]) {
      const side = part * a;
      const reach = (Math.abs(side) < round / 2 ? a - round + Math.sqrt(round ** 2 / 2 - side ** 2) : a - Math.abs(side)) - 0.03;
      k.line(Array.from({ length: 9 }, (_, i): Point => { const t = reach * (i / 4 - 1); return P([cx + side + t, cy + side - t]); }), inShade(metal, light * 0.72), 1.4);
    }
    // The edge of the eaves.
    k.poly([...front.map((p) => P(p)), ...[...front].reverse().map((p) => P(p, 3.4))], inShade(metal, 0.66));
  });
  // Over the snow, or its edge would be lost before the sky and the snow behind it.
  k.line([...roof, roof[0]], ink(metal), 1.3);
  k.mass(r, top, ROUND * (r.x1 - r.x0));
}

/** From the right corner of the `left` tower to the left corner of the `right` one: an arch with trees on it. */
function bridge(k: BuildingKit, left: FracRect, right: FracRect, z: number, glow: Glow): void {
  const [a] = outline(left, [[1, 0, -45]]);
  const [b] = outline(right, [[0, 1, 135]]);
  const f = 0.2;
  const at = (part: number, out: number, up: number): Point => k.point(a[0] + (b[0] - a[0]) * part + out, a[1] + (b[1] - a[1]) * part + out, z + up);
  const parts = Array.from({ length: 11 }, (_, i) => -0.05 + (i * 1.1) / 10);
  const bend = (part: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, part)));
  const deck = (part: number): number => 7 * bend(part);
  const curve = (out: number, up: (part: number) => number): Point[] => parts.map((part) => at(part, out, up(part)));
  const under = (part: number): number => -40 + 26 * Math.sqrt(bend(part));
  k.poly([...curve(f, deck), ...curve(-f, deck).reverse()], LAWN, true);
  for (const [part, out, r] of [[0.2, -0.05, 6], [0.5, -0.1, 7.5], [0.8, -0.05, 6]] as const) {
    const [x, y] = [a[0] + (b[0] - a[0]) * part + out, a[1] + (b[1] - a[1]) * part + out];
    k.bush(x, y, z + deck(part) + 2, r, part === 0.5 ? LEAF_2.light : LEAF.light);
  }
  k.poly([...curve(f, (part) => deck(part) + 3), ...curve(f, under).reverse()], inShade(WHITE, 0.93), true);
  k.shining(() => k.glassPoly([...curve(f, (part) => deck(part) - 3), ...curve(f, (part) => deck(part) - 10).reverse()], CROWN_LIGHT));
  lantern(k, (a[0] + b[0]) / 2 + f, (a[1] + b[1]) / 2 + f, z + under(0.5), glow);
}

/** It hangs from `z`, clear of the arch: glass between gold posts, under a small roof. Pale by day, so that one sees it come on. */
function lantern(k: BuildingKit, x: number, y: number, z: number, glow: Glow): void {
  const r = 0.27;
  const [head, eave, foot] = [z - 15, z - 24, z - 46];
  k.line([k.point(x, y, z), k.point(x, y, head)], GOLD, 1.8);
  const [low, high] = [onCircle(x, y, r * 0.8), onCircle(x, y, r)];
  k.shining(() => k.round(x, y, [[foot - 6, r * 0.3, GOLD], [foot, r * 0.8, 0]], GOLD, 8));
  k.round(x, y, [[foot, r * 0.8, k.glass(mix(CROWN_LIGHT, WHITE, 0.6))], [eave, r, 0]], GOLD, 8);
  const turns = Array.from({ length: 9 }, (_, i) => i / 8);
  glow([...turns.map((turn) => high(turn, eave)), ...[...turns].reverse().map((turn) => low(turn, foot))], CROWN_LIGHT);
  k.shining(() => {
    for (const turn of [0.1, 0.37, 0.63, 0.9]) k.line([low(turn, foot), high(turn, eave)], GOLD, 1.6);
    k.round(x, y, [[eave, r * 1.2, GOLD], [head, r * 0.2, 0]], GOLD, 8);
  });
}
