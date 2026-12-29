import { createRng } from './prng';

const OCTAVES = 4;
const PERSISTENCE = 0.5;
const LACUNARITY = 2;
// AMP_SUM precomputed from fixed octaves/persistence — see locked design
const AMP_SUM = 1.875;

/**
 * The noise of a map: `grid` of its tiles, and `at` of any place, also beyond its edges. `rng` gives the lattice of the map and a
 * node or two past it. All further nodes come from their own place, so what lies beyond does not depend on how much of it is asked for.
 */
export function fbm2d(width: number, height: number, rng: () => number): { grid: number[][]; at: (x: number, y: number) => number } {
  let cell = Math.max(4, Math.floor(Math.max(width, height) / 4));
  let amp = 1;
  const octaves = Array.from({ length: OCTAVES }, () => {
    const lw = Math.ceil(width / cell) + 2;
    const lh = Math.ceil(height / cell) + 2;
    const lattice: number[][] = Array.from({ length: lh }, () =>
      Array.from({ length: lw }, () => rng())
    );
    // Not from `rng`: whoever draws from it next must get the same numbers as ever.
    const salt = lattice[0][0] * 2 ** 32;
    const beyond = (i: number, j: number) => createRng(salt ^ Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1))();
    const octave = { cell, amp, node: (i: number, j: number) => lattice[j]?.[i] ?? beyond(i, j) };
    amp *= PERSISTENCE;
    cell = Math.max(1, Math.floor(cell / LACUNARITY));
    return octave;
  });

  const at = (x: number, y: number): number => {
    let sum = 0;
    for (const { cell, amp, node } of octaves) {
      const i = Math.floor(x / cell);
      const j = Math.floor(y / cell);
      const fx = x / cell - i;
      const fy = y / cell - j;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const v00 = node(i, j);
      const v10 = node(i + 1, j);
      const v01 = node(i, j + 1);
      const v11 = node(i + 1, j + 1);
      const sample = v00 + sx * (v10 - v00) + sy * (v01 - v00) + sx * sy * (v00 - v10 - v01 + v11);
      sum += amp * sample;
    }
    return sum / AMP_SUM;
  };
  return { grid: Array.from({ length: height }, (_, y) => Array.from({ length: width }, (__, x) => at(x, y))), at };
}
