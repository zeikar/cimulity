import { describe, it, expect } from 'vitest';
import { shadeColor } from './cubePalette';

describe('shadeColor', () => {
  it('scales each channel and stops at white', () => {
    expect(shadeColor(0x804020, 0.5)).toBe(0x402010);
    expect(shadeColor(0xf08040, 1.25)).toBe(0xffa050);
    expect(shadeColor(0x123456, 1)).toBe(0x123456);
  });
});
