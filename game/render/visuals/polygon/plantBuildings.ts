/** Recipes of the plants that a city can do without; the coal plant is in civicBuildings.ts. Pure. */

import type { Street } from '@/game/render/streetSides';
import { CIVIC_WINDOWS, FUSION, NUCLEAR, POWER_PLANT, SOLAR, WIND } from '../style/buildingColors';
import { METAL, METAL_DARK, WHITE } from '../style/sharedColors';
import { inShade } from '../style/tone';
import { BuildingKit, both, wallPx, type Shape, type Wall } from './buildingKit';
import { fracToLocal, type Point } from './massingGeometry';

const HUB_PX = 52;
const BLADE_PX = 25;

/** Three blades round (0, 0), the first one pointing up. */
export function bladeShapes(length: number, hub: number): Shape[] {
  const blade = (turn: number): Shape[] => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    /** r: out from the hub; side: across, where the wind meets it first. */
    const at = (r: number, side: number): Point => ({ x: r * length * sin + side * cos, y: -r * length * cos + side * sin });
    return [
      { points: [at(0, -1), at(0.2, -3.3), at(1, -0.3), at(1, 0.7), at(0, 1.2)], color: WIND.blade, outline: true },
      { points: [at(0.8, -0.8), at(1, -0.3), at(1, 0.7), at(0.8, 0.8)], color: WIND.tip },
    ];
  };
  const middle: Shape = { points: Array.from({ length: 10 }, (_, i) => ({ x: hub * Math.cos((i * Math.PI) / 5), y: hub * Math.sin((i * Math.PI) / 5) })), color: WIND.hub, outline: true };
  return [...[0, 1, 2].flatMap((i) => blade((i * 2 * Math.PI) / 3)), middle];
}

export function windTurbine(k: BuildingKit): void {
  k.disc(0.5, 0.5, 0, 0.26, WIND.slab);
  k.round(0.5, 0.5, [[0, 0.075, WIND.mast], [HUB_PX, 0.04, 0]], WIND.mast, 4);
  const hub = fracToLocal(0.5, 0.5, HUB_PX);
  // The housing behind the hub, seen from the front.
  k.poly([{ x: hub.x - 3.5, y: hub.y - 4 }, { x: hub.x + 4, y: hub.y - 4 }, { x: hub.x + 4, y: hub.y + 2 }, { x: hub.x - 3.5, y: hub.y + 2 }], inShade(WIND.mast, 0.9), true);
  k.rotor = { hub, shapes: bladeShapes(BLADE_PX, 2.4) };
}

/** Rows of panels, all turned to the light. */
export function solarFarm(k: BuildingKit): void {
  const P = fracToLocal;
  k.flat({ x0: 0.06, y0: 0.06, x1: 2.94, y1: 2.94 }, 0, SOLAR.gravel);
  const hut = { x0: 2.42, y0: 0.18, x1: 2.84, y1: 0.58 };
  const row = (x0: number, x1: number, y0: number) => {
    const y1 = y0 + 0.5, high = 15, low = 4;
    for (let x = x0 + 0.12; x < x1; x += 0.5) k.line([P(x, y0 + 0.08, 0), P(x, y0 + 0.08, high - 2)], SOLAR.post, 1.4);
    k.poly([P(x1, y0, 0), P(x1, y0, high), P(x1, y1, low), P(x1, y1, 0)], inShade(SOLAR.gravel, 0.7));
    const panels = Math.round((x1 - x0) / 0.44), step = (x1 - x0) / panels;
    // Too smooth for snow, so no topPoly.
    k.poly([P(x0, y0, high), P(x1, y0, high), P(x1, y1, low), P(x0, y1, low)], SOLAR.cell, true);
    for (let i = 0; i < panels; i++) {
      const from = x0 + i * step;
      // A glint across every panel, as on glass.
      k.poly([P(from + step * 0.45, y0, high), P(from + step * 0.8, y0, high), P(from + step * 0.45, y1, low), P(from + step * 0.1, y1, low)], SOLAR.cellDark);
      if (i > 0) k.line([P(from, y0, high), P(from, y1, low)], SOLAR.line, 1);
    }
    k.line([P(x0, (y0 + y1) / 2, (high + low) / 2), P(x1, (y0 + y1) / 2, (high + low) / 2)], SOLAR.line, 0.8);
    k.masses.push({ rect: { x0, y0: y0 + 0.1, x1, y1 }, top: 9 });
  };
  row(0.2, 2.2, 0.16);
  const { se } = k.box(hut, 0, 13, SOLAR.hut, SOLAR.hutRoof);
  k.patch(se, 0.3, 0.7, 0, 9, METAL_DARK);
  for (const y of [0.86, 1.56, 2.26]) row(0.2, 2.8, y);
}

const trefoil = (k: BuildingKit, w: Wall, u: number, z: number): void => {
  const at = (r: number, angle: number) => w.at(u + wallPx(w, r * Math.cos(angle)), z + r * Math.sin(angle));
  const arc = (r: number, from: number, to: number, n = 8) => Array.from({ length: n + 1 }, (_, i) => at(r, from + ((to - from) * i) / n));
  k.poly(arc(8.5, 0, 2 * Math.PI, 16), NUCLEAR.sign);
  for (const middle of [Math.PI / 2, (7 * Math.PI) / 6, (11 * Math.PI) / 6]) {
    k.poly([...arc(7, middle - 0.5, middle + 0.5, 4), ...arc(2.4, middle + 0.5, middle - 0.5, 4)], NUCLEAR.signInk);
  }
  k.poly(arc(1.4, 0, 2 * Math.PI, 8), NUCLEAR.signInk);
};

/** One high cooling tower, two domes, and the hall with the turbines. */
export function nuclearPlant(k: BuildingKit, street: Street): void {
  k.flat({ x0: 0.06, y0: 0.06, x1: 2.94, y1: 2.94 }, 0, NUCLEAR.yard);
  const { tower, mouth } = POWER_PLANT;
  k.chimney(0.82, 0.82, [[0, 0.66, tower], [18, 0.56, tower], [38, 0.46, tower], [56, 0.42, tower], [66, 0.44, NUCLEAR.stripe], [74, 0.47, 0]], mouth, 16);
  for (const y of [0.62, 1.56]) {
    k.round(2.3, y, [[0, 0.42, NUCLEAR.wall], [17, 0.42, NUCLEAR.stripe], [21, 0.42, NUCLEAR.dome], [29, 0.37, NUCLEAR.dome], [35, 0.26, NUCLEAR.dome], [39, 0.1, 0]], WHITE, 14);
  }
  const base = { x0: 0.2, y0: 1.72, x1: 1.72, y1: 2.8 };
  const hall = k.box(base, 0, 26, NUCLEAR.hall, NUCLEAR.roof);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 22, 26, NUCLEAR.stripe);
    k.windows(w, 5, 15, 1, { lit: CIVIC_WINDOWS.lit, dark: METAL_DARK, pitch: 9, fill: 0.6, u0: wallPx(w, 24), u1: 0.98, share: 0.7 });
    if (street.includes(w.side)) trefoil(k, w, wallPx(w, 12), 11);
  }
  k.rim(base, 26, WHITE, NUCLEAR.roof);
  for (const y of [1.98, 2.36]) k.prop({ x0: 0.5, y0: y, x1: 1.4, y1: y + 0.2 }, 26, 5, METAL, WHITE);
  const office = k.box({ x0: 1.98, y0: 2.2, x1: 2.78, y1: 2.8 }, 0, 14, NUCLEAR.wall, NUCLEAR.roof);
  for (const w of both(office)) k.windows(w, 4, 10, 2, { lit: CIVIC_WINDOWS.lit, dark: METAL_DARK, pitch: 7, fill: 0.6, u0: 0.08, u1: 0.92, share: 0.7 });
}

/** A ring of coils round a small sun, which shines by night. */
export function fusionPlant(k: BuildingKit): void {
  const P = fracToLocal;
  const middle = 1.5;
  const at = (r: number, angle: number, z: number) => P(middle + r * Math.cos(angle), middle + r * Math.sin(angle), z);
  k.flat({ x0: 0.06, y0: 0.06, x1: 2.94, y1: 2.94 }, 0, FUSION.yard);
  const pylon = (x: number, y: number) => {
    k.round(x, y, [[0, 0.1, FUSION.ring], [30, 0.06, 0]], FUSION.ringDark, 5);
    k.shining(() => k.round(x, y, [[30, 0.075, FUSION.glow], [36, 0.05, 0]], FUSION.core, 5));
  };
  for (const [x, y] of [[0.34, 0.34], [2.66, 0.34], [0.34, 2.66]]) pylon(x, y);
  k.round(middle, middle, [[0, 1.26, FUSION.hall], [9, 1.26, FUSION.glow], [12, 1.26, FUSION.hall], [20, 1.26, 0]], FUSION.roof, 22);
  k.shining(() => k.disc(middle, middle, 20, 1.08, FUSION.glow));
  k.round(middle, middle, [[20, 0.98, FUSION.ringDark], [27, 1.02, FUSION.ring], [36, 0.94, 0]], FUSION.ring, 20);
  // The coils lie over the ring from its foot to the hole; those at the back show only their tops.
  for (let i = 0; i < 12; i++) {
    const angle = ((i + 0.5) * Math.PI) / 6;
    const isNear = Math.cos(angle) + Math.sin(angle) > -0.2;
    k.line([...(isNear ? [at(0.99, angle, 21), at(1.03, angle, 28)] : []), at(0.92, angle, 37), at(0.52, angle, 37)], FUSION.coil, 4);
  }
  k.disc(middle, middle, 36.5, 0.5, FUSION.ringDark);
  k.shining(() => {
    k.disc(middle, middle, 36.8, 0.44, FUSION.glow);
    k.round(middle, middle, [[36.8, 0.3, FUSION.glow], [43, 0.3, FUSION.glow], [49, 0.22, FUSION.core], [53, 0.08, 0]], WHITE, 12);
  });
  pylon(2.66, 2.66);
}
