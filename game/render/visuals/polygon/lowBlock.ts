/** What stands for every building in the views about the ground: a low block, and on that of a structure a sign that says what it is. Pure. */

import type { StructureType } from '@/game/core/StructureMap';
import { BuildingKit } from './buildingKit';

export const LOW_BLOCK_PX = 9;
/** Dark, because every other colour could be read as data. */
const INK = 0x2f3a44;
const PAPER = 0xffffff;

type Stroke = readonly (readonly [number, number])[];
/** Polygons in px round the middle of the roof, upright on the screen; the light ones are cut out of the dark ones before them. */
type Sign = readonly { points: Stroke; light?: boolean }[];

const ring = (radius: number, from = 0, to = 2 * Math.PI, n = 20): Stroke =>
  Array.from({ length: n }, (_, i) => {
    const angle = from + ((to - from) * i) / n;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });

const SIGNS: Record<Exclude<StructureType, 'park'>, Sign> = {
  // The clock of its tower.
  central_station: [
    { points: ring(17) },
    { points: ring(13), light: true },
    { points: [[-1.6, -10], [1.6, -10], [1.6, 0], [8, 3], [6.6, 5.8], [-1.6, 2]] },
  ],
  // A bolt, for the plant that a city starts with.
  power_plant: [{ points: [[5, -16], [-9, 2], [-1.5, 2], [-5, 16], [9, -3], [1.5, -3]] }],
  // Three blades on a mast.
  wind_turbine: [
    { points: [[-1.3, 0], [1.3, 0], [1.8, 13], [-1.8, 13]] },
    ...[-90, 30, 150].map((angle) => { const a = (angle * Math.PI) / 180; const at = (r: number, side: number) => [r * Math.cos(a) - side * Math.sin(a), r * Math.sin(a) + side * Math.cos(a) - 2] as const; return { points: [at(0, -1.2), at(4, -2.2), at(13, 0), at(0, 1.2)] }; }),
  ],
  // The sun over a panel.
  solar_farm: [
    { points: ring(7).map(([x, y]) => [x, y - 11] as const) },
    ...[180, 225, 270, 315, 360].map((angle) => { const a = (angle * Math.PI) / 180; const at = (r: number, side: number) => [r * Math.cos(a) - side * Math.sin(a), r * Math.sin(a) + side * Math.cos(a) - 11] as const; return { points: [at(9.5, -1.4), at(14.5, -1.4), at(14.5, 1.4), at(9.5, 1.4)] }; }),
    { points: [[-15, 2], [15, 2], [20, 17], [-20, 17]] },
    { points: [[-18, 8.5], [18, 8.5], [18.5, 10.5], [-18.5, 10.5]], light: true },
    { points: [[-6, 2], [-4.5, 2], [-5.8, 17], [-7.8, 17]], light: true },
    { points: [[4.5, 2], [6, 2], [7.8, 17], [5.8, 17]], light: true },
  ],
  nuclear_plant: [
    { points: ring(20) },
    { points: ring(17), light: true },
    { points: ring(3.2) },
    ...[-90, 30, 150].map((angle) => { const a = (angle * Math.PI) / 180, half = Math.PI / 6; return { points: [...ring(14.5, a - half, a + half + 0.05, 9), ...[...ring(5.2, a - half, a + half + 0.05, 9)].reverse()] }; }),
  ],
  // An atom.
  fusion_plant: [
    ...[0, 60, 120].flatMap((angle) => {
      const a = (angle * Math.PI) / 180, orbit = (rx: number, ry: number) => ring(1, 0, 2 * Math.PI, 28).map(([x, y]) => [x * rx * Math.cos(a) - y * ry * Math.sin(a), x * rx * Math.sin(a) + y * ry * Math.cos(a)] as const);
      const outer = orbit(20, 8.5), inner = orbit(17.6, 6.1);
      return outer.map((from, i) => { const j = (i + 1) % outer.length; return { points: [from, outer[j], inner[j], inner[i]] }; });
    }),
    { points: ring(4.2) },
  ],
  // An anchor.
  harbour: [
    { points: ring(4.6).map(([x, y]) => [x, y - 13] as const) },
    { points: ring(2).map(([x, y]) => [x, y - 13] as const), light: true },
    { points: [[-1.6, -9.5], [1.6, -9.5], [1.6, 14], [-1.6, 14]] },
    { points: [[-7, -6.5], [7, -6.5], [7, -3.7], [-7, -3.7]] },
    { points: [...ring(16, 0.12, Math.PI - 0.12, 14), ...[...ring(12.4, 0.12, Math.PI - 0.12, 14)].reverse()] },
    { points: [[11, 3.5], [17.5, -3.5], [19.5, 6]] },
    { points: [[-11, 3.5], [-17.5, -3.5], [-19.5, 6]] },
  ],
  // A plane from above.
  airport: [
    { points: [[0, -19], [2.8, -15], [2.8, -6], [18, 4], [18, 7.5], [2.8, 3], [2.2, 12], [7, 16], [7, 18.5], [0, 16.5], [-7, 18.5], [-7, 16], [-2.2, 12], [-2.8, 3], [-18, 7.5], [-18, 4], [-2.8, -6], [-2.8, -15]] },
  ],
  // A ship from ahead, on two waves.
  ferry_terminal: [
    { points: [[-2.4, -17], [2.4, -17], [2.4, -11], [8.5, -11], [8.5, -3], [15, -0.5], [10, 9], [-10, 9], [-15, -0.5], [-8.5, -3], [-8.5, -11], [-2.4, -11]] },
    { points: [[-5.8, -8.4], [5.8, -8.4], [5.8, -4.4], [0, -6.6], [-5.8, -4.4]], light: true },
    { points: [[-0.9, -3.6], [0.9, -3.6], [0.9, 9], [-0.9, 9]], light: true },
    { points: [[-16, 11.5], [16, 11.5], [16, 14.5], [-16, 14.5]] },
  ],
  water_tower: [{ points: [[0, -11], ...ring(6.2, -0.35, Math.PI + 0.35, 12).map(([x, y]) => [x, y + 3] as const)] }],
  hospital: [{ points: [[-4, -13], [4, -13], [4, -4], [13, -4], [13, 4], [4, 4], [4, 13], [-4, 13], [-4, 4], [-13, 4], [-13, -4], [-4, -4]] }],
  // A badge with a star.
  police_station: [
    { points: [[0, -16], [12, -11], [11, 3], [0, 15], [-11, 3], [-12, -11]] },
    { points: Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 3.1 : 7.6; return [r * Math.cos(a), r * Math.sin(a) - 2.5] as const; }), light: true },
  ],
  fire_station: [
    { points: [[1, -17], [6, -9], [9, -11], [12, -1], [10, 8], [4, 14], [-4, 14], [-10, 8], [-12, 0], [-8, -8], [-5, -4], [-3, -11]] },
    { points: [[0, -2], [5, 6], [3, 11], [-3, 11], [-5, 6]], light: true },
  ],
  // A dome with its lantern, and the ribs of it.
  botanical_garden: [
    { points: [...ring(24, Math.PI, 2 * Math.PI, 17).map(([x, y]) => [x, y + 6] as const), [23, 6], [23, 14], [-24, 14], [-24, 6]] },
    { points: [[-4, -17], [4, -17], [4, -23], [0, -27], [-4, -23]] },
    { points: [[-1.2, -15], [1.2, -15], [1.2, 4], [-1.2, 4]], light: true },
    { points: [[-9.5, -11.5], [-7.5, -12.8], [-11.5, 4], [-14, 4]], light: true },
    { points: [[9.5, -11.5], [7.5, -12.8], [11.5, 4], [14, 4]], light: true },
    { points: [[-21, 6.5], [21, 6.5], [21, 8.5], [-21, 8.5]], light: true },
  ],
  // Mast, head and shaft.
  sky_tower: [
    { points: [[-1.4, -31], [1.4, -31], [2, -19], [13, -18], [10, -7], [3, -5], [5, 23], [-5, 23], [-3, -5], [-10, -7], [-13, -18], [-2, -19]] },
    { points: [[-9.5, -14.5], [9.5, -14.5], [8.5, -11], [-8.5, -11]], light: true },
  ],
  // A graduate's cap.
  school: [
    { points: [[-9, 0], [9, 0], [9, 8], [0, 12], [-9, 8]] },
    { points: [[0, -11], [18, -3.5], [0, 4], [-18, -3.5]] },
    { points: [[14, -4], [16, -4], [16, 9], [14, 9]] },
  ],
};

export function drawLowBlock(w: number, h: number, type?: Exclude<StructureType, 'park'>): BuildingKit {
  const k = new BuildingKit('normal', 0);
  k.box({ x0: 0.1, y0: 0.1, x1: w - 0.1, y1: h - 0.1 }, 0, LOW_BLOCK_PX, PAPER, PAPER);
  // Its colour or its sign says what stands there, so no snow lies on it.
  k.shapes.splice(k.shapes.findIndex(({ snow }) => snow !== undefined), 1);
  const { x, y } = k.point(w / 2, h / 2, LOW_BLOCK_PX);
  for (const { points, light } of type ? SIGNS[type] : []) k.poly(points.map(([dx, dy]) => ({ x: x + dx, y: y + dy })), light ? PAPER : INK);
  return k;
}
