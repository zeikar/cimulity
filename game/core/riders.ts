/** Who leaves the car: the rule that everything with stops shares. Pure: must not import `World`. */

import type { Rect } from './buildingFootprint';
import type { CommuteFlow } from './laborMarket';

export interface Stop extends Rect {
  readonly id: number;
  /** Tiles that people walk to it; without it those of the rule. */
  readonly walk?: number;
}

export interface Riders {
  /** What is left for the road; the very array that came in when nobody rides. */
  readonly drivers: readonly CommuteFlow[];
  readonly riders: number;
  /** Riders who get on or off at each stop, by its id. */
  readonly byStop: ReadonlyMap<number, number>;
}

export interface RideRule {
  /** Tiles from the home or the job to its stop, unless the stop has its own. */
  readonly walk: number;
  /** Tiles between the two stops: a shorter ride is no ride. */
  readonly ride: number;
  /** The part of a commute that rides between two stops, by their ids. */
  readonly share: (a: number, b: number) => number;
  /** Told of everybody who rides between two stops. */
  readonly rode?: (a: number, b: number, count: number) => void;
}

/** Chebyshev distance between the nearest cells of two rectangles. */
export const distance = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w - 1), a.x - (b.x + b.w - 1), b.y - (a.y + a.h - 1), a.y - (b.y + b.h - 1), 0);

/**
 * A commute rides if some pair of stops serves it: both in one network, the one in reach of the home and nearer to it
 * than the other, the other in reach of the job and nearer to it than the first. Of several pairs it takes the highest
 * share, then the shortest walk. Each pair is judged alone, so that one more stop can never lose a rider.
 * `networks` has the network of a stop by its id; a stop that is absent there serves nobody.
 */
export function splitFlows(stops: readonly Stop[], networks: ReadonlyMap<number, number>, flows: readonly CommuteFlow[], width: number, rule: RideRule): Riders {
  const joined = stops.filter(({ id }) => networks.has(id)).sort((a, b) => a.id - b.id);
  const known = new Map<number, { node: Rect; near: { stop: Stop; walk: number }[] }>();
  const around = (cell: number) => {
    let found = known.get(cell);
    if (found === undefined) {
      const node = { x: cell % width, y: Math.floor(cell / width), w: 1, h: 1 };
      found = { node, near: joined.map((stop) => ({ stop, walk: distance(stop, node) })).filter(({ stop, walk }) => walk <= (stop.walk ?? rule.walk)) };
      known.set(cell, found);
    }
    return found;
  };

  const drivers: CommuteFlow[] = [];
  const byStop = new Map<number, number>();
  let riders = 0;
  for (const flow of flows) {
    const home = around(flow.originNode);
    const job = around(flow.destNode);
    let best = 0;
    let least = Infinity;
    let pair: number[] = [];
    for (const { stop: a, walk: toA } of home.near) {
      for (const { stop: b, walk: toB } of job.near) {
        if (a === b || networks.get(a.id) !== networks.get(b.id)) continue;
        const share = rule.share(a.id, b.id);
        if (share < best || (share === best && toA + toB >= least)) continue;
        // At equal distance the lower id is nearer.
        const homeToB = distance(b, home.node);
        const jobToA = distance(a, job.node);
        const homeAtA = toA < homeToB || (toA === homeToB && a.id < b.id);
        const jobAtB = toB < jobToA || (toB === jobToA && b.id < a.id);
        if (!homeAtA || !jobAtB || distance(a, b) < rule.ride) continue;
        best = share;
        least = toA + toB;
        pair = [a.id, b.id];
      }
    }
    const count = Math.round(flow.count * best);
    if (count < flow.count) drivers.push(count === 0 ? flow : { ...flow, count: flow.count - count });
    if (count === 0) continue;
    riders += count;
    for (const id of pair) byStop.set(id, (byStop.get(id) ?? 0) + count);
    rule.rode?.(pair[0], pair[1], count);
  }
  return { drivers: riders === 0 ? flows : drivers, riders, byStop };
}
