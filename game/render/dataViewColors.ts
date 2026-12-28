/**
 * Pure colours of the data views: the ramps, the grey of everything else, and which building or
 * ground gets which colour. No Pixi, no React.
 */

import type { GameMap } from '@/game/core/Map';
import { turnOf, type BuildingView, type CityView, type MapView } from './cityView';
import { doorOf, type Building, type BuildingMap } from '@/game/core/Building';
import type { StructureType } from '@/game/core/StructureMap';
import type { World } from '@/game/core/World';
import { TileType, isZoneType } from '@/game/core/Tile';
import { isBuildingPowered } from '@/game/core/PowerMap';
import { isBuildingWatered } from '@/game/core/WaterMap';
import { missingServices } from '@/game/core/growthBlockers';
import { accessNodeFor } from '@/game/core/roadGraph';
import type { CommuteFlow } from '@/game/core/laborMarket';
import { buildingCapacity } from '@/game/core/buildingCapacity';
import type { DataView } from './dataView';

// ---------------------------------------------------------------------------
// Ramps. Every step also differs in lightness, so they read without telling red from green.
// ---------------------------------------------------------------------------

/** Free to jammed. The jam is darkest, because it is what the player looks for. */
export const TRAFFIC_RAMP: readonly number[] = [0xffe9a8, 0xf28c28, 0x9c1230];
/** Who has power and water. Not green for both, see `STEP_COLORS`. */
export const UTILITY_COLORS = { both: 0x98dcff, power: 0xf5b82e, water: 0x2f6fde, neither: 0x7a1238 } as const;
/**
 * By how many of police, fire, hospital and school reach a building, or how many quarters of its jobs
 * are filled. Steps and no ramp: from yellow to blue it would pass through the grey of "no data". Not
 * green at the good end: a pale green is grey to who cannot see red or green.
 */
export const STEP_COLORS: readonly number[] = [0x6b1238, 0xb8302f, 0xe0702a, 0xeab440, 0x98dcff];
/** Land worth nothing to land worth most. */
export const LAND_RAMP: readonly number[] = [0xf7efa6, 0xb9cf45, 0x4f9a3a, 0x17506b];
/** Of the buildings in Land value that change the land of homes around them. Not of the ramp, or they would read as a value. */
export const WORKPLACE_COLORS = { commercial: 0x98dcff, industrial: 0x7a4fd0 } as const;
/** Of the homes and of all where people work, in the view of the subway: an entrance belongs beside both. */
export const COMMUTER_COLORS = { homes: 0xf2d088, jobs: 0x98dcff } as const;
/** Tint of a building that a view has nothing to say about. */
export const NO_DATA_COLOR = 0xd2d2d0;

/** Red, green and blue of 0xRRGGBB. */
const channels = (color: number): number[] => [16, 8, 0].map((shift) => (color >> shift) & 0xff);
const pack = (rgb: number[]): number => rgb.reduce((sum, c) => sum * 256 + Math.min(255, Math.max(0, Math.round(c))), 0);
const luma = ([r, g, b]: number[]): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** Colour at `t` in 0..1, its stops evenly spaced. */
export function rampColor(stops: readonly number[], t: number): number {
  const at = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(Math.floor(at), stops.length - 2);
  const [from, to] = [channels(stops[i]), channels(stops[i + 1])];
  return pack(from.map((c, k) => c + (to[k] - c) * (at - i)));
}

/** The ramp in 256 steps, for what is looked up per tile and frame. */
const rampSteps = (stops: readonly number[]) => Array.from({ length: 256 }, (_, i) => rampColor(stops, i / 255));
/** By congestion. */
export const TRAFFIC_STEPS = rampSteps(TRAFFIC_RAMP);
const LAND_STEPS = rampSteps(LAND_RAMP);

// ---------------------------------------------------------------------------
// The grey map
// ---------------------------------------------------------------------------

/**
 * A colour of a building or tree while a view is on. Light, because a tint is multiplied with it: white
 * walls take the data colour as it is, and roofs, windows and shaded walls stay darker shades of it.
 */
export function greyOf(color: number): number {
  const grey = 125 + luma(channels(color)) * 0.51;
  return pack([grey, grey, grey]);
}

/** What the ground becomes: calmer in contrast, and blue rather than yellow only as far as water needs to be told from land. */
const GROUND = { lift: 0.32, contrast: 0.47, blue: 0.11 };

/** The same as the matrix of a Pixi ColorMatrixFilter. */
export const GROUND_MATRIX = [0, 1, 2, 3].flatMap((row) => {
  if (row === 3) return [0, 0, 0, 1, 0];
  const { lift, contrast, blue } = GROUND;
  const tint = [-blue / 2, 0, blue][row];
  return [contrast * 0.299 - tint, contrast * 0.587, contrast * 0.114 + tint, 0, lift];
});

export function greyGround(color: number): number {
  const rgb = channels(color);
  return pack([0, 5, 10].map((row) => rgb.reduce((sum, c, i) => sum + c * GROUND_MATRIX[row + i], GROUND_MATRIX[row + 4] * 255)));
}

// ---------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------

const valueColor = (value: number): number | null => (value > 0 ? LAND_STEPS[Math.round(value * 255)] : null);

/**
 * What the land of a tile is worth, as its colour; null for land worth nothing and where nothing can grow:
 * roads, water and structures. A lot has one value, the one at the street corner of its building, as in growth and tile info.
 */
export function landColor(world: CityView, x: number, y: number): number | null {
  const map = world.getMap();
  if (map.getTile(x, y)?.type === TileType.ROAD || world.isWater(x, y) || world.getStructureMap().getStructureAt(x, y) !== null) return null;
  const building = map.getBuildings().getBuildingAt(x, y);
  const turn = turnOf(world);
  const at = building === null ? { x, y } : turn.tile(doorOf({ structureRect: turn.coreRect(building.structureRect), frontage: building.frontage }));
  return valueColor(world.getLandValue().getValue(at.x, at.y));
}

/** Of the letter on an empty zone. No colour: that of its type would read as an answer of the view. */
export const ZONE_LETTER_COLORS = { fill: 0xffffff, edge: 0x000000 } as const;

/** The letter of a zoned tile where nothing stands yet, as in the demand bars; null for every other tile. */
export function emptyZoneLetter(map: MapView, x: number, y: number): 'R' | 'C' | 'I' | null {
  const type = map.getTile(x, y)?.type;
  if (type === undefined || !isZoneType(type) || map.getBuildings().getBuildingAt(x, y) !== null) return null;
  return type === TileType.ZONE_RESIDENTIAL ? 'R' : type === TileType.ZONE_COMMERCIAL ? 'C' : 'I';
}

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------

const SOURCES: Partial<Record<DataView, readonly StructureType[]>> = {
  utilities: ['power_plant', 'wind_turbine', 'solar_farm', 'nuclear_plant', 'fusion_plant', 'water_tower'],
  services: ['police_station', 'fire_station', 'hospital', 'school'],
  subway: ['central_station'],
};

/** Whether what `view` shows comes from this type of structure. */
export function isSource(view: DataView, type: StructureType): boolean {
  return SOURCES[view]?.includes(type) ?? false;
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

function utilityColor(building: Building, world: World): number {
  const powered = isBuildingPowered(building, world.getPowerMap());
  const watered = isBuildingWatered(building, world.getWaterMap());
  if (powered) return watered ? UTILITY_COLORS.both : UTILITY_COLORS.power;
  return watered ? UTILITY_COLORS.water : UTILITY_COLORS.neither;
}

function serviceColor(building: Building, world: World): number {
  return STEP_COLORS[4 - missingServices(world, building).length];
}

/** What `view` says about each building, as its colour; null where it says nothing. */
export class BuildingColors {
  /** getFlows() returns a new array whenever the labor market is computed again, and only then. */
  private flows: ReadonlyArray<CommuteFlow> | null = null;
  /** By building id. */
  private readonly jobs = new Map<number, number>();

  /** For one frame: it reads the city as it is now, in core, and may be asked about a building seen from any side. */
  of(view: DataView, world: World): (building: BuildingView) => number | null {
    const inCore = ({ id }: BuildingView) => world.getMap().getBuildings().getBuilding(id)!;
    if (view === 'utilities') return (building) => utilityColor(inCore(building), world);
    if (view === 'services') return (building) => serviceColor(inCore(building), world);
    if (view === 'subway') return ({ type, abandoned }) => (abandoned ? null : type === 'residential' ? COMMUTER_COLORS.homes : COMMUTER_COLORS.jobs);
    if (view === 'land') {
      world.recomputeLandValueIfDirty();
      return (building) => {
        // Abandoned ones too, because they count.
        if (building.type !== 'residential') return WORKPLACE_COLORS[building.type];
        // Most lots have no garden that would show what their land is worth.
        const { x, y } = doorOf(inCore(building));
        return building.abandoned ? null : valueColor(world.getLandValue().getValue(x, y));
      };
    }
    if (view !== 'jobs') return () => null;
    const flows = world.getLaborMarket().getFlows();
    if (flows !== this.flows) {
      this.flows = flows;
      this.jobs.clear();
      for (const [id, { share, hasData }] of buildingEmploymentShares(world.getMap(), world.getMap().getBuildings(), flows)) {
        if (hasData) this.jobs.set(id, STEP_COLORS[Math.floor(share * 4)]);
      }
    }
    return ({ id }) => this.jobs.get(id) ?? null;
  }
}

// ---------------------------------------------------------------------------
// Per-building employment share bucketing
// ---------------------------------------------------------------------------

export interface BuildingEmploymentEntry {
  /** Employment share in [0, 1]: matched / total capacity. */
  share: number;
  /**
   * True for any OCCUPIED building — non-abandoned with non-zero
   * workers/capacity — regardless of road access. A road-less occupied
   * building is valid failure data (share 0 = fully unemployed/unfillable),
   * not "no data". False only for abandoned or zero-worker/zero-capacity
   * buildings.
   */
  hasData: boolean;
}

/**
 * Compute a per-building employment share from commute-flow data.
 *
 * Returns a Map keyed by building id. Residential buildings show how many of
 * their workers are employed (matched origin workers / total workers).
 * Commercial/industrial buildings show fill rate (matched dest workers /
 * total capacity).
 *
 * Abandoned buildings and zero-worker/zero-capacity buildings get
 * `{ share: 0, hasData: false }` (rendered grey). Road-less OCCUPIED
 * buildings get `{ share: 0, hasData: true }` (the lowest step) — their
 * workers are fully unemployed / capacity is unfillable per the labor model.
 *
 * Mirror iteration / abandon-skip from laborMarket.ts:103-123.
 */
export function buildingEmploymentShares(
  map: GameMap,
  buildings: BuildingMap,
  flows: ReadonlyArray<CommuteFlow>,
): Map<number, BuildingEmploymentEntry> {
  // Per-node totals: how many workers originate at each node,
  // and how much capacity each destination node provides.
  const totalWorkersByNode = new Map<number, number>();
  const totalCapByNode = new Map<number, number>();

  for (const b of buildings.iterBuildings()) {
    if (b.abandoned) continue;

    if (b.type === 'commercial' || b.type === 'industrial') {
      const cap = buildingCapacity(b);
      const node = accessNodeFor(map, b);
      if (node >= 0) totalCapByNode.set(node, (totalCapByNode.get(node) ?? 0) + cap);
      continue;
    }

    if (b.type === 'residential') {
      const workers = buildingCapacity(b);
      const node = accessNodeFor(map, b);
      if (node >= 0) totalWorkersByNode.set(node, (totalWorkersByNode.get(node) ?? 0) + workers);
    }
  }

  // Sum matched workers per origin node and per dest node from flow data.
  const matchedOriginByNode = new Map<number, number>();
  const matchedDestByNode = new Map<number, number>();
  for (const flow of flows) {
    matchedOriginByNode.set(
      flow.originNode,
      (matchedOriginByNode.get(flow.originNode) ?? 0) + flow.count,
    );
    matchedDestByNode.set(
      flow.destNode,
      (matchedDestByNode.get(flow.destNode) ?? 0) + flow.count,
    );
  }

  // Build per-building result.
  const result = new Map<number, BuildingEmploymentEntry>();

  for (const b of buildings.iterBuildings()) {
    if (b.abandoned) {
      result.set(b.id, { share: 0, hasData: false });
      continue;
    }

    const node = accessNodeFor(map, b);

    if (b.type === 'residential') {
      // Use the building's own worker count (road-agnostic) to decide hasData.
      // Road-less buildings with workers show the lowest step (share 0, hasData true) —
      // their workers are fully unemployed per the labor model, not "no data".
      const ownWorkers = buildingCapacity(b);
      if (ownWorkers === 0) {
        result.set(b.id, { share: 0, hasData: false });
        continue;
      }
      if (node < 0) {
        // Road-less: all workers unemployed → the lowest step, real failure data.
        result.set(b.id, { share: 0, hasData: true });
      } else {
        const totalWorkers = totalWorkersByNode.get(node) ?? 0;
        const matched = totalWorkers > 0 ? (matchedOriginByNode.get(node) ?? 0) : 0;
        result.set(b.id, {
          share: totalWorkers > 0 ? matched / totalWorkers : 0,
          hasData: true,
        });
      }
      continue;
    }

    if (b.type === 'commercial' || b.type === 'industrial') {
      // Same principle: road-less C/I with capacity shows the lowest step (unfillable jobs).
      const ownCap = buildingCapacity(b);
      if (ownCap === 0) {
        result.set(b.id, { share: 0, hasData: false });
        continue;
      }
      if (node < 0) {
        // Road-less: capacity unfillable → the lowest step, real failure data.
        result.set(b.id, { share: 0, hasData: true });
      } else {
        const totalCap = totalCapByNode.get(node) ?? 0;
        const matched = totalCap > 0 ? (matchedDestByNode.get(node) ?? 0) : 0;
        result.set(b.id, {
          share: totalCap > 0 ? matched / totalCap : 0,
          hasData: true,
        });
      }
    }
  }

  return result;
}
