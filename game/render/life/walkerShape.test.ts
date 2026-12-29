import { describe, expect, it } from 'vitest';
import { QuadWriter } from './quadWriter';
import { CHILDREN, GROWN_UPS, HAIRS, SKINS, STRIDE, WALKER_SWATCHES, drawDog, drawWalker, type Look, type Wear } from './walkerShape';

const WAYS = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
const WEARS: Wear[] = ['light', 'usual', 'warm'];
const EVERYONE = [...GROWN_UPS, ...CHILDREN];
const HERE = { x: 100, y: 50 };

function draw(look: Look, wear: Wear = 'usual', dir = WAYS[0], phase: number | null = null, opacity = 1) {
  const out = new QuadWriter(WALKER_SWATCHES);
  drawWalker(out, HERE, dir, phase, look, wear, opacity);
  return quadsOf(out);
}
function quadsOf(out: QuadWriter) {
  return Array.from({ length: out.length }, (_, i) => {
    const at = (offset: number, values: Float32Array) => [0, 2, 4, 6].map((j) => values[i * 8 + j + offset]);
    return {
      xs: at(0, out.positions), ys: at(1, out.positions), opacity: Math.max(...at(1, out.uvs)) * 2 - 0.5,
      color: WALKER_SWATCHES[Math.floor((out.uvs[i * 8] * WALKER_SWATCHES.length * 2 - 0.5) / 2 + 1e-3)],
    };
  });
}
const top = (quads: ReturnType<typeof draw>) => HERE.y - Math.min(...quads.flatMap(({ ys }) => ys));

describe('drawWalker', () => {
  it('has a size between a car and a door in all clothes, whichever way they go, and children are smaller', () => {
    for (const look of EVERYONE) for (const wear of WEARS) for (const dir of WAYS) for (const phase of [null, 0.1, 0.6]) {
      const quads = draw(look, wear, dir, phase);
      const isOpen = look.umbrella && wear === 'warm';
      expect(quads.every(({ color }) => color !== undefined)).toBe(true);
      expect(Math.min(...quads.flatMap(({ xs }) => xs))).toBeGreaterThan(HERE.x - (isOpen ? 9 : 6));
      expect(Math.max(...quads.flatMap(({ xs }) => xs))).toBeLessThan(HERE.x + (isOpen ? 9 : 6));
      expect(top(quads)).toBeLessThan(isOpen ? 23 : 18);
    }
    const height = (looks: readonly Look[]) => looks.map((look) => top(draw(look)));
    expect(Math.max(...height(CHILDREN))).toBeLessThan(Math.min(...height(GROWN_UPS)) * 0.8);
  });

  it('dresses for the season', () => {
    const paints = (look: Look, wear: Wear) => draw(look, wear).map(({ color }) => color).join();
    for (const look of EVERYONE) {
      expect(paints(look, 'warm')).not.toBe(paints(look, 'usual'));
      expect(paints(look, 'light')).not.toBe(paints(look, 'usual'));
      expect(top(draw(look, 'warm'))).toBeGreaterThan(top(draw(look, 'usual')));
    }
    expect(GROWN_UPS.some(({ umbrella }) => umbrella)).toBe(true);
  });

  it('has every tone of skin and hair among all clothes', () => {
    expect(new Set(GROWN_UPS.map(({ skin }) => skin)).size).toBe(SKINS.length);
    expect(new Set(GROWN_UPS.map(({ hair }) => hair)).size).toBe(HAIRS.length);
    expect(new Set(CHILDREN.map(({ skin }) => skin)).size).toBe(SKINS.length);
    // Grey is the first.
    expect(CHILDREN.every(({ hair }) => hair > 0)).toBe(true);
    for (let skin = 0; skin < SKINS.length; skin++) expect(new Set(GROWN_UPS.filter((look) => look.skin === skin).map((look) => look.top)).size).toBeGreaterThan(2);
  });

  it('keeps a foot at its place on the ground while the body goes on', () => {
    const look = GROWN_UPS.find(({ bag, skirt }) => bag === null && !skirt)!;
    // On the screen, for a tile along x.
    const perTile = 32;
    /** Where the middle of the lowest edge of each leg is in the world after so many strides. */
    const feet = (strides: number) => draw(look, 'usual', WAYS[0], strides).slice(1, 3).map(({ xs }) => (xs[0] + xs[1]) / 2 + strides * STRIDE * perTile);
    for (const [leg, from] of [[0, 0], [1, 0.5]]) {
      const places = [0.05, 0.15, 0.25, 0.35, 0.45].map((t) => feet(from + t)[leg]);
      expect(Math.max(...places) - Math.min(...places)).toBeLessThan(0.5);
      expect(feet(from + 0.95)[leg] - places[0]).toBeGreaterThan(STRIDE * perTile * 0.7);
    }
  });

  it('glides on one foot on the ice while the other one pushes far to the back, and leans to the front', () => {
    const look = GROWN_UPS.find(({ umbrella, bag, skirt, hair }) => !umbrella && bag === null && !skirt && hair > 0)!;
    const blades = (phase: number) => draw(look, 'onIce', WAYS[0], phase).filter(({ color }) => color === HAIRS[0]).map(({ xs, ys }) => ({ x: (xs[0] + xs[1]) / 2 - HERE.x, y: Math.max(...ys) - HERE.y }));
    for (const phase of [0.25, 0.75]) {
      const [pushing, gliding] = blades(phase).sort((a, b) => a.x - b.x);
      expect(gliding.x - pushing.x).toBeGreaterThan(2.5);
      expect(pushing.y).toBeLessThan(gliding.y);
    }
    // Wider than on foot, and no taller.
    for (const dir of WAYS) for (const phase of [0, 0.25, 0.75]) {
      const quads = draw(look, 'onIce', dir, phase);
      expect(Math.max(...quads.flatMap(({ xs }) => xs.map((x) => Math.abs(x - HERE.x))))).toBeLessThan(10);
      expect(top(quads)).toBeLessThan(18);
    }
    const middle = (wear: Wear) => { const xs = draw(look, wear, WAYS[0], 0).filter(({ ys }) => Math.max(...ys) < HERE.y - 13).flatMap((quad) => quad.xs); return (Math.min(...xs) + Math.max(...xs)) / 2; };
    expect(middle('onIce') - middle('warm')).toBeGreaterThan(1);
  });

  it('is the same picture wherever it stands, and fades as a whole', () => {
    const look = GROWN_UPS[0];
    const [clear, half] = [draw(look), draw(look, 'usual', WAYS[0], null, 0.5)];
    half.forEach(({ opacity }, i) => expect(opacity).toBeCloseTo(clear[i].opacity / 2, 5));
    // A writer with other colours gets pictures of its own.
    const more = [0x123456, ...WALKER_SWATCHES];
    const other = new QuadWriter(more);
    drawWalker(other, HERE, WAYS[0], null, look, 'usual', 1);
    clear.forEach(({ color }, i) => expect(more[Math.floor((other.uvs[i * 8] * more.length * 2 - 0.5) / 2 + 1e-3)]).toBe(color));
    expect(draw(look)).toEqual(clear);
  });
});

describe('drawDog', () => {
  it('is lower than a child and moves its legs only when it walks', () => {
    const dog = (color: number, phase: number | null, dir = WAYS[0]) => {
      const out = new QuadWriter(WALKER_SWATCHES);
      drawDog(out, HERE, dir, phase, color, 1);
      return quadsOf(out);
    };
    for (const dir of WAYS) for (const color of [0, 1, 2]) {
      expect(dog(color, 0.3, dir).every((quad) => quad.color !== undefined)).toBe(true);
      expect(top(dog(color, null, dir))).toBeLessThan(top(draw(CHILDREN[0])) * 0.7);
    }
    // Straight down the screen, but for rounding.
    const left = (nose: number) => Math.min(...dog(0, null, { x: Math.SQRT1_2 + nose, y: Math.SQRT1_2 }).flatMap(({ xs }) => xs));
    expect(left(1e-12)).toBeCloseTo(left(-1e-12));
    expect(dog(0, 0.1)).not.toEqual(dog(0, 0.2));
    expect(dog(0, null)[4].color).not.toBe(dog(1, null)[8].color);
  });
});
