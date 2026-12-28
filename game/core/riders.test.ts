import { describe, expect, it } from 'vitest';
import type { CommuteFlow } from './laborMarket';
import { splitFlows, type RideRule, type Stop } from './riders';

const W = 40;
const at = (x: number, y = 0) => y * W + x;
const stop = (id: number, x: number, y = 0): Stop => ({ id, x, y, w: 1, h: 1 });
const flow = (from: number, to: number, count = 10): CommuteFlow => ({ originNode: at(from), destNode: at(to), count });
const joined = (...stops: Stop[]) => new Map(stops.map(({ id }) => [id, 0]));

function split(stops: Stop[], flows: CommuteFlow[], rule: Partial<RideRule> = {}) {
  return splitFlows(stops, joined(...stops), flows, W, { walk: 4, ride: 6, share: () => 1, ...rule });
}

describe('splitFlows', () => {
  const [a, b] = [stop(1, 10), stop(2, 20)];

  it.each<[string, number, number, boolean]>([
    ['home and job at the end of the walk', 6, 24, true],
    ['home one tile too far', 5, 24, false],
    ['job one tile too far', 6, 25, false],
    ['the way back', 24, 6, true],
  ])('%s', (_, from, to, rides) => {
    expect(split([a, b], [flow(from, to)]).riders).toBe(rides ? 10 : 0);
  });

  it('takes no ride shorter than the rule, measured between the nearest cells', () => {
    expect(split([a, stop(2, 16)], [flow(9, 17)]).riders).toBe(10);
    expect(split([a, stop(2, 15)], [flow(9, 16)]).riders).toBe(0);
    const wide: Stop = { id: 1, x: 9, y: 0, w: 2, h: 2 };
    expect(split([wide, stop(2, 16)], [flow(8, 17)]).riders).toBe(10);
    expect(split([wide, stop(2, 15)], [flow(8, 17)]).riders).toBe(0);
  });

  it.each([[1, 1], [2, 1], [3, 2], [4, 2], [5, 3]])('of %i people sends the half, rounded: %i', (count, half) => {
    const { riders, drivers, byStop } = split([a, b], [flow(10, 20, count)], { share: () => 0.5 });
    expect([riders, byStop.get(1), byStop.get(2)]).toEqual([half, half, half]);
    expect(drivers).toEqual(count === half ? [] : [flow(10, 20, count - half)]);
  });

  it('gives back the very array, and touches no stop, when the share of all rounds to nobody', () => {
    const flows = [flow(10, 20, 1)];
    const { riders, drivers, byStop } = split([a, b], flows, { share: () => 0.25 });
    expect(drivers).toBe(flows);
    expect([riders, byStop.size]).toEqual([0, 0]);
  });

  it('prefers the pair with the highest share to the one with the shortest walk, then the walk, then the lower ids', () => {
    const ways = (...stops: Stop[]) => [...split(stops, [flow(10, 20)], { share: (from) => (from === 4 ? 0.8 : 0.4) }).byStop].sort((x, y) => x[0] - y[0]);
    expect(ways(a, b, stop(4, 7))).toEqual([[2, 8], [4, 8]]);
    expect(ways(a, b, stop(3, 11))).toEqual([[1, 4], [2, 4]]);
    expect(ways(stop(5, 9), stop(3, 11), b)).toEqual([[2, 4], [3, 4]]);
  });

  it('leaves out a stop without a network', () => {
    expect(splitFlows([a, b], joined(a), [flow(10, 20)], W, { walk: 4, ride: 6, share: () => 1 }).riders).toBe(0);
  });
});
