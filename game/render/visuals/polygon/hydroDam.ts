/** A dam across a river, the only structure whose length is that of its place. Pure. */

import { CIVIC_WINDOWS, DAM } from '../style/buildingColors';
import { FOAM } from '../style/groundColors';
import { METAL_DARK, WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { BuildingKit, both } from './buildingKit';
import { fracToLocal, type FracRect, type Point } from './massingGeometry';

/** As it lies in the picture. */
export interface DamShape { along: 'x' | 'y'; length: number }

/** Px above the water. A bank is a step of the ground, 12 px, high where it meets the dam. */
const CREST = 17;
const PIER = 23;
/** Tiles of an abutment, along the dam. */
const ABUTMENT = 0.5;
/** Across the dam: the side away from the viewer, the edge of the crest, the foot of the slope. */
const [BACK, EDGE, FOOT] = [0.18, 0.52, 0.84];

/** The water always falls towards the viewer: which way a river flows nobody knows. */
export function drawHydroDam({ along, length }: DamShape): BuildingKit {
  const k = new BuildingKit('normal', 0);
  /** `a`: along the dam, away from its far end; `b`: across it, towards the viewer. */
  const P = (a: number, b: number, z: number): Point => (along === 'x' ? fracToLocal(a, b, z) : fracToLocal(b, a, z));
  const rect = (a0: number, a1: number, b0: number, b1: number): FracRect => (along === 'x' ? { x0: a0, x1: a1, y0: b0, y1: b1 } : { x0: b0, x1: b1, y0: a0, y1: a1 });
  const shade = along === 'x' ? LIGHT.slopeSW : LIGHT.slopeSE;
  /** On the slope, `down` of the way from the crest to the foot. */
  const onSlope = (a: number, down: number): Point => P(a, EDGE + (FOOT - EDGE) * down, CREST * (1 - down));
  const band = (a0: number, a1: number, from: number, to: number, color: number) =>
    k.poly([onSlope(a0, from), onSlope(a1, from), onSlope(a1, to), onSlope(a0, to)], inShade(color, shade));

  const [start, end] = [ABUTMENT, length - ABUTMENT];
  const gates = Math.max(1, Math.round((end - start) / 0.85)), pitch = (end - start) / gates;

  const abutment = (a0: number) => k.box(rect(a0, a0 + ABUTMENT, 0.08, 0.92), 0, CREST + 1, DAM.wall, DAM.crest);
  abutment(0);
  k.box(rect(start, end, BACK, EDGE), 0, CREST, DAM.wall, DAM.crest);
  // What churns below the gates.
  k.poly([P(start, FOOT - 0.06, 0), P(end, FOOT - 0.06, 0), P(end, 1, 0), P(start, 1, 0)], DAM.churn);
  band(start, end, 0, 1, DAM.wall);
  for (let i = 0; i < gates; i++) {
    const [from, to] = [start + (i + 0.2) * pitch, start + (i + 0.8) * pitch];
    band(from, to, 0.04, 0.3, DAM.gate);
    band(from, to, 0.3, 1, DAM.fall);
    // Streaks, and foam where it lands.
    for (const at of [0.22, 0.55, 0.82]) k.line([onSlope(from + (to - from) * at, 0.36), onSlope(from + (to - from) * at, 1)], FOAM, 1.4);
    const foam = (to - from) * 0.12;
    k.poly([P(from - foam, FOOT - 0.02, 0), P(to + foam, FOOT - 0.02, 0), P(to + foam * 0.4, FOOT + 0.1, 0), P((from + to) / 2, FOOT + 0.14, 0), P(from - foam * 0.4, FOOT + 0.1, 0)], FOAM);
  }
  for (let i = 0; i <= gates; i++) {
    const at = Math.min(Math.max(start + i * pitch, start + 0.07), end - 0.07);
    k.prop(rect(at - 0.07, at + 0.07, EDGE - 0.14, EDGE + 0.1), CREST - 5, PIER - CREST + 5, DAM.pier, WHITE);
  }
  abutment(end);
  // The turbines are in here.
  const house = k.box(rect(end + 0.06, end + ABUTMENT - 0.04, 0.2, 0.86), CREST + 1, 14, DAM.house, DAM.roof);
  for (const w of both(house)) k.windows(w, 4, 10, 0, { lit: CIVIC_WINDOWS.lit, dark: METAL_DARK, pitch: 6, fill: 0.6, u0: 0.1, u1: 0.9, share: 1 });
  return k;
}
