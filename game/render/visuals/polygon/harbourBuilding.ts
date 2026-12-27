/** The harbour: a warehouse, containers and two cranes behind a quay that lies over the shore, one tile beyond its own ground. Pure. */

import { ELEVATION_HEIGHT } from '@/game/core/Terrain';
import type { PictureSide } from '@/game/render/streetSides';
import { CIVIC_WINDOWS, HARBOUR, ROOF_UNIT } from '../style/buildingColors';
import { CONCRETE, METAL, METAL_DARK, WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { BuildingKit, hash01 } from './buildingKit';
import { Plan, paint, rect, type Part } from './sidePlan';

/** Where the quay ends, in the plan. */
const EDGE = 4;
/** A container: along the quay, across it, and px high. */
const BOX = { long: 0.42, wide: 0.17, high: 7 } as const;
/** Px above the quay: the boom of a crane, and the top of the mast that holds it. */
const CRANE = { boom: 46, top: 64 } as const;

/** `water`: the side of the picture where its quay is. */
export function drawHarbour(seed: number, water: PictureSide): BuildingKit {
  const k = new BuildingKit('normal', seed), plan = new Plan(water);
  drawQuay(k, plan, HARBOUR);
  for (const y of [3.2, 3.74]) k.line([plan.point(0, y, 0), plan.point(3, y, 0)], HARBOUR.rail, 1.4);
  paint(plan, [
    { on: rect(0.12, 0.14, 1.92, 0.98), draw: () => warehouse(k, plan) },
    { on: rect(2.14, 0.2, 2.86, 0.86), draw: () => office(k, plan) },
    ...stacks(k, plan),
    ...[0.12, 2.88].map((x) => mast(k, plan, x, 1.2)),
    ...[0.78, 2.22].map((x) => ({ on: rect(x - 0.2, 3.1, x + 0.2, 3.84), draw: () => crane(k, plan, x) })),
    ...[0.1, 1.5, 2.9].map((x) => ({ on: rect(x - 0.03, 3.89, x + 0.03, 3.95), draw: () => k.round(...plan.at(x, 3.92), [[0, 0.03, METAL_DARK], [3.5, 0.045, 0]], METAL_DARK, 4) })),
  ]);
  return k;
}

/** The yard and the quay of a harbour. The wall stands in the water, so it reaches below that ground. */
export function drawQuay(k: BuildingKit, plan: Plan, { yard, joint, edge }: { yard: number; joint: number; edge: number }): void {
  const flat = (x0: number, y0: number, x1: number, y1: number, color: number) => k.flat(plan.rect(rect(x0, y0, x1, y1)), 0, color);
  const drop = (from: [number, number], to: [number, number], endDepth: number) => {
    const [a, b] = [plan.point(...from, 0), plan.point(...to, 0)], [ax] = plan.at(...from), [bx] = plan.at(...to);
    // A wall across the picture's x is seen at the lower left, one along it at the lower right.
    k.poly([a, b, plan.point(...to, -ELEVATION_HEIGHT), plan.point(...from, -endDepth)], inShade(CONCRETE, Math.abs(ax - bx) > 0.5 ? LIGHT.left : LIGHT.right), true);
  };
  const isSeen = (x: number, y: number) => { const [px, py] = plan.at(x, y); return px > 3 || py > 3; };
  for (const x of [0, 3]) {
    const [px, py] = plan.at(x + Math.sign(x - 1.5) * 0.5, 1.5);
    if (px > 3 || py > 3) drop([x, 3], [x, EDGE], 0);
  }
  if (isSeen(1.5, EDGE)) {
    drop([0, EDGE], [3, EDGE], ELEVATION_HEIGHT);
    for (let x = 0.25; x < 3; x += 0.5) k.line([plan.point(x, EDGE, -2), plan.point(x, EDGE, -8)], HARBOUR.fender, 4);
  }
  flat(0, 0, 3, EDGE, yard);
  for (const x of [1, 2]) k.line([plan.point(x, 0, 0), plan.point(x, EDGE, 0)], joint, 0.8);
  for (const y of [1.14, 2.9]) k.line([plan.point(0, y, 0), plan.point(3, y, 0)], joint, 0.8);
  flat(0, EDGE - 0.08, 3, EDGE, edge);
}

function warehouse(k: BuildingKit, plan: Plan): void {
  const on = rect(0.12, 0.14, 1.92, 0.98);
  const walls = k.gable(plan.rect(on), 0, 17, 11, plan.axis('x'), HARBOUR.wall, HARBOUR.roof);
  const gates = plan.wall(walls, 'front') ?? plan.wall(walls, 'back');
  if (gates) for (const u of [0.1, 0.38, 0.66]) {
    k.patch(gates, u - 0.015, u + 0.235, 0, 13, WHITE);
    k.patch(gates, u, u + 0.22, 0, 11.5, HARBOUR.gate);
  }
  const end = plan.wall(walls, 'left') ?? plan.wall(walls, 'right');
  if (end) k.windows(end, 5, 12, 0, CIVIC_WINDOWS);
}

function office(k: BuildingKit, plan: Plan): void {
  const on = plan.rect(rect(2.14, 0.2, 2.86, 0.86));
  const walls = k.box(on, 0, 27, WHITE, METAL);
  for (const wall of [walls.sw, walls.se]) {
    k.patch(wall, 0, 1, 0, 3, HARBOUR.roof);
    [6, 16].forEach((z, row) => k.windows(wall, z, z + 6, row, CIVIC_WINDOWS));
  }
  k.rim(on, 27, WHITE, CONCRETE);
  const [x, y] = plan.at(2.5, 0.53);
  k.prop({ x0: x - 0.1, y0: y - 0.1, x1: x + 0.1, y1: y + 0.1 }, 27, 4, ...ROOF_UNIT);
}

/** Two blocks of containers with a lane between them, one to three high. */
function stacks(k: BuildingKit, plan: Plan): Part[] {
  const { containers } = HARBOUR;
  return [1.36, 1.56, 2.08, 2.28].flatMap((y, row) => [0, 1, 2, 3, 4].flatMap((column): Part[] => {
    const x = 0.28 + column * 0.5, on = rect(x, y, x + BOX.long, y + BOX.wide);
    // The highest in the middle, and one place left free.
    const high = row === 3 && column === 4 ? 0 : 1 + Math.floor(hash01(row, column, 3) * 2.99);
    return high === 0 ? [] : [{ on, draw: () => {
      for (let i = 0; i < high; i++) {
        const color = containers[Math.floor(hash01(row, column, i, 7) * containers.length)];
        k.prop(plan.rect(on), i * BOX.high, BOX.high, color, color);
      }
    } }];
  }));
}

function mast(k: BuildingKit, plan: Plan, x: number, y: number): Part {
  return { on: rect(x - 0.04, y - 0.04, x + 0.04, y + 0.04), draw: () => {
    k.line([plan.point(x, y, 0), plan.point(x, y, 36)], METAL_DARK, 1.6);
    const [px, py] = plan.at(x, y);
    k.shining(() => k.prop({ x0: px - 0.07, y0: py - 0.07, x1: px + 0.07, y1: py + 0.07 }, 36, 2.5, HARBOUR.lamp, HARBOUR.lamp));
  } };
}

/** On rails along the quay; its boom reaches over the ship. */
function crane(k: BuildingKit, plan: Plan, x: number): void {
  const { crane: paint, craneDark } = HARBOUR;
  const P = (dx: number, y: number, z: number) => plan.point(x + dx, y, z);
  const legs = [[-0.17, 3.2], [0.17, 3.2], [-0.17, 3.74], [0.17, 3.74]].map(([dx, y]) => ({ dx, y, near: plan.at(x + dx, y).reduce((a, b) => a + b) })).sort((a, b) => a.near - b.near);
  const leg = ({ dx, y }: { dx: number; y: number }, color: number) => k.line([P(dx, y, 0), P(dx * 0.75, y, CRANE.boom)], color, 2.6);
  leg(legs[0], craneDark);
  leg(legs[1], craneDark);
  for (const y of [3.2, 3.74]) k.line([P(-0.15, y, 18), P(0.15, y, 18)], craneDark, 2);
  for (const dx of [-0.17, 0.17]) k.line([P(dx * 0.9, 3.2, 18), P(dx * 0.75, 3.74, CRANE.boom - 2)], craneDark, 1.2);
  leg(legs[2], paint);
  leg(legs[3], paint);
  // The cab below the boom, then what hangs from it.
  const at = (x0: number, y0: number, x1: number, y1: number) => plan.rect(rect(x0, y0, x1, y1));
  const cab = k.prop(at(x - 0.06, 3.86, x + 0.06, 4.02), CRANE.boom - 7, 7, WHITE, WHITE);
  for (const wall of [cab.sw, cab.se]) k.patch(wall, 0.15, 0.85, 2, 5.5, METAL_DARK);
  for (const dx of [-0.05, 0.05]) k.line([P(dx, 4.36, CRANE.boom), P(dx, 4.36, CRANE.boom - 12)], METAL_DARK, 0.8);
  k.prop(at(x - 0.14, 4.32, x + 0.14, 4.4), CRANE.boom - 14, 2, craneDark, craneDark);
  k.prop(at(x - 0.07, 2.56, x + 0.07, 4.86), CRANE.boom, 4, paint, paint);
  k.prop(at(x - 0.1, 2.7, x + 0.1, 2.98), CRANE.boom + 4, 6, WHITE, METAL);
  for (const [y, z] of [[4.76, CRANE.boom + 4], [2.62, CRANE.boom + 4]]) k.line([P(0, 3.6, CRANE.top), P(0, y, z)], METAL_DARK, 1);
  for (const dx of [-0.07, 0.07]) k.line([P(dx, 3.6, CRANE.boom + 4), P(0, 3.6, CRANE.top)], paint, 2);
  k.top = Math.max(k.top, CRANE.top);
}
