import { describe, expect, it } from 'vitest';
import { formatSeed, parseSeed, randomSeed } from './seed';

describe('seed', () => {
  it('reads back every code it prints', () => {
    for (const seed of [0, 1, 0xc15a1e11, 0xffffffff]) expect(parseSeed(formatSeed(seed))).toBe(seed);
    expect(formatSeed(1)).toBe('00000001');
  });

  it('ignores case and surrounding spaces', () => {
    expect(parseSeed(' c15a1e11 ')).toBe(0xc15a1e11);
    expect(parseSeed('Riverside')).toBe(parseSeed('riverside'));
  });

  it('reads a code copied with its label', () => {
    for (const text of ['Seed C15A1E11', 'seed: c15a1e11', '#C15A1E11']) expect(parseSeed(text)).toBe(0xc15a1e11);
    expect(parseSeed('seeded')).not.toBe(0xed);
  });

  it('turns any other text into a fixed valid seed', () => {
    // Pinned: changing the hash would change the map behind every shared word.
    expect(parseSeed('riverside')).toBe(3117404602);
    for (const text of ['123456789', '-1', '1.5', 'new york', '\u{1f3d9}']) {
      const seed = parseSeed(text)!;
      expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
    }
  });

  it('has no seed for empty text', () => {
    expect(parseSeed('')).toBeNull();
    expect(parseSeed('   ')).toBeNull();
  });

  it('draws random seeds in range', () => {
    for (let i = 0; i < 100; i++) {
      const seed = randomSeed();
      expect(seed >>> 0).toBe(seed);
    }
  });
});
