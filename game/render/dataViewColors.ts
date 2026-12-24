/**
 * Pure colours of the data views: the ramps, the grey of everything else, and which building gets
 * which colour. No Pixi, no React.
 */

import type { GameMap } from '@/game/core/Map';
import type { Building, BuildingMap } from '@/game/core/Building';
import type { World } from '@/game/core/World';
import { accessNodeFor } from '@/game/core/roadGraph';
import type { CommuteFlow } from '@/game/core/laborMarket';
import { buildingCapacity } from '@/game/core/buildingCapacity';
import type { DataView } from './dataView';

// ---------------------------------------------------------------------------
// Ramps. Every step also differs in lightness, so they read without telling red from green.
// ---------------------------------------------------------------------------

/** Free to jammed. The jam is darkest, because it is what the player looks for. */
export const TRAFFIC_RAMP: readonly number[] = [0xffe9a8, 0xf28c28, 0x9c1230];
/** Nobody has a job to everybody has. Not green at the good end: a pale green is grey to who cannot see red or green. */
export const JOBS_RAMP: readonly number[] = [0xb8242f, 0xe0702a, 0xeab440, 0x98dcff];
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
const GROUND = { lift: 0.36, contrast: 0.45, blue: 0.08 };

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
// Buildings
// ---------------------------------------------------------------------------

/** What `view` says about each building, as its colour; null where it says nothing. */
export class BuildingColors {
  /** getFlows() returns a new array whenever the labor market is computed again, and only then. */
  private flows: ReadonlyArray<CommuteFlow> | null = null;
  /** By building id. */
  private readonly jobs = new Map<number, number>();

  /** For one frame: it reads the city as it is now. */
  of(view: DataView, world: World): (building: Building) => number | null {
    if (view !== 'jobs') return () => null;
    const flows = world.getLaborMarket().getFlows();
    if (flows !== this.flows) {
      this.flows = flows;
      this.jobs.clear();
      for (const [id, { share, hasData }] of buildingEmploymentShares(world.getMap(), world.getMap().getBuildings(), flows)) {
        if (hasData) this.jobs.set(id, rampColor(JOBS_RAMP, share));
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
 * buildings get `{ share: 0, hasData: true }` (rendered red) — their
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
      // Road-less buildings with workers show red (share 0, hasData true) —
      // their workers are fully unemployed per the labor model, not "no data".
      const ownWorkers = buildingCapacity(b);
      if (ownWorkers === 0) {
        result.set(b.id, { share: 0, hasData: false });
        continue;
      }
      if (node < 0) {
        // Road-less: all workers unemployed → red, real failure data.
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
      // Same principle: road-less C/I with capacity shows red (unfillable jobs).
      const ownCap = buildingCapacity(b);
      if (ownCap === 0) {
        result.set(b.id, { share: 0, hasData: false });
        continue;
      }
      if (node < 0) {
        // Road-less: capacity unfillable → red, real failure data.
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
