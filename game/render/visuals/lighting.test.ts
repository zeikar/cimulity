import { describe, it, expect } from 'vitest';
import {
  LIGHT_DIR_WORLD,
  BRIGHTEST,
  DARKEST,
  SHADOW_LENGTH_SCALE,
  cross,
  sub,
  normalize,
  upwardTriangleNormal,
  faceBrightness,
  shadeColor,
  shadowOffsetScreen,
} from './lighting';
import { SHADOW_ALPHA } from './polygon/cubeDropShadow';

describe('LIGHT_DIR_WORLD', () => {
  it('x component is negative (light from the west, screen ~10 o\'clock)', () => {
    expect(LIGHT_DIR_WORLD[0]).toBeLessThan(0);
  });
  it('y component is zero (no N/S bias — screen 10 o\'clock projects to pure-west world)', () => {
    expect(LIGHT_DIR_WORLD[1]).toBe(0);
  });
  it('z component is positive (light from above)', () => {
    expect(LIGHT_DIR_WORLD[2]).toBeGreaterThan(0);
  });
  it('magnitude is 1 within 1e-9', () => {
    const [x, y, z] = LIGHT_DIR_WORLD;
    const mag = Math.sqrt(x * x + y * y + z * z);
    expect(Math.abs(mag - 1)).toBeLessThan(1e-9);
  });
});

describe('cross', () => {
  it('cross([1,0,0], [0,1,0]) === [0,0,1]', () => {
    expect(cross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
  });
});

describe('sub', () => {
  it('sub([3,2,1], [1,1,1]) === [2,1,0]', () => {
    expect(sub([3, 2, 1], [1, 1, 1])).toEqual([2, 1, 0]);
  });
});

describe('normalize', () => {
  it('[3,0,0] normalizes to [1,0,0]', () => {
    expect(normalize([3, 0, 0])).toEqual([1, 0, 0]);
  });
  it('[0,0,0] returns fallback [0,0,1]', () => {
    expect(normalize([0, 0, 0])).toEqual([0, 0, 1]);
  });
  it('[1,2,2] has length 1 within 1e-9', () => {
    const n = normalize([1, 2, 2]);
    const mag = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    expect(Math.abs(mag - 1)).toBeLessThan(1e-9);
  });
});

describe('upwardTriangleNormal', () => {
  it('CCW triangle in XY plane → (0,0,1)', () => {
    // (0,0,0), (1,0,0), (0,1,0) — CCW when viewed from +z
    const n = upwardTriangleNormal([0, 0, 0], [1, 0, 0], [0, 1, 0]);
    expect(n[0]).toBeCloseTo(0, 9);
    expect(n[1]).toBeCloseTo(0, 9);
    expect(n[2]).toBeCloseTo(1, 9);
  });
  it('CW (inverted winding) → (0,0,1) via z-flip branch', () => {
    // (0,0,0), (0,1,0), (1,0,0) — CW when viewed from +z → raw cross gives (0,0,-1), flipped
    const n = upwardTriangleNormal([0, 0, 0], [0, 1, 0], [1, 0, 0]);
    expect(n[0]).toBeCloseTo(0, 9);
    expect(n[1]).toBeCloseTo(0, 9);
    expect(n[2]).toBeCloseTo(1, 9);
  });
  it('tilted (0,0,0),(1,0,1),(0,1,0) → nx<0 and nz>0', () => {
    // b-a=(1,0,1), c-a=(0,1,0); cross=(-1,0,1), normalize → (-1/√2, 0, 1/√2)
    const n = upwardTriangleNormal([0, 0, 0], [1, 0, 1], [0, 1, 0]);
    expect(n[0]).toBeLessThan(0);
    expect(n[2]).toBeGreaterThan(0);
  });
  it('degenerate colinear (0,0,0),(1,1,1),(2,2,2) → fallback (0,0,1)', () => {
    const n = upwardTriangleNormal([0, 0, 0], [1, 1, 1], [2, 2, 2]);
    expect(n[0]).toBeCloseTo(0, 9);
    expect(n[1]).toBeCloseTo(0, 9);
    expect(n[2]).toBeCloseTo(1, 9);
  });
});

describe('faceBrightness', () => {
  it('is exactly 1 on flat ground', () => {
    expect(faceBrightness([0, 0, 1])).toBe(1);
  });
  it('grows with the slope towards the light and falls away from it, within its limits', () => {
    const slope = (rise: number) => faceBrightness(normalize([-rise, 0, 1]));
    expect(slope(0.2)).toBeGreaterThan(1);
    expect(slope(0.4)).toBeGreaterThan(slope(0.2));
    expect(slope(-0.4)).toBeLessThan(slope(-0.2));
    expect(slope(5)).toBe(BRIGHTEST);
    expect(slope(-5)).toBe(DARKEST);
  });
  it('stays lighter than the shadow of a building', () => {
    expect(DARKEST).toBeGreaterThan(1 - SHADOW_ALPHA);
  });
});

describe('shadeColor', () => {
  it('scales each channel and stops at white', () => {
    expect(shadeColor(0x804020, 0.5)).toBe(0x402010);
    expect(shadeColor(0xf08040, 1.25)).toBe(0xffa050);
    expect(shadeColor(0x123456, 1)).toBe(0x123456);
  });
});

describe('shadowOffsetScreen', () => {
  it('z=0 returns zero offset (a ground-level point casts no shadow drop)', () => {
    expect(shadowOffsetScreen(0)).toEqual({ dx: 0, dy: 0 });
  });
  it('negative z returns zero offset (below-ground points have no shadow)', () => {
    expect(shadowOffsetScreen(-5)).toEqual({ dx: 0, dy: 0 });
  });
  it('linear in z (doubling z doubles offset)', () => {
    const a = shadowOffsetScreen(1);
    const b = shadowOffsetScreen(2);
    expect(b.dx).toBeCloseTo(a.dx * 2, 9);
    expect(b.dy).toBeCloseTo(a.dy * 2, 9);
  });
  it('preserves iso 2:1 aspect (dy = dx/2) for the current pure-west light', () => {
    // LIGHT = (-1, 0, 1)/√2 produces shadow direction = world (+1, 0), which iso-projects
    // to screen (TILE_W/2, TILE_H/2) = (32, 16) — the canonical 2:1 ratio.
    const { dx, dy } = shadowOffsetScreen(3);
    expect(dy).toBeCloseTo(dx / 2, 9);
  });
  it('z=1 magnitude matches stylized scale (32 · SHADOW_LENGTH_SCALE pixels east)', () => {
    // Hard-coded literal anchors the contract: changing SHADOW_LENGTH_SCALE or the iso
    // tile size should trip this assertion.
    expect(shadowOffsetScreen(1).dx).toBeCloseTo(32 * SHADOW_LENGTH_SCALE, 9);
  });
});
