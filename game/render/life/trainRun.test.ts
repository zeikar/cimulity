import { describe, expect, it } from 'vitest';
import { railLines } from '../../core/railway';
import type { Structure } from '../../core/StructureMap';
import { Terrain } from '../../core/Terrain';
import { TileLayer } from '../../core/TileLayer';
import { layTrack } from '../railGeometry';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { QuadWriter } from './quadWriter';
import {
  CARRIAGE, COUPLING, STOP_SECONDS, TRAIN_SPEED, TRAIN_SWATCHES, drawCarriage, trainMiddle, trainParts, trainRun, type CarriagePart, type TrainRun,
} from './trainRun';

const SIZE = 40;
const FRAME = 1 / 60;
type Cell = readonly [number, number];

const station = (id: number, x: number, y: number): Structure => ({
  id, type: 'central_station', anchor: { x, y },
  footprint: [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }],
});
function run(cells: readonly Cell[], stations: Structure[]): TrainRun | null {
  const rails = new TileLayer(SIZE, SIZE);
  for (const [x, y] of cells) rails.set(x, y, true);
  const [line] = railLines(rails, stations);
  return trainRun(layTrack(line, SIZE, new Terrain(SIZE, SIZE)));
}
const row = (y: number, from: number, to: number): Cell[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);
const trainLength = ({ carriages }: TrainRun) => carriages * (CARRIAGE + COUPLING) - COUPLING;

/** Two stations 12 tiles apart. */
const SIMPLE = run(row(5, 5, 16), [station(1, 3, 5), station(2, 17, 5)])!;
/** Past a station, to a loose end 6 tiles behind the last one. */
const TAIL = run(row(5, 5, 22), [station(1, 3, 5), station(2, 10, 3), station(3, 16, 6)])!;
/** Over a bend and through a staircase. */
const BENT = run(
  [...row(5, 5, 9), [9, 6], [9, 7], [10, 7], [10, 8], [11, 8], [11, 9], [12, 9], ...row(9, 13, 17)],
  [station(1, 3, 5), station(2, 18, 9)],
)!;
/** The corners of this ring are far enough apart for a whole train. */
const RING_CELLS: Cell[] = [...row(5, 5, 10), ...[6, 7, 8, 9].map((y) => [10, y] as const), ...row(10, 5, 10), ...[6, 7, 8, 9].map((y) => [5, y] as const)];
const RING = run(RING_CELLS, [station(1, 7, 3), station(2, 11, 7)])!;
const ONE_TILE = run([[5, 5]], [station(1, 3, 5), station(2, 6, 5)])!;
const ALL = { SIMPLE, TAIL, BENT, RING, ONE_TILE };

/** The middle of the train in every frame of one round and a little of the next. */
const film = (train: TrainRun) => Array.from({ length: Math.ceil((train.seconds + 1) / FRAME) }, (_, i) => trainMiddle(train, i * FRAME));

describe('trainRun', () => {
  it('is null for a line that joins no two stations', () => {
    expect(run(row(5, 5, 9), [])).toBeNull();
    expect(run(row(5, 5, 9), [station(1, 3, 5)])).toBeNull();
  });

  it('has three carriages, fewer on a short line, at most half as long as the line, and always one', () => {
    const carriages = (tiles: number) => run(row(5, 5, 4 + tiles), [station(1, 3, 5), station(2, 5 + tiles, 5)])!.carriages;
    expect([1, 2, 3, 4, 12].map(carriages)).toEqual([1, 1, 2, 3, 3]);
    expect(trainLength(SIMPLE)).toBeCloseTo(1.9);
  });

  it('moves without jumps, never faster than its speed, and never backwards on a ring', () => {
    for (const train of Object.values(ALL)) {
      const middles = film(train);
      for (let i = 1; i < middles.length; i++) {
        let step = middles[i] - middles[i - 1];
        if (train.ring) {
          if (step < -1) step += train.length;
          expect(step).toBeGreaterThanOrEqual(0);
        }
        expect(Math.abs(step)).toBeLessThanOrEqual(TRAIN_SPEED * FRAME + 1e-9);
      }
    }
    expect(Math.max(...film(SIMPLE).map((d, i, all) => (i === 0 ? 0 : d - all[i - 1])))).toBeCloseTo(TRAIN_SPEED * FRAME);
  });

  it('reaches both ends of a chain with its own ends, a loose tail too', () => {
    for (const train of [SIMPLE, TAIL, BENT, ONE_TILE]) {
      const middles = film(train);
      const half = trainLength(train) / 2;
      expect(Math.min(...middles)).toBeCloseTo(half);
      expect(Math.max(...middles)).toBeCloseTo(train.length - half, 2);
    }
  });

  it('stands two seconds with its middle at each stop, or as near as the end allows, and nowhere else', () => {
    const halts = (train: TrainRun) => {
      const seconds = new Map<number, number>();
      const middles = film(train).slice(0, Math.round(train.seconds / FRAME));
      middles.forEach((d, i) => {
        if (i > 0 && d === middles[i - 1]) seconds.set(+d.toFixed(2), (seconds.get(+d.toFixed(2)) ?? 0) + FRAME);
      });
      return [...seconds].sort(([a], [b]) => a - b).map(([d, s]) => [d, Math.round(s * 10) / 10]);
    };
    expect(halts(SIMPLE)).toEqual([[0.95, STOP_SECONDS], [11.05, STOP_SECONDS]]);
    // Those on the way are passed twice, and nobody gets off at the loose end.
    expect(halts(TAIL)).toEqual([[0.95, STOP_SECONDS], [5.5, 2 * STOP_SECONDS], [11.5, 2 * STOP_SECONDS]]);
    expect(halts(RING)).toHaveLength(2);
  });

  it('counts two stops at one place once', () => {
    const train = run(row(5, 5, 12), [station(1, 8, 3), station(2, 8, 6)])!;
    expect(train.legs.filter(({ wait }) => wait > 0).map(({ from }) => from)).toEqual([3.12, 3.12].map((n) => expect.closeTo(n)));
  });

  it('also moves on a line of one tile', () => {
    const middles = film(ONE_TILE);
    expect(Math.max(...middles) - Math.min(...middles)).toBeGreaterThan(0.2);
    expect(ONE_TILE.legs.every(({ seconds }) => seconds > 0)).toBe(true);
  });

  it('depends on the clock and the line only, round after round', () => {
    for (const train of Object.values(ALL)) {
      for (const clock of [0.5, 1.7, 5.3, 1000.1]) {
        expect(trainMiddle(train, clock + 3 * train.seconds)).toBeCloseTo(trainMiddle(train, clock));
      }
    }
    expect(trainParts(run(RING_CELLS, [station(1, 7, 3), station(2, 11, 7)])!, 12.3)).toEqual(trainParts(RING, 12.3));
  });
});

describe('trainParts', () => {
  it('keeps every carriage on the track, each part above its own tile', () => {
    let cut = 0;
    for (const [train, cells] of [[SIMPLE, row(5, 5, 16)], [RING, RING_CELLS]] as const) {
      const isTrack = (x: number, y: number) => cells.some((cell) => cell[0] === x && cell[1] === y);
      for (let clock = 0; clock < train.seconds; clock += 0.05) {
        const parts = trainParts(train, clock);
        expect(parts.reduce((sum, { from, to }) => sum + to - from, 0)).toBeCloseTo(train.carriages);
        cut += parts.length - train.carriages;
        for (const { tile, a, b, from, to } of parts) {
          expect(isTrack(tile.x, tile.y)).toBe(true);
          for (const t of [from, to]) {
            const [x, y] = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
            expect(x > tile.x - 1e-6 && x < tile.x + 1 + 1e-6 && y > tile.y - 1e-6 && y < tile.y + 1 + 1e-6).toBe(true);
          }
        }
      }
    }
    expect(cut).toBeGreaterThan(100);
  });

  it('comes back to front, and has a cab at each end of the train', () => {
    for (let clock = 0; clock < BENT.seconds; clock += 0.1) {
      const parts = trainParts(BENT, clock);
      const depth = parts.map(({ a, b, from, to }) => a.x + a.y + ((b.x + b.y - a.x - a.y) * (from + to)) / 2);
      expect(depth).toEqual([...depth].sort((p, q) => p - q));
      const has = (end: 'a' | 'b') => new Set(parts.filter(({ cabs }) => cabs[end]).map((part) => `${part.a.x},${part.a.y}`)).size;
      expect([has('a'), has('b')]).toEqual([1, 1]);
    }
  });
});

describe('drawCarriage', () => {
  const place = (x: number, y: number) => ({ x, y, z: 0 });
  const whole = (heading: number): CarriagePart => ({
    tile: { x: 0, y: 0 }, a: place(0, 0), b: place(CARRIAGE * Math.cos(heading), CARRIAGE * Math.sin(heading)), from: 0, to: 1, cabs: { a: true, b: true },
  });
  const draw = (...parts: CarriagePart[]) => {
    const out = new QuadWriter(TRAIN_SWATCHES);
    for (const part of parts) drawCarriage(out, part, 1);
    const quads = Array.from({ length: out.length }, (_, i) => ({
      points: [0, 1, 2, 3].map((k) => ({ x: out.positions[i * 8 + 2 * k], y: out.positions[i * 8 + 2 * k + 1] })),
      color: TRAIN_SWATCHES[Math.floor((out.uvs[i * 8] * TRAIN_SWATCHES.length * 2 - 0.5) / 2 + 1e-3)],
    }));
    return quads;
  };
  const area = (points: { x: number; y: number }[]) => Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;

  it('uses only its own colours and stays in the middle of the deck', () => {
    for (let k = 0; k < 16; k++) {
      const part = whole((k * Math.PI) / 8);
      const quads = draw(part);
      expect(quads.every(({ color }) => color !== undefined)).toBe(true);
      const middle = fracToLocal(part.b.x / 2, part.b.y / 2, 0);
      for (const { points } of quads) for (const { x, y } of points) {
        expect(Math.abs(x - middle.x)).toBeLessThan(20);
        expect(y - middle.y > -28 && y - middle.y < 14).toBe(true);
      }
    }
  });

  it('is the same picture in two parts, but for its outline', () => {
    const outline = TRAIN_SWATCHES[TRAIN_SWATCHES.length - 1];
    for (let k = 0; k < 8; k++) {
      const part = whole((k * Math.PI) / 4);
      const total = (parts: CarriagePart[]) => TRAIN_SWATCHES.filter((color) => color !== outline).map((color) =>
        draw(...parts).filter((quad) => quad.color === color).reduce((sum, { points }) => sum + area(points), 0));
      expect(total([{ ...part, to: 0.35 }, { ...part, from: 0.35 }])).toEqual(total([part]).map((n) => expect.closeTo(n, 1)));
    }
  });

  it('has a window at the front only where the train ends', () => {
    const part = whole(0);
    expect(draw({ ...part, cabs: { a: true, b: false } })).toHaveLength(draw(part).length - 1);
  });
});
