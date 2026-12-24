import { describe, expect, it } from 'vitest';
import { CAR_COLORS } from '../visuals/style/sharedColors';
import { CAR_KINDS, CAR_SWATCHES, drawCar, type CarPose } from './carShape';
import { QuadWriter } from './quadWriter';

const RED = CAR_COLORS[1];
const HEADINGS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

interface Quad { xs: number[]; ys: number[]; color: number }

function draw(kind: number, heading: number, pose: Partial<CarPose> = {}): Quad[] {
  const out = new QuadWriter(CAR_SWATCHES);
  drawCar(out, kind, RED, { x: 0, y: 0, dir: { x: Math.cos(heading), y: Math.sin(heading) }, lift: 0, pitch: 0, roll: 0, ...pose }, 1);
  return Array.from({ length: out.length }, (_, i) => {
    const at = (offset: number, values: Float32Array) => [0, 2, 4, 6].map((j) => values[i * 8 + j + offset]);
    return { xs: at(0, out.positions), ys: at(1, out.positions), color: Math.floor((at(0, out.uvs)[0] * CAR_SWATCHES.length * 2 - 0.5) / 2 + 1e-3) };
  });
}
const colored = (quads: Quad[], color: number) => quads.filter((quad) => CAR_SWATCHES[quad.color] === color);

describe('drawCar', () => {
  it('uses only colours it can draw', () => {
    CAR_KINDS.forEach((_, kind) => HEADINGS.forEach((heading) => {
      expect(draw(kind, heading).every(({ color }) => color >= 0 && color < CAR_SWATCHES.length)).toBe(true);
    }));
  });

  it('fits into its half of the road whichever way it goes', () => {
    CAR_KINDS.forEach(({ length, width, boxes }, kind) => HEADINGS.forEach((heading) => {
      const quads = draw(kind, heading);
      const top = Math.max(...boxes.map((box) => box.top));
      // 45 px is the screen width of one tile along its diagonal.
      expect(Math.max(...quads.flatMap(({ xs }) => xs))).toBeLessThan((length + width) * 45 + 3);
      expect(Math.min(...quads.flatMap(({ ys }) => ys))).toBeGreaterThan(-(length + width) * 22.6 - top - 1);
    }));
    expect(Math.max(...CAR_KINDS.map(({ width }) => width))).toBeLessThan(0.1);
  });

  it('shows headlights coming and tail lights going', () => {
    const [headlight, taillight] = CAR_SWATCHES.slice(-2);
    for (const heading of [0, Math.PI / 2]) {
      expect(colored(draw(0, heading), headlight)).toHaveLength(2);
      expect(colored(draw(0, heading), taillight)).toHaveLength(0);
      expect(colored(draw(0, heading + Math.PI), headlight)).toHaveLength(0);
      expect(colored(draw(0, heading + Math.PI), taillight)).toHaveLength(2);
    }
  });

  it('draws the end of a truck that is nearer to the viewer last', () => {
    const lastOf = (quads: Quad[], color: number) => quads.map((quad) => CAR_SWATCHES[quad.color]).lastIndexOf(color);
    const load = CAR_SWATCHES[CAR_COLORS.length + 2];
    expect(lastOf(draw(2, 0), RED)).toBeGreaterThan(lastOf(draw(2, 0), load));
    expect(lastOf(draw(2, Math.PI), RED)).toBeLessThan(lastOf(draw(2, Math.PI), load));
  });

  it('leans with the slope', () => {
    // Higher ground on its right: that side rises, the left one sinks.
    const { width } = CAR_KINDS[0];
    const [level, tilted] = [draw(0, 0), draw(0, 0, { roll: 12 })];
    expect([0, 1, 2, 3].map((i) => level[0].ys[i] - tilted[0].ys[i])).toEqual([-width, -width, width, width].map((n) => expect.closeTo(n * 12)));
    // Uphill to the east: its front end rises, its rear sinks.
    const [flat, uphill] = [draw(0, 0), draw(0, 0, { pitch: 12 })];
    const rise = (i: number) => flat[0].ys[i] - uphill[0].ys[i];
    const { length } = CAR_KINDS[0];
    expect([rise(0), rise(1), rise(2), rise(3)].map((n) => Math.round(n * 100) / 100))
      .toEqual([-length, length, length, -length].map((n) => Math.round(n * 1200) / 100));
  });
});
