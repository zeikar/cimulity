import { describe, expect, it } from 'vitest';
import { LONG_BRIDGES, type BridgeSpan } from '../core/bridgeSpans';
import { bridgePieces, type BridgePiece } from './bridgeGeometry';
import { NOT_TURNED, Turn } from './turn';
import { fracToLocal } from './visuals/polygon/massingGeometry';

const SIZE = 40;
const kindOf = (length: number) => LONG_BRIDGES.find(([least]) => length >= least)![1];
/** Along x on row 10, or as a staircase to the lower right of the map, from x = 5 on. */
const straight = (count: number): BridgeSpan => ({
  kind: kindOf(count), tiles: Array.from({ length: count }, (_, i) => ({ x: 5 + i, y: 10 })), from: { x: 5, y: 10.5 }, to: { x: 5 + count, y: 10.5 },
});
const stairs = (count: number): BridgeSpan => ({
  kind: kindOf(count * Math.SQRT1_2),
  tiles: Array.from({ length: count }, (_, i) => ({ x: 5 + Math.floor(i / 2), y: 10 + Math.ceil(i / 2) })),
  from: { x: 5, y: 10.5 }, to: { x: 5 + count / 2, y: 10.5 + count / 2 },
});
const points = (pieces: BridgePiece[]) => pieces.flatMap(({ back, front }) => [...back, ...front]).flatMap((shape) => shape.points);
/** Counts the coloured lines that lead in a direction on the screen. */
const bars = (leads: (way: { x: number; y: number }) => boolean) => (span: BridgeSpan) => bridgePieces(span, NOT_TURNED)
  .flatMap(({ back, front }) => [...back, ...front])
  .filter(({ line, alpha, points: [a, b] }) => line !== undefined && alpha === undefined && leads({ x: Math.abs(b.x - a.x) < 1e-6 ? 0 : b.x - a.x, y: b.y - a.y })).length;
const SPANS = [4, 5, 7, 8, 9, 10, 12, 13, 20, 40].flatMap((count) => [straight(count), stairs(2 * count)]);

describe('bridgePieces', () => {
  it('has one piece for each tile, in its place in the picture, from all four sides', () => {
    for (const span of SPANS) for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, SIZE, SIZE);
      const pieces = bridgePieces(span, turn);
      expect(pieces.map(({ tile }) => tile)).toEqual(span.tiles.map((tile) => turn.tile(tile)));
      expect(points(pieces).every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    }
  });

  it('keeps every bar on its own tile, so that the draw order of the tiles holds for it', () => {
    for (const span of SPANS) for (const { tile, back, front } of bridgePieces(span, NOT_TURNED)) {
      // The corners of the tile to the left and right on the screen. A post is as wide as it is.
      const [left, right] = [fracToLocal(tile.x, tile.y + 1, 0).x, fracToLocal(tile.x + 1, tile.y, 0).x];
      for (const { points: bar, line } of [...back, ...front]) for (const { x } of line === undefined ? [] : bar) {
        expect(x).toBeGreaterThan(left - 1);
        expect(x).toBeLessThan(right + 1);
      }
    }
  });

  it('has nothing behind the traffic only where the bridge goes straight up the screen', () => {
    const behind = (span: BridgeSpan, direction: 0 | 1) => bridgePieces(span, new Turn(direction, SIZE, SIZE)).some(({ back }) => back.length > 0);
    for (const count of [6, 10, 20]) {
      expect(behind(straight(count), 0)).toBe(true);
      expect(behind(straight(count), 1)).toBe(true);
      expect(behind(stairs(count * 2), 0)).toBe(false);
      expect(behind(stairs(count * 2), 1)).toBe(true);
    }
  });

  it('draws every upright and every beam across, also where two tiles meet', () => {
    // Along x a bar without a length along the bridge goes straight up, or as the y axis does.
    const [up, beam] = [bars(({ x, y }) => x === 0 && y !== 0), bars(({ x, y }) => x !== 0 && Math.abs(y / x + 0.5) < 1e-6)];
    expect([up(straight(6)), beam(straight(6))]).toEqual([2 * 11, 11]);
    for (const count of [8, 9]) expect(beam(straight(count))).toBe(1);
    expect(beam(straight(12))).toBe(2);
    // Two hangers in every third of a tile but at the ends; at each tower an X from leg to leg, and no level beam.
    const legToLeg = bars(({ x }) => Math.abs(x) > 28);
    expect([up(straight(13)), beam(straight(13)), legToLeg(straight(13))]).toEqual([2 * (3 * 13 - 1), 0, 4]);
  });

  it('is the same from its other end', () => {
    for (const span of SPANS) {
      const back = { ...span, tiles: [...span.tiles].reverse(), from: span.to, to: span.from };
      const sorted = (of: BridgeSpan) => points(bridgePieces(of, NOT_TURNED)).map(({ x, y }) => `${(x + 1e-6).toFixed(1)},${(y + 1e-6).toFixed(1)}`).sort();
      expect(new Set(sorted(back))).toEqual(new Set(sorted(span)));
    }
  });

  it('rises with its length, up to the height of a tower block', () => {
    const top = (count: number) => {
      const { y } = fracToLocal(5 + count / 2, 10.5, 12);
      return Math.max(...points(bridgePieces(straight(count), NOT_TURNED)).map((p) => y - p.y + (p.x - fracToLocal(5 + count / 2, 10.5, 0).x) / 2));
    };
    const [truss, short, long, longest] = [6, 8, 14, 40].map(top);
    expect(truss).toBeLessThan(40);
    expect(short).toBeGreaterThan(truss);
    expect(long).toBeGreaterThan(short);
    expect(longest).toBeLessThan(110);
  });
});
