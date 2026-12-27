/** The airport: a terminal and a control tower at the street, and behind them the stands, the taxiway and the runway. Its planes are in life/flights.ts. Pure. */

import { LINK, STANDS, RUNWAY, TAXIWAY } from '@/game/render/life/flights';
import type { PictureSide } from '@/game/render/streetSides';
import { CAR_GLASS, METAL, METAL_DARK, WHITE } from '../style/sharedColors';
import { AIRPORT } from '../style/buildingColors';
import { BuildingKit } from './buildingKit';
import { Plan, paint, rect, type Part } from './sidePlan';

/** Tiles along each side. */
const SIZE = 5;
const { grass, tarmac, runway, mark, line, wall, roof, glass, frame, lamp } = AIRPORT;

/** `front`: the side of the picture with the terminal. */
export function drawAirport(seed: number, front: PictureSide): BuildingKit {
  const k = new BuildingKit('normal', seed), plan = new Plan(front, SIZE);
  ground(k, plan);
  paint(plan, [
    { on: rect(0.75, 4, 4.05, 4.62), draw: () => terminal(k, plan) },
    { on: rect(0.12, 3.5, 0.62, 4.6), draw: () => hangar(k, plan) },
    { on: rect(4.35, 4.15, 4.85, 4.65), draw: () => tower(k, plan) },
    ...[0.9, 1.5, 2.1, 2.7, 3.3, 3.9].map((x): Part => ({ on: rect(x - 0.08, 4.72, x + 0.08, 4.88), draw: () => k.bush(...plan.at(x, 4.8), 0, 5) })),
  ]);
  return k;
}

function ground(k: BuildingKit, plan: Plan): void {
  const flat = (x0: number, y0: number, x1: number, y1: number, color: number) => k.flat(plan.rect(rect(x0, y0, x1, y1)), 0, color);
  flat(0, 0, SIZE, SIZE, grass);
  flat(0.04, RUNWAY - 0.42, SIZE - 0.04, RUNWAY + 0.42, runway);
  for (const x of [0.15, SIZE - 1.0]) flat(x, RUNWAY + 0.42, x + 0.85, TAXIWAY - 0.28, tarmac);
  flat(0.15, TAXIWAY - 0.28, SIZE - 0.15, TAXIWAY + 0.28, tarmac);
  flat(0.1, TAXIWAY + 0.28, SIZE - 0.6, SIZE - 0.35, tarmac);
  flat(0.04, SIZE - 0.35, SIZE - 0.04, SIZE - 0.04, AIRPORT.pavement);
  flat(SIZE - 0.8, 4, SIZE - 0.04, SIZE - 0.04, AIRPORT.pavement);
  // Bars at both ends, and dashes along the middle.
  for (const x of [0.12, SIZE - 0.42]) for (let i = 0; i < 6; i++) flat(x, RUNWAY - 0.33 + i * 0.12, x + 0.3, RUNWAY - 0.27 + i * 0.12, mark);
  for (let x = 0.75; x < SIZE - 0.9; x += 0.42) flat(x, RUNWAY - 0.025, x + 0.24, RUNWAY + 0.025, mark);
  const stripe = (points: readonly (readonly [number, number])[]) => k.line(points.map(([x, y]) => plan.point(x, y, 0)), line, 1.2);
  stripe([[LINK, RUNWAY + 0.42], [LINK, TAXIWAY], [SIZE - LINK, TAXIWAY], [SIZE - LINK, RUNWAY + 0.42]]);
  for (const { x, y } of STANDS) {
    stripe([[x, TAXIWAY], [x, y + 0.55]]);
    stripe([[x - 0.14, y + 0.55], [x + 0.14, y + 0.55]]);
  }
  k.shining(() => {
    for (let x = 0.3; x < SIZE; x += 0.55) for (const y of [RUNWAY - 0.47, RUNWAY + 0.47]) flat(x - 0.035, y - 0.035, x + 0.035, y + 0.035, lamp);
  });
}

function terminal(k: BuildingKit, plan: Plan): void {
  const walls = k.vault(plan.rect(rect(0.75, 4, 4.05, 4.62)), plan.axis('x'), 0, 12, 9, wall, roof);
  for (const [side, panes] of [['front', 11], ['back', 11], ['left', 3], ['right', 3]] as const) {
    const seen = plan.wall(walls, side);
    if (!seen) continue;
    for (let i = 0; i < panes; i++) k.pane(seen, (i + 0.08) / panes, (i + 0.92) / panes, 1.2, 10, glass, i % 4 !== 2);
    k.patch(seen, 0, 1, 10.6, 12, frame);
  }
}

function hangar(k: BuildingKit, plan: Plan): void {
  const walls = k.vault(plan.rect(rect(0.12, 3.5, 0.62, 4.6)), plan.axis('y'), 0, 10, 8, METAL, WHITE);
  const door = plan.wall(walls, 'back');
  if (door) k.patch(door, 0.12, 0.88, 0, 9, METAL_DARK);
}

function tower(k: BuildingKit, plan: Plan): void {
  const [x, y] = plan.at(4.6, 4.4);
  k.round(x, y, [[0, 0.17, wall], [6, 0.12, wall], [34, 0.1, frame], [38, 0.2, 0]], frame, 8);
  k.round(x, y, [[38, 0.2, CAR_GLASS], [47, 0.24, 0]], CAR_GLASS, 8);
  k.round(x, y, [[47, 0.26, roof], [50, 0.2, 0]], roof, 8);
  k.line([plan.point(4.6, 4.4, 50), plan.point(4.6, 4.4, 58)], METAL_DARK, 1.4);
}
