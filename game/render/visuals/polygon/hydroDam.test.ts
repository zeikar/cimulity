import { describe, expect, it } from 'vitest';
import { DAM_LENGTH } from '@/game/core/dam';
import { fracToLocal } from './massingGeometry';
import { drawHydroDam } from './hydroDam';

const LENGTHS = Array.from({ length: DAM_LENGTH.max - DAM_LENGTH.min + 1 }, (_, i) => DAM_LENGTH.min + i);

describe('drawHydroDam', () => {
  it.each(['x', 'y'] as const)('fills its tiles from bank to bank and stays inside them, along %s', (along) => {
    for (const length of LENGTHS) {
      const kit = drawHydroDam({ along, length });
      const xs = kit.shapes.flatMap(({ points }) => points.map(({ x }) => x));
      const [w, h] = along === 'x' ? [length, 1] : [1, length];
      const [west, east] = [fracToLocal(0, h, 0).x, fracToLocal(w, 0, 0).x];
      expect(Math.min(...xs), `${length}`).toBeGreaterThanOrEqual(west);
      expect(Math.max(...xs), `${length}`).toBeLessThanOrEqual(east);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.9 * (east - west));
      for (const { rect } of kit.masses) for (const at of [rect.x0, rect.y0, w - rect.x1, h - rect.y1]) expect(at).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('has more gates the longer it is, and lamps at night', () => {
    const shapes = LENGTHS.map((length) => drawHydroDam({ along: 'x', length }).shapes.length);
    expect(shapes.slice(1).every((n, i) => n > shapes[i])).toBe(true);
    expect(drawHydroDam({ along: 'y', length: 2 }).shapes.some(({ lamp }) => lamp !== undefined)).toBe(true);
  });
});
