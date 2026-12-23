/**
 * Smoke from factories at work and steam from the power plants. A dark or an abandoned factory has none, so the smoke
 * says something about it. Nothing is remembered: the puffs follow from the clock.
 */

import { isBuildingPowered } from '../../core/PowerMap';
import type { World } from '../../core/World';
import type { TileCoord } from '../../types/coordinates';
import { tileToScreenWithHeight } from '../IsoTransform';
import { hash01, type Chimney } from '../visuals/polygon/buildingKit';
import { drawCivicBuilding } from '../visuals/polygon/civicBuildings';
import { drawZoneBuilding } from '../visuals/polygon/zoneBuildings';
import type { View } from './carTraffic';
import type { QuadWriter } from './quadWriter';

const SMOKE = 0xe4e0d8;
const SMOKE_SHADED = 0xb9b4ac;
export const SMOKE_SWATCHES: readonly number[] = [SMOKE, SMOKE_SHADED];

export const MAX_CHIMNEYS = 400;
/** Seconds a puff lasts, and how many of them are in the air above one chimney. */
const LIFE = 5.4;
const PUFFS = 5;
/** Farther out of view than this, no puff can drift into it. */
const MARGIN = 90;

/** A chimney of the city, in world px. */
export interface SmokingChimney extends Chimney {
  /** Where the building stands, for the draw order. */
  tile: TileCoord;
  seed: number;
}

export interface Puff {
  x: number;
  y: number;
  radius: number;
  opacity: number;
}

const chimneysByLook = new Map<string, readonly Chimney[]>();

function chimneysOf(key: string, draw: () => { chimneys: readonly Chimney[] }): readonly Chimney[] {
  let chimneys = chimneysByLook.get(key);
  if (chimneys === undefined) chimneysByLook.set(key, (chimneys = draw().chimneys));
  return chimneys;
}

/** The chimneys in view that smoke, at most `MAX_CHIMNEYS`. */
export function smokingChimneys(world: World, view: View): SmokingChimney[] {
  const found: SmokingChimney[] = [];
  const add = (tile: TileCoord, id: number, chimneys: readonly Chimney[]) => {
    const origin = tileToScreenWithHeight(tile, world.getTerrain().getRenderHeight(tile.x, tile.y));
    chimneys.forEach(({ x, y, radius }, i) => {
      const at = { x: origin.x + x, y: origin.y + y };
      const inView = at.x > view.left - MARGIN && at.x < view.right + MARGIN && at.y > view.top - MARGIN && at.y < view.bottom + MARGIN;
      if (inView && found.length < MAX_CHIMNEYS) found.push({ ...at, radius, tile, seed: id * 8 + i });
    });
  };
  // First, so the few big ones never fall to the cap.
  for (const { type, id, anchor } of world.getStructureMap().iterStructures()) {
    if (type === 'power_plant') add(anchor, id, chimneysOf(type, () => drawCivicBuilding(type, id)));
  }
  for (const building of world.getMap().getBuildings().iterBuildings()) {
    const { type, id, level, density, abandoned, structureRect } = building;
    if (type !== 'industrial' || abandoned || !isBuildingPowered(building, world.getPowerMap())) continue;
    const { x, y, w, h } = structureRect;
    const draw = () => drawZoneBuilding({ type, level, density, w, h, variant: 0, condition: 'normal' });
    add({ x, y }, id, chimneysOf(`${level}:${density}:${w}x${h}`, draw));
  }
  return found;
}

/** The puffs above a chimney, the oldest first. */
export function puffsAbove({ x, y, radius, seed }: SmokingChimney, clock: number): Puff[] {
  // Not all chimneys at once.
  const beat = (clock / LIFE) * PUFFS + hash01(seed, 3) * 97;
  const newest = Math.floor(beat);
  return Array.from({ length: PUFFS }, (_, i) => {
    const number = newest - PUFFS + 1 + i;
    const age = (beat - number) / PUFFS;
    const size = 0.85 + 0.35 * hash01(seed, number);
    const reach = 9 + 1.7 * radius;
    return {
      // It slows down on its way up, and the wind from the west, where the light is, takes it along.
      x: x + reach * (0.95 * age ** 1.5 + 0.2 * (hash01(seed, number, 1) - 0.5) * age),
      y: y - reach * 1.6 * age ** 0.8,
      radius: radius * (0.7 + 1.1 * age ** 0.7) * size,
      opacity: 0.85 * Math.min(1, age * 8) * (1 - age ** 2),
    };
  });
}

/** Ten corners, and the quads that fill them. A city draws 2,000 discs a frame, so they all use the same points. */
const ROUND = Array.from({ length: 10 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 5), y: Math.sin((i * Math.PI) / 5) * 0.9 }));
const corners = ROUND.map((corner) => ({ ...corner }));
const FILL = [[0, 1, 2, 3], [0, 3, 4, 5], [0, 5, 6, 7], [0, 7, 8, 9]].map((quad) => quad.map((i) => corners[i]));

/**
 * Round like the bushes of the building kit: a shaded disc and a lighter one towards the light. The lighter ones come
 * after all shaded ones, so puffs that touch become one cloud.
 */
export function drawPuffs(out: QuadWriter, puffs: readonly Puff[], opacity: number): void {
  const disc = (cx: number, cy: number, r: number, color: number, solid: number) => {
    ROUND.forEach(({ x, y }, i) => {
      corners[i].x = cx + x * r;
      corners[i].y = cy + y * r;
    });
    for (const quad of FILL) out.quad(quad, color, 1, solid);
  };
  for (const { x, y, radius, opacity: own } of puffs) disc(x, y, radius, SMOKE_SHADED, own * opacity);
  for (const { x, y, radius, opacity: own } of puffs) disc(x - radius * 0.14, y - radius * 0.2, radius * 0.78, SMOKE, own * opacity);
}
