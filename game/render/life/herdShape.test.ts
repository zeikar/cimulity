import { describe, expect, it } from 'vitest';
import { HERD_STRIDE, HERD_SWATCHES, drawAnimal, type Animal, type Pose } from './herdShape';
import { QuadWriter } from './quadWriter';

const HERE = { x: 100, y: 50 };
const ANIMALS: Animal[] = ['stag', 'doe', 'fawn', 'sheep', 'lamb', 'billy', 'nanny', 'kid'];
const WAYS = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), y: Math.sin((i * Math.PI) / 4) }));

function draw(animal: Animal, pose: Pose, dir = WAYS[0], opacity = 1) {
  const out = new QuadWriter(HERD_SWATCHES);
  drawAnimal(out, HERE, dir, pose, animal, opacity);
  const points = Array.from({ length: out.length * 4 }, (_, i) => ({ x: out.positions[i * 2] - HERE.x, y: HERE.y - out.positions[i * 2 + 1], u: out.uvs[i * 2], solid: out.uvs[i * 2 + 1] * 2 - 0.5 }));
  return { points, count: out.length };
}
const top = (animal: Animal, pose: Pose) => Math.max(...draw(animal, pose).points.map(({ y }) => y));
const STANDING: Pose = { down: 0, phase: null };

describe('drawAnimal', () => {
  it('has colours of its list, few shapes and a size beside people of 16 px, whichever way it goes', () => {
    for (const animal of ANIMALS) for (const dir of WAYS) for (const pose of [STANDING, { down: 1, phase: null }, { down: 0, phase: 0.3 }]) {
      const { points, count } = draw(animal, pose, dir);
      expect(points.every(({ u }) => u > 0 && u < 1)).toBe(true);
      expect(count).toBeLessThan(260);
      expect(Math.max(...points.map(({ x }) => Math.abs(x)))).toBeLessThan(20);
      expect(Math.max(...points.map(({ y }) => y))).toBeLessThan(31);
      expect(Math.min(...points.map(({ y }) => y))).toBeGreaterThan(-8);
    }
    expect(top('stag', STANDING)).toBeGreaterThan(top('doe', STANDING) + 4);
    for (const [young, old] of [['fawn', 'doe'], ['lamb', 'sheep'], ['kid', 'nanny']] as const) expect(top(young, STANDING)).toBeLessThan(0.8 * top(old, STANDING));
  });

  it('looks to the side it goes to, and lowers its head to the grass', () => {
    // The head is farther from the middle than the tail.
    const reach = (dir: (typeof WAYS)[number]) => { const xs = draw('doe', STANDING, dir).points.map(({ x }) => x); return Math.max(...xs) + Math.min(...xs); };
    expect(reach({ x: 1, y: 0 })).toBeGreaterThan(0);
    expect(reach({ x: 0, y: 1 })).toBeLessThan(0);
    for (const animal of ['doe', 'fawn'] as const) expect(top(animal, { down: 1, phase: null })).toBeLessThan(top(animal, STANDING));
  });

  it('gives grown goats horns and a beard, the billy the longest ones, and a white and a brown coat', () => {
    const [GREY, BROWN, HORN] = [8, 10, 11];
    /** The points of one colour. */
    const inColor = (animal: Animal, color: number, pose = STANDING) => draw(animal, pose).points.filter(({ u }) => Math.floor(u * HERD_SWATCHES.length) === color);
    const long = (animal: Animal) => { const xs = inColor(animal, HORN).map(({ x }) => x); return Math.max(...xs) - Math.min(...xs); };
    expect(long('billy')).toBeGreaterThan(1.5 * long('nanny'));
    expect(inColor('kid', HORN)).toEqual([]);
    expect([inColor('billy', BROWN).length, inColor('billy', GREY).length > 50, inColor('nanny', BROWN).length > 50, inColor('kid', BROWN).length > 50]).toEqual([0, true, true, true]);
    // The pale beard is all that a nanny has more of it than her kid.
    expect(inColor('nanny', GREY).length).toBeGreaterThan(inColor('kid', GREY).length);
  });

  it('keeps a foot at its place on the ground while the body goes on', () => {
    // The hind foot on the near side is the last one then. The shadow has the last colour.
    const SHADOW = 1 - 1 / HERD_SWATCHES.length;
    const foot = (strides: number) => {
      const low = draw('doe', { down: 0, phase: strides }, { x: Math.SQRT1_2, y: -Math.SQRT1_2 }).points.filter(({ y, u }) => y < 0.5 && u < SHADOW);
      return Math.min(...low.map(({ x }) => x)) + strides * HERD_STRIDE * 64 * Math.SQRT1_2;
    };
    const places = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45].map(foot);
    expect(Math.max(...places) - Math.min(...places)).toBeLessThan(0.6);
  });

  it('fades as a whole', () => {
    const [full, half] = [1, 0.5].map((opacity) => draw('sheep', STANDING, WAYS[0], opacity).points);
    full.forEach(({ solid }, i) => expect(half[i].solid).toBeCloseTo(solid / 2, 4));
  });
});
