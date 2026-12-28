/** Recipes for skyscrapers that only land of 3 by 3 tiles can carry: a broad base in the middle of the lot, and on it an outline that needs the room. Pure. */

import { CIRCLE_X, CIRCLE_Y, ROUND_SHADE_FROM, both, hash01, inset, mix, type Axis, type BuildingKit, type RoundSection, type Wall } from './buildingKit';
import type { FracRect, Point } from './massingGeometry';
import { SHOP_FLOOR, floors, glassOf, lowWing, roundGlass, shopFront, type Style } from './offices';
import { ROUND_WALLS, onAxis, onCircle, parapet, rectOnAxis } from './recipeParts';
import { furnishCourt } from './shopCourts';
import { archOn, between, crownLight, floorOf, lightAt, shafts } from './towerParts';
import { FORMS, type ZoneLook } from './zoneLooks';
import { COPPER, CROWN_LIGHT, GLASSES, LANDMARK, PETROL, SHOP_WINDOWS, SHUTTER, SIGNS } from '../style/buildingColors';
import { LAWN, LEAF_2, METAL_DARK, WHITE } from '../style/sharedColors';
import { LIGHT, SHADOW_ALPHA, SHADOW_COLOR, glassInShade, inShade, ink } from '../style/tone';

const [BRONZE, , TEAL] = GLASSES;
const GOLD = LANDMARK.gold;
const PODIUM = 27;
/** Of the low base under a garden, as wide as the lot. */
const GARDEN = SHOP_FLOOR + 1;
const STOREY = 12.5;
/** Of the base from the back edge of the lot, and half its width. */
const BACK = 0.14;

type Large = { half: number; onGarden?: true; draw: (k: BuildingKit, x: number, y: number, top: number, s: Style, axis: Axis) => void };

/** The base stands at the back of the lot, in the middle of its street, with a court along the whole front. */
export function largeSkyscraper(k: BuildingKit, { w, h }: ZoneLook, ofQuarter: Style, axis: Axis): void {
  const style = ofQuarter.glass === BRONZE[0] ? { ...ofQuarter, ...glassOf(PETROL) } : ofQuarter;
  const { half, onGarden, draw } = LARGE[style.form - FORMS];
  const [long, deep] = axis === 'x' ? [w, h] : [h, w];
  const [x, y] = onAxis(axis, long / 2, BACK + half);
  if (onGarden) lowWing(k, rectOnAxis(axis, [0.12, long - 0.12], [BACK, BACK + half * 2]), style, style.variant % 2 ? style.deck : undefined);
  draw(k, x, y, style.top, style, axis);
  furnishCourt(k, rectOnAxis(axis, [0.12, long - 0.06], [Math.min(BACK + half * 2 + 0.06, deep - 0.4), deep - 0.06]), style.variant);
}

// ---- parts ----

export const square = (x: number, y: number, half: number): FracRect => ({ x0: x - half, y0: y - half, x1: x + half, y1: y + half });

function podium(k: BuildingKit, r: FracRect, s: Style): void {
  const walls = k.box(r, 0, PODIUM, s.wall, s.roof);
  shopFront(k, walls, SHOP_FLOOR, s);
  floors(k, walls, SHOP_FLOOR, PODIUM, 1, s);
  parapet(k, r, PODIUM, WHITE, s.roof);
}

function needle(k: BuildingKit, x: number, y: number, z: number, height: number, color: number = GOLD): void {
  k.round(x, y, [[z - 1, 0.035, color], [z + height, 0.006, 0]], color, 4);
}

/** Half a side of a regular octagon, as a part of the distance from its middle to that side. */
const REGULAR = Math.SQRT2 - 1;

/** Of an octagon with this distance from its middle to a side, regular or a square with its corners `cut` less: from the left end of the wall to the south-west round the front, and back behind. */
function octagon(x: number, y: number, side: number, cut: number): [number, number][] {
  const c = side * cut;
  return [[-side, c], [-c, side], [c, side], [side, c], [side, -c], [c, -side], [-c, -side], [-side, -c]].map(([dx, dy]) => [x + dx, y + dy]);
}

/** Light on the walls of an octagon that face the viewer: only these three are seen, the two beside them edge on. */
const OCTAGON_WALLS = [['SW', 1, LIGHT.left], ['SE', 2, (LIGHT.left + LIGHT.right) / 2], ['SE', 3, LIGHT.right]] as const;

/** Eight walls, straight or leaning in; returns the three in sight. */
function octagonBody(k: BuildingKit, x: number, y: number, [side0, side1]: readonly [number, number], z0: number, z1: number, wall: number, roof: number, cut = REGULAR): Wall[] {
  const [low, high] = [octagon(x, y, side0, cut), octagon(x, y, side1, cut)];
  const P = ([px, py]: [number, number], z: number): Point => k.point(px, py, z);
  const walls = OCTAGON_WALLS.map(([side, i, shade]): Wall => {
    const at = (u: number, z: number, out = 0): Point => {
      const t = z / (z1 - z0);
      const [a, b] = [i, i + 1].map((j) => [0, 1].map((n) => low[j][n] + (high[j][n] - low[j][n]) * t));
      return k.point(a[0] + (b[0] - a[0]) * u + (i > 1 ? out : 0), a[1] + (b[1] - a[1]) * u + (i < 3 ? out : 0), z0 + z);
    };
    // The front one is as wide on the screen as a wall of so many tiles along a street.
    const tiles = side0 * (i === 2 ? (1 - cut) * 2 : 2 * cut);
    return { side, at, along: (u) => low[i][0] + (low[i + 1][0] - low[i][0]) * u, tiles, h: z1 - z0, shade };
  });
  // The two beside them come in sight where they lean in.
  const sides = side0 - side1 > 0.02 ? [[0, LIGHT.left * 0.95], [4, 0.96]] : [];
  k.solid([
    ...[...sides, ...OCTAGON_WALLS.map(([, i, shade]) => [i, shade])].map(([i, light]): [Point[], number] => [[P(high[i], z1), P(high[(i + 1) % 8], z1), P(low[(i + 1) % 8], z0), P(low[i], z0)], inShade(wall, light)]),
    ...(side1 > 0.02 ? [[high.map((p) => P(p, z1)), roof, 1] as [Point[], number, number]] : []),
  ]);
  return walls;
}

function lightArch(k: BuildingKit, w: Wall, u0: number, u1: number, z0: number, spring: number, rise: number): void {
  crownLight(k, w, archOn(w, u0, u1, z0, spring, rise));
}

const dome = (z: number, r: number, height: number, color: number): RoundSection[] => [[z, r, color], [z + height * 0.45, r * 0.88, color], [z + height * 0.8, r * 0.56, color], [z + height, r * 0.06, 0]];

/** A point on a round body: `turn` 0 is its right end on the screen, 1 its left end. */
const onRound = (k: BuildingKit, x: number, y: number) => {
  const c = k.point(x, y, 0);
  return (turn: number, r: number, z: number): Point => ({ x: c.x + Math.cos(Math.PI * turn) * r * CIRCLE_X, y: c.y - z + Math.sin(Math.PI * turn) * r * CIRCLE_Y });
};

/** A wide copper roof round a tower, from `half` a side at its edge to `next` where the wall goes on. It sags, and its corners turn up. */
function eaves(k: BuildingKit, x: number, y: number, half: number, next: number, z: number, rise: number): void {
  const turns = [-1, -0.82, -0.5, 0, 0.5, 0.82, 1];
  /** Both edges in sight, from the left corner round the front one to the right corner. */
  const at = (side: 0 | 1, turn: number, part: number, down = 0): Point => {
    const up = 7 * Math.abs(turn) ** 5 * (1 - part);
    const out = (half + (next - half) * part) * (1 + 0.05 * Math.abs(turn) ** 5 * (1 - part));
    const [dx, dy] = side ? [out, -out * turn] : [out * turn, out];
    return k.point(x + dx, y + dy, z + rise * part ** 1.6 + up - down);
  };
  const edge = (down: number): Point[] => ([0, 1] as const).flatMap((side) => turns.slice(side).map((turn) => at(side, turn, 0, down)));
  k.poly([...edge(0), ...edge(3).reverse()], GOLD, true);
  for (const [side, light] of [[0, LIGHT.slopeSW], [1, 1]] as const) for (const [from, to] of [[0, 0.5], [0.5, 1]]) {
    const shade = from ? light * 0.86 : light;
    k.topPoly([...turns.map((turn) => at(side, turn, from)), ...[...turns].reverse().map((turn) => at(side, turn, to))], inShade(COPPER, shade), shade);
  }
  k.line([...edge(0)], ink(COPPER), 1.2);
  k.line([at(0, 1, 0), at(0, 1, 0.5), at(0, 1, 1)], mix(COPPER, WHITE, 0.45), 1.4);
  for (const [side, turn] of [[0, -1], [1, 1]] as const) k.line([0, 0.5, 1].map((part) => at(side, turn, part)), ink(COPPER), 1.4);
}

// ---- the towers ----

const LARGE: readonly Large[] = [
  // A pagoda of offices: upright tiers, each narrower and lower than the one below it, under wide eaves.
  {
    half: 1.08,
    draw(k, x, y, top, s) {
      podium(k, square(x, y, 1.08), s);
      // Small windows would make a house or a temple of it.
      const glass = { ...s, facade: 'curtain' as const };
      const [rise, lantern] = [9, 48];
      const halves = [0.78, 0.63, 0.49, 0.36, 0.22];
      let z = PODIUM;
      [0.34, 0.27, 0.22, 0.17].forEach((part, i) => {
        const h = Math.round((top - lantern - PODIUM) * part) - rise;
        floors(k, k.box(square(x, y, halves[i]), z, h, s.wall, s.roof), 0, h - 4, 10 + i * 10, glass);
        eaves(k, x, y, halves[i] + 0.17, halves[i + 1], z + h, rise);
        z += h + rise;
      });
      for (const w of both(k.box(square(x, y, 0.22), z, 23, WHITE, WHITE))) k.shining(() => { for (const u of [0.1, 0.55]) k.pane(w, u, u + 0.35, 2, 20, CROWN_LIGHT); });
      eaves(k, x, y, 0.38, 0.02, z + 23, top - z - 23);
      k.mass(square(x, y, 0.2), top);
      k.ball(x, y, top - 2, 3, GOLD);
    },
  },
  // Stone with eight sides under a king's crown.
  {
    half: 1.0,
    draw(k, x, y, top, s) {
      podium(k, square(x, y, 1.0), s);
      const crown = top - 50;
      const low = Math.round(PODIUM + (crown - PODIUM) * 0.4);
      const stone = (side: number, z0: number, z1: number): void => {
        octagonBody(k, x, y, [side, side], z0, z1, s.wall, s.roof).forEach((w) => shafts(k, w, s, 5, 8, 1));
        octagonBody(k, x, y, [side + 0.04, side + 0.04], z1 - 2, z1 + 2, WHITE, s.roof);
      };
      stone(0.78, PODIUM, low);
      stone(0.6, low + 2, crown);
      const [foot, rim, points] = [0.56, 0.78, crown + 26];
      /** A gold point on each side of the rim, seen from within at the back. */
      const teeth = (from: number, to: number, light: number): void => {
        const edge = octagon(x, y, rim, REGULAR);
        for (let i = from; i < to; i++) {
          const [p, q] = [edge[i % 8], edge[(i + 1) % 8]];
          const at = (u: number, up: number, out = 1): Point => k.point(x + (p[0] + (q[0] - p[0]) * u - x) * out, y + (p[1] + (q[1] - p[1]) * u - y) * out, points + up);
          k.shining(() => k.poly([at(0, 0), at(0, 5), at(0.5, 20, 1.12), at(1, 5), at(1, 0)], inShade(GOLD, i < 4 ? OCTAGON_WALLS[i - 1][2] : light), true));
        }
      };
      const cup = octagonBody(k, x, y, [foot, rim], crown + 2, points, WHITE, s.roof);
      for (const w of cup) for (const u of [0.27, 0.73]) lightArch(k, w, u - 0.18, u + 0.18, 4, 13, 7);
      teeth(5, 8, 0.7);
      k.shining(() => k.round(x, y, [[points, 0.4, k.glass(CROWN_LIGHT)], [points + 7, 0.4, 0]], s.roof, 9));
      k.round(x, y, dome(points + 7, 0.44, top - points - 7, s.glass), s.glass, 9);
      teeth(1, 4, 1);
      k.mass(square(x, y, 0.5), top);
      needle(k, x, y, top, 14);
    },
  },
  // Four round towers close together, each higher than the last, on a round hall with columns.
  {
    half: 1.18,
    draw(k, x, y, top, s) {
      const hall = roundHall(k, x, y, s);
      const [r, d] = [0.37, 0.35];
      const eaveOf = (part: number): number => Math.round(hall + (top - 15 - hall) * part);
      [[-1, -1, 1], [1, -1, 0.56], [-1, 1, 0.78], [1, 1, 0.36]].forEach(([dx, dy, part], i) => {
        // The front one hides the foot of the one at the back.
        const foot = i === 0 ? eaveOf(0.36) - 26 : hall;
        const [cx, cy] = [x + dx * d, y + dy * d];
        const eave = eaveOf(part);
        k.drum(cx, cy, r, foot, eave - foot, Math.round((eave - foot) / 13.5), 4, { wall: mix(s.second, WHITE, 0.4), roof: s.roof, ...roundGlass(s), fill: 0.72 });
        k.round(cx, cy, [[eave - 1, r * 1.07, WHITE], [eave + 2, r * 1.07, 0]], s.roof, 7);
        k.round(cx, cy, dome(eave + 2, r * 0.92, 13, s.glass), s.glass, 4);
      });
      k.mass(square(x - d, y - d, r), top);
      needle(k, x - d, y - d, top, 20, WHITE);
    },
  },
  // It turns as it rises.
  {
    half: 1,
    onGarden: true,
    draw(k, x, y, top, s) {
      // Its lowest floor stands askew, and without a plinth and a shadow it would look cut out of paper.
      k.shapes.push({ points: [k.point(x - 0.84, y + 0.84, GARDEN), k.point(x - 0.87, y + 0.95, GARDEN), k.point(x + 0.81, y + 0.95, GARDEN), k.point(x + 0.84, y + 0.84, GARDEN)], color: SHADOW_COLOR, alpha: SHADOW_ALPHA });
      k.prop(square(x, y, 0.84), GARDEN, 5, WHITE, WHITE);
      const FOOT = GARDEN + 5;
      const count = Math.round((top - FOOT) / STOREY);
      const frame = mix(s.steel, WHITE, 0.5);
      const pane = mix(s.glass, s.darkGlass, 0.75);
      const angleOf = (part: number): number => Math.PI * (-0.25 + 0.75 * part);
      /** Corners of a floor; the wall between corner i and i + 1 looks towards `angle + i / 2 turns`. */
      const corner = (level: number, i: number, dz = 0): Point => {
        const part = level / count;
        const [angle, r] = [angleOf(part) + (i - 0.5) * (Math.PI / 2), (0.58 - 0.07 * part) * Math.SQRT2];
        return k.point(x + r * Math.cos(angle), y + r * Math.sin(angle), FOOT + ((top - FOOT) * level) / count + dz);
      };
      const levels = Array.from({ length: count + 1 }, (_, level) => [0, 1, 2, 3].map((i) => corner(level, i)));
      const ends = levels.map((points) => [...points].sort((a, b) => a.x - b.x));
      // Its lowest edge has two sides.
      const front = levels[0].reduce((a, b) => (b.y > a.y ? b : a));
      k.poly([...ends.map(([p]) => p), ...ends.map((p) => p[3]).reverse(), front], frame, true);
      for (let level = 0; level < count; level++) for (let i = 0; i < 4; i++) {
        const [a, b, c, d] = [corner(level, i, 1), corner(level, i + 1, 1), corner(level + 1, i + 1, -1), corner(level + 1, i, -1)];
        // The corners go round to the left on the screen, so a wall in sight has its end on the left.
        if (a.x - b.x < 5 || d.x - c.x < 5) continue;
        const light = lightAt(angleOf((level + 0.5) / count) + (i * Math.PI) / 2);
        const inwards = (p: Point, q: Point): Point => between(p, q, 2.2 / Math.abs(p.x - q.x));
        const floor = [inwards(a, b), inwards(b, a), inwards(d, c), inwards(c, d)] as const;
        if (level === count - 1) k.shining(() => k.glassPoly([floor[0], floor[1], floor[3], floor[2]], inShade(CROWN_LIGHT, light), light));
        else if (level === 0) k.glassPoly([a, b, c, d], glassInShade(s.darkGlass, light * 0.7), light, 1, k.hasLamp(0));
        else floorOf(k, floor, mix(pane, s.lit, 0.5 * (level / count)), light, [71, level, i]);
      }
      k.topPoly(levels[count], WHITE, 1, true);
      k.topPoly(levels[count].map((p) => { const c = k.point(x, y, top); return { x: c.x + (p.x - c.x) * 0.74, y: c.y + (p.y - c.y) * 0.74 }; }), LAWN, 1);
      k.mass(square(x, y, 0.66), top);
    },
  },
  // Boxes of glass, one pushed to the left, the next to the right.
  {
    half: 0.92,
    onGarden: true,
    draw(k, x, y, top, s) {
      const count = 4;
      const height = (top - GARDEN) / count;
      const night = { ...s, glass: s.darkGlass, darkGlass: inShade(s.darkGlass, 0.8) };
      for (let i = 0; i < count; i++) {
        const [out, next] = [i, i + 1].map((box) => (box % 2 ? 0.17 : -0.17));
        const r = square(x + out, y - out, 0.64 - 0.035 * i);
        const [z, to] = [Math.round(GARDEN + height * i), Math.round(GARDEN + height * (i + 1))];
        const walls = k.box(r, z, to - z, WHITE, WHITE);
        k.flat(inset(r, 0.09), to, LAWN);
        floors(k, walls, 3, to - z - 4, 10 + i * 20, { ...(i % 2 ? night : s), facade: i % 2 ? 'ribbons' : 'curtain' });
        if (i === count - 1) continue;
        // In the shadow of the box above, where that one stands out.
        const wall = next > out ? walls.se : walls.sw;
        k.glassPoly([wall.at(0, wall.h), wall.at(1, wall.h), wall.at(1, wall.h - 7), wall.at(0, wall.h - 7)], glassInShade(s.darkGlass, 0.55), wall.shade);
      }
      const [mx, my] = [x + 0.17, y - 0.17];
      k.line([k.point(mx, my, top), k.point(mx, my, top + 16)], METAL_DARK, 1.6);
      k.shining(() => k.round(mx, my, [[top + 15, 0.03, SIGNS[0]], [top + 18, 0.03, 0]], SIGNS[0], 5));
    },
  },
  // A slab with a round top, and a round hole in it.
  {
    half: 0.92,
    onGarden: true,
    draw(k, x, y, top, s, axis) {
      const [ca, cb] = onAxis(axis, x, y);
      const [half, deep, hole] = [0.9, 0.26, 0.55];
      const PX = 40;
      const zc = top - half * PX;
      const P = (a: number, z: number, front = true): Point => k.point(...onAxis(axis, ca + a, cb + (front ? deep : -deep)), z);
      const [wide, narrow] = axis === 'x' ? [LIGHT.left, LIGHT.right] : [LIGHT.right, LIGHT.left];
      const wall = mix(s.wall, WHITE, 0.35);
      const turns = Array.from({ length: 13 }, (_, i) => (Math.PI * i) / 12);
      const arc = (i: number, front: boolean): Point => P(half * Math.cos(turns[i]), zc + half * PX * Math.sin(turns[i]), front);
      const outline = mix(ink(wall), wall, 0.3);
      // The end wall and the round top.
      k.poly([P(half, GARDEN), P(half, zc), P(half, zc, false), P(half, GARDEN, false)], inShade(wall, narrow), true);
      const slope = [1, 1, 0.96, 0.92, 0.9, 0.9, 0.9, 0.86, 0.8, 0.74, 0.7, 0.66];
      for (let i = 11; i >= 0; i--) k.topPoly([arc(i, true), arc(i + 1, true), arc(i + 1, false), arc(i, false)], inShade(WHITE, slope[i]), slope[i]);
      k.line(turns.map((_, i) => arc(i, false)), outline, 1.4);
      // Two halves round the hole.
      const rim = (sign: 1 | -1): Point[] => [P(0, zc + hole * PX), ...turns.slice(1, -1).map((t) => P(sign * hole * Math.sin(t), zc + hole * PX * Math.cos(t))), P(0, zc - hole * PX)];
      for (const sign of [1, -1] as const) {
        const outer = Array.from({ length: 7 }, (_, i) => P(sign * half * Math.cos((Math.PI / 12) * i), zc + half * PX * Math.sin((Math.PI / 12) * i)));
        k.poly([P(0, GARDEN), P(sign * half, GARDEN), ...outer, ...rim(sign)], inShade(wall, wide));
      }
      // Its outline on the left; on the right the end wall has one.
      k.line([P(-half, GARDEN), ...[12, 11, 10, 9].map((i) => arc(i, true))], outline, 1.4);
      // Inside the hole, as far as it is seen.
      const ring = Array.from({ length: 25 }, (_, i) => (Math.PI * i) / 12);
      const inside = (t: number, front: boolean): Point => P(hole * Math.cos(t), zc + hole * PX * Math.sin(t), front);
      for (let i = 0; i < 24; i++) {
        const quad = [inside(ring[i], true), inside(ring[i + 1], true), inside(ring[i + 1], false), inside(ring[i], false)];
        const area = quad.reduce((sum, p, j) => { const q = quad[(j + 1) % 4]; return sum + p.x * q.y - q.x * p.y; }, 0);
        if (area * (axis === 'x' ? -1 : 1) > 0) k.shining(() => k.poly(quad, k.glass(CROWN_LIGHT)));
      }
      k.line([...ring.map((t) => inside(t, true))], WHITE, 3);
      // Floors of glass, up to the hole and round it.
      const count = Math.round((top - GARDEN) / STOREY);
      const pane = mix(s.glass, s.darkGlass, 0.7);
      const edge = (r: number, z: number): number => Math.sqrt(Math.max(0, r * r - ((z - zc) / PX) ** 2));
      for (let level = 0; level < count; level++) {
        const [from, to] = [GARDEN + ((top - GARDEN) * level) / count + 1.6, GARDEN + ((top - GARDEN) * (level + 1)) / count - 1];
        const outer = (z: number): number => (z <= zc ? half : edge(half, z)) - 0.1;
        const inner = (z: number): number => edge(hole + 0.08, z);
        const parts = inner(from) + inner(to) > 0.02 ? [[1, 1], [-1, 1]] : [[1, 0]];
        parts.forEach(([sign, open], i) => {
          if (outer(to) < 0.1) return;
          const [a0, a1, b0, b1] = open ? [inner(from), outer(from), inner(to), outer(to)] : [-outer(from), outer(from), -outer(to), outer(to)];
          const quad = [P(sign * a0, from), P(sign * a1, from), P(sign * b0, to), P(sign * b1, to)] as const;
          const color = mix(pane, s.lit, 0.45 * (level / count));
          // Beside the hole the panes are dark at night, so that it alone shines.
          if (open) {
            k.glassPoly([quad[0], quad[1], quad[3], quad[2]], glassInShade(color, wide), wide, hash01(k.seed, 73, level, i));
            return;
          }
          floorOf(k, quad, color, wide, [73, level, i], () => {
            // It mirrors the sky in a slanted band.
            const sky = ((level * 0.075 + 0.1) % 1.5) * (axis === 'x' ? 1 : -1) + (axis === 'x' ? 0 : 1);
            if (k.condition === 'derelict' || sky < 0 || sky > 0.72) return;
            const part = (p: number): Point[] => [between(quad[0], quad[1], p), between(quad[2], quad[3], p)];
            const [[a, d], [b, c]] = [part(sky), part(sky + 0.28)];
            k.glassPoly([a, b, c, d], glassInShade(mix(pane, s.lit, 0.45), wide), wide);
          });
        });
        if (to < zc) floorOf(k, [between(P(half, from), P(half, from, false), 0.14), between(P(half, from), P(half, from, false), 0.86), between(P(half, to), P(half, to, false), 0.14), between(P(half, to), P(half, to, false), 0.86)], pane, narrow, [74, level]);
      }
      k.mass(rectOnAxis(axis, [ca - half, ca + half], [cb - deep, cb + deep]), top);
    },
  },
  // A tulip of glass: a waist, a cup, and four petals round a garden, one to each side of the lot, so that it looks the same from every side of the city.
  {
    half: 1.02,
    draw(k, x, y, top, s) {
      podium(k, square(x, y, 1.02), s);
      const petals = 110;
      const rim = top - petals;
      /** By height, from the podium to the tips, which bend outwards. */
      const RADII = [0.68, 0.6, 0.57, 0.63, 0.75, 0.87, 0.93, 0.9, 0.89, 1.02];
      const radius = (z: number): number => {
        const part = Math.max(0, Math.min(0.999, (z - PODIUM) / (top - PODIUM))) * (RADII.length - 1);
        const i = Math.floor(part);
        const t = part - i;
        const [p, q, r, u] = [RADII[Math.max(0, i - 1)], RADII[i], RADII[i + 1], RADII[Math.min(RADII.length - 1, i + 2)]];
        return q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - u + t * (3 * (q - r) + u - p)));
      };
      const at = (turn: number, z: number): Point => onCircle(x, y, radius(z))(turn, z);
      const pane = mix(s.glass, s.darkGlass, 0.6);
      /** Of a petal, `up` 0..1 its height. */
      const halfOf = (up: number): number => 0.25 * Math.max(0, 1 - up ** 2.4) ** 0.6;
      const ups = [0, 0.25, 0.4, 0.55, 0.68, 0.79, 0.88, 0.94, 0.98, 1];
      /** One edge of a petal, or its middle, from the foot up. */
      const edge = (turn: number, side: number, high = 1): Point[] => ups.map((up) => at(turn + side * halfOf(up), rim + up * petals * high));
      const petal = (turn: number, from: number, to: number, high = 1): Point[] => [...edge(turn, from, high), ...edge(turn, to, high).reverse(), ...[0.75, 0.5, 0.25].map((part) => at(turn + 0.25 * (from + (to - from) * part), rim))];
      const rimOf = (points: Point[]): void => k.line(points, ink(WHITE), 1.4);
      const freeEdge = (turn: number, from: number, to: number): void => rimOf([...edge(turn, from), ...edge(turn, to).reverse()]);
      // The inside of those at the back, and of the two at the sides as far as it is seen: glass in a frame of gold light. All gold between the shrubs it would be an ear of corn.
      for (const [turn, from, to] of [[1.5, -1, 1], [1, 0, 1], [2, -1, 0]] as const) {
        const light = turn === 1.5 ? 1 : 0.86;
        k.shining(() => k.poly(petal(turn, from, to), inShade(mix(GOLD, CROWN_LIGHT, 0.6), light)));
        k.glassPoly(petal(turn, from * 0.72, to * 0.72, 0.93), glassInShade(mix(s.lit, WHITE, 0.25), light), light);
        freeEdge(turn, from, to);
      }
      // As high as the gaps between the petals begin.
      const garden = rim + petals * 0.5;
      k.round(x, y, [[rim, radius(garden) - 0.05, WHITE], [garden, radius(garden) - 0.05, 0]], LAWN, 8);
      for (const [turn, r] of [[1.75, 8], [1.25, 8], [0.25, 9], [0.75, 9]] as const) {
        const [dx, dy] = [0.5 * Math.cos((turn - 0.25) * Math.PI), 0.5 * Math.sin((turn - 0.25) * Math.PI)];
        k.bush(x + dx, y + dy, garden + 2, r);
        k.bush(x + dx * 0.8, y + dy * 0.8, garden + 15, r * 0.8, LEAF_2.light);
      }
      const count = Math.round((rim - PODIUM) / 13);
      const heights = Array.from({ length: count + 1 }, (_, i) => PODIUM + ((rim - PODIUM) * i) / count);
      const arc = (z: number): Point[] => Array.from({ length: 11 }, (_, i) => at(1 - i / 10, z));
      // Up under the feet of the petals, which have other corners: what is behind the tower would show through between them.
      k.poly([...heights.map((z) => at(1, z)).reverse(), ...arc(PODIUM), ...heights.map((z) => at(0, z)), ...arc(rim + 2).reverse()], WHITE);
      const floorsOf = (z0: number, z1: number, levels: number, row: number, cellsAt: (up: number) => readonly (readonly [number, number])[]): void => {
        for (let level = 0; level < levels; level++) {
          const [from, to] = [z0 + ((z1 - z0) * level) / levels + 1.4, z0 + ((z1 - z0) * (level + 1)) / levels - 1.6];
          const [low, high] = [cellsAt((from - z0) / petals), cellsAt((to - z0) / petals)];
          low.forEach(([right, left], i) => floorOf(k, [at(left, from), at(right, from), at(high[i][1], to), at(high[i][0], to)], mix(pane, s.lit, 0.6 * ((from - PODIUM) / (top - PODIUM))), lightAt(Math.PI * ((left + right) / 2 - 0.25)), [72, row + level, i]));
        }
      };
      floorsOf(PODIUM, rim, count, 0, () => Array.from({ length: 8 }, (_, i) => [(i + 0.05) / 8, (i + 0.95) / 8] as const));
      for (const [turn, from, to] of [[1, -1, 0], [0, 0, 1], [0.5, -1, 1]] as const) {
        k.poly(petal(turn, from, to), WHITE);
        const cells = (to - from) * 2;
        floorsOf(rim, top - 5, 8, 40 + turn * 40, (up) => {
          const half = halfOf(up) * 0.95;
          return Array.from({ length: cells }, (_, i) => [turn + half * (from + (i + 0.05) / 2), turn + half * (from + (i + 0.95) / 2)]);
        });
        // Only its free edges: a line at its foot would look like a crack.
        freeEdge(turn, from, to);
      }
      for (const turn of [1, 0]) rimOf(heights.map((z) => at(turn, z)));
      rimOf(arc(PODIUM));
      k.mass(square(x, y, 0.67), top);
    },
  },
];

/** The foot of round towers: shops behind a ring of columns. Returns its height. */
export function roundHall(k: BuildingKit, x: number, y: number, s: Style, r = 1.02): number {
  const [height, n, STEP] = [24, 13, 2];
  // A step under the columns, or their feet would make waves of the outline under the pointer.
  k.round(x, y, [[0, r * 1.147, WHITE], [STEP, r * 1.147, 0]], WHITE, 12);
  k.roundBody(x, y, [[STEP, r, s.wall], [height, r, 0]], s.roof);
  const at = onRound(k, x, y);
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i + 0.12) / n, (i + 0.88) / n];
    const shade = i / n > ROUND_SHADE_FROM ? LIGHT.left : 1;
    k.glassPoly([at(b, r, 17), at(a, r, 17), at(a, r, STEP + 1), at(b, r, STEP + 1)], glassInShade(TEAL[1], shade), shade, i / n, k.hasLamp(i / n));
  }
  for (let i = 0; i <= n; i++) k.line([at(i / n, r * 1.108, STEP), at(i / n, r * 1.108, height - 2)], inShade(WHITE, i / n > ROUND_SHADE_FROM ? LIGHT.left : 1), 3.6);
  k.round(x, y, [[height - 4, r * 1.147, s.sign], [height - 1, r * 1.147, WHITE], [height + 2, r * 1.147, 0]], s.roof, 12);
  const turnAt = onRound(k, x, y);
  // Where the goods come in, and the way into the shops, which covers it at a street.
  for (const [, turn, light] of ROUND_WALLS) k.poly([turnAt(turn + 0.05, r + 0.01, 14), turnAt(turn - 0.05, r + 0.01, 14), turnAt(turn - 0.05, r + 0.01, STEP), turnAt(turn + 0.05, r + 0.01, STEP)], inShade(SHUTTER.door, light));
  const porch = (rect: FracRect, side: 'sw' | 'se'): void => {
    const w = k.prop(rect, 0, 17, s.sign, WHITE)[side];
    k.pane(w, 0.12, 0.88, 0, 12, SHOP_WINDOWS.lit);
    k.awning(w, 0, 1, 16, s.sign, WHITE);
  };
  k.atStreet('SW', () => porch({ x0: x - 0.34, y0: y + r - 0.07, x1: x + 0.34, y1: y + r + 0.24 }, 'sw'));
  k.atStreet('SE', () => porch({ x0: x + r - 0.07, y0: y - 0.34, x1: x + r + 0.24, y1: y + 0.34 }, 'se'));
  return height + 2;
}
