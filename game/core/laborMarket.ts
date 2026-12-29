/**
 * Pure aggregate labor-market matching over the ROAD graph.
 *
 * Each non-abandoned residential building is a worker ORIGIN; each
 * non-abandoned commercial/industrial building is a job DESTINATION with finite
 * capacity. Workers are matched to jobs greedily, nearest-with-overflow: a
 * forward BFS leaves an origin's access node one ring of equal road-hop
 * distance at a time, and the origin's workers fill the nearest job-with-
 * remaining-capacity first (lowest node index within a ring), spilling to the
 * next nearest when it fills. The search ends once every worker has a job.
 * Leftover workers are unemployed.
 *
 * Capacity is GLOBAL and consumed in deterministic origin order (ascending
 * access-node index, then ascending building id); this order-dependence is
 * accepted and reproducible. The result is a set of aggregate commute flows
 * (origin access node → destination access node, worker count) plus the city
 * employment / job-capacity scalars.
 *
 * DATA-ONLY: reads the maps and mutates NOTHING. Feeds the demand/growth
 * simulation (via Demand) but has NO render and is not persisted. It must NOT
 * import `World` or `zoneGrowth` (both are World-coupled).
 */

import type { GameMap } from './Map';
import type { StructureMap } from './StructureMap';
import type { BuildingMap } from './Building';
import { buildingCapacity } from './buildingCapacity';
import { accessNodeFor, roadNeighbours } from './roadGraph';

/** One aggregate commute: `count` workers route from `originNode` to `destNode`. */
export interface CommuteFlow {
  /** Origin residential access node (flat cell index `y * width + x`). */
  originNode: number;
  /** Destination job access node (flat cell index `y * width + x`). */
  destNode: number;
  /** Number of workers commuting along this origin → destination pair. */
  count: number;
}

/** Aggregate labor-market outcome for the whole city. */
export interface LaborResult {
  /** One entry per matched (origin, destination) pair with a positive count. */
  flows: CommuteFlow[];
  /** Workers that found a job (== Σ flow counts). */
  employed: number;
  /**
   * Workers with no job. Includes road-less residential workers (no access
   * node) plus workers who reached no job with remaining capacity.
   */
  unemployed: number;
  /**
   * Total jobs that EXIST: Σ non-abandoned C/I capacity, INCLUDING buildings
   * with no road access (which can never actually be filled).
   */
  jobsCapacity: number;
  /** Jobs actually filled (== `employed`; jobs are never over-filled). */
  jobsFilled: number;
  /**
   * Leftover capacity at job nodes on a road network some worker lives on
   * (fillable vacancies; excludes road-less / unreachable jobs).
   */
  reachableUnfilledJobs: number;
}

interface Origin {
  node: number;
  workers: number;
  id: number;
}

/**
 * Compute the aggregate labor market via capacity-respecting nearest-with-
 * overflow matching. See module JSDoc for the full algorithm.
 *
 * Invariant (by construction): `employed + unemployed ===` Σ non-abandoned
 * residential workers — every residential worker is either matched or counted
 * as unemployed, including road-less ones.
 */
export function computeLaborMarket(
  map: GameMap,
  structures: StructureMap,
  buildings: BuildingMap,
): LaborResult {
  const nodeCount = map.getWidth() * map.getHeight();
  const neighbours = roadNeighbours(map, structures);

  // Remaining job capacity per (access-only) destination node. Two job
  // buildings sharing an access node merge into one entry.
  const capByNode = new Float64Array(nodeCount);
  const origins: Origin[] = [];
  let jobsCapacity = 0;
  let unemployed = 0;

  for (const b of buildings.iterBuildings()) {
    if (b.abandoned) continue;

    if (b.type === 'commercial' || b.type === 'industrial') {
      const cap = buildingCapacity(b);
      jobsCapacity += cap; // counts even when there is no road access
      const node = accessNodeFor(map, b);
      if (node >= 0) capByNode[node] += cap;
      continue;
    }

    if (b.type === 'residential') {
      const workers = buildingCapacity(b);
      const node = accessNodeFor(map, b);
      if (node < 0) {
        unemployed += workers; // road-less worker → straight to unemployed
      } else if (workers > 0) {
        // A level-0 home has no workers, so it must not make a vacancy count as reachable.
        origins.push({ node, workers, id: b.id });
      }
    }
  }

  // Deterministic consumption order: ascending access node, tie-break id.
  origins.sort((a, b) => (a.node - b.node) || (a.id - b.id));

  const flows: CommuteFlow[] = [];
  let employed = 0;

  // Per-origin forward BFS over road nodes.
  const visited = new Uint8Array(nodeCount);
  // Roads whose jobs are all taken. Every search from there would walk the whole network and find none.
  const isFull = new Uint8Array(nodeCount);

  for (const origin of origins) {
    let workersLeft = origin.workers;
    if (isFull[origin.node] === 1) {
      unemployed += workersLeft;
      continue;
    }
    visited.fill(0);
    visited[origin.node] = 1;
    let ring = [origin.node];

    while (ring.length > 0 && workersLeft > 0) {
      const nextRing: number[] = [];
      const jobNodes: number[] = [];
      for (const node of ring) {
        if (capByNode[node] > 0) jobNodes.push(node);
        for (let i = 4 * node; i < 4 * node + 4; i++) {
          const next = neighbours[i];
          if (next === -1 || visited[next] === 1) continue;
          visited[next] = 1;
          nextRing.push(next);
        }
      }

      // Equally near: tie-break by node index for determinism.
      jobNodes.sort((a, b) => a - b);
      for (const node of jobNodes) {
        if (workersLeft === 0) break;
        const take = Math.min(workersLeft, capByNode[node]);
        flows.push({ originNode: origin.node, destNode: node, count: take });
        capByNode[node] -= take;
        workersLeft -= take;
        employed += take;
      }
      ring = nextRing;
    }

    unemployed += workersLeft; // any workers with no reachable job
    if (workersLeft > 0) for (let node = 0; node < nodeCount; node++) isFull[node] |= visited[node];
  }

  // One search from every home at once: the searches above stop early, so they do not know every
  // vacancy a worker could reach.
  let reachableUnfilledJobs = 0;
  const reached = new Set(origins.map((origin) => origin.node));
  for (const node of reached) {
    reachableUnfilledJobs += capByNode[node];
    for (let i = 4 * node; i < 4 * node + 4; i++) {
      if (neighbours[i] !== -1) reached.add(neighbours[i]);
    }
  }

  return {
    flows,
    employed,
    unemployed,
    jobsCapacity,
    jobsFilled: employed, // jobs are never over-filled
    reachableUnfilledJobs,
  };
}
