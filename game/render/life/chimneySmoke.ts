/**
 * Smoke from coal plants and factories at work, and steam from nuclear plants. A factory that is dark, abandoned or without a single
 * worker has none, so the smoke says something about it. Nothing is remembered: the puffs follow from the clock.
 */

import { isBuildingPowered } from '../../core/PowerMap';
import type { CommuteFlow } from '../../core/laborMarket';
import type { World } from '../../core/World';
import type { TileCoord } from '../../types/coordinates';
import { coreOf, surfaceOf, turnOf, type CityView } from '../cityView';
import { covers, silhouetteOf, type PickTarget } from '../buildingPick';
import { buildingEmploymentShares } from '../dataViewColors';
import type { DepthOrder } from '../depthOrder';
import { tileToScreenWithHeight } from '../IsoTransform';
import { placeOf } from '../structureLook';
import { hash01, type Chimney } from '../visuals/polygon/buildingKit';
import { drawCivicBuilding } from '../visuals/polygon/civicBuildings';
import { drawZoneBuilding, lookKey, zoneLookOf } from '../visuals/polygon/zoneBuildings';
import type { View } from './carTraffic';
import type { QuadWriter } from './quadWriter';

const SMOKE = 0xfaf6ef;
const SMOKE_SHADED = 0xddd3cf;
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
  /** A large one, whose corners and hard rim would show. */
  soft: boolean;
}

const chimneysByLook = new Map<string, readonly Chimney[]>();

function chimneysOf(key: string, draw: () => { chimneys: readonly Chimney[] }): readonly Chimney[] {
  let chimneys = chimneysByLook.get(key);
  if (chimneys === undefined) chimneysByLook.set(key, (chimneys = draw().chimneys));
  return chimneys;
}

/** By the flows they were read from: getFlows() returns a new array whenever the labor market is computed again, and only then. */
const employmentByFlows = new WeakMap<ReadonlyArray<CommuteFlow>, ReturnType<typeof buildingEmploymentShares>>();

/** What the Jobs view says of each building. */
function employmentOf(world: World): ReturnType<typeof buildingEmploymentShares> {
  const flows = world.getLaborMarket().getFlows();
  let employment = employmentByFlows.get(flows);
  if (employment === undefined) {
    employment = buildingEmploymentShares(world.getMap(), world.getMap().getBuildings(), flows);
    employmentByFlows.set(flows, employment);
  }
  return employment;
}

/** The chimneys in view that smoke, at most `MAX_CHIMNEYS`, back to front. */
export function smokingChimneys(world: CityView, depth: DepthOrder, view: View): SmokingChimney[] {
  const found: SmokingChimney[] = [];
  const add = (tile: TileCoord, id: number, chimneys: readonly Chimney[]) => {
    const origin = tileToScreenWithHeight(tile, surfaceOf(world).getRenderHeight(tile.x, tile.y));
    chimneys.forEach(({ x, y, radius }, i) => {
      const at = { x: origin.x + x, y: origin.y + y };
      const inView = at.x > view.left - MARGIN && at.x < view.right + MARGIN && at.y > view.top - MARGIN && at.y < view.bottom + MARGIN;
      if (inView && found.length < MAX_CHIMNEYS) found.push({ ...at, radius, tile, seed: id * 8 + i });
    });
  };
  // First, so the few big ones never fall to the cap.
  for (const structure of world.getStructureMap().iterStructures()) {
    const { type, id, anchor } = structure;
    if (type !== 'power_plant' && type !== 'nuclear_plant') continue;
    const { form } = placeOf(world, structure);
    add(anchor, id, chimneysOf(`${type} ${form}`, () => drawCivicBuilding(type, id, 'away', undefined, form)));
  }
  // The flows name cells of core.
  const employment = employmentOf(coreOf(world));
  for (const building of world.getMap().getBuildings().iterBuildings()) {
    const { type, id, abandoned, structureRect: { x, y } } = building;
    if (type !== 'industrial' || abandoned || !isBuildingPowered(building, world.getPowerMap())) continue;
    if (!employment.get(id)?.share) continue;
    const look = zoneLookOf({
      id, type, level: building.level, density: building.density, structureRect: building.structureRect, frontage: building.frontage, turn: turnOf(world),
    });
    const stacks = chimneysOf(lookKey(look), () => drawZoneBuilding({ ...look, condition: 'normal' }));
    // Two at most, or dense industry is all smoke.
    add({ x, y }, id, stacks.length > 2 ? [stacks[0], stacks[stacks.length - 1]] : stacks);
  }
  const rank = ({ tile }: SmokingChimney) => depth.zIndexAt(tile.x, tile.y);
  return found.sort((a, b) => rank(a) - rank(b));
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
      soft: radius > 8,
    };
  });
}

/** The z-index that the smoke of a chimney needs. `buildings` are those on the screen. */
export function smokeZIndex(chimney: SmokingChimney, depth: DepthOrder, buildings: readonly PickTarget[]): number {
  const { x, y } = chimney.tile;
  // In front of its whole block, so that most smoke shares a mesh, but behind what covers any of it there.
  let z = depth.roadZIndex(depth.layerAt(x, y) + 1);
  const own = depth.zIndexAt(x, y);
  // Four points of each puff find everything but a thin stack in front of a cooling tower's steam.
  const plume = silhouetteOf(puffsAbove(chimney, 0).map((puff) => ({
    points: [0, 3, 5, 8].map((i) => ({ x: puff.x + ROUND[i].x * puff.radius, y: puff.y + ROUND[i].y * puff.radius })),
  })));
  const points = plume.shapes.flatMap((shape) => shape.points);
  for (const building of buildings) {
    if (building.z <= own || building.z >= z) continue;
    const { at, silhouette: { minX, maxX, minY, maxY } } = building;
    const near = at.x + maxX > plume.minX && at.x + minX < plume.maxX && at.y + maxY > plume.minY && at.y + minY < plume.maxY;
    if (near && points.some((point) => covers(building, point))) z = building.z - 0.5;
  }
  return z;
}

const round = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ x: Math.cos((i * 2 * Math.PI) / n), y: Math.sin((i * 2 * Math.PI) / n) * 0.9 }));
/** Ten corners, and the quads that fill them. A city draws 2,000 discs a frame, so they all use the same points. */
const ROUND = round(10);
const corners = ROUND.map((corner) => ({ ...corner }));
const FILL = [[0, 1, 2, 3], [0, 3, 4, 5], [0, 5, 6, 7], [0, 7, 8, 9]].map((quad) => quad.map((i) => corners[i]));

const SOFT_ROUND = round(24);
/** From the solid middle to the clear rim: part of the radius, and of the opacity. */
const SOFT_RINGS = [[0, 1], [0.6, 1], [0.85, 0.55], [1, 0]] as const;

/**
 * Round like the bushes of the building kit: a shaded disc and a lighter one towards the light. The lighter ones come
 * after all shaded ones, so puffs that touch become one cloud.
 */
export function drawPuffs(out: QuadWriter, puffs: readonly Puff[], opacity: number, [light, shaded] = SMOKE_SWATCHES): void {
  const softDisc = (cx: number, cy: number, r: number, color: number, solid: number) => {
    const at = (i: number, part: number) => {
      const { x, y } = SOFT_ROUND[i % SOFT_ROUND.length];
      return { x: cx + x * r * part, y: cy + y * r * part };
    };
    for (let ring = 1; ring < SOFT_RINGS.length; ring++) {
      const [[inner, from], [outer, to]] = [SOFT_RINGS[ring - 1], SOFT_RINGS[ring]];
      for (let i = 0; i < SOFT_ROUND.length; i++) {
        out.quad([at(i, inner), at(i + 1, inner), at(i + 1, outer), at(i, outer)], color, 1, [from * solid, from * solid, to * solid, to * solid]);
      }
    }
  };
  const hardDisc = (cx: number, cy: number, r: number, color: number, solid: number) => {
    ROUND.forEach(({ x, y }, i) => {
      corners[i].x = cx + x * r;
      corners[i].y = cy + y * r;
    });
    for (const quad of FILL) out.quad(quad, color, 1, solid);
  };
  for (const { x, y, radius, opacity: own, soft } of puffs) (soft ? softDisc : hardDisc)(x, y, radius, shaded, own * opacity);
  for (const { x, y, radius, opacity: own, soft } of puffs) {
    (soft ? softDisc : hardDisc)(x - radius * 0.14, y - radius * 0.2, radius * 0.78, light, own * opacity);
  }
}
