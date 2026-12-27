import { describe, expect, it } from 'vitest';
import { PLANE_SWATCHES, drawPlane } from './planeShape';
import { QuadWriter } from './quadWriter';

const HEADINGS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

function draw(angle: number, z = 0, number = 0) {
  const out = new QuadWriter(PLANE_SWATCHES);
  drawPlane(out, { x: 0, y: 0, dir: { x: Math.cos(angle), y: Math.sin(angle) }, z, opacity: 1, pitch: 0 }, 0, number, 1);
  return Array.from({ length: out.length }, (_, i) => {
    const at = (offset: number) => [0, 2, 4, 6].map((j) => out.positions[i * 8 + j + offset]);
    return { xs: at(0), ys: at(1), color: PLANE_SWATCHES[Math.floor((out.uvs[i * 8] * PLANE_SWATCHES.length * 2 - 0.5) / 2 + 1e-3)] };
  });
}

describe('drawPlane', () => {
  it('fits between the taxiway and the other stand, and is in the colours that the layers know, from every side', () => {
    for (const angle of HEADINGS) for (let number = 0; number < 4; number++) {
      const plane = draw(angle, 0, number);
      expect(plane.every(({ color }) => color !== undefined)).toBe(true);
      const [xs, ys] = [plane.flatMap((quad) => quad.xs), plane.flatMap((quad) => quad.ys)];
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(20);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(75);
      expect(-Math.min(...ys)).toBeLessThan(50);
    }
  });

  it('is as much higher as it flies, and its shadow stays on the ground and goes', () => {
    const top = (z: number) => Math.min(...draw(1, z).flatMap(({ ys }) => ys));
    const low = (z: number) => Math.max(...draw(1, z).flatMap(({ ys }) => ys));
    expect(top(0) - top(20)).toBeCloseTo(20, 3);
    expect(low(20)).toBeGreaterThan(low(0) - 20);
    expect(low(200)).toBeLessThan(low(0) - 150);
  });

  it('is of another airline from one plane to the next', () => {
    expect(JSON.stringify(draw(1, 0, 0))).not.toBe(JSON.stringify(draw(1, 0, 1)));
  });
});
