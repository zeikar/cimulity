/**
 * What the city is like round each tile, for the look from afar: homes, plants, downtown, and where the light of downtown and of
 * the busy streets lies at night. Soft, because from afar a quarter is one thing and not its houses. Pure.
 */

import { TileType, isZoneType } from '../core/Tile';
import type { BuildingView, CityView } from './cityView';
import { streetLight } from './StreetGlow';

/** Of a building, by its density: a tower is many times a house, or rows of shops would be a downtown. */
const TALL = [2.75, 6, 15] as const;
/** Blurred, so much of it is a downtown at least, because a village has none, and at most, so that one more tower does not dim the others. */
const [LEAST, ENOUGH] = [1.4, 4];
/** Share of its capacity at which a street begins to shine more than others, and at which it shines most. */
const BUSY = [12, 110] as const;
const PLANTS: ReadonlySet<TileType> = new Set([TileType.POWER_PLANT, TileType.NUCLEAR_PLANT]);
const GREEN: ReadonlySet<TileType> = new Set([TileType.GRASS, TileType.DIRT, TileType.PARK, TileType.BOTANICAL_GARDEN]);

const tallness = ({ type, level, density }: BuildingView): number =>
  type === 'industrial' ? 0 : TALL[density] * (density === 0 ? level / 5 : 1) * (type === 'commercial' ? 1.3 : 1);

const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const gauss = (sigma: number): number[] => {
  const r = Math.ceil(2.5 * sigma);
  const all = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = all.reduce((a, b) => a + b);
  return all.map((share) => share / sum);
};
/** In tiles: how far a tower is felt round it, and a house. */
const [WIDE, SOFT] = [gauss(2.4), gauss(0.8)];

/** Blurs the rows. The picture comes out turned, so a second pass blurs the columns and turns it back. */
function pass(from: Float32Array, w: number, h: number, kernel: readonly number[]): Float32Array {
  const [out, r] = [new Float32Array(w * h), kernel.length >> 1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const share = from[y * w + x];
    if (share === 0) continue;
    for (let k = Math.max(-r, -x); k <= r && x + k < w; k++) out[(x + k) * h + y] += share * kernel[k + r];
  }
  return out;
}

/** [homes, plants, downtown, light at night] in 0..255 for each tile of the turned map. */
export function districtPixels(city: CityView): Uint8Array {
  const map = city.getMap();
  const [w, h] = [map.getWidth(), map.getHeight()];
  const [homes, plants, tall, built] = [0, 1, 2, 3].map(() => new Float32Array(w * h));
  for (const building of map.getBuildings().iterBuildings()) {
    if (building.type !== 'commercial') for (const { x, y } of building.footprint) (building.type === 'residential' ? homes : plants)[y * w + x] = 1;
    const { x, y, w: across, h: down } = building.structureRect;
    for (let j = y; j < y + down; j++) {
      tall.fill(tallness(building), j * w + x, j * w + x + across);
      built.fill(1, j * w + x, j * w + x + across);
    }
  }
  for (let i = 0; i < w * h; i++) {
    const { type } = map.getTile(i % w, Math.floor(i / w))!;
    if (PLANTS.has(type)) plants[i] = 1;
    if (!isZoneType(type) && !GREEN.has(type)) built[i] = 1;
  }
  const blurred = (field: Float32Array, kernel: readonly number[]) => pass(pass(field, w, h, kernel), h, w, kernel);
  const [around, homely, sooty, dense] = [blurred(tall, WIDE), blurred(homes, SOFT), blurred(plants, SOFT), blurred(built, SOFT)];
  const most = Math.min(ENOUGH, Math.max(LEAST, around.reduce((a, b) => Math.max(a, b), 0)));
  const traffic = city.getTrafficMap();
  const pixels = new Uint8Array(w * h * 4);
  streetLight(city).forEach((lamps, i) => {
    const [x, y] = [i % w, Math.floor(i / w)];
    const downtown = smooth(0.3 * most, 0.85 * most, around[i]);
    const busy = map.getTile(x, y)!.type === TileType.ROAD ? smooth(...BUSY, traffic.getCongestion(x, y)) : 0;
    const light = city.isWater(x, y) ? 0 : Math.min(1, 4 * lamps) * Math.max(downtown, busy);
    // Lawns and gardens would take on more of the light than the houses.
    const houses = smooth(0.25, 0.55, dense[i]);
    pixels.set([homely[i] * (1 - downtown) * houses, sooty[i] * (1 - downtown) * houses, downtown * houses, light].map((share) => Math.round(255 * Math.min(1, share))), i * 4);
  });
  return pixels;
}

/** How far from afar a zoom is: nothing at 1, all of it at 0.5, and at the smallest, where a house is a dot, half as much again. */
export const farAt = (zoom: number): number => smooth(0, 1, 2 * (1 - zoom)) + 0.5 * Math.min(1, Math.max(0, (0.5 - zoom) / 0.25));

/** The picture between two of them, `share` of the way. */
export const passing = (from: Uint8Array, to: Uint8Array, share: number): Uint8Array => from.map((value, i) => Math.round(value + (to[i] - value) * share));
