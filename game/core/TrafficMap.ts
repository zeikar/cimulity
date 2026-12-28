/**
 * Derived per-road-tile traffic congestion (0..255). Recomputed via
 * `assignTraffic`; NOT persisted (transient, like the coverage maps).
 * Feeds land value (proximity-weighted penalty) and the happiness KPI
 * (city-wide congestion index); also rendered by the data-view overlay.
 *
 * Mirrors the coverage-map holder pattern (`FireCoverageMap`, etc.) with two
 * extra inputs on `recompute`: the precomputed commute O-D flows, which `assignTraffic`
 * loads along their shortest road paths, and who of them drives (railway.ts, buses.ts).
 * The coverage holders only need `(map, structures)`.
 */

import type { GameMap } from './Map';
import type { StructureMap } from './StructureMap';
import type { CommuteFlow } from './laborMarket';
import { assignTraffic } from './trafficAssignment';
import { CENTRAL_STATION_RADIUS } from './downtown';

/** Share of its congestion a road keeps within reach of a central station. */
export const CENTRAL_STATION_TRAFFIC_SHARE = 0.5;

export class TrafficMap {
  private readonly width: number;
  private readonly height: number;
  private readonly congestion: Uint8Array;
  /** The congestion if nobody took a bus, the subway or a train, with what central stations take off it. */
  private readonly unrelieved: Uint8Array;
  /** The sum of `unrelieved`; 0 while nobody rides. */
  private sumWithoutRiders = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.congestion = new Uint8Array(width * height);
    this.unrelieved = new Uint8Array(width * height);
  }

  /**
   * Recompute congestion from the current map state and precomputed flows.
   *
   * Unlike the coverage-map holders, this takes an extra `flows` arg
   * because `assignTraffic` loads precomputed commute O-D flows along their
   * shortest road paths — coverage maps only need `(map, structures)`.
   *
   * `driversOf` gets the congestion if nobody rode, because the buses stand in it, and gives back the flows that use
   * the road. If they are `flows` itself, nobody rides, and a second assignment is not needed.
   */
  recompute(map: GameMap, structures: StructureMap, flows: ReadonlyArray<CommuteFlow>, driversOf?: (unrelieved: Uint8Array) => ReadonlyArray<CommuteFlow>): void {
    this.unrelieved.set(this.congestionOf(map, structures, flows));
    const drivers = driversOf?.(this.unrelieved) ?? flows;
    this.congestion.set(drivers === flows ? this.unrelieved : this.congestionOf(map, structures, drivers));
    this.sumWithoutRiders = drivers === flows ? 0 : this.unrelieved.reduce((sum, c) => sum + c, 0);
  }

  private congestionOf(map: GameMap, structures: StructureMap, flows: ReadonlyArray<CommuteFlow>): Uint8Array {
    const congestion = assignTraffic(map, structures, flows);
    // A set, so a road between two stations is halved once.
    const relieved = new Set<number>();
    for (const s of structures.iterStructures()) {
      if (s.type !== 'central_station') continue;
      for (const cell of s.footprint) {
        for (let y = Math.max(0, cell.y - CENTRAL_STATION_RADIUS); y <= Math.min(this.height - 1, cell.y + CENTRAL_STATION_RADIUS); y++) {
          for (let x = Math.max(0, cell.x - CENTRAL_STATION_RADIUS); x <= Math.min(this.width - 1, cell.x + CENTRAL_STATION_RADIUS); x++) {
            relieved.add(y * this.width + x);
          }
        }
      }
    }
    for (const i of relieved) congestion[i] = Math.round(congestion[i] * CENTRAL_STATION_TRAFFIC_SHARE);
    return congestion;
  }

  /** Raw congestion intensity at (x, y), range 0..255. Returns 0 for OOB coords. */
  getCongestion(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.congestion[y * this.width + x];
  }

  /** Normalized congestion at (x, y), range [0, 1]. Intended for the inspector UI. */
  getCongestionNormalized(x: number, y: number): number {
    return this.getCongestion(x, y) / 255;
  }

  /**
   * City-wide congestion-intensity-weighted mean, range [0, 1]: `Σ(c_i²) / (255 · Σc_i)`,
   * or 0 when every tile is at 0. This is a PROXY for the true flow-weighted mean, not
   * an exact one — each tile's own stored congestion byte doubles as its weight, so it
   * tracks trip load only up to rounding below `TRAFFIC_CAPACITY` and conservatively
   * under-weights tiles already saturated at 255. O(width·height); intended to be
   * called once per happiness recompute, not per frame.
   *
   * Who takes a bus, the subway or a train counts as a person who meets no traffic: the mean is taken over the sum without riders.
   * Over the drivers alone the index could rise when a railway empties the quiet roads.
   */
  getCongestionIndex(): number {
    let sum = 0;
    let sumSquares = 0;
    for (let i = 0; i < this.congestion.length; i++) {
      const c = this.congestion[i];
      sum += c;
      sumSquares += c * c;
    }
    return sum === 0 ? 0 : sumSquares / (255 * Math.max(sum, this.sumWithoutRiders));
  }

  /** Returns the backing Uint8Array directly (by reference). */
  getRaw(): Uint8Array {
    return this.congestion;
  }

  /** The congestion if nobody took a bus, the subway or a train, by reference like getRaw(). */
  getUnrelieved(): Uint8Array {
    return this.unrelieved;
  }

  clear(): void {
    this.congestion.fill(0);
    this.unrelieved.fill(0);
    this.sumWithoutRiders = 0;
  }
}
