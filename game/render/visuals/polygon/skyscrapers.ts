/** Recipes for skyscrapers, the shops and offices at High density: four forms in the colours of any quarter, and a signature tower for each quarter. Pure. */

import { CIRCLE_X, both, hash01, inset, mix, type Axis, type BuildingKit, type RoundSection, type Wall } from './buildingKit';
import type { FracRect, Point } from './massingGeometry';
import { BRONZE_WALL, MAST, SHOP_FLOOR, floors, glassOf, glassRoof, lowWing, roundGlass, shopFront, styleOf, type Style } from './offices';
import { longAxis, onAxis, onCircle, parapet, rectOnAxis, type Span } from './recipeParts';
import { furnishCourt } from './shopCourts';
import { archOn, between, crownLight, floorOf, lightAt, shafts } from './towerParts';
import { giantSkyscraper } from './skyscrapersGiant';
import { largeSkyscraper } from './skyscrapersLarge';
import { FORMS, LARGE_FORMS, skyscraperClass, type ZoneLook } from './zoneLooks';
import { CLAY, COPPER, CROWN_LIGHT, DECK, GLASSES, LANDMARK, SHIP_HULL, SIGNS } from '../style/buildingColors';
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
  if (style.form >= LARGE_FORMS) {
    giantSkyscraper(k, style, axis);
    return;
  }
  if (style.form >= FORMS) {
    largeSkyscraper(k, look, style, axis);
    return;
  }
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
/** Of the shaft of brick: bronze ones would vanish in it by day. */
const BRICK_PANES = { darkGlass: 0xb06f4a, lit: 0xf7bc89 };

const SIGNATURES: readonly Tower[] = [
  // Old brick: a stepped shaft, a high round gable on each side, and a round lantern where their roofs meet.
  (k, r, z0, top) => {
    const min = widthOf(r);
    // On a low one the crown would be higher than the tower below it.
    const part = Math.min(1, ((top - z0) * 0.23) / (min * 47));
    const [lantern, rise] = [min * 21 * part, min * 26 * part];
    const spring = top - lantern - rise;
    let z = z0;
    [[0, 0.38], [0.065, 0.7], [0.13, 1]].forEach(([inwards, share], i) => {
      const to = Math.round(z0 + (spring - rise * 0.5 - z0) * share);
      const rect = inset(r, min * inwards);
      for (const w of both(k.box(rect, z, to - z, BRONZE_WALL, COPPER))) shafts(k, w, BRICK_PANES, 2, i < 2 ? 3 : 2, 0);
      z = to;
    });
    gables(k, inset(r, min * 0.13), z, spring, rise);
    k.mass(inset(r, min * 0.13), spring + rise);
    const [x, y, radius] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, min * 0.15];
    const foot = spring + rise - 1;
    const eave = foot + lantern * 0.5;
    k.round(x, y, [[foot, radius, WHITE], [eave, radius, 0]], COPPER, 6);
    const at = onCircle(x, y, radius);
    for (const turn of [0.16, 0.5, 0.84]) k.shining(() => k.glassPoly([at(turn + 0.12, eave - 1), at(turn - 0.12, eave - 1), at(turn - 0.12, foot + 1.5), at(turn + 0.12, foot + 1.5)], CROWN_LIGHT));
    const dome: RoundSection[] = [[eave, radius * 1.3, GOLD], [eave + 1.5, radius * 1.3, COPPER], [eave + lantern * 0.28, radius * 1.05, COPPER], [eave + lantern * 0.44, radius * 0.6, COPPER], [top, radius * 0.1, 0]];
    k.round(x, y, dome, COPPER, 8);
    k.mass(inset(r, min * 0.35), top);
    k.ball(x, y, top - 1, Math.max(1.6, min * 2.2), GOLD);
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
  // Terracotta: a jar of clay as high as a tower, with two handles, and light in its mouth.
  (k, r, z0, top) => {
    const [x, y] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    jar(k, x, y, widthOf(r) * 0.56, z0, top);
  },
  // Harbour: an ocean liner as high as a tower, with a round bow, decks that step back at the stern, and a funnel.
  (k, r, z0, top, axis) => {
    const [a0, a1, b0, b1] = axis === 'x' ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1];
    const [long, wide] = [a1 - a0, 0.24 + (b1 - b0) * 0.46];
    const middle = (b0 + b1) / 2;
    const across: Span = [middle - wide / 2, middle + wide / 2];
    const funnel = Math.min(wide * 36, (top - z0) * 0.17);
    const roof = top - funnel;
    let z = z0;
    [[0, 0.17], [0, 0.55], [0.15, 0.73], [0.3, 0.88], [0.42, 1]].forEach(([stern, part], i) => {
      const to = Math.round(z0 + (roof - z0) * part);
      deck(k, axis, [a0 + long * stern, a1], across, z, to, i);
      z = to;
    });
    smokestack(k, axis, a0 + long * 0.62, middle, wide * 0.3, z, top);
  },
];

/** Four gables with round tops, from `foot` up; their barrel roofs meet in the middle. */
function gables(k: BuildingKit, r: FracRect, foot: number, spring: number, rise: number): void {
  const turns = Array.from({ length: 9 }, (_, i) => (i * Math.PI) / 8);
  const [x, y, rx, ry] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2, (r.y1 - r.y0) / 2];
  for (const front of [-1, 1]) for (const axis of ['y', 'x'] as const) for (const side of [-1, 1]) {
    const light = side < 0 ? LIGHT.slopeBack : axis === 'x' ? LIGHT.slopeSW : LIGHT.slopeSE;
    const point = (turn: number, out: number): Point => {
      const [along, across] = [front * out, side * Math.cos(turn)];
      return k.point(x + rx * (axis === 'x' ? along : across), y + ry * (axis === 'x' ? across : along), spring + rise * Math.sin(turn));
    };
    const half = turns.slice(0, 5);
    const face = (part: readonly number[]): void => k.topPoly([...part.map((turn) => point(turn, 1.05)), ...[...part].reverse().map((turn) => point(turn, Math.cos(turn)))], inShade(COPPER, light), light);
    // The far side folds over itself on the screen, and as one piece it would get holes.
    if (side < 0) for (let i = 1; i < half.length; i++) face(half.slice(i - 1, i + 1)); else face(half);
    if (front < 0) k.line(half.slice(2).map((turn) => point(turn, 1.05)), ink(COPPER), 1.2);
  }
  const h = spring - foot;
  for (const w of both(k.walls(r, foot, h))) {
    const rim = archOn(w, 0, 1, 0, h, rise);
    k.poly(rim, inShade(COPPER, w.shade));
    k.line(rim.slice(1, -1), ink(COPPER), 1.4);
    k.shining(() => k.poly(archOn(w, 0.07, 0.93, 0, h, rise * 0.87), inShade(GOLD, w.shade)));
    k.poly(archOn(w, 0.12, 0.88, 0, h, rise * 0.78), inShade(CLAY, w.shade));
    for (const [u, high] of [[0.26, 0.3], [0.5, 0.52], [0.74, 0.3]]) crownLight(k, w, archOn(w, u - 0.09, u + 0.09, 2, h + rise * high - w.tiles * 3.4, w.tiles * 3.4));
  }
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

/** Outline of the jar: part of its height, and part of its greatest radius there. In steps so small that `round` takes none on the shoulder for a roof: rings of snow would look like stripes. */
const JAR = [[0, 0.64], [0.015, 0.64], [0.04, 0.5], [0.12, 0.64], [0.24, 0.82], [0.36, 0.94], [0.48, 1], [0.58, 0.99], [0.635, 0.93], [0.665, 0.87], [0.69, 0.79], [0.712, 0.71], [0.734, 0.63], [0.756, 0.55], [0.78, 0.46], [0.82, 0.38], [0.92, 0.36]] as const;

function jar(k: BuildingKit, x: number, y: number, radius: number, z0: number, top: number): void {
  const zOf = (part: number): number => z0 + (top - z0) * part;
  const at = (turn: number, part: number): Point => {
    const i = Math.max(1, JAR.findIndex(([high]) => high >= part));
    const [[low, from], [high, to]] = [JAR[i - 1], JAR[i]];
    return onCircle(x, y, radius * (from + ((to - from) * (part - low)) / (high - low)))(turn, zOf(part));
  };
  // To the left and the right on the screen, so that it has both from every side of the city.
  for (const side of [-1, 1]) handle(k, k.point(x, y, 0), side * radius * CIRCLE_X, zOf);
  // White where it stands and where it is painted.
  k.round(x, y, JAR.map(([part, r], i) => [zOf(part), r * radius, i < 2 || part === 0.58 ? WHITE : CLAY]), CLAY, 10);
  const [glass, lit] = [TEAL[1], TEAL[2]];
  const count = Math.max(4, Math.round(radius * 11));
  const [foot, head] = [0.085, 0.56];
  const rows = Math.round((zOf(head) - zOf(foot)) / 12.5);
  const step = (head - foot) / rows;
  for (let i = 0; i < count; i++) {
    const [left, right] = [1 - (i + 0.17) / count, 1 - (i + 0.83) / count];
    const middle = (left + right) / 2;
    const light = lightAt(Math.PI * (middle - 0.25));
    for (let row = 0; row < rows; row++) {
      const [low, high] = [foot + step * (row + 0.06), foot + step * (row + 0.94)];
      const roll = hash01(k.seed, 46, i, row);
      // The uppermost ones have round heads.
      const spring = row === rows - 1 ? high - step * 0.4 : high;
      const arch = spring < high ? [0.3, 0.5, 0.7].map((part) => at(left + (right - left) * part, high - (part === 0.5 ? 0 : step * 0.08))) : [];
      k.glassPoly([at(left, spring), ...arch, at(right, spring), at(right, low), at(left, low)], glassInShade(mix(glass, lit, roll < 0.2 ? 0.45 : 0), light), light, roll, k.hasLamp(roll));
    }
    // In the white band one for each window below it, and a lit one in the neck for every other.
    k.shining(() => k.glassPoly([at(middle, 0.628), at(right, 0.608), at(middle, 0.588), at(left, 0.608)], inShade(CROWN_LIGHT, light), light));
  }
  const slits = Math.max(3, Math.round(count / 2));
  for (let i = 0; i < slits; i++) {
    const [left, right] = [1 - (i + 0.25) / slits, 1 - (i + 0.75) / slits];
    const light = lightAt(Math.PI * ((left + right) / 2 - 0.25));
    k.shining(() => k.glassPoly([at(left, 0.895), at((left + right) / 2, 0.908), at(right, 0.895), at(right, 0.825), at(left, 0.825)], inShade(CROWN_LIGHT, light), light));
  }
  k.shining(() => k.round(x, y, [[zOf(0.918), radius * 0.42, GOLD], [zOf(0.945), radius * 0.55, GOLD], [top, radius * 0.6, 0]], GOLD, 9));
  const mouth = onCircle(x, y, radius * 0.46);
  k.shining(() => k.glassPoly(Array.from({ length: 16 }, (_, i) => mouth(i / 8, top)), CROWN_LIGHT));
  const belly = radius * 0.94;
  k.mass({ x0: x - belly, y0: y - belly, x1: x + belly, y1: y + belly }, top, belly);
}

/** From the shoulder of the jar to its neck; `px` is its greatest half width on the screen, below 0 for the left one. */
function handle(k: BuildingKit, c: Point, px: number, zOf: (part: number) => number): void {
  const half = Math.max(1.4, Math.abs(px) * 0.075);
  const at = (t: number): Point => {
    const out = Math.sin(Math.PI * t);
    return { x: c.x + px * (0.8 - 0.46 * t + 0.52 * out ** 0.8), y: c.y - zOf(0.67 + 0.22 * t + 0.025 * out) };
  };
  const edge = (side: 1 | -1): Point[] => Array.from({ length: 11 }, (_, i) => {
    const [p, a, b] = [at(i / 10), at(Math.max(0, i / 10 - 0.02)), at(Math.min(1, i / 10 + 0.02))];
    const part = (side * half) / Math.hypot(b.x - a.x, b.y - a.y);
    return { x: p.x + (b.y - a.y) * part, y: p.y - (b.x - a.x) * part };
  });
  k.poly([...edge(1), ...edge(-1).reverse()], inShade(CLAY, px < 0 ? LIGHT.left : LIGHT.right), true);
}

/** Some floors of the liner, from the stern to a bow as round as the ship is wide. The lowest ones, `row` 0, are its blue hull with portholes, and the highest one is lit. */
function deck(k: BuildingKit, axis: Axis, [a0, a1]: Span, [b0, b1]: Span, z0: number, z1: number, row: number): void {
  const radius = (b1 - b0) / 2;
  const [glass, darkGlass, lit] = COBALT;
  const isHull = row === 0;
  const wall = isHull ? SHIP_HULL : WHITE;
  const bow = (turn: number, grow = 0): [number, number] => [a1 - radius + (radius + grow) * Math.cos(turn), (b0 + b1) / 2 + (radius + grow) * Math.sin(turn)];
  const turns = [0.5, 0.31, 0.12, -0.06, -0.25].map((turn) => turn * Math.PI);
  const P = ([a, b]: readonly [number, number], z: number): Point => k.point(...onAxis(axis, a, b), z);
  /** The long wall and the bow as far as it is seen. */
  const front: (readonly [number, number])[] = [[a0, b1], ...turns.map((turn) => bow(turn))];
  const back: (readonly [number, number])[] = [bow(-0.4 * Math.PI), [a1 - radius, b0], [a0, b0]];
  const walls = front.slice(1).map((end, i) => {
    const turn = i === 0 ? Math.PI / 2 : (turns[i - 1] + turns[i]) / 2;
    const ends = [front[i], end];
    const [left, right] = axis === 'x' ? ends : ends.reverse();
    return { left, right, light: lightAt(axis === 'x' ? turn : Math.PI / 2 - turn) };
  });
  k.poly([...front.map((p) => P(p, z1)), ...[...front].reverse().map((p) => P(p, z0))], wall, true);
  for (const { left, right, light } of walls) k.poly([P(left, z1), P(right, z1), P(right, z0), P(left, z0)], inShade(wall, light));
  // The red of a ship below its water line, where it stands on the shops.
  const keel = isHull ? 4 : 0;
  if (isHull) for (const { left, right, light } of walls) k.poly([P(left, z0 + keel), P(right, z0 + keel), P(right, z0), P(left, z0)], inShade(SIGNS[0], light));
  const count = Math.max(1, Math.round((z1 - z0 - keel) / 12.5));
  const storey = (z1 - z0 - keel) / count;
  for (let floor = 0; floor < count; floor++) {
    const [from, to] = [z0 + keel + storey * floor + 3, z0 + keel + storey * (floor + 1) - 3];
    if (isHull) {
      // On along the bow, as far as it looks at the viewer.
      walls.slice(0, 4).forEach(({ left, right, light }, i) => {
        const portholes = i > 0 ? Math.max(1, Math.round(radius * 3.4)) : Math.max(2, Math.round((a1 - a0) * 4));
        for (let hole = 0; hole < portholes; hole++) {
          const c = between(P(left, (from + to) / 2), P(right, (from + to) / 2), (hole + 0.5) / portholes);
          const roll = hash01(k.seed, 37, floor, i, hole);
          const pane = (size: number): Point[] => Array.from({ length: 8 }, (_, j) => ({ x: c.x + size * 0.85 * Math.cos((j * Math.PI) / 4), y: c.y + size * Math.sin((j * Math.PI) / 4) }));
          k.poly(pane(2.7), inShade(WHITE, light));
          k.glassPoly(pane(1.8), glassInShade(lit, light), light, roll, k.hasLamp(roll, 0.6));
        }
      });
      continue;
    }
    const isBridge = row === 4 && floor === count - 1;
    walls.forEach(({ left, right, light }, i) => {
      const cells = i > 0 ? 1 : Math.max(1, Math.round((a1 - a0 - radius) * 2.2));
      for (let cell = 0; cell < cells; cell++) {
        const at = (z: number, part: number): Point => between(P(left, z), P(right, z), part);
        const [p, q] = i > 0 ? [0, 1] : [(cell + 0.06) / cells, (cell + 0.94) / cells];
        const quad = [at(from, p), at(from, q), at(to, p), at(to, q)] as const;
        if (isBridge) k.shining(() => k.glassPoly([quad[0], quad[1], quad[3], quad[2]], inShade(CROWN_LIGHT, light), light));
        else floorOf(k, quad, mix(mix(glass, darkGlass, 0.8), lit, 0.2 * row + (hash01(k.seed, 38, row, floor, cell) < 0.25 ? 0.25 : 0)), light, [39, row, floor, i, cell]);
      }
    });
  }
  k.topPoly([...front, ...back].map((p) => P(p, z1)), WHITE, 1, true);
  const middle = P([(a0 + a1) / 2, (b0 + b1) / 2], z1);
  k.topPoly([...front, ...back].map((p) => between(P(p, z1), middle, 0.12)), DECK.planks, 1);
  k.mass(rectOnAxis(axis, [a0, a1 - radius * 0.3], [b0, b1]), z1);
}

/** The funnel of a ship: it leans back, away from the bow. */
function smokestack(k: BuildingKit, axis: Axis, a: number, b: number, radius: number, z0: number, top: number): void {
  const n = 8;
  const at = (turn: number, part: number): Point => onCircle(...onAxis(axis, a - radius * 0.7 * part, b), radius)(turn, z0 + (top - z0) * part);
  const arc = (from: number, to: number, part: number): Point[] => Array.from({ length: n + 1 }, (_, i) => at(from + ((to - from) * i) / n, part));
  const red = SIGNS[0];
  for (const [from, to, color] of [[0, 0.72, red], [0.72, 1, METAL_DARK]] as const) {
    k.poly([...arc(1, 0.62, from), ...arc(0.62, 1, to)], inShade(color, LIGHT.left));
    k.poly([...arc(0.62, 0, from), ...arc(0, 0.62, to)], color);
  }
  k.poly([...arc(0, 1, 1), ...arc(1, 2, 1)], inShade(METAL_DARK, 0.6));
  k.shining(() => k.poly([...arc(1, 0, 0.32), ...arc(0, 1, 0.54)], WHITE));
  k.line([...arc(1, 0, 0), ...arc(0, -1, 1), at(1, 0)], ink(red), 1.4);
  k.mass(rectOnAxis(axis, [a - radius * 2, a], [b - radius, b + radius]), top);
}
