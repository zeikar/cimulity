import { describe, it, expect } from 'vitest';
import {
  SLOPE_LIGHT,
  SUN_DIR_WORLD,
  BRIGHTEST,
  DARKEST,
  SHADOW_LENGTH_SCALE,
  cross,
  sub,
  normalize,
  upwardTriangleNormal,
  faceBrightness,
  shadowBeside,
  shadowOffsetScreen,
} from './lighting';
import { LIGHT, SHADOW_ALPHA } from './style/tone';

describe('SUN_DIR_WORLD', () => {
  it('is to the right on the screen, a little behind what it shines on, and above', () => {
    const [east, south, up] = SUN_DIR_WORLD;
    // On the screen x is east minus south, and what lies farther back has less of both.
    expect(east - south).toBeGreaterThan(0);
    expect(east + south).toBeLessThan(0);
    expect(up).toBeGreaterThan(0);
  });
  it('is on the side of the bright walls', () => {
    const [east, south] = SUN_DIR_WORLD;
    expect(Math.sign(east - south)).toBe(Math.sign(LIGHT.right - LIGHT.left));
  });
  it('is where the light on slopes comes from, but for a few degrees, so that a hill and the house on it agree', () => {
    const [east, south] = SUN_DIR_WORLD;
    const between = (east * SLOPE_LIGHT[0] + south * SLOPE_LIGHT[1]) / Math.hypot(east, south);
    expect(between).toBeGreaterThan(Math.cos(Math.PI / 18));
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
    // North is where most of the light comes from.
    const slope = (rise: number) => faceBrightness(normalize([0, -rise, 1]));
    expect(slope(0.05)).toBeGreaterThan(1);
    expect(slope(0.1)).toBeGreaterThan(slope(0.05));
    expect(slope(-0.1)).toBeLessThan(slope(-0.05));
    expect(slope(5)).toBe(BRIGHTEST);
    expect(slope(-5)).toBe(DARKEST);
  });
  it('takes less from a slope in the shade than it gives to the same slope in the sun', () => {
    const slope = (rise: number) => faceBrightness(normalize([0, -rise, 1]));
    for (const rise of [0.05, 0.1, 0.2]) expect(1 - slope(-rise)).toBeLessThan(slope(rise) - 1);
  });
  it('stays lighter than the shadow of a building', () => {
    expect(DARKEST).toBeGreaterThan(1 - SHADOW_ALPHA);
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
  it('is the way away from the sun in the 2:1 picture of the map', () => {
    // SUN = (0.3, -1.05, 1): the shadow goes to world (-0.3, +1.05), which is on the screen
    // ((-0.3 - 1.05) · TILE_W/2, (-0.3 + 1.05) · TILE_H/2) = (-43.2, 12).
    const { dx, dy } = shadowOffsetScreen(3);
    expect(dy / dx).toBeCloseTo(12 / -43.2, 9);
  });
  it('z=1 magnitude matches stylized scale (43.2 · SHADOW_LENGTH_SCALE pixels to the left)', () => {
    // Hard-coded literal anchors the contract: changing SHADOW_LENGTH_SCALE or the iso
    // tile size should trip this assertion.
    expect(shadowOffsetScreen(1).dx).toBeCloseTo(-43.2 * SHADOW_LENGTH_SCALE, 9);
  });
});

describe('shadowBeside', () => {
  it('goes the same way as the shadow of a building, and so many px to the side', () => {
    const [small, building] = [shadowBeside(3), shadowOffsetScreen(5)];
    expect(small.dx).toBeCloseTo(-3, 9);
    expect(small.dy / small.dx).toBeCloseTo(building.dy / building.dx, 9);
  });
});
