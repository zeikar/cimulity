import { describe, expect, it } from 'vitest';
import { FOAM } from '../visuals/style/groundColors';
import { BOAT_SWATCHES, PAINTS, drawBoat } from './boatShape';
import { QuadWriter } from './quadWriter';

const HEADINGS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);
/** On the screen this is at 0, 0. */
const HERE = { x: 0, y: 0 };

/** Straight ahead at `angle`, in a wind that blows at `wind`. */
function draw(angle: number, wind = 0.4, paint = 0, opacity = 1) {
  const dir = { x: Math.cos(angle), y: Math.sin(angle) };
  const out = new QuadWriter(BOAT_SWATCHES);
  drawBoat(out, (behind) => ({ x: HERE.x - dir.x * behind, y: HERE.y - dir.y * behind, dir }), { x: Math.cos(wind), y: Math.sin(wind) }, paint, opacity);
  return Array.from({ length: out.length }, (_, i) => {
    const at = (offset: number, values: Float32Array) => [0, 2, 4, 6].map((j) => values[i * 8 + j + offset]);
    return {
      xs: at(0, out.positions), ys: at(1, out.positions), opacity: Math.max(...at(1, out.uvs)) * 2 - 0.5,
      color: BOAT_SWATCHES[Math.floor((out.uvs[i * 8] * BOAT_SWATCHES.length * 2 - 0.5) / 2 + 1e-3)],
    };
  });
}

describe('drawBoat', () => {
  it('is a little larger than a car from every side, and never reaches as far as the shore', () => {
    for (const angle of HEADINGS) for (let paint = 0; paint < 5; paint++) {
      const boat = draw(angle, 0.4, paint).filter(({ color }) => color !== FOAM);
      expect(boat.every(({ color }) => color !== undefined)).toBe(true);
      const [xs, ys] = [boat.flatMap((quad) => quad.xs), boat.flatMap((quad) => quad.ys)];
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(32);
      expect(-Math.min(...ys)).toBeGreaterThan(20);
      // One tile straight behind the boat is 32 px up.
      expect(-Math.min(...ys)).toBeLessThan(28);
      expect(Math.max(...ys)).toBeLessThan(13);
    }
  });

  it('has its wake behind it, which fades', () => {
    for (const angle of HEADINGS) {
      const wake = draw(angle).filter(({ color }) => color === FOAM);
      const way = { x: (Math.cos(angle) - Math.sin(angle)) * 32, y: (Math.cos(angle) + Math.sin(angle)) * 16 };
      const middle = ({ xs, ys }: (typeof wake)[number]) => (xs.reduce((a, b) => a + b) * way.x + ys.reduce((a, b) => a + b) * way.y * 1) / 4;
      expect(wake.every((quad) => middle(quad) < 0)).toBe(true);
      expect(wake[0].opacity).toBeGreaterThan(wake[wake.length - 1].opacity);
    }
  });

  it('carries its sail on the side away from the wind', () => {
    // Along x, with the wind from the one side and from the other: y runs to the left on the screen.
    const clewOf = (wind: number) => draw(0, wind, 0).filter(({ color }) => color === PAINTS[0][1]).map(({ xs }) => Math.min(...xs));
    expect(Math.min(...clewOf(Math.PI / 2))).toBeLessThan(Math.min(...clewOf(-Math.PI / 2)));
  });

  it('can be faded out as a whole', () => {
    expect(Math.max(...draw(1, 0.4, 0, 0).map(({ opacity }) => opacity))).toBeLessThan(1e-3);
  });
});
