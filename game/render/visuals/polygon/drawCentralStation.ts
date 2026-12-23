/**
 * Draws the central station into an anchor-local GraphicsContext. Flat vector fills only:
 * the shapes come from `centralStationGeometry`.
 */

import type { GraphicsContext } from 'pixi.js';
import {
  STATION_HALL_WALL_PX,
  centralStationFaces,
  wallArch,
  wallBand,
} from './centralStationGeometry';
import type { Point } from './massingGeometry';
import { shadeColor } from './cubePalette';
import { hash01 } from './buildingKit';
import { OUTLINE_PX } from '@/game/render/buildingPick';

const WALL = 0xb5654a;
const ROOF = 0x3f6f5f;
const CLOCK = 0xf4ecd8;
const GLASS_LIT = 0xf2b95c;
const GLASS_DARK = 0x24323a;
const CLOCK_HAND = 0x2b2f36;

// Darker walls turn flat brick to mud.
const SHADE_LEFT = 0.75;
const SHADE_RIGHT = 1;
const SLOPE_FRONT = 0.9;
const STROKE = 0.5;

const SIDE_WINDOWS = 5;

function fill(ctx: GraphicsContext, points: ReadonlyArray<Point>, color: number): void {
  ctx.poly(points.flatMap(({ x, y }) => [x, y])).fill({ color });
}

function drawPoly(ctx: GraphicsContext, points: ReadonlyArray<Point>, color: number, strokeAlpha: number): void {
  fill(ctx, points, color);
  ctx.stroke({ color: 0x000000, width: OUTLINE_PX, alpha: strokeAlpha });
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
  fill(ctx, wallArch(wall, u0, u1, crownV, bottomV, archPx), shadeColor(CLOCK, shade));
  fill(ctx, wallArch(wall, u0 + frame, u1 - frame, crownV + 1.5, bottomV, archPx - 1), glass);
}

export function drawCentralStation(ctx: GraphicsContext, structureId: number): void {
  ctx.batchMode = 'batch';
  const { tower, hall } = centralStationFaces();
  const windowGlass = (col: number, row: number, shade: number) =>
    hash01(structureId, col, row) < 0.6 ? GLASS_LIT : shadeColor(GLASS_DARK, shade);

  // Painter's order: the hall stands in front of the tower and hides its foot.
  for (const [wall, shade] of [[tower.left, SHADE_LEFT], [tower.right, SHADE_RIGHT]] as const) {
    drawPoly(ctx, wall, shadeColor(WALL, shade), STROKE);
    fill(ctx, wallBand(wall, 0, 3), shadeColor(CLOCK, shade));
    fill(ctx, wallBand(wall, 25, 28), shadeColor(CLOCK, shade));
    drawOpening(ctx, wall, [0.3, 0.7], [34, 50], 3, shadeColor(GLASS_DARK, shade), shade);
  }
  drawPoly(ctx, tower.capLeft, shadeColor(ROOF, SHADE_LEFT), STROKE);
  drawPoly(ctx, tower.capRight, ROOF, STROKE);
  for (const { center, outline, hands } of tower.clocks) {
    drawPoly(ctx, outline, CLOCK, 0.8);
    for (const tip of hands) {
      ctx.moveTo(center.x, center.y).lineTo(tip.x, tip.y).stroke({ color: CLOCK_HAND, width: 1.2 });
    }
  }

  if (hall.slopeBack !== null) drawPoly(ctx, hall.slopeBack, shadeColor(ROOF, 0.6), STROKE);
  drawPoly(ctx, hall.wallSW, shadeColor(WALL, SHADE_LEFT), STROKE);
  for (let i = 0; i < SIDE_WINDOWS; i++) {
    const mid = (i + 0.5) / SIDE_WINDOWS;
    drawOpening(ctx, hall.wallSW, [mid - 0.075, mid + 0.075], [6, 23], 4, windowGlass(i, 0, SHADE_LEFT), SHADE_LEFT);
  }

  // The gable end is the entrance front: one tall arch into the gable between two windows.
  drawPoly(ctx, hall.wallSE, WALL, STROKE);
  fill(ctx, hall.gable.points, WALL);
  drawOpening(ctx, hall.wallSE, [0.07, 0.25], [8, 23], 3, windowGlass(0, 1, SHADE_RIGHT), SHADE_RIGHT);
  drawOpening(ctx, hall.wallSE, [0.75, 0.93], [8, 23], 3, windowGlass(1, 1, SHADE_RIGHT), SHADE_RIGHT);
  drawOpening(ctx, hall.wallSE, [0.31, 0.69], [-3, STATION_HALL_WALL_PX], 9, GLASS_LIT, SHADE_RIGHT);
  fill(ctx, wallArch(hall.wallSE, 0.4, 0.6, 14, STATION_HALL_WALL_PX, 0), GLASS_DARK);

  drawPoly(ctx, hall.slopeFront, shadeColor(ROOF, SLOPE_FRONT), STROKE);
  // Roof seams, so the largest surface is not one flat patch.
  const [ridgeW, ridgeE, eaveE, eaveW] = hall.slopeFront;
  for (const t of [0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84]) {
    ctx
      .moveTo(ridgeW.x + (ridgeE.x - ridgeW.x) * t, ridgeW.y + (ridgeE.y - ridgeW.y) * t)
      .lineTo(eaveW.x + (eaveE.x - eaveW.x) * t, eaveW.y + (eaveE.y - eaveW.y) * t)
      .stroke({ color: shadeColor(ROOF, 0.65), width: 1 });
  }
  const [rakeN, apex, rakeS] = hall.gable.points;
  ctx.moveTo(rakeN.x, rakeN.y).lineTo(apex.x, apex.y).lineTo(rakeS.x, rakeS.y).lineTo(eaveW.x, eaveW.y)
    .stroke({ color: CLOCK, width: 1.5 });
}
