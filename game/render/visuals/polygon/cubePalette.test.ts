import { describe, it, expect } from 'vitest';
import { baseColor, lerpToWhite, shadeColor } from './cubePalette';

// Helpers for assertions
const isFiniteInt = (n: number) => Number.isFinite(n) && Number.isInteger(n);
const inColorRange = (n: number) => n >= 0 && n <= 0xffffff;

describe('cubePalette', () => {
  // ------------------------------------------------------------------
  // baseColor
  // ------------------------------------------------------------------
  describe('baseColor', () => {
    it('residential returns a color in [0, 0xffffff]', () => {
      const c = baseColor('residential');
      expect(isFiniteInt(c)).toBe(true);
      expect(inColorRange(c)).toBe(true);
    });

    it('commercial returns a color in [0, 0xffffff]', () => {
      const c = baseColor('commercial');
      expect(isFiniteInt(c)).toBe(true);
      expect(inColorRange(c)).toBe(true);
    });

    it('industrial returns a color in [0, 0xffffff]', () => {
      const c = baseColor('industrial');
      expect(isFiniteInt(c)).toBe(true);
      expect(inColorRange(c)).toBe(true);
    });

    // Snapshot one value per type so regression is obvious.
    it('residential snapshot: 0xc2e8a0', () => {
      expect(baseColor('residential')).toBe(0xc2e8a0);
    });

    it('commercial snapshot: 0xa8c6f0', () => {
      expect(baseColor('commercial')).toBe(0xa8c6f0);
    });

    it('industrial snapshot: 0xf0c890', () => {
      expect(baseColor('industrial')).toBe(0xf0c890);
    });
  });

  describe('shadeColor', () => {
    it('scales each channel and stops at white', () => {
      expect(shadeColor(0x804020, 0.5)).toBe(0x402010);
      expect(shadeColor(0xf08040, 1.25)).toBe(0xffa050);
      expect(shadeColor(0x123456, 1)).toBe(0x123456);
    });
  });

  // ------------------------------------------------------------------
  // lerpToWhite
  // ------------------------------------------------------------------
  describe('lerpToWhite', () => {
    it('t=0 returns the original color', () => {
      const c = baseColor('residential');
      expect(lerpToWhite(c, 0)).toBe(c);
    });

    it('t=1 returns 0xffffff', () => {
      expect(lerpToWhite(baseColor('commercial'), 1)).toBe(0xffffff);
    });

    it('result is a finite integer in [0, 0xffffff] for all types at a small mix factor', () => {
      for (const type of ['residential', 'commercial', 'industrial'] as const) {
        const result = lerpToWhite(baseColor(type), 0.12);
        expect(isFiniteInt(result)).toBe(true);
        expect(inColorRange(result)).toBe(true);
      }
    });
  });
});
