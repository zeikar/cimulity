/** The subway as it is drawn: its entrances on the pavement, and where the trains of its map are. Pure. */

import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { SHELTER, SIGN, onPavement, slabShape, type Place, type StopDrawing } from './busStopShapes';
import type { RoadDescriptor } from './roadAutoTile';
import type { Shape } from './visuals/polygon/buildingKit';
import type { Point } from './visuals/polygon/massingGeometry';
import { SUBWAY } from './visuals/style/buildingColors';
import { LAMPLIGHT } from './visuals/style/daylight';
import { snowIn } from './visuals/style/seasons';
import { DARK_INK, LIGHT, inShade } from './visuals/style/tone';

/** Px above the pavement. The roof goes down with the stair, from its mouth: a wedge, which no shelter is. */
const ENTRANCE = { mouth: 15, foot: 11, parapet: 4, roof: 2.2 } as const;
const POST = { height: 26, half: 5 } as const;

/** The square sign on its pole: three steps. */
function signShapes(foot: Point, hasPower: boolean): Shape[] {
  const head = { x: foot.x, y: foot.y - POST.height };
  const flat = (points: readonly (readonly [number, number])[]): Point[] => points.map(([dx, dy]) => ({ x: head.x + dx * POST.half, y: head.y + dy * POST.half }));
  const square = (half: number) => flat([[-half, -half], [half, -half], [half, half], [-half, half]]);
  const steps = flat([[-0.66, 0.62], [-0.66, 0.2], [-0.22, 0.2], [-0.22, -0.2], [0.22, -0.2], [0.22, -0.6], [0.66, -0.6], [0.66, 0.62]]);
  return [
    { points: [foot, head], color: SUBWAY.post, line: 1.8 },
    { points: square(1.2), color: DARK_INK },
    { points: square(1), color: SUBWAY.line },
    ...(hasPower ? [{ points: square(1), color: SUBWAY.line, lit: true as const }] : []),
    { points: steps, color: SUBWAY.step },
    ...(hasPower ? [{ points: steps, color: SUBWAY.step, lit: true as const }] : []),
  ];
}

/** A stair under a glass roof. `isFar`, `startsNear`: see `onPavement`. Its mouth is the end at the sign. */
function stairShapes(at: Place, isFar: boolean, startsNear: boolean, hasPower: boolean): Shape[] {
  const { from, to, back, front } = SHELTER;
  const { mouth, foot, parapet, roof } = ENTRANCE;
  const zAt = (along: number) => foot + ((mouth - foot) * (along - from)) / (to - from);
  /** The long side that one sees, and the end: the mouth or the low one. */
  const side = isFar ? front : back;
  const end = startsNear ? from : to;
  const [sideLight, endLight] = isFar === startsNear ? [LIGHT.left, LIGHT.right] : [LIGHT.right, LIGHT.left];
  const wall = (z0: number, z1: (along: number) => number, color: number): Shape => ({ points: [at(from, side, z0), at(to, side, z0), at(to, side, z1(to)), at(from, side, z1(from))], color });
  const endWall = (z0: number, z1: number, color: number): Shape => ({ points: [at(end, back, z0), at(end, front, z0), at(end, front, z1), at(end, back, z1)], color });
  const post = (along: number): Shape => ({ points: [at(along, side), at(along, side, zAt(along))], color: SUBWAY.post, line: 1.3 });
  const shapes: Shape[] = [
    // The dark of the stair behind the glass, and its flight: a plain slope, because steps as small as these are teeth.
    wall(parapet, zAt, SUBWAY.stair),
    { points: [at(to, side, parapet), at(from, side, parapet), at(from, side, mouth - 3)], color: SUBWAY.flight },
    ...(hasPower ? [{ ...wall(parapet, zAt, LAMPLIGHT), alpha: 0.6, lamp: 0 }] : []),
    wall(0, () => parapet, inShade(SUBWAY.parapet, sideLight)),
    startsNear ? endWall(0, foot, inShade(SUBWAY.parapet, endLight)) : endWall(0, mouth, SUBWAY.stair),
    ...(!startsNear && hasPower ? [{ ...endWall(0, mouth, LAMPLIGHT), alpha: 0.75, lamp: 0 }] : []),
    post(from), post(to),
  ];
  const over = 0.02;
  const [a0, a1, i0, i1] = [from - over, to + over, back - over, front + over];
  const [long, short] = [isFar ? i1 : i0, startsNear ? a0 : a1];
  const lid = (along: number, inwards: number, z: number) => at(along, inwards, zAt(along) + z);
  const sheet: Shape[] = [
    { points: [lid(a0, i0, roof), lid(a1, i0, roof), lid(a1, i1, roof), lid(a0, i1, roof)], color: SUBWAY.roof, outline: true },
    { points: [lid(a0 + 0.03, back, roof), lid(a1 - 0.03, back, roof), lid(a1 - 0.03, front, roof), lid(a0 + 0.03, front, roof)], color: snowIn(1), snow: 0 },
    { points: [lid(a0, long, roof), lid(a1, long, roof), lid(a1, long, 0), lid(a0, long, 0)], color: inShade(SUBWAY.line, sideLight) },
    { points: [lid(short, i0, roof), lid(short, i1, roof), lid(short, i1, 0), lid(short, i0, 0)], color: inShade(SUBWAY.line, endLight) },
  ];
  const sign = signShapes(at(SIGN.along, SIGN.inwards), hasPower);
  return [slabShape(at), ...(startsNear ? [...sign, ...shapes, ...sheet] : [...shapes, ...sheet, ...sign])];
}

/** What stands at an entrance, as at a bus stop: see `onPavement`. `hasPower`: it shines at night. */
export function entranceShapes(road: RoadDescriptor, tile: TileCoord, lift: (at: ScreenCoord) => number, hasPower: boolean): StopDrawing {
  return onPavement(road, tile, lift, {
    height: ENTRANCE.mouth,
    along: (at, isFar, startsNear) => stairShapes(at, isFar, startsNear, hasPower),
    alone: (foot) => signShapes(foot, hasPower),
  });
}

/** Tiles a second, and seconds at each end. */
const TRAIN_SPEED = 3;
const HALT = 1;

/** How many tiles along its tunnel a train is: there and back, for as long as the tunnel stands. */
export function trainAt(tiles: number, seconds: number): number {
  const way = HALT + tiles / TRAIN_SPEED;
  const [round, since] = [Math.floor(seconds / way), seconds % way];
  const gone = Math.max(0, since - HALT) * TRAIN_SPEED;
  return round % 2 === 0 ? gone : tiles - gone;
}

/** The dashes of a line of dashes, as long as the gaps between them. `length` in px; the last one can be shorter. */
export function dashes(points: readonly ScreenCoord[], length: number): ScreenCoord[][] {
  const out: ScreenCoord[][] = [];
  let [isOn, left] = [true, length];
  let dash: ScreenCoord[] = [points[0]];
  points.slice(1).forEach((to, i) => {
    const from = points[i], way = Math.hypot(to.x - from.x, to.y - from.y);
    let at = 0;
    while (way - at > left) {
      at += left;
      const point = { x: from.x + ((to.x - from.x) * at) / way, y: from.y + ((to.y - from.y) * at) / way };
      if (isOn) out.push([...dash, point]);
      dash = [point];
      [isOn, left] = [!isOn, length];
    }
    left -= way - at;
    dash.push(to);
  });
  if (isOn && points.length > 1) out.push(dash);
  return out;
}
