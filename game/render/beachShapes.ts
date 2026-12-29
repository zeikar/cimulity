/** What people do on a beach in summer and in the snow, and what they leave there: still pictures in the clear colours, shades and outline of the jetties and of the people in the streets. Pure. */

import { ELEVATION_HEIGHT } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import { limbRim } from './life/quadWriter';
import { HAIRS, SKINS } from './life/walkerShape';
import type { Shape } from './visuals/polygon/buildingKit';
import { fracToLocal, type Point } from './visuals/polygon/massingGeometry';
import { FOAM } from './visuals/style/groundColors';
import { snowIn } from './visuals/style/seasons';
import { CAR_COLORS, WHITE, WOOD_DARK } from './visuals/style/sharedColors';
import { DARK_INK, DETAIL_LINE, SHADOW_COLOR, inShade, ink } from './visuals/style/tone';

export const BEACH_SCENES = ['parasol', 'castle', 'sunbather', 'swimmer', 'snowman'] as const;
export type BeachScene = (typeof BEACH_SCENES)[number];

const [, RED, BLUE, YELLOW, TEAL] = CAR_COLORS;
const STRAW = 0xf0cf83;
/** Of what is large and what is small in a scene, so that two of a kind on one beach differ, and who is there: skin and hair. */
const PAINTS = [
  { color: RED, other: BLUE, skin: SKINS[1], hair: HAIRS[2] }, { color: BLUE, other: YELLOW, skin: SKINS[5], hair: HAIRS[1] },
  { color: YELLOW, other: TEAL, skin: SKINS[0], hair: HAIRS[5] }, { color: TEAL, other: RED, skin: SKINS[3], hair: HAIRS[1] },
] as const;
type Paint = (typeof PAINTS)[number];
export const BEACH_PAINTS = PAINTS.length;
/** Darker than the beach, because it is wet, with a line of its own colour: ink would make wood of it. */
const WET_SAND = { light: 0xf3dca5, base: 0xe0be80, shade: 0xd0a868, line: 0x9a7444 } as const;

/** Of people, as of the deer. */
const LINE = { width: 0.55, alpha: 0.62 };
/** The beach is a slope of `rise` steps that ends at 0.5, and the sand on it is about 0.4 wide: on a steep one it begins farther out. */
const SHIFT = 0.15;

/** `along`: tiles from the middle of the beach tile to the water, `across`: along the shore, `up`: px above the ground. */
type Spot = readonly [along: number, across: number, up?: number];
type Limb = readonly [from: Point, r0: number, to: Point, r1: number, color: number];

class Scene {
  readonly shapes: Shape[] = [];

  constructor(private readonly way: TileCoord, private readonly rise: number) {}

  at(along: number, across: number, up = 0): Point {
    const { way, rise } = this;
    const out = along + SHIFT * (rise - 1);
    return fracToLocal(0.5 + way.x * out - way.y * across, 0.5 + way.y * out + way.x * across, up + Math.max(0, 0.5 - out) * rise * ELEVATION_HEIGHT);
  }

  poly(points: Point[], color: number, look: Partial<Shape> = {}): void {
    this.shapes.push({ points, color, ...look });
  }

  /** With a fine line round it: that of a wall would take half of a thing so small. */
  lined(points: Point[], color: number, line = ink(color)): void {
    this.poly(points, color);
    this.poly([...points, points[0], points[1]], line, { line: DETAIL_LINE.px, alpha: LINE.alpha });
  }

  /** From one place to another on the ground, `half` tiles to each side. */
  strip(from: number, to: number, across: number, half: number): Point[] {
    return ([[from, -half], [to, -half], [to, half], [from, half]] as const).map(([along, beside]) => this.at(along, across + beside, 0.4));
  }

  /** `r` in tiles. */
  round([along, across, up]: Spot, r: number, corners = 12): Point[] {
    return Array.from({ length: corners }, (_, i) => this.at(along + r * Math.cos((i * 2 * Math.PI) / corners), across + r * Math.sin((i * 2 * Math.PI) / corners), up));
  }

  /** To the left on the screen from every side, as that of a building: see `SUN_DIR_WORLD`. */
  shadow(at: Spot, r: number): void {
    this.poly(this.round(at, r).map(({ x, y }) => ({ x: x - 12 * r, y })), SHADOW_COLOR, { alpha: 0.2 });
  }

  /** Round limbs with one line round all of them. */
  body(...limbs: readonly Limb[]): void {
    for (const [from, r0, to, r1] of limbs) this.poly(limbRim(from, r0 + LINE.width, to, r1 + LINE.width), DARK_INK, { alpha: LINE.alpha });
    for (const [from, r0, to, r1, color] of limbs) this.poly(limbRim(from, r0, to, r1), color);
  }
}

/** `from` and `to`: its ends, which have a white stripe each. */
function towel(scene: Scene, from: number, to: number, across: number, half: number, color: number): void {
  scene.lined(scene.strip(from, to, across, half), color);
  for (const end of [from + 0.03, to - 0.055]) scene.poly(scene.strip(end, end + 0.025, across, half), WHITE);
}

const PARASOL = { rx: 8.4, ry: 4.1, rim: 10.5, tip: 15.5 };
/** What the light leaves of each of its panels, from the right round the front to the back. */
const PANEL_LIGHT = [1, 0.88, 0.8, 0.76, 0.86, 1, 1, 1];

function parasol(scene: Scene, { color, other }: Paint): void {
  const { rx, ry, rim, tip } = PARASOL;
  const foot = scene.at(0.27, 0);
  scene.shadow([0.27, 0], 0.17);
  towel(scene, 0.12, 0.44, -0.2, 0.07, other);
  towel(scene, 0.12, 0.44, 0.2, 0.07, color);
  scene.poly([foot, { x: foot.x, y: foot.y - rim }], WOOD_DARK, { line: 1.5 });
  const edge = PANEL_LIGHT.map((_, i): Point => {
    const angle = ((i + 0.5) * Math.PI) / 4;
    return { x: foot.x + rx * Math.cos(angle), y: foot.y - rim + ry * Math.sin(angle) };
  });
  const top = { x: foot.x, y: foot.y - tip };
  // Its line lies below, or that of the panels behind would show through.
  scene.poly([...edge.slice(0, 5), top, edge[7]], color, { outline: true });
  for (const i of [5, 4, 6, 3, 7, 2, 0, 1]) scene.poly([edge[i], edge[(i + 1) % 8], top], inShade(i % 2 ? WHITE : color, PANEL_LIGHT[i]));
}

/** An upturned bucket of sand with teeth round its top, `r` px wide to each side at its foot and `h` high. */
function tower(scene: Scene, { x, y }: Point, r: number, h: number): void {
  const [top, flat, tooth] = [r * 0.84, r * 0.45, 1.5];
  const at = (right: number, up: number): Point => ({ x: x + right, y: y - up });
  const foot = [at(r, 0), at(r * 0.6, -0.8 * flat), at(0, -flat), at(-r * 0.6, -0.8 * flat), at(-r, 0)];
  const notch = top / 5;
  // Three teeth and two gaps, from left to right.
  const teeth = [-5, -2, -1, 1, 2, 5].map((n, i) => (i % 2 ? [at(n * notch, h + tooth), at(n * notch, h)] : [at(n * notch, h), at(n * notch, h + tooth)])).flat().slice(1, -1);
  scene.lined([...teeth, ...foot], WET_SAND.light, WET_SAND.line);
  scene.poly([at(-top, h), at(-0.15 * top, h), at(-0.2 * r, -0.9 * flat), foot[3], foot[4]], WET_SAND.shade);
}

function bucket(scene: Scene, { x, y }: Point, color: number): void {
  scene.lined([{ x: x - 2.3, y: y - 4.4 }, { x: x + 2.3, y: y - 4.4 }, { x: x + 1.6, y: y + 0.4 }, { x: x - 1.6, y: y + 0.4 }], color);
  scene.poly([{ x: x - 2.3, y: y - 4.4 }, { x, y: y - 5.4 }, { x: x + 2.3, y: y - 4.4 }, { x, y: y - 3.4 }], WET_SAND.light);
}

function castle(scene: Scene, { color, other }: Paint): void {
  const [along, across] = [0.27, -0.06];
  scene.shadow([along, across], 0.2);
  scene.poly(scene.round([along, across], 0.2), WET_SAND.base);
  const corners = ([[-0.12, -0.12], [-0.12, 0.12], [0.12, -0.12], [0.12, 0.12]] as const).map(([a, b]) => scene.at(along + a, across + b)).sort((p, q) => p.y - q.y);
  const middle = scene.at(along, across), { x, y } = middle;
  const beside = scene.at(0.31, 0.27), isBehind = beside.y < y;
  if (isBehind) bucket(scene, beside, other);
  for (const at of corners.slice(0, 2)) tower(scene, at, 2.4, 3.4);
  tower(scene, middle, 3.5, 7.2);
  scene.poly([{ x, y: y - 8 }, { x, y: y - 15 }], WOOD_DARK, { line: 1 });
  scene.lined([{ x, y: y - 15.2 }, { x: x + 5.4, y: y - 13.2 }, { x, y: y - 11.2 }], color);
  for (const at of corners.slice(2)) tower(scene, at, 2.4, 3.4);
  if (!isBehind) bucket(scene, beside, other);
}

/** On the back, with the feet to the water and the hat on the face. */
function sunbather(scene: Scene, { color, other, skin, hair }: Paint): void {
  towel(scene, 0.05, 0.49, 0, 0.1, other);
  const lie = (along: number, across: number, up = 1.5) => scene.at(along, across, up);
  scene.body(
    [lie(0.31, -0.03), 1.1, lie(0.45, -0.04), 0.75, skin], [lie(0.31, 0.03), 1.1, lie(0.45, 0.04), 0.75, skin],
    [lie(0.18, 0.05), 0.75, lie(0.11, 0.095), 0.7, skin], [lie(0.18, -0.05), 0.75, lie(0.11, -0.095), 0.7, skin],
    [lie(0.27, 0), 1.7, lie(0.18, 0), 2, skin], [lie(0.31, 0), 1.75, lie(0.265, 0), 1.8, color],
    [lie(0.12, 0, 2.2), 1.9, lie(0.115, 0, 2.2), 1.9, hair],
  );
  scene.lined(scene.round([0.12, 0, 3.6], 0.08, 10), STRAW);
  scene.poly(scene.round([0.12, 0, 4.6], 0.042, 8), inShade(STRAW, 0.84));
}

/** Up to the waist in a rubber ring, with an arm in the air. */
function swimmer(scene: Scene, { color, skin, hair }: Paint): void {
  const HERE = 0.86;
  scene.poly(scene.round([HERE, 0], 0.2), FOAM, { alpha: 0.35 });
  scene.shadow([HERE, 0], 0.165);
  const [outside, inside] = [0.135, 0.07].map((r) => scene.round([HERE, 0, 1.6], r));
  scene.lined(outside, color);
  for (const i of [0, 3, 6, 9]) scene.poly([outside[i], outside[(i + 1) % 12], inside[(i + 1) % 12], inside[i]], WHITE);
  scene.poly(inside, inShade(color, 0.6));
  const { x, y } = scene.at(HERE, 0, 2);
  const up = (right: number, z: number): Point => ({ x: x + right, y: y - z });
  scene.body([up(0, 0), 1.9, up(0, 4.4), 1.7, skin], [up(-1.6, 4.4), 0.8, up(-5.2, 7.6), 0.75, skin], [up(1.6, 4.4), 0.8, up(4.4, 1.2), 0.75, skin]);
  scene.body([up(0, 8.6), 2.2, up(0, 8.9), 2.2, skin]);
  scene.poly(limbRim(up(-0.6, 10.3), 1.5, up(0.7, 10.2), 1.5), hair);
  for (const eye of [-0.6, 0.9]) scene.poly(limbRim(up(eye, 8.4), 0.3, up(eye, 8.7), 0.3), DARK_INK);
}

const CARROT = 0xf0904a;

function snowman(scene: Scene, { color, other }: Paint): void {
  const HERE = 0.2;
  scene.shadow([HERE, 0], 0.13);
  const { x, y } = scene.at(HERE, 0);
  const up = (right: number, z: number): Point => ({ x: x + right, y: y - z });
  const balls = [[3.6, 4.7], [9.4, 3.5], [14.1, 2.6]] as const;
  // Arms of twigs.
  for (const side of [-1, 1]) for (const [from, to] of [[up(side * 2.6, 10), up(side * 7.4, 12.6)], [up(side * 5.6, 11.6), up(side * 6, 14)]]) scene.poly([from, to], WOOD_DARK, { line: 1 });
  scene.body(...balls.map(([z, r]): Limb => [up(0, z), r, up(0, z + 0.1), r, snowIn(0.7)]));
  // The sun comes from the upper right.
  for (const [z, r] of balls) scene.poly(limbRim(up(r * 0.18, z + r * 0.18), r * 0.8, up(r * 0.18, z + r * 0.18 + 0.1), r * 0.8), snowIn(1));
  for (const z of [8.4, 10.4]) scene.poly(limbRim(up(0.3, z), 0.45, up(0.3, z + 0.1), 0.45), DARK_INK);
  scene.lined([up(-2.7, 12.6), up(2.7, 12.6), up(2.6, 10.8), up(-2.6, 10.8)], color);
  scene.lined([up(-2.6, 12), up(-0.6, 12), up(-0.9, 7.6), up(-2.9, 7.6)], color);
  for (const eye of [-0.7, 1.2]) scene.poly(limbRim(up(eye, 14.6), 0.4, up(eye, 14.7), 0.4), DARK_INK);
  // A line would take all of its colour.
  scene.poly([up(0, 14.4), up(0.1, 12.8), up(4.2, 13.2)], CARROT);
  scene.lined([up(-2.1, 16), up(2.1, 16), up(1.8, 18.7), up(-1.8, 18.7)], other);
  scene.lined([up(-3.2, 16.6), up(3.2, 16.6), up(3.2, 15.6), up(-3.2, 15.6)], other);
}

const DRAW: Record<BeachScene, (scene: Scene, paint: Paint) => void> = { parasol, castle, sunbather, swimmer, snowman };

/** In px from the back corner of the beach tile, at the height of the water. `way` in the picture, from the beach to the water; `rise`: steps from there up to the land behind it. */
export function beachShapes(kind: BeachScene, way: TileCoord, rise: number, paint: number): Shape[] {
  const scene = new Scene(way, rise);
  DRAW[kind](scene, PAINTS[paint]);
  return scene.shapes;
}
