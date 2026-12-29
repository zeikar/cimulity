/** Coal plants in two forms. Both have a yellow band and the bolt at the street, a heap of coal and chimneys with red rings; a cooling tower is the sign of the nuclear plant. Pure. */

import type { Street } from '@/game/render/streetSides';
import { CIVIC_WINDOWS, POWER_PLANT, SKYLIGHT } from '../style/buildingColors';
import { CONCRETE, METAL_DARK, WHITE } from '../style/sharedColors';
import { LIGHT, inShade } from '../style/tone';
import { CIRCLE_X, CIRCLE_Y, both, hash01, wallPx, type BuildingKit, type Wall } from './buildingKit';
import { looksAt, shutter } from './civicParts';
import { fracToLocal, type Point } from './massingGeometry';
import { parapet, type Span } from './recipeParts';

const { brick, trim, slate, steel, roof, shaft, ring, mouth, coal, coalLight, yard, sign, bolt } = POWER_PLANT;

/** Red and white rings below its mouth. */
function chimney(k: BuildingKit, x: number, y: number, top: number, radius: number): void {
  const at = (z: number) => radius * (1 - 0.34 * (z / top));
  const rings = [ring, WHITE, ring].map((color, i) => [top - 27 + i * 9, at(top - 27 + i * 9), color] as const);
  k.chimney(x, y, [[0, at(0), shaft], ...rings, [top, at(top), 0]], mouth, 7);
}

/** A mound with an uneven ridge, lit from the right like everything else. */
function heap(k: BuildingKit, x: number, y: number, radius: number, height: number): void {
  const foot = fracToLocal(x, y, 0);
  const [rx, ry] = [radius * CIRCLE_X, radius * CIRCLE_Y];
  /** `t`: from its left end, -1, to its right end. */
  const rim = (t: number, i: number): Point => ({ x: foot.x + t * rx, y: foot.y - height * (1 - Math.abs(t) ** 1.35) - (Math.abs(t) < 1 ? 3 * hash01(i, 5) : 0) });
  const front = (t: number): Point => ({ x: foot.x + t * rx, y: foot.y + ry * Math.sqrt(1 - t * t) });
  const ridge = Array.from({ length: 9 }, (_, i) => rim(-1 + i / 4, i));
  k.poly([...ridge, ...[0.75, 0.4, 0, -0.4, -0.75].map(front)], coal, true);
  k.poly([...ridge.slice(0, 5), { x: foot.x - rx * 0.12, y: foot.y - height * 0.45 }, front(-0.2), front(-0.5), front(-0.75)], inShade(coal, LIGHT.left));
  for (const [t, up, size, color] of LUMPS) {
    const at = { x: foot.x + t * rx, y: foot.y + ry * 0.5 - height * up };
    k.poly([{ x: at.x - 1.6 * size, y: at.y + 0.3 }, { x: at.x - 0.2, y: at.y - 1.5 * size }, { x: at.x + 1.7 * size, y: at.y - 0.3 }, { x: at.x + 0.3, y: at.y + 1.1 * size }], color);
  }
  const { x: top, y: high } = ridge[4];
  k.snow([ridge[2], ridge[3], ridge[4], ridge[5], ridge[6], { x: top + rx * 0.3, y: high + height * 0.42 }, { x: top + rx * 0.05, y: high + height * 0.26 }, { x: top - rx * 0.25, y: high + height * 0.5 }], 1);
  k.masses.push({ rect: { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius }, top: height / 2, round: radius });
}

/** On a heap: from its left end to its right one, up from its foot, size, colour. */
const LUMPS = [[0.5, 0.1, 1.2, coalLight], [0.2, 0.55, 1, coalLight], [0.42, 0.5, 0.8, coalLight], [0.08, 0.02, 1, coalLight], [0.28, 0.24, 0.8, coalLight], [-0.42, 0.12, 1, coal], [-0.24, 0.48, 0.9, coal], [-0.6, 0.0, 0.8, coal], [-1.02, 0.05, 1.3, coal], [0.9, 0.0, 1.2, coal], [0.55, -0.12, 1, coal]] as const;

/** Tall windows with round heads; `half` their width in px. */
function arches(k: BuildingKit, w: Wall, count: number, [z0, z1]: Span, [u0, u1]: Span, half: number): void {
  for (let i = 0; i < count; i++) {
    const u = u0 + ((u1 - u0) * (i + 0.5)) / count;
    const arch = (r: number, foot: number) => [
      w.at(u - wallPx(w, r), foot), ...Array.from({ length: 7 }, (_, j) => w.at(u - wallPx(w, r * Math.cos((Math.PI * j) / 6)), z1 - half + r * Math.sin((Math.PI * j) / 6))), w.at(u + wallPx(w, r), foot),
    ];
    k.poly(arch(half + 1.1, z0 - 1), inShade(trim, w.shade));
    k.glassPoly(arch(half, z0), inShade(CIVIC_WINDOWS.lit, 0.9 + 0.1 * w.shade), w.shade, i / count, k.hasLamp(0));
    const bar = inShade(brick, 0.8);
    k.line([w.at(u, z0), w.at(u, z1)], bar, 0.8);
    for (let z = z0 + 5; z < z1 - half + 1; z += 5) k.line([w.at(u - wallPx(w, half), z), w.at(u + wallPx(w, half), z)], bar, 0.8);
  }
}

/** `u`: its middle; `z`: its lower end. */
function boltSign(k: BuildingKit, w: Wall, u: number, z: number): void {
  const px = wallPx(w, 1);
  k.patch(w, u - 8 * px, u + 8 * px, z, z + 18, sign);
  const points = [[2, 17], [-5.5, 8], [-1, 8], [-3, 1.5], [5.5, 10.5], [1, 10.5]];
  k.shining(() => k.poly(points.map(([dx, dz]) => w.at(u + dx * px, z + dz)), bolt));
}

/** A brick power house with tall windows, two slim chimneys and the coal in a bay beside it. The smoke must stay where it is, so nothing turns towards the street. */
export function brickPlant(k: BuildingKit, street: Street): void {
  chimney(k, 0.42, 0.34, 90, 0.13);
  chimney(k, 1.02, 0.34, 90, 0.13);

  const boilers = { x0: 0.14, y0: 0.48, x1: 1.34, y1: 1.02 };
  const high = k.box(boilers, 0, 44, brick, slate);
  arches(k, high.se, 2, [15, 37], [0.04, 0.96], 2.9);
  arches(k, high.sw, 3, [27, 38], [0.06, 0.94], 2.5);
  parapet(k, boilers, 44, trim, slate, 3);

  const hall = { x0: 0.12, y0: 1.02, x1: 1.4, y1: 1.86 };
  const { sw, se } = k.gable(hall, 0, 24, 11, 'x', brick, slate);
  for (const w of [sw, se]) {
    k.patch(w, 0, 1, 0, 2.5, trim);
    k.patch(w, 0, 1, 21.5, 24, bolt);
    const width = wallPx(w, 19);
    if (looksAt(street, w)) boltSign(k, w, width / 2, 2);
    else shutter(k, w, wallPx(w, 3), wallPx(w, 16), 14);
    if (w === sw) arches(k, w, 2, [5, 19], [width, 0.98], 3.4); else arches(k, w, 1, [5, 19], [width, 1], 2.8);
  }

  k.flat({ x0: 1.46, y0: 0.62, x1: 1.92, y1: 1.9 }, 0, yard);
  k.prop({ x0: 1.46, y0: 0.62, x1: 1.92, y1: 0.7 }, 0, 11, CONCRETE, WHITE);
  heap(k, 1.68, 1.0, 0.29, 12);
  heap(k, 1.7, 1.55, 0.23, 8);
}

/** A steel hall and a bunker, to which a belt brings the coal from an open yard, and one tall chimney. */
export function steelPlant(k: BuildingKit, street: Street): void {
  k.flat({ x0: 0.08, y0: 0.5, x1: 1.02, y1: 1.9 }, 0, yard);
  chimney(k, 0.5, 0.3, 108, 0.17);

  belt(k, [0.6, 0.8], [0.18, 5], [1.1, 45]);
  const bunker = { x0: 1.1, y0: 0.4, x1: 1.66, y1: 0.98 };
  const high = k.box(bunker, 0, 62, steel, roof);
  for (const w of both(high)) {
    k.patch(w, 0, 1, 56, 59, bolt);
    k.pane(w, 0.36, 0.64, 32, 52, CIVIC_WINDOWS.lit);
  }
  parapet(k, bunker, 62, WHITE, roof);
  heap(k, 0.48, 1.44, 0.42, 14);

  const base = { x0: 1.02, y0: 0.98, x1: 1.88, y1: 1.88 };
  const hall = k.box(base, 0, 26, steel, roof);
  for (const w of both(hall)) {
    k.patch(w, 0, 1, 22, 26, bolt);
    k.windows(w, 5, 16, 1, { lit: CIVIC_WINDOWS.lit, dark: METAL_DARK, pitch: 6, fill: 0.6, u0: wallPx(w, 20), u1: 0.98, share: 0.7 });
    if (looksAt(street, w)) boltSign(k, w, wallPx(w, 10.5), 2); else shutter(k, w, wallPx(w, 3), wallPx(w, 17), 15);
  }
  k.rim(base, 26, WHITE, roof);
  k.flat({ x0: 1.2, y0: 1.18, x1: 1.7, y1: 1.6 }, 26, SKYLIGHT, true);
}

/** A covered belt along x between two heights, from [x, z] to [x, z]. */
function belt(k: BuildingKit, [y0, y1]: Span, [x0, z0]: Span, [x1, z1]: Span): void {
  const at = (t: number, y: number, up: number) => fracToLocal(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t + up);
  for (const t of [0.3, 0.68]) k.line([fracToLocal(x0 + (x1 - x0) * t, y1, 0), at(t, y1, 0)], METAL_DARK, 2);
  k.solid([
    [[at(0, y1, 0), at(1, y1, 0), at(1, y1, 9), at(0, y1, 9)], inShade(steel, LIGHT.left)],
    [[at(0, y0, 9), at(1, y0, 9), at(1, y1, 9), at(0, y1, 9)], roof, 1],
  ]);
  k.line([at(0.08, y1, 5), at(0.94, y1, 5)], inShade(CIVIC_WINDOWS.lit, 0.9), 1.8);
}
