/**
 * Pure geometry for the central station: a gable-roofed hall with a separate, much
 * taller clock tower behind it, which ends in one of three ways. The silhouette is what tells it apart from the
 * services, so the hall stays low and the tower stays slim. No Pixi imports.
 *
 * All points are anchor-local screen px (origin at tileToScreen(structureAnchor)).
 */

import type { DrawnShape } from '@/game/render/buildingPick';
import { CIRCLE_X, CIRCLE_Y, ROUND_SHADE_FROM, type Mass } from './buildingKit';
import { fracToLocal, massingBoxFaces, massingGableFaces } from './massingGeometry';
import type { FracRect, GableFaces, Point } from './massingGeometry';

/** A low roof, a dome, a pointed roof with a flag. A city gets them in this order. */
export const STATION_TOWERS = ['clock', 'dome', 'spire'] as const;
export type StationTower = (typeof STATION_TOWERS)[number];

export const STATION_HALL: FracRect = { x0: 0.1, y0: 0.65, x1: 1.9, y1: 1.9 };
export const STATION_HALL_WALL_PX = 28;
export const STATION_HALL_RISE_PX = 14;

export const STATION_TOWER: FracRect = { x0: 0.15, y0: 0.1, x1: 0.65, y1: 0.6 };
/** Lower walls below a higher roof, so that all three are about as high. */
export const STATION_TOWER_WALL_PX: Record<StationTower, number> = { clock: 92, dome: 73, spire: 67 };
/** From the walls to the tip of the roof. */
export const STATION_TOWER_CAP_PX = { clock: 16, spire: 39 } as const;
const TOWER_MIDDLE = { x: (STATION_TOWER.x0 + STATION_TOWER.x1) / 2, y: (STATION_TOWER.y0 + STATION_TOWER.y1) / 2 };

/** The dome, and the round storey between it and the walls: radii in tiles, the others in px. */
const DOME = { radius: 0.27, rise: 17, storeyRadius: 0.24, storey: 9 };
const DOME_FOOT_PX = STATION_TOWER_WALL_PX.dome + DOME.storey;
const DOME_TOP_PX = DOME_FOOT_PX + DOME.rise;

/** Width of the pole on top of a dome or a pointed roof. */
export const POLE_PX = 1.6;

/** What casts the station's shadow. */
export const stationMasses = (tower: StationTower): Mass[] => [
  { rect: STATION_HALL, top: STATION_HALL_WALL_PX + STATION_HALL_RISE_PX / 2 },
  { rect: STATION_TOWER, top: { clock: STATION_TOWER_WALL_PX.clock, dome: DOME_FOOT_PX + DOME.rise / 2, spire: STATION_TOWER_WALL_PX.spire + STATION_TOWER_CAP_PX.spire / 2 }[tower] },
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

/** What covers the walls of the tower. */
export type TowerTop =
  /** Two slopes: the far ones lie behind them in this projection. */
  | { kind: 'roof'; left: Point[]; right: Point[]; spire: { dormers: Dormer[]; pole: [Point, Point]; cloth: Point[] } | null }
  | { kind: 'dome'; terrace: Point[]; storey: RoundFaces; cornice: RoundFaces; windows: { points: Point[]; inLight: boolean }[]; dome: RoundFaces; ribs: Point[][]; snow: RoundFaces; lantern: RoundFaces; lanternRoof: RoundFaces; tip: [Point, Point] };

/** The front of a small window in the roof. */
export interface Dormer { front: Point[]; pane: Point[] }

/** A round part of the tower: all of it, and over that the part in the shade. */
export interface RoundFaces { all: Point[]; shade: Point[] }

export interface CentralStationFaces {
  tower: { left: Point[]; right: Point[]; clocks: [ClockFace, ClockFace]; top: TowerTop };
  hall: GableFaces;
}

const ARC_SEGMENTS = 12;
/** Points at equal steps from `from` to `to`, by `at`. */
const steps = (from: number, to: number, at: (t: number) => Point): Point[] =>
  Array.from({ length: ARC_SEGMENTS + 1 }, (_, i) => at(from + ((to - from) * i) / ARC_SEGMENTS));

/** A point `radius` tiles from the middle of the tower; `angle` 0 to 1 is the half in front, from right to left. */
const roundTower = (radius: number, z: number, angle: number): Point => {
  const { x, y } = fracToLocal(TOWER_MIDDLE.x, TOWER_MIDDLE.y, z);
  return { x: x + Math.cos(angle * Math.PI) * radius * CIRCLE_X, y: y + Math.sin(angle * Math.PI) * radius * CIRCLE_Y };
};

/** The wall of a round part, or its roof where the radius shrinks. */
function roundFaces([z0, r0]: readonly [number, number], [z1, r1]: readonly [number, number]): RoundFaces {
  const between = (from: number, to: number) => [...steps(from, to, (a) => roundTower(r0, z0, a)), ...steps(to, from, (a) => roundTower(r1, z1, a))];
  return { all: between(0, 1), shade: between(ROUND_SHADE_FROM, 1) };
}

const QUARTER = Math.PI / 2;

function domeTop(terrace: Point[]): TowerTop {
  const { radius, rise, storeyRadius } = DOME;
  /** `up` 0 to 1, from the foot to the middle. */
  const onDome = (angle: number, up: number): Point => roundTower(radius * Math.cos(up * QUARTER), DOME_FOOT_PX + rise * Math.sin(up * QUARTER), angle);
  /** The edge against the sky, which lies behind the middle, from the right (0) to the left (1). */
  const height = Math.hypot(rise, radius * CIRCLE_Y);
  const middle = roundTower(0, DOME_FOOT_PX, 0);
  const sky = (t: number): Point => ({ x: middle.x + Math.cos(t * Math.PI) * radius * CIRCLE_X, y: middle.y - Math.sin(t * Math.PI) * height });
  /** Above the height `up`. */
  const above = (up: number): RoundFaces => {
    const edge = up / 2;
    return {
      all: [...steps(edge, 1 - edge, sky), ...steps(1, 0, (a) => onDome(a, up))],
      shade: [...steps(0.5, 1 - edge, sky), ...steps(1, ROUND_SHADE_FROM, (a) => onDome(a, up)), ...steps(up, 1, (u) => onDome(ROUND_SHADE_FROM, u))],
    };
  };
  const windows = [0, 1, 2, 3].map((i) => {
    const [from, to] = [(i + 0.24) / 4, (i + 0.76) / 4];
    const z = STATION_TOWER_WALL_PX.dome;
    return { points: [roundTower(storeyRadius, z + 1, from), roundTower(storeyRadius, z + 6.6, from), roundTower(storeyRadius, z + 6.6, to), roundTower(storeyRadius, z + 1, to)], inLight: from < ROUND_SHADE_FROM };
  });
  const tip = roundTower(0, DOME_TOP_PX + 10, 0);
  return {
    kind: 'dome',
    terrace,
    storey: roundFaces([STATION_TOWER_WALL_PX.dome, storeyRadius], [DOME_FOOT_PX, storeyRadius]),
    cornice: roundFaces([DOME_FOOT_PX - 1.6, radius], [DOME_FOOT_PX, radius]),
    windows,
    dome: above(0),
    ribs: [0.2, 0.41, ROUND_SHADE_FROM, 0.82].map((angle) => steps(0, 1, (up) => onDome(angle, up))),
    snow: above(0.22),
    lantern: roundFaces([DOME_TOP_PX - 1, 0.07], [DOME_TOP_PX + 5, 0.07]),
    lanternRoof: roundFaces([DOME_TOP_PX + 5, 0.1], [DOME_TOP_PX + 10, 0]),
    tip: [tip, { x: tip.x, y: tip.y - 4 }],
  };
}

/** `slope`: tip, and the corners below it. Its front stands upright. */
function dormer([apex, a, b]: Point[]): Dormer {
  const at = (u: number, up: number, z: number): Point => {
    const foot = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    return { x: foot.x + (apex.x - (a.x + b.x) / 2) * up, y: foot.y + (apex.y - (a.y + b.y) / 2) * up - z };
  };
  const up = 0.2;
  return {
    front: [at(0.35, up, 0), at(0.35, up, 7), at(0.5, up, 11.5), at(0.65, up, 7), at(0.65, up, 0)],
    pane: [at(0.43, up, 1), at(0.43, up, 6.5), at(0.5, up, 8.2), at(0.57, up, 6.5), at(0.57, up, 1)],
  };
}

function roofTop(tower: 'clock' | 'spire'): TowerTop {
  const eave = tower === 'spire' ? 0.04 : 0;
  const { x0, y0, x1, y1 } = STATION_TOWER;
  const z = STATION_TOWER_WALL_PX[tower];
  const [E, S, W] = [fracToLocal(x1 + eave, y0 - eave, z), fracToLocal(x1 + eave, y1 + eave, z), fracToLocal(x0 - eave, y1 + eave, z)];
  const apex = fracToLocal(TOWER_MIDDLE.x, TOWER_MIDDLE.y, z + STATION_TOWER_CAP_PX[tower]);
  const top = { x: apex.x, y: apex.y - 13 };
  const cloth = [[0, 0], [3.4, 1.8], [6.8, 2.2], [10, 5], [9.2, 11.6], [6.2, 9.2], [3, 9.4], [0, 7.4]].map(([x, y]) => ({ x: top.x + x, y: top.y + y }));
  const [left, right] = [[apex, S, W], [apex, E, S]];
  return { kind: 'roof', left, right, spire: tower === 'spire' ? { dormers: [dormer(left), dormer(right)], pole: [apex, top], cloth } : null };
}

export function centralStationFaces(tower: StationTower): CentralStationFaces {
  const { top, left, right } = massingBoxFaces(STATION_TOWER, 0, STATION_TOWER_WALL_PX[tower]);
  return {
    tower: { left, right, clocks: [clockFace(left), clockFace(right)], top: tower === 'dome' ? domeTop(top) : roofTop(tower) },
    hall: massingGableFaces(STATION_HALL, 0, STATION_HALL_WALL_PX, STATION_HALL_RISE_PX, 'x'),
  };
}

/** Every face of the station. Clocks, windows and doors lie inside them. */
export function centralStationShapes(tower: StationTower): DrawnShape[] {
  const { tower: { left, right, top }, hall } = centralStationFaces(tower);
  const outlined = (points: Point[]): DrawnShape => ({ points, outline: true });
  const shapes = [left, right, hall.wallSW, hall.wallSE, hall.gable.points, hall.slopeFront].map(outlined);
  if (hall.slopeBack !== null) shapes.push(outlined(hall.slopeBack));
  if (top.kind === 'dome') {
    shapes.push(...[top.terrace, top.storey.all, top.cornice.all, top.dome.all, top.lantern.all, top.lanternRoof.all].map(outlined), { points: top.tip, line: POLE_PX });
  } else {
    shapes.push(outlined(top.left), outlined(top.right));
    if (top.spire !== null) shapes.push({ points: top.spire.pole, line: POLE_PX }, outlined(top.spire.cloth));
  }
  return shapes;
}
