/**
 * Pure geometry for the central station: a gable-roofed hall with a separate, much
 * taller clock tower behind it. The silhouette is what tells it apart from the
 * services, so the hall stays low and the tower stays slim. No Pixi imports.
 *
 * All points are anchor-local screen px (origin at tileToScreen(structureAnchor)).
 */

import { fracToLocal, massingBoxFaces, massingGableFaces } from './massingGeometry';
import type { FracRect, GableFaces, Point } from './massingGeometry';

export const STATION_HALL: FracRect = { x0: 0.1, y0: 0.65, x1: 1.9, y1: 1.9 };
export const STATION_HALL_WALL_PX = 28;
export const STATION_HALL_RISE_PX = 14;

export const STATION_TOWER: FracRect = { x0: 0.15, y0: 0.1, x1: 0.65, y1: 0.6 };
export const STATION_TOWER_WALL_PX = 92;
export const STATION_TOWER_CAP_PX = 16;

/** What casts the station's shadow. */
export const STATION_MASSES = [
  { rect: STATION_HALL, top: STATION_HALL_WALL_PX + STATION_HALL_RISE_PX / 2 },
  { rect: STATION_TOWER, top: STATION_TOWER_WALL_PX },
];

/** Clock centre, measured down from the top of the tower wall. */
const CLOCK_DROP_PX = 14;
const CLOCK_RADIUS_PX = 6;
const ARCH_SEGMENTS = 8;

/** A wall face, ordered [topStart, topEnd, bottomEnd, bottomStart] like every other face here. */
type Face = ReadonlyArray<Point>;

/** Point on a wall at `u` (0..1 along it) and `v` px below its top edge. */
export function onWall(face: Face, u: number, v: number): Point {
  const [start, end] = face;
  return { x: start.x + (end.x - start.x) * u, y: start.y + (end.y - start.y) * u + v };
}

/** Horizontal strip of a wall between `v0` and `v1` px below its top edge. */
export function wallBand(face: Face, v0: number, v1: number): Point[] {
  return [onWall(face, 0, v0), onWall(face, 1, v0), onWall(face, 1, v1), onWall(face, 0, v1)];
}

/**
 * Round-headed opening between `u0` and `u1` on a wall, from `crownV` to `bottomV` px below
 * its top edge. `archPx` is the height of the rounded part.
 */
export function wallArch(face: Face, u0: number, u1: number, crownV: number, bottomV: number, archPx: number): Point[] {
  const mid = (u0 + u1) / 2;
  const half = (u1 - u0) / 2;
  const points = [onWall(face, u0, bottomV)];
  for (let i = 0; i <= ARCH_SEGMENTS; i++) {
    const a = (Math.PI * i) / ARCH_SEGMENTS;
    points.push(onWall(face, mid - half * Math.cos(a), crownV + archPx * (1 - Math.sin(a))));
  }
  points.push(onWall(face, u1, bottomV));
  return points;
}

export interface ClockFace {
  center: Point;
  outline: Point[];
  /** Hand tips, drawn from `center`. */
  hands: [Point, Point];
}

function clockFace(wall: Face): ClockFace {
  const wallWidth = Math.abs(wall[1].x - wall[0].x);
  const at = (angle: number, radius: number): Point =>
    onWall(wall, 0.5 + (radius * Math.cos(angle)) / wallWidth, CLOCK_DROP_PX + radius * Math.sin(angle));
  const outline = Array.from({ length: 16 }, (_, i) => at((Math.PI * 2 * i) / 16, CLOCK_RADIUS_PX));
  return {
    center: at(0, 0),
    outline,
    hands: [at(-Math.PI / 2, CLOCK_RADIUS_PX * 0.75), at(0, CLOCK_RADIUS_PX * 0.55)],
  };
}

export interface CentralStationFaces {
  tower: { left: Point[]; right: Point[]; capLeft: Point[]; capRight: Point[]; clocks: [ClockFace, ClockFace] };
  hall: GableFaces;
}

export function centralStationFaces(): CentralStationFaces {
  const { top, left, right } = massingBoxFaces(STATION_TOWER, 0, STATION_TOWER_WALL_PX);
  const [, E, S, W] = top;
  const { x0, y0, x1, y1 } = STATION_TOWER;
  const apex = fracToLocal((x0 + x1) / 2, (y0 + y1) / 2, STATION_TOWER_WALL_PX + STATION_TOWER_CAP_PX);
  return {
    // The cap's two far sides lie behind the near ones in this projection.
    tower: { left, right, capLeft: [apex, S, W], capRight: [apex, E, S], clocks: [clockFace(left), clockFace(right)] },
    hall: massingGableFaces(STATION_HALL, 0, STATION_HALL_WALL_PX, STATION_HALL_RISE_PX, 'x'),
  };
}

/** Every face of the station. Clocks, windows and doors lie inside them. */
export function centralStationShapes(): { points: Point[]; outline: true }[] {
  const { tower, hall } = centralStationFaces();
  const faces = [tower.left, tower.right, tower.capLeft, tower.capRight, hall.wallSW, hall.wallSE, hall.gable.points, hall.slopeFront];
  if (hall.slopeBack !== null) faces.push(hall.slopeBack);
  return faces.map((points) => ({ points, outline: true }));
}
