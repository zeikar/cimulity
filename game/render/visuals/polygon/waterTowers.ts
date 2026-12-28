/** Water towers in four forms, one for each kind of neighbourhood. All carry a bright blue tank with a white band. Pure. */

import { WATER_TOWER } from '../style/buildingColors';
import { METAL, WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import type { BuildingKit, RoundSection } from './buildingKit';
import { fracToLocal } from './massingGeometry';
import { onCircle } from './recipeParts';

const { tank: TANK, tankDark: TANK_DARK, top: TOP, leg: LEG, slab: SLAB, brick: BRICK, slate: SLATE } = WATER_TOWER;

/** Only a body on the ground has a shadow of its own, so that of a tank is added by hand. The slab is its foot. */
function shadowOf(k: BuildingKit, radius: number, top: number): void {
  k.masses.push({ rect: { x0: 0.5 - radius, y0: 0.5 - radius, x1: 0.5 + radius, y1: 0.5 + radius }, top, round: radius, hangs: true });
}

/** Harbour: a tank on steel legs. */
export function tankOnLegs(k: BuildingKit): void {
  const P = fracToLocal;
  /** Legs lean in towards the tank. */
  const leg = (x: number, y: number) =>
    k.line([P(x, y, 0), P(0.5 + (x - 0.5) * 0.7, 0.5 + (y - 0.5) * 0.7, 42)], LEG, 2.5);

  k.disc(0.5, 0.5, 0, 0.34, SLAB);
  leg(0.24, 0.24);
  leg(0.76, 0.24);
  leg(0.24, 0.76);
  k.round(0.5, 0.5, [[0, 0.07, METAL], [42, 0.07, 0]], LEG, 4);
  k.line([P(0.76, 0.24, 20), P(0.76, 0.76, 20), P(0.24, 0.76, 20)], LEG, 1.5);
  k.line([P(0.76, 0.76, 0), P(0.68, 0.68, 42)], LEG, 2.5);
  k.round(0.5, 0.5, [[38, 0.16, TANK_DARK], [45, 0.34, TANK], [54, 0.35, WHITE], [58, 0.35, TANK], [66, 0.34, TANK_DARK], [77, 0.06, 0]], TOP, 12);
  shadowOf(k, 0.3, 66);
}

/** Old brick: a shaft with arched windows, and a slate cone over the tank. */
export function brickTower(k: BuildingKit): void {
  k.disc(0.5, 0.5, 0, 0.34, SLAB);
  k.round(0.5, 0.5, [[0, 0.215, BRICK], [38, 0.18, 0]], BRICK, 10);
  for (const [turn, z] of [[0.3, 10], [0.68, 10], [0.45, 24]] as const) {
    const at = onCircle(0.5, 0.5, 0.21 - z * 0.0009);
    const pane = [[-0.07, 0], [-0.07, 6], [-0.035, 8.5], [0.035, 8.5], [0.07, 6], [0.07, 0]].map(([along, up]) => at(turn + along, z + up));
    k.glassPoly(pane, inShade(WATER_TOWER.window, turn > 0.62 ? LIGHT.left : LIGHT.right), 1, 1, k.hasLamp(0));
  }
  k.round(0.5, 0.5, [[36, 0.18, BRICK], [42, 0.34, TANK], [50, 0.34, WHITE], [54, 0.34, TANK], [61, 0.34, 0]], TANK, 12);
  k.round(0.5, 0.5, [[60, 0.39, SLATE], [79, 0.02, 0]], SLATE, 12);
  shadowOf(k, 0.3, 62);
}

/** Garden: a flat bowl on a slim white stem. */
export function bowlTower(k: BuildingKit): void {
  k.disc(0.5, 0.5, 0, 0.3, SLAB);
  const stem: RoundSection[] = [[0, 0.13, WHITE], [8, 0.08, WHITE], [36, 0.075, WHITE], [46, 0.12, WHITE], [51, 0.2, 0]];
  k.round(0.5, 0.5, stem, WHITE, 8);
  k.round(0.5, 0.5, [[48, 0.16, TANK_DARK], [55, 0.33, TANK], [62, 0.4, WHITE], [66, 0.4, 0]], TOP, 14);
  k.round(0.5, 0.5, [[66, 0.3, TANK], [70, 0.08, 0]], TANK, 12);
  shadowOf(k, 0.33, 64);
}

/** Terracotta: a ball on a stem. */
export function ballTower(k: BuildingKit): void {
  k.disc(0.5, 0.5, 0, 0.3, SLAB);
  k.round(0.5, 0.5, [[0, 0.15, WHITE], [10, 0.09, WHITE], [44, 0.09, 0]], WHITE, 8);
  const [middle, radius, rise] = [57, 0.34, 17];
  const steps = [-1.2, -0.85, -0.5, -0.16, 0.16, 0.5, 0.85, 1.2, 1.5];
  const ball = steps.map((up, i): RoundSection => [middle + rise * Math.sin(up), radius * Math.cos(up), i < 2 ? TANK_DARK : i === 3 ? WHITE : TANK]);
  k.round(0.5, 0.5, ball, TANK, 12);
  shadowOf(k, 0.3, 64);
}
