/** Recipes for skyscrapers, the shops and offices at High density: four forms in the colours of any quarter, and a signature tower for each quarter. Pure. */

import { both, hash01, inset, mix, wallPx, type Axis, type BuildingKit, type Wall } from './buildingKit';
import type { FracRect, Point } from './massingGeometry';
import { BRONZE_WALL, MAST, SHOP_FLOOR, floors, glassOf, glassRoof, lowWing, roundGlass, shopFront, styleOf, type Style } from './offices';
import { longAxis, onAxis, parapet, rectOnAxis, type Span } from './recipeParts';
import { furnishCourt } from './shopCourts';
import { skyscraperClass, type ZoneLook } from './zoneLooks';
import { COPPER, CROWN_LIGHT, GLASSES, HOME_ROOFS, LANDMARK, SIGNS } from '../style/buildingColors';
import { LAWN, LEAF, METAL_DARK, WHITE } from '../style/sharedColors';
import { LIGHT, glassInShade, inShade, ink } from '../style/tone';

const [BRONZE, JADE, TEAL, COBALT] = GLASSES;

/** Slim enough to be a tower on any lot; [across, along] in tiles by class. */
const FOOT = [[0.6, 0.86], [0.62, 1.05], [1.12, 1.12], [1.45, 1.45], [1.45, 1.45]] as const;

/** Slim towers on podiums hardly wider than they are, at the back of a paved plaza. */
export function skyscraper(k: BuildingKit, look: ZoneLook): void {
  const { w, h, street } = look;
  const style = styleOf(look);
  const axis = w === h && street ? street : longAxis(w, h, style.flip);
  const [long, short] = [Math.max(w, h), Math.min(w, h)];
  const [wide, deep] = FOOT[skyscraperClass(w, h)];
  const across = Math.min(wide, short - 0.32);
  const along = Math.min(deep, long - 0.36);
  const front = short === 1 ? 0.88 : 0.2 + across;
  // The long lot has room for a lower neighbour of another form.
  const starts = long >= 4 ? [0.16, long / 2 + 0.2] : [0.16];
  starts.forEach((from, i) => {
    podiumOf(k, rectOnAxis(axis, [from - 0.04, from + along + 0.04], [0.12, front]), style);
    const tower = rectOnAxis(axis, [from, from + along], [0.16, 0.16 + across]);
    if (i === 0) TOWERS[style.form](k, tower, PODIUM, style.top, axis, style);
    else TOWERS[(style.form + 2) % 5](k, tower, PODIUM, Math.round(PODIUM + (style.top - PODIUM) * 0.52), axis, { ...style, wall: style.second });
    // Two in three have a pavilion beside the tower, at the back of the plaza.
    const beside: Span = [from + along + 0.04, i + 1 < starts.length ? starts[i + 1] - 0.04 : long - 0.12];
    if (beside[1] - beside[0] < 0.3) return;
    const hasPavilion = style.variant % 3 !== 0;
    const back = short === 1 ? 0.56 : 0.12 + across * 0.8;
    if (hasPavilion) lowWing(k, rectOnAxis(axis, beside, [0.12, back]), style);
    if (short === 1) furnishCourt(k, rectOnAxis(axis, [beside[0], beside[1] + 0.06], [hasPavilion ? back : 0.12, 0.94]), style.variant);
  });
  if (short > 1) furnishCourt(k, rectOnAxis(axis, [0.12, long - 0.06], [front, short - 0.06]), style.variant);
}

const PODIUM = 27;

function podiumOf(k: BuildingKit, r: FracRect, style: Style): void {
  const walls = k.box(r, 0, PODIUM, style.wall, style.roof);
  shopFront(k, walls, SHOP_FLOOR, style);
  floors(k, walls, SHOP_FLOOR, PODIUM, 1, style.glass === BRONZE[0] ? { ...style, ...glassOf(TEAL) } : style);
  parapet(k, r, PODIUM, WHITE, style.roof);
}

type Tower = (k: BuildingKit, r: FracRect, z0: number, top: number, axis: Axis, style: Style) => void;

const widthOf = (r: FracRect): number => Math.min(r.x1 - r.x0, r.y1 - r.y0);

const TOWERS: readonly Tower[] = [
  // Setbacks: stone piers, a stepped crown and a spire.
  (k, r, z0, top, _axis, s) => {
    const stone = { ...s, facade: 'piers' as const };
    const min = widthOf(r);
    const crown = top - 14;
    const tiers = [[0, 0.52], [0.09, 0.82], [0.18, 1]] as const;
    let z = z0;
    tiers.forEach(([inwards, part], i) => {
      const to = Math.round(z0 + (crown - z0) * part);
      const rect = inset(r, min * inwards);
      const walls = k.box(rect, z, to - z, s.wall, s.roof);
      floors(k, walls, 0, to - z, 10 + i * 20, stone);
      parapet(k, rect, to, WHITE, s.roof);
      z = to;
    });
    const cap = inset(r, min * 0.27);
    for (const wall of both(k.box(cap, crown, 7, s.wall, s.roof))) k.pane(wall, 0.12, 0.88, 1.5, 5.5, CROWN_LIGHT);
    k.hip(cap, crown + 7, 7, COPPER, 0);
    k.round((cap.x0 + cap.x1) / 2, (cap.y0 + cap.y1) / 2, [[top - 1, 0.03, MAST], [top + 20, 0.008, 0]], WHITE, 4);
  },
  // A sheet of glass, cut off at a slant.
  (k, r, z0, top, axis, s) => {
    const slope = Math.min(34, (top - z0) * 0.16);
    const glass = { ...s, facade: 'curtain' as const, frame: s.steel };
    const low = top - slope - z0;
    floors(k, k.wedge(r, z0, low, top - z0, axis, s.steel, s.steel), 0, low, 10, glass);
    glassRoof(k, r, z0 + low, top, axis, s);
    const [x, y] = [r.x0 + 0.06, r.y0 + 0.06];
    // Dark: before a pale tower the lamp would hang in the air.
    k.line([k.point(x, y, top - 2), k.point(x, y, top + 16)], METAL_DARK, 1.6);
    k.shining(() => k.round(x, y, [[top + 15, 0.03, SIGNS[0]], [top + 18, 0.03, 0]], SIGNS[0], 5));
  },
  // Round, with a lit ring and a dome.
  (k, r, z0, top, _axis, s) => {
    const radius = widthOf(r) * 0.53;
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const eave = top - 16;
    k.drum(x, y, radius, z0, eave - z0, Math.round((eave - z0) / 13), 7, { wall: mix(s.second, WHITE, 0.4), roof: s.roof, ...roundGlass(s), fill: 0.72 });
    k.shining(() => k.round(x, y, [[eave, radius * 0.8, k.glass(CROWN_LIGHT)], [eave + 5, radius * 0.8, 0]], s.roof, 10));
    k.round(x, y, [[eave + 5, radius * 0.8, COPPER], [eave + 11, radius * 0.6, COPPER], [top, radius * 0.12, 0]], COPPER, 8);
    k.round(x, y, [[top, 0.025, MAST], [top + 14, 0.008, 0]], WHITE, 4);
  },
  // Narrower with every floor, up to a point.
  (k, r, z0, top, _axis, s) => {
    const min = widthOf(r);
    const shoulder = top - 22;
    const d = min * 0.2;
    floors(k, k.taper(r, z0, shoulder - z0, d, s.wall, s.roof), 0, shoulder - z0, 10, { ...s, facade: 'ribbons' });
    const tip = inset(r, d);
    for (const wall of both(k.walls(tip, shoulder - 5, 5))) k.pane(wall, 0, 1, 0, 4, CROWN_LIGHT);
    k.hip(tip, shoulder, 22, s.glass, 0);
    k.round((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, [[top - 1, 0.02, MAST], [top + 14, 0.006, 0]], WHITE, 4);
  },
  (k, r, z0, top, axis, s) => SIGNATURES[s.quarter](k, r, z0, top, axis, s),
];

// ---- the signature tower of each quarter, in colours of its own ----

const GOLD = LANDMARK.gold;
const BRICK = 0xdf8f66;
const TILES = HOME_ROOFS[2][0];

const SIGNATURES: readonly Tower[] = [
  // Old brick: art deco, with a crown of three arches one above the other, like a fan.
  (k, r, z0, top) => {
    const min = widthOf(r);
    // On a low one the crown would be higher than the tower below it.
    const rise = Math.min(min * 21, (top - z0) * 0.12);
    const step = rise * 0.78;
    const foot = Math.round(top - rise - step * 2);
    let z = z0;
    [[0, 0.4], [0.065, 0.7], [0.13, 1]].forEach(([inwards, part]) => {
      const to = Math.round(z0 + (foot - z0) * part);
      const rect = inset(r, min * inwards);
      for (const w of both(k.box(rect, z, to - z, BRONZE_WALL, COPPER))) shafts(k, w, BRONZE, 2, 3, 0);
      z = to;
    });
    fanCrown(k, [0, 1, 2].map((i) => ({ rect: inset(r, min * (0.13 + 0.09 * i)), spring: foot + step * i })), rise);
    k.round((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, [[top - 2, 0.035, GOLD], [top + 20, 0.006, 0]], GOLD, 4);
  },
  // Garden: white, and a green terrace on this side and that all the way up.
  (k, r, z0, top, axis) => {
    const cut = { x: (r.x1 - r.x0) * 0.17, y: (r.y1 - r.y0) * 0.17 };
    let [rect, z] = [r, z0];
    [0.3, 0.48, 0.64, 0.79, 0.91, 1].forEach((part, i) => {
      const to = Math.round(z0 + (top - z0) * part);
      const walls = k.box(rect, z, to - z, WHITE, LAWN);
      for (const w of both(walls)) bands(k, w, i === 5 ? w.h - 12 : w.h, 10 + i * 20);
      const onX = (axis === 'x') === (i % 2 === 0);
      if (i < 5) {
        rect = onX ? { ...rect, x1: rect.x1 - cut.x } : { ...rect, y1: rect.y1 - cut.y };
        hedge(k, onX ? walls.se : walls.sw);
      } else for (const w of both(walls)) {
        crownLight(k, w, [w.at(0.05, w.h - 4), w.at(0.95, w.h - 4), w.at(0.95, w.h - 11), w.at(0.05, w.h - 11)]);
        hedge(k, w);
      }
      z = to;
    });
  },
  // Terracotta: a campanile, with light in the arches at the top.
  (k, r, z0, top) => {
    const min = widthOf(r);
    const [cx, cy] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const at = (half: number): FracRect => ({ x0: cx - half * min, y0: cy - half * min, x1: cx + half * min, y1: cy + half * min });
    // Never so high that a low one would have no shaft.
    const eave = Math.round(top - Math.min(min * 44, (top - z0) * 0.26));
    const shaft = Math.round(eave - 10 - Math.min(min * 20, (top - z0) * 0.1));
    for (const w of both(k.box(at(0.48), z0, shaft - z0, BRICK, BRICK))) shafts(k, w, TEAL, 5, 10, 1);
    k.prop(at(0.54), shaft, 3, WHITE, WHITE);
    const height = eave - shaft - 3;
    const count = Math.max(2, Math.round(min * 3.2));
    for (const w of both(k.box(at(0.47), shaft + 3, height, WHITE, WHITE))) for (let i = 0; i < count; i++) {
      const [u, half] = [0.5 + (i - (count - 1) / 2) * (0.84 / count), 0.3 / count];
      const rise = half * w.tiles * 40;
      const spring = height - 4.5 - rise;
      k.poly(archOn(w, u - half, u + half, 0, spring, rise), inShade(BRICK, w.shade * 0.7));
      // The light is farther in than the wall.
      const inwards = wallPx(w, w.side === 'SW' ? 1.4 : -1.4);
      crownLight(k, w, archOn(w, u - half + Math.max(0, inwards), u + half + Math.min(0, inwards), 0, spring - 1, rise - 0.4));
    }
    k.prop(at(0.55), eave - 2, 3, WHITE, WHITE);
    tiledPyramid(k, at(0.52), eave + 1, top);
    k.round(cx, cy, [[top - 1, 0.03, GOLD], [top + 10, 0.008, 0]], GOLD, 4);
  },
  // Harbour: two sails of blue glass and a white bridge from one to the other.
  (k, r, z0, top, axis) => {
    const [a0, a1, b0, b1] = axis === 'x' ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1];
    const thick = (a1 - a0) * 0.32;
    sail(k, axis, [a0, a0 + thick], [b0, b1], z0, top, 10);
    const z = Math.round(z0 + (top - z0) * 0.6);
    const span = k.prop(rectOnAxis(axis, [a0 + thick, a1 - thick], [b0 + 0.06, b0 + (b1 - b0) * 0.92]), z, 13, WHITE, WHITE);
    const w = axis === 'x' ? span.sw : span.se;
    crownLight(k, w, [w.at(0, 9.5), w.at(1, 9.5), w.at(1, 3), w.at(0, 3)]);
    sail(k, axis, [a1 - thick, a1], [b0, b1], z0, top - (top - z0) * 0.08, 60);
  },
];

/** It keeps its gold at night, whatever lamps the offices have. */
function crownLight(k: BuildingKit, w: Wall, points: Point[]): void {
  k.shining(() => k.glassPoly(points, inShade(CROWN_LIGHT, w.shade), w.shade));
}

/** The outline of an opening or a wall with a round top: it stands on `z0`, its curve begins at `spring`. */
function archOn(w: Wall, u0: number, u1: number, z0: number, spring: number, rise: number): Point[] {
  const curve = Array.from({ length: 9 }, (_, i) => w.at((u0 + u1) / 2 - ((u1 - u0) / 2) * Math.cos((i * Math.PI) / 8), spring + rise * Math.sin((i * Math.PI) / 8)));
  return [w.at(u0, z0), ...curve, w.at(u1, z0)];
}

/** Tiers from the lowest and widest one up. Each has four round gables whose barrels meet in the middle, and the next one rises behind them. */
function fanCrown(k: BuildingKit, tiers: readonly { rect: FracRect; spring: number }[], rise: number): void {
  const turns = [0, 1, 2, 3, 4].map((i) => (i * Math.PI) / 8);
  const barrels = ({ rect, spring }: (typeof tiers)[number], front: 1 | -1): void => {
    const [x, y, rx, ry] = [(rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2, (rect.x1 - rect.x0) / 2, (rect.y1 - rect.y0) / 2];
    for (const axis of ['y', 'x'] as const) for (const side of [-1, 1]) {
      const light = side < 0 ? LIGHT.slopeBack : axis === 'x' ? LIGHT.slopeSW : LIGHT.slopeSE;
      const point = (turn: number, out: number): Point => {
        const [along, across] = [front * out, side * Math.cos(turn)];
        return k.point(x + rx * (axis === 'x' ? along : across), y + ry * (axis === 'x' ? across : along), spring + rise * Math.sin(turn));
      };
      k.topPoly([...turns.map((turn) => point(turn, 1)), ...[...turns].reverse().map((turn) => point(turn, Math.cos(turn)))], inShade(COPPER, light), light);
      if (front < 0) k.line(turns.map((turn) => point(turn, 1)), ink(COPPER), 1.2);
    }
  };
  for (const tier of tiers) barrels(tier, -1);
  [...tiers].reverse().forEach((tier, i) => {
    barrels(tier, 1);
    const foot = tiers[Math.max(0, tiers.length - 2 - i)].spring;
    const h = tier.spring - foot;
    for (const w of both(k.walls(tier.rect, foot, h))) {
      const gable = archOn(w, 0, 1, 0, h, rise);
      k.shining(() => k.poly(gable, inShade(GOLD, w.shade)));
      k.line(gable.slice(1, -1), ink(GOLD), 1.2);
      k.poly(archOn(w, 0.15, 0.85, h, h, rise * 0.76), inShade(COPPER, w.shade));
      const at = (part: number, turn: number): Point => w.at(0.5 - 0.5 * part * Math.cos(turn * Math.PI), h + rise * part * Math.sin(turn * Math.PI));
      // In a narrow gable four would be too fine to see.
      const count = w.tiles > 0.5 ? 4 : 3;
      for (let j = 0; j < count; j++) {
        const [turn, half] = [0.14 + (0.72 * j) / (count - 1), 0.35 / count];
        crownLight(k, w, [at(0.14, turn), at(0.7, turn - half), at(0.7, turn + half)]);
      }
    }
  });
  for (const { rect, spring } of tiers) k.mass(rect, spring + rise);
}

/** White floors with a band of green glass between each two. */
function bands(k: BuildingKit, w: Wall, height: number, row: number): void {
  const [glass, darkGlass, lit] = JADE;
  const count = Math.max(1, Math.round(height / 11.5));
  const storey = height / count;
  for (let i = 0; i < count; i++) {
    const roll = hash01(k.seed, w.side === 'SW' ? 1 : 2, row + i);
    const color = mix(mix(glass, darkGlass, 0.75), lit, roll < 0.3 ? 0.4 : 0);
    k.glassPoly([w.at(0.07, storey * (i + 1) - 2), w.at(0.93, storey * (i + 1) - 2), w.at(0.93, storey * i + 3), w.at(0.07, storey * i + 3)], glassInShade(color, w.shade), w.shade, roll, k.hasLamp(roll));
  }
}

/** Tall strips of glass in a wall of stone, from `foot` px above its lower edge to `head` px below the upper one, where they end `round` or straight. */
function shafts(k: BuildingKit, w: Wall, [, pane, lit]: (typeof GLASSES)[number], foot: number, head: number, round: 0 | 1): void {
  const count = Math.max(2, Math.round(w.tiles * 3.2));
  const half = 0.25 / count;
  const rise = round * half * w.tiles * 40;
  const spring = w.h - head - rise;
  const rows = Math.round((spring - foot) / 12.5);
  const zOf = (row: number): number => foot + ((spring - foot) * row) / rows;
  for (let i = 0; i < count; i++) {
    const u = 0.5 + (i - (count - 1) / 2) * (0.86 / count);
    const color = i === 1 ? mix(pane, lit, 0.35) : pane;
    if (round) k.glassPoly(archOn(w, u - half, u + half, foot, spring, rise), glassInShade(color, w.shade), w.shade);
    else k.pane(w, u - half, u + half, foot, spring, color, false);
    for (let row = 0; row < rows; row++) {
      const roll = hash01(k.seed, w.side === 'SW' ? 1 : 2, i, row, Math.round(w.h));
      const cell = [w.at(u - half, zOf(row + 1) - 1), w.at(u + half, zOf(row + 1) - 1), w.at(u + half, zOf(row) + 2), w.at(u - half, zOf(row) + 2)];
      if (k.hasLamp(roll)) k.lampPoly(cell, w.shade, roll);
      else if (k.condition === 'derelict') k.glassPoly(cell, pane, w.shade, roll);
      if (row > 0) k.poly([w.at(u - half, zOf(row) + 0.6), w.at(u + half, zOf(row) + 0.6), w.at(u + half, zOf(row) - 0.6), w.at(u - half, zOf(row) - 0.6)], glassInShade(mix(pane, WHITE, 0.4), w.shade));
    }
  }
}

/** A pointed roof with rows of tiles. */
function tiledPyramid(k: BuildingKit, r: FracRect, z: number, top: number): void {
  k.hip(r, z, top - z, TILES);
  const [x, y, half] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2 + 0.04];
  const at = (part: number, dx: number, dy: number): Point => k.point(x + dx * half * part, y + dy * half * part, z + (top - z) * (1 - part));
  for (const part of [0.25, 0.5, 0.75]) {
    k.line([at(part, -1, 1), at(part, 1, 1)], inShade(TILES, 0.68));
    k.line([at(part, 1, 1), at(part, 1, -1)], inShade(TILES, 0.8));
  }
  // Over the rows.
  k.snow([at(0, 0, 0), at(1, -1, 1), at(1, 1, 1)], LIGHT.slopeSW);
  k.snow([at(0, 0, 0), at(1, 1, 1), at(1, 1, -1)], 1);
}

/** Shrubs along the top of a wall. */
function hedge(k: BuildingKit, w: Wall): void {
  const n = Math.max(2, Math.round((w.tiles * 32) / 6));
  // As the shrubs on it, it takes no shade of the wall.
  k.poly([w.at(0, w.h - 2.6), w.at(1, w.h - 2.6), w.at(1, w.h + 0.6), w.at(0, w.h + 0.6)], LEAF.shade);
  for (let i = 0; i < n; i++) {
    const { x, y } = w.at((i + 0.5) / n, w.h);
    const r = 2.6 + hash01(k.seed, 61, i, w.h) * 1.2;
    const tuft = (dy: number, size: number): Point[] => Array.from({ length: 8 }, (_, j) => ({ x: x + size * Math.cos((j * Math.PI) / 4), y: y + dy + size * 0.9 * Math.sin((j * Math.PI) / 4) }));
    k.poly(tuft(0, r), LEAF.shade);
    k.poly(tuft(-1, r * 0.7), LEAF.light);
    k.snowOnPlant(tuft(0, r), LEAF.light);
  }
}

/** A slab of glass before a white mast, whose front bends back to the mast on its way up. `a` across it, `b` from the mast to the front. */
function sail(k: BuildingKit, axis: Axis, [a0, a1]: readonly [number, number], [b0, b1]: readonly [number, number], z0: number, top: number, row: number): void {
  const [glass, darkGlass, lit, sky] = COBALT;
  const mast = b0 + (b1 - b0) * 0.12;
  const spine = rectOnAxis(axis, [a0, a1], [b0, mast]);
  k.box(spine, z0, top - z0, WHITE, WHITE);
  k.shining(() => k.round((spine.x0 + spine.x1) / 2, (spine.y0 + spine.y1) / 2, [[top, 0.035, k.glass(CROWN_LIGHT)], [top + 5, 0.035, WHITE], [top + 8, 0.005, 0]], WHITE, 5));
  k.masses.push({ rect: rectOnAxis(axis, [a0, a1], [mast, b1]), top: z0 + (top - z0) * 0.75 });
  const h = top - z0 - 3;
  const P = (a: number, b: number, z: number): Point => k.point(...onAxis(axis, a, b), z0 + z);
  const front = (z: number): number => mast + (b1 - mast) * Math.sqrt(Math.max(0, 1 - Math.max(0, (z / h - 0.3) / 0.7) ** 2));
  const count = Math.round(h / 12.5);
  const levels = Array.from({ length: count + 1 }, (_, i) => (h * i) / count);
  const [wide, narrow] = axis === 'x' ? [LIGHT.right, LIGHT.left] : [LIGHT.left, LIGHT.right];
  const frame = mix(glass, WHITE, 0.62);
  k.solid([
    [[P(a1, mast, 0), ...levels.map((z) => P(a1, front(z), z))], inShade(frame, wide)],
    [[...levels.map((z) => P(a0, front(z), z)), ...[...levels].reverse().map((z) => P(a1, front(z), z))], inShade(frame, narrow)],
  ]);
  levels.slice(1).forEach((z1, i) => {
    const [from, to] = [levels[i] + 0.7, z1 - 0.7];
    const height = i / count;
    const roll = (salt: number): number => hash01(k.seed, salt, row, i);
    /** Of this floor, between two parts of the way from the mast to the front: every line on the glass follows the curve. */
    const floor = (part0: number, part1: number): Point[] => ([[part0, to], [part1, to], [part1, from], [part0, from]] as const).map(([part, z]) => P(a1, mast + (front(z) - mast) * part, z));
    k.glassPoly(floor(0, 1), glassInShade(mix(mix(glass, darkGlass, 0.8 - height), lit, height * 0.4), wide), wide, roll(31));
    // It mirrors the sky.
    if (k.condition !== 'derelict') k.glassPoly(floor(0.5, 0.8), glassInShade(mix(glass, lit, 0.3 + height * 0.4), wide), wide);
    if (k.hasLamp(roll(32))) k.lampPoly(floor(0, 0.4 + 0.6 * roll(33)), wide, roll(32));
    k.glassPoly([P(a0 + 0.02, front(to), to), P(a1 - 0.02, front(to), to), P(a1 - 0.02, front(from), from), P(a0 + 0.02, front(from), from)], glassInShade(mix(mix(glass, darkGlass, 0.5 - height * 0.5), sky, height * 0.6), narrow), narrow, roll(34), k.hasLamp(roll(35)));
  });
}
