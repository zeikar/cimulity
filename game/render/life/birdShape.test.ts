import { describe, expect, it } from 'vitest';
import { BIRD_SWATCHES, drawBird, type BirdKind } from './birdShape';
import { QuadWriter } from './quadWriter';

const HERE = { x: 100, y: 50 };
const KINDS: BirdKind[] = ['gull', 'goose', 'crow'];
const WAYS = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), y: Math.sin((i * Math.PI) / 4) }));

function draw(kind: BirdKind, dir = WAYS[0], beat = 0, opacity = 1) {
  const out = new QuadWriter(BIRD_SWATCHES);
  drawBird(out, HERE, dir, beat, kind, opacity);
  return Array.from({ length: out.length * 4 }, (_, i) => ({ x: out.positions[i * 2] - HERE.x, y: HERE.y - out.positions[i * 2 + 1], u: out.uvs[i * 2], solid: out.uvs[i * 2 + 1] * 2 - 0.5 }));
}

describe('drawBird', () => {
  it('has colours of its list, few shapes and the size of a small thing in the sky from every side', () => {
    for (const kind of KINDS) for (const dir of WAYS) for (const beat of [-1, 0, 1]) {
      const points = draw(kind, dir, beat);
      expect(points.every(({ u }) => u > 0 && u < 1)).toBe(true);
      expect(points.length / 4).toBeLessThan(120);
      const far = Math.max(...points.map(({ x, y }) => Math.hypot(x, y)));
      expect(far).toBeGreaterThan(7);
      expect(far).toBeLessThan(27);
    }
  });

  it('flies head first: a goose has a long dark neck before its wings', () => {
    const colorAt = (u: number) => BIRD_SWATCHES[Math.floor((u * BIRD_SWATCHES.length * 2 - 0.5) / 2 + 1e-3)];
    for (const sign of [1, -1]) {
      const front = draw('goose', { x: sign * Math.SQRT1_2, y: -sign * Math.SQRT1_2 }).filter(({ x }) => x * sign > 9).map(({ u }) => colorAt(u));
      expect(front.length).toBeGreaterThan(4);
      expect(new Set(front).size).toBe(2);
    }
  });

  it('lifts its wings and lowers them', () => {
    for (const kind of KINDS) {
      // It flies towards the viewer, so the tips are the farthest to the sides.
      const [down, level, up] = [-1, 0, 1].map((beat) => draw(kind, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, beat).reduce((a, b) => (b.x > a.x ? b : a)).y);
      expect(up).toBeGreaterThan(level + 5);
      expect(level).toBeGreaterThan(down + 5);
    }
  });

  it('fades as a whole', () => {
    const [full, half] = [1, 0.5].map((opacity) => draw('gull', WAYS[1], 0.3, opacity));
    full.forEach(({ solid }, i) => expect(half[i].solid).toBeCloseTo(solid / 2, 4));
  });
});
