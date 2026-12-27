/** The ferry terminal: a glazed hall under a round roof, with two gangways to the ships and a lighthouse on the quay. Pure. */

import type { PictureSide } from '@/game/render/streetSides';
import { CAR_GLASS, METAL_DARK, WHITE } from '../style/sharedColors';
import { FERRY } from '../style/buildingColors';
import { BuildingKit } from './buildingKit';
import { drawQuay } from './harbourBuilding';
import { Plan, paint, rect, type Part } from './sidePlan';

/** Px above the quay: the floor of the gangways, and the lamp of the lighthouse. */
const GANGWAY = 9;
const LAMP = 44;

/** `water`: the side of the picture where its quay is. */
export function drawFerryTerminal(seed: number, water: PictureSide): BuildingKit {
  const k = new BuildingKit('normal', seed), plan = new Plan(water);
  drawQuay(k, plan, FERRY);
  paint(plan, [
    ...[0.5, 1.5, 2.5].map((x, i) => flag(k, plan, x, 0.22, FERRY.flags[i])),
    ...[0.3, 1.2, 2.1].map((x): Part => ({ on: rect(x, 0.62, x + 0.62, 0.86), draw: () => coach(k, plan, x, 0.62) })),
    ...[0.24, 0.92, 1.6, 2.28, 2.8].map((x): Part => ({ on: rect(x - 0.09, 1.2, x + 0.09, 1.38), draw: () => k.bush(...plan.at(x, 1.29), 0, 5.5) })),
    { on: rect(0.2, 1.6, 2.8, 2.55), draw: () => hall(k, plan) },
    ...[1.25, 2.3].map((x): Part => ({ on: rect(x - 0.09, 2.55, x + 0.09, 3.94), draw: () => gangway(k, plan, x) })),
    { on: rect(0.1, 3.3, 0.5, 3.7), draw: () => lighthouse(k, plan) },
  ]);
  return k;
}

function hall(k: BuildingKit, plan: Plan): void {
  const { wall, roof, glass, frame } = FERRY;
  const walls = k.vault(plan.rect(rect(0.2, 1.6, 2.8, 2.55)), plan.axis('x'), 0, 13, 14, wall, roof);
  for (const [side, panes] of [['front', 8], ['back', 8], ['left', 3], ['right', 3]] as const) {
    const seen = plan.wall(walls, side);
    if (seen) for (let i = 0; i < panes; i++) k.pane(seen, (i + 0.12) / panes, (i + 0.88) / panes, 1.5, 11, glass, i % 3 === 1);
    if (seen) k.patch(seen, 0, 1, 11.6, 13, frame);
  }
}

/** On two posts, from the hall to the edge of the quay. */
function gangway(k: BuildingKit, plan: Plan, x: number): void {
  for (const y of [3.05, 3.7]) k.line([plan.point(x, y, 0), plan.point(x, y, GANGWAY)], METAL_DARK, 2.4);
  const walls = k.prop(plan.rect(rect(x - 0.09, 2.55, x + 0.09, 3.94)), GANGWAY, 7, WHITE, FERRY.roof);
  for (const side of ['left', 'right'] as const) {
    const seen = plan.wall(walls, side);
    if (seen) k.patch(seen, 0.04, 0.96, 2, 5.4, FERRY.glass);
  }
}

function lighthouse(k: BuildingKit, plan: Plan): void {
  const { light, band, lamp } = FERRY, [x, y] = plan.at(0.3, 3.5);
  k.round(x, y, [[0, 0.17, light], [10, 0.155, band], [20, 0.14, light], [30, 0.125, band], [39, 0.115, METAL_DARK], [40.5, 0.15, 0]], METAL_DARK);
  k.shining(() => k.round(x, y, [[40.5, 0.08, lamp], [LAMP + 4, 0.08, 0]], lamp, 4));
  k.round(x, y, [[LAMP + 4, 0.12, band], [LAMP + 10, 0.01, 0]], band, 4);
}

function flag(k: BuildingKit, plan: Plan, x: number, y: number, color: number): Part {
  return { on: rect(x - 0.03, y - 0.03, x + 0.03, y + 0.03), draw: () => {
    const top = plan.point(x, y, 26);
    k.line([plan.point(x, y, 0), top], METAL_DARK, 1.4);
    // The wind is the same from all sides.
    k.poly([top, { x: top.x + 11, y: top.y + 2 }, { x: top.x + 11, y: top.y + 8 }, { x: top.x, y: top.y + 6.5 }], color);
  } };
}

function coach(k: BuildingKit, plan: Plan, x: number, y: number): void {
  const walls = k.prop(plan.rect(rect(x, y, x + 0.62, y + 0.24)), 1.5, 9, x === 1.2 ? FERRY.flags[1] : FERRY.coach, WHITE);
  for (const wall of [walls.sw, walls.se]) k.patch(wall, 0.05, 0.95, 4, 7.5, CAR_GLASS);
}
