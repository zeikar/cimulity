/**
 * What stands at a bus stop: a glass shelter on each pavement of a street, or a sign on a pole where no pavement is long enough
 * for one. In the tiles of the picture and in world px, like the ground. Pure.
 */

import type { ScreenCoord, TileCoord } from '../types/coordinates';
import type { RoadDescriptor } from './roadAutoTile';
import { shadowOffsetScreen } from './visuals/lighting';
import type { Shape } from './visuals/polygon/buildingKit';
import { fracToLocal, type Point } from './visuals/polygon/massingGeometry';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { BUS_STOP } from './visuals/style/buildingColors';
import { LAMPLIGHT } from './visuals/style/daylight';
import { DARK_INK, LIGHT, inShade } from './visuals/style/tone';
import { TERRACE } from './visuals/style/yardColors';

/** Of a shelter, in tiles: along the road, and from the outer edge of the pavement inwards. People walk past from 0.148 on. */
export const SHELTER = { from: 0.29, to: 0.71, back: 0.03, front: 0.13 } as const;
/** Px above the pavement. */
const HEIGHT = 14;
/** `over`: tiles by which it is larger than the shelter. */
const ROOF = { thick: 2.4, over: 0.025 } as const;
export const SIGN = { along: 0.81, inwards: 0.09, height: 20, radius: 4.4 } as const;
/** Of a sign alone, from both edges of the back corner of its tile: the asphalt of a diagonal road comes as near as this. */
const CORNER = 0.08;

const SIDES = ['N', 'E', 'S', 'W'] as const;

export interface StopDrawing {
  /** Its first shape lies or stands on the ground. On the pavement behind the traffic, and on the one before it. */
  far: Shape[];
  near: Shape[];
  /** On the ground. */
  shadow: Point[][];
}

/** A sign on its pole. `foot`: where it stands. */
function signShapes(foot: Point, lit: boolean): Shape[] {
  const { height, radius } = SIGN;
  const head = { x: foot.x, y: foot.y - height };
  const disc = (r: number): Point[] => Array.from({ length: 16 }, (_, i) => ({ x: head.x + r * Math.cos((i * Math.PI) / 8), y: head.y + r * Math.sin((i * Math.PI) / 8) }));
  const block = (x0: number, y0: number, x1: number, y1: number): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([dx, dy]) => ({ x: head.x + dx, y: head.y + dy }));
  const plate = disc(radius);
  return [
    { points: [foot, head], color: BUS_STOP.post, line: 1.6 },
    { points: disc(radius + 0.9), color: DARK_INK },
    { points: plate, color: BUS_STOP.sign },
    ...(lit ? [{ points: plate, color: BUS_STOP.sign, lit: true as const }] : []),
    // A bus: its body with a row of windows.
    { points: block(-2.3, -1.7, 2.3, 1.9), color: DARK_INK },
    { points: block(-1.5, -0.9, 1.5, 0.3), color: BUS_STOP.sign },
  ];
}

/** From a place at a shelter to the picture: `along` the road as those on its lane come past, `inwards` from the edge of the tile, `z` in px. */
export type Place = (along: number, inwards: number, z?: number) => Point;

/** The paving under a shelter and its sign. */
export const slabShape = (at: Place): Shape => ({ points: [at(0.24, 0.004), at(0.87, 0.004), at(0.87, 0.143), at(0.24, 0.143)], color: TERRACE.base });

/** A far one is open towards the viewer; a near one shows its back. */
function shelterShapes(at: Place, isFar: boolean, startsNear: boolean, hasPower: boolean): Shape[] {
  const { from, to, back, front } = SHELTER;
  const top = HEIGHT + ROOF.thick;
  const [a0, a1, i0, i1] = [from - ROOF.over, to + ROOF.over, back - ROOF.over, front + ROOF.over];
  const long = isFar ? i1 : i0;
  const short = startsNear ? a0 : a1;
  /** The wall that is in the light is the right one on the screen. */
  const [longLight, shortLight] = isFar === startsNear ? [LIGHT.left, LIGHT.right] : [LIGHT.right, LIGHT.left];
  const pane = (points: Point[]): Shape[] => [
    { points, color: BUS_STOP.glass, alpha: 0.7 },
    ...(hasPower ? [{ points, color: LAMPLIGHT, alpha: 0.75, lamp: 0 }] : []),
  ];
  const post = (along: number, inwards: number): Shape => ({ points: [at(along, inwards), at(along, inwards, HEIGHT)], color: BUS_STOP.post, line: 1.3 });
  const wall = [
    ...pane([at(from, back, HEIGHT), at(to, back, HEIGHT), at(to, back, 1.5), at(from, back, 1.5)]),
    post(from, back), post(to, back),
  ];
  const open = [
    { points: [at(from + 0.07, 0.07, 4), at(to - 0.07, 0.07, 4)], color: BUS_STOP.bench, line: 2.2 },
    post(from, front), post(to, front),
  ];
  const edge = (points: Point[], light: number): Shape => ({ points, color: inShade(BUS_STOP.sign, light) });
  const shelter: Shape[] = [
    ...(isFar ? [...wall, ...open] : [...open, ...wall]),
    { points: [at(a0, i0, top), at(a1, i0, top), at(a1, i1, top), at(a0, i1, top)], color: BUS_STOP.roof, outline: true },
    edge([at(a0, long, top), at(a1, long, top), at(a1, long, HEIGHT), at(a0, long, HEIGHT)], longLight),
    edge([at(short, i0, top), at(short, i1, top), at(short, i1, HEIGHT), at(short, i0, HEIGHT)], shortLight),
  ];
  const sign = signShapes(at(SIGN.along, SIGN.inwards), hasPower);
  return [slabShape(at), ...(startsNear ? [...sign, ...shelter] : [...shelter, ...sign])];
}

/** What stands on one tile of road. `isFar`: behind the road, as one looks at it. `startsNear`: those who come past come from the viewer's side. */
interface Furniture {
  /** Px above the pavement, for its shadow. */
  height: number;
  /** On the ground of a shelter. */
  along(at: Place, isFar: boolean, startsNear: boolean): Shape[];
  /** Where no pavement is long enough for that. */
  alone(foot: Point): Shape[];
}

/**
 * On both pavements of a street, on the closed side of a tee, and else at the back corner of the tile, which no road covers.
 * `lift`: height of the ground in px at a point of the tile.
 */
export function onPavement({ kind, arms }: RoadDescriptor, { x, y }: TileCoord, lift: (at: ScreenCoord) => number, { height, along, alone }: Furniture): StopDrawing {
  const drawing: StopDrawing = { far: [], near: [], shadow: [] };
  const on = (u: number, v: number, z = 0): Point => fracToLocal(x + u, y + v, lift({ x: u, y: v }) + z);
  if (kind !== 'straight' && kind !== 'tee') return { ...drawing, far: alone(on(CORNER, CORNER)) };
  const { dx, dy } = shadowOffsetScreen(height / ELEVATION_HEIGHT);
  const places: Record<(typeof SIDES)[number], Place> = {
    N: (along, inwards, z) => on(1 - along, inwards, z),
    E: (along, inwards, z) => on(1 - inwards, 1 - along, z),
    S: (along, inwards, z) => on(along, 1 - inwards, z),
    W: (along, inwards, z) => on(inwards, along, z),
  };
  for (const side of SIDES.filter((name) => !arms.includes(name))) {
    const isFar = side === 'N' || side === 'W';
    const at = places[side];
    drawing[isFar ? 'far' : 'near'].push(...along(at, isFar, side === 'N' || side === 'E'));
    const { from, to, back, front } = SHELTER;
    drawing.shadow.push([at(from, back), at(to, back), at(to, front), at(from, front)].map((point) => ({ x: point.x + dx, y: point.y + dy })));
  }
  return drawing;
}

/** `lift` as for `onPavement`. `hasPower`: its lamps are on at night. */
export function busStopShapes(road: RoadDescriptor, tile: TileCoord, lift: (at: ScreenCoord) => number, hasPower: boolean): StopDrawing {
  return onPavement(road, tile, lift, {
    height: HEIGHT,
    along: (at, isFar, startsNear) => shelterShapes(at, isFar, startsNear, hasPower),
    alone: (foot) => signShapes(foot, hasPower),
  });
}
