/**
 * Draws the central station into an anchor-local GraphicsContext. Flat vector fills only:
 * the shapes come from `centralStationGeometry`.
 */

import type { GraphicsContext } from 'pixi.js';
import type { Street } from '@/game/render/streetSides';
import {
  POLE_PX,
  STATION_HALL_WALL_PX,
  STATION_TOWER_WALL_PX,
  centralStationFaces,
  onWall,
  wallArch,
  wallBand,
  type RoundFaces,
  type StationTower,
  type TowerTop,
} from './centralStationGeometry';
import type { Point } from './massingGeometry';
import { hash01 } from './buildingKit';
import { MITER_LIMIT, OUTLINE_PX } from '@/game/render/buildingPick';
import { STATION } from '../style/buildingColors';
import { LAMPLIGHT } from '../style/daylight';
import { byLamp, inDaylight, inSnow } from './lightPicture';
import { isAway } from './paintKit';
import { snowIn } from '../style/seasons';
import { inShade, ink, LIGHT, OUTLINE_ALPHA } from '../style/tone';

const { wall: WALL, roof: ROOF, trim: TRIM, clock: CLOCK, hand: CLOCK_HAND, glassLit: GLASS_LIT, glassDark: GLASS_DARK, flag: FLAG } = STATION;
/** Stone at the foot of the walls, and the glass part of the roof. */
const PLINTH = inShade(WALL, 0.66);
const ROOF_GLASS = STATION.roofGlass;
const SHADE_LEFT = LIGHT.left;
const SHADE_RIGHT = LIGHT.right;

const SIDE_WINDOWS = 5;

/** The glass over the way in on the shaded side. */
const PORTAL_GLASS = inShade(GLASS_LIT, 0.94);
const LAMPS: ReadonlySet<number> = new Set([GLASS_LIT, PORTAL_GLASS, CLOCK]);

function fill(ctx: GraphicsContext, points: ReadonlyArray<Point>, color: number): void {
  const outline = points.flatMap(({ x, y }) => [x, y]);
  ctx.poly(outline).fill(inDaylight(color, false, isAway({ points })));
  if (LAMPS.has(color)) ctx.poly(outline).fill(byLamp(LAMPLIGHT, 0));
}

function drawPoly(ctx: GraphicsContext, points: ReadonlyArray<Point>, color: number): void {
  fill(ctx, points, color);
  ctx.stroke({ ...inDaylight(ink(color), false, isAway({ points })), width: OUTLINE_PX, alpha: OUTLINE_ALPHA, miterLimit: MITER_LIMIT });
}

/** Clear but in winter. It ends above the eave. */
function snow(ctx: GraphicsContext, points: ReadonlyArray<Point>, light: number): void {
  const [low, high] = [Math.max(...points.map(({ y }) => y)), Math.min(...points.map(({ y }) => y))];
  ctx.poly(points.flatMap(({ x, y }) => [x, y - 2.4 * ((y - high) / (low - high || 1)) ** 2 + 0.3])).fill(inSnow(snowIn(light), 0));
}

/** Cream surround with glass (or a door) inside it. */
function drawOpening(
  ctx: GraphicsContext,
  wall: ReadonlyArray<Point>,
  [u0, u1]: readonly [number, number],
  [crownV, bottomV]: readonly [number, number],
  archPx: number,
  glass: number,
  shade: number,
): void {
  const frame = (u1 - u0) * 0.14;
  fill(ctx, wallArch(wall, u0, u1, crownV, bottomV, archPx), inShade(TRIM, shade));
  fill(ctx, wallArch(wall, u0 + frame, u1 - frame, crownV + 1.5, bottomV, archPx - 1), glass);
}

/** A roof on posts along the wall, over a platform. */
function platformRoof(ctx: GraphicsContext, wall: ReadonlyArray<Point>): void {
  /** `out` in tiles from the wall. */
  const at = (u: number, v: number, out: number): Point => {
    const { x, y } = onWall(wall, u, v);
    return { x: x - 32 * out, y: y + 16 * out };
  };
  const out = 0.09;
  fill(ctx, [at(0, STATION_HALL_WALL_PX, 0), at(1, STATION_HALL_WALL_PX, 0), at(1, STATION_HALL_WALL_PX, out), at(0, STATION_HALL_WALL_PX, out)], TRIM);
  for (const u of [0.04, 0.27, 0.5, 0.73, 0.96]) {
    const [head, foot] = [at(u, 11, out * 0.8), at(u, STATION_HALL_WALL_PX, out * 0.8)];
    ctx.moveTo(head.x, head.y).lineTo(foot.x, foot.y).stroke({ ...inDaylight(inShade(TRIM, SHADE_LEFT)), width: 1.4 });
  }
  drawPoly(ctx, [at(0, 5, 0), at(1, 5, 0), at(1, 10, out), at(0, 10, out)], inShade(ROOF, LIGHT.slopeSW));
}

function drawRound(ctx: GraphicsContext, { all, shade }: RoundFaces, color: number): void {
  drawPoly(ctx, all, color);
  fill(ctx, shade, inShade(color, SHADE_LEFT));
}

function drawLine(ctx: GraphicsContext, points: ReadonlyArray<Point>, color: number, width: number): void {
  ctx.poly(points.flatMap(({ x, y }) => [x, y]), false).stroke({ ...inDaylight(color), width });
}

function drawTowerTop(ctx: GraphicsContext, top: TowerTop): void {
  if (top.kind === 'roof') {
    if (top.spire !== null) {
      drawLine(ctx, top.spire.pole, ink(TRIM), POLE_PX);
      drawPoly(ctx, top.spire.cloth, FLAG);
    }
    drawPoly(ctx, top.left, inShade(ROOF, SHADE_LEFT));
    drawPoly(ctx, top.right, ROOF);
    snow(ctx, top.left, SHADE_LEFT);
    snow(ctx, top.right, 1);
    if (top.spire === null) return;
    const [[, , west], [, east, south]] = [top.left, top.right];
    drawLine(ctx, [west, south, east], TRIM, 1.5);
    top.spire.dormers.forEach(({ front, pane }, i) => {
      const shade = [SHADE_LEFT, SHADE_RIGHT][i];
      drawPoly(ctx, front, inShade(WALL, shade));
      // Lit, both pairs would look like four clocks from far away.
      fill(ctx, pane, inShade(GLASS_DARK, shade));
    });
    return;
  }
  drawPoly(ctx, top.terrace, TRIM);
  snow(ctx, top.terrace, 1);
  drawRound(ctx, top.storey, WALL);
  for (const { points, inLight } of top.windows) fill(ctx, points, inLight ? GLASS_LIT : PORTAL_GLASS);
  drawRound(ctx, top.cornice, TRIM);
  drawRound(ctx, top.dome, ROOF);
  for (const [points, light] of [[top.snow.all, 1], [top.snow.shade, SHADE_LEFT]] as const) ctx.poly(points.flatMap(({ x, y }) => [x, y])).fill(inSnow(snowIn(light), 0));
  for (const rib of top.ribs) drawLine(ctx, rib, inShade(ROOF, 0.76), 1);
  drawRound(ctx, top.lantern, TRIM);
  drawLine(ctx, top.tip, ink(ROOF), POLE_PX);
  drawRound(ctx, top.lanternRoof, ROOF);
}

/** The way in, a tall arch, is in every wall at a street. With the street behind it, one sees the side of the platforms. */
export function drawCentralStation(ctx: GraphicsContext, structureId: number, street: Street, kind: StationTower): void {
  ctx.batchMode = 'batch';
  const { tower, hall } = centralStationFaces(kind);
  const windowGlass = (col: number, row: number, shade: number) =>
    hash01(structureId, col, row) < 0.6 ? GLASS_LIT : inShade(GLASS_DARK, shade);

  // Painter's order: the hall stands in front of the tower and hides its foot.
  for (const [wall, shade] of [[tower.left, SHADE_LEFT], [tower.right, SHADE_RIGHT]] as const) {
    drawPoly(ctx, wall, inShade(WALL, shade));
    fill(ctx, wallBand(wall, 0, 3), inShade(TRIM, shade));
    fill(ctx, wallBand(wall, 25, 28), inShade(TRIM, shade));
    fill(ctx, wallBand(wall, STATION_TOWER_WALL_PX[kind] - 3, STATION_TOWER_WALL_PX[kind]), inShade(PLINTH, shade));
    drawOpening(ctx, wall, [0.3, 0.7], [34, 50], 3, inShade(GLASS_DARK, shade), shade);
  }
  drawTowerTop(ctx, tower.top);
  for (const { center, outline, hands } of tower.clocks) {
    drawPoly(ctx, outline, CLOCK);
    for (const tip of hands) {
      ctx.moveTo(center.x, center.y).lineTo(tip.x, tip.y).stroke({ ...inDaylight(CLOCK_HAND), width: 1.2 });
    }
  }

  if (hall.slopeBack !== null) {
    drawPoly(ctx, hall.slopeBack, inShade(ROOF, LIGHT.slopeBack));
    snow(ctx, hall.slopeBack, LIGHT.slopeBack);
  }
  drawPoly(ctx, hall.wallSW, inShade(WALL, SHADE_LEFT));
  fill(ctx, wallBand(hall.wallSW, 0, 3), inShade(TRIM, SHADE_LEFT));
  fill(ctx, wallBand(hall.wallSW, STATION_HALL_WALL_PX - 3, STATION_HALL_WALL_PX), inShade(PLINTH, SHADE_LEFT));
  for (let i = 0; i < SIDE_WINDOWS; i++) {
    const mid = (i + 0.5) / SIDE_WINDOWS;
    if (street.includes('SW') && i === (SIDE_WINDOWS - 1) / 2) {
      drawOpening(ctx, hall.wallSW, [0.39, 0.61], [1, STATION_HALL_WALL_PX], 8, PORTAL_GLASS, SHADE_LEFT);
      fill(ctx, wallArch(hall.wallSW, 0.44, 0.56, 14, STATION_HALL_WALL_PX, 0), inShade(GLASS_DARK, SHADE_LEFT));
      continue;
    }
    drawOpening(ctx, hall.wallSW, [mid - 0.075, mid + 0.075], [6, 23], 4, windowGlass(i, 0, SHADE_LEFT), SHADE_LEFT);
  }

  if (street === 'away') platformRoof(ctx, hall.wallSW);

  drawPoly(ctx, hall.wallSE, WALL);
  fill(ctx, wallBand(hall.wallSE, STATION_HALL_WALL_PX - 3, STATION_HALL_WALL_PX), PLINTH);
  fill(ctx, hall.gable.points, WALL);
  drawOpening(ctx, hall.wallSE, [0.07, 0.25], [8, 23], 3, windowGlass(0, 1, SHADE_RIGHT), SHADE_RIGHT);
  drawOpening(ctx, hall.wallSE, [0.75, 0.93], [8, 23], 3, windowGlass(1, 1, SHADE_RIGHT), SHADE_RIGHT);
  if (street.includes('SE')) {
    drawOpening(ctx, hall.wallSE, [0.31, 0.69], [-3, STATION_HALL_WALL_PX], 9, GLASS_LIT, SHADE_RIGHT);
    fill(ctx, wallArch(hall.wallSE, 0.4, 0.6, 14, STATION_HALL_WALL_PX, 0), GLASS_DARK);
  } else {
    drawOpening(ctx, hall.wallSE, [0.37, 0.63], [-1, 19], 6, windowGlass(2, 1, SHADE_RIGHT), SHADE_RIGHT);
  }

  drawPoly(ctx, hall.slopeFront, inShade(ROOF, LIGHT.slopeSW));
  const [ridgeW, ridgeE, eaveE, eaveW] = hall.slopeFront;
  /** A point of the roof: `t` along the ridge, `down` from the ridge to the eave. */
  const onRoof = (t: number, down: number): Point => {
    const [left, right] = [[ridgeW, eaveW], [ridgeE, eaveE]].map(([from, to]) => ({ x: from.x + (to.x - from.x) * down, y: from.y + (to.y - from.y) * down }));
    return { x: left.x + (right.x - left.x) * t, y: left.y + (right.y - left.y) * t };
  };
  snow(ctx, hall.slopeFront, LIGHT.slopeSW);
  // Glass over the platforms, then seams, so the largest surface is not one flat patch.
  fill(ctx, [onRoof(0.06, 0.16), onRoof(0.94, 0.16), onRoof(0.94, 0.58), onRoof(0.06, 0.58)], ROOF_GLASS);
  for (const t of [0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84]) {
    ctx
      .moveTo(ridgeW.x + (ridgeE.x - ridgeW.x) * t, ridgeW.y + (ridgeE.y - ridgeW.y) * t)
      .lineTo(eaveW.x + (eaveE.x - eaveW.x) * t, eaveW.y + (eaveE.y - eaveW.y) * t)
      .stroke({ ...inDaylight(inShade(ROOF, 0.76)), width: 1 });
  }
  const [rakeN, apex, rakeS] = hall.gable.points;
  ctx.moveTo(rakeN.x, rakeN.y).lineTo(apex.x, apex.y).lineTo(rakeS.x, rakeS.y).lineTo(eaveW.x, eaveW.y)
    .stroke({ ...inDaylight(TRIM), width: 1.5 });
}
