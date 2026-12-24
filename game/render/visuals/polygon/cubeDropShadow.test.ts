import { describe, it, expect } from 'vitest';
import { SHADOW_MIN_LENGTH, apart, cubeShadowPolygon, shadowPolygons } from './cubeDropShadow';
import { shadowOffsetScreen } from '../lighting';
import { ELEVATION_HEIGHT } from '@/game/core';
import { massingBoxFaces, type Point } from './massingGeometry';

// Per-test helper mirroring cubeDropShadow's derivation: shadow offset for a given
// mainLift, derived from shadowOffsetScreen with magnitude-clamped to SHADOW_MIN_LENGTH.
const expectedOffset = (mainLift: number): { ox: number; oy: number } => {
  const unit = shadowOffsetScreen(1);
  const z = mainLift / ELEVATION_HEIGHT;
  const unitLen = Math.hypot(unit.dx, unit.dy);
  const finalLen = Math.max(SHADOW_MIN_LENGTH, unitLen * z);
  const scale = finalLen / unitLen;
  return { ox: unit.dx * scale, oy: unit.dy * scale };
};

describe('cubeDropShadow', () => {
  it('a soft rim goes round the whole shadow', () => {
    const masses = [{ rect: { x0: 0, y0: 0, x1: 1, y1: 1 }, top: 60 }];
    const width = (grow: number) => {
      const xs = shadowPolygons(masses, grow).flat().map(({ x }) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(width(3)).toBeCloseTo(width(0) + 6, 6);
  });

  it('shadow direction tracks LIGHT_DIR_WORLD via shadowOffsetScreen (2:1 iso aspect for current pure-west light)', () => {
    // The cube polygon offset is derived from shadowOffsetScreen(z); for the current
    // LIGHT_DIR_WORLD = (-1, 0, 1) the projected direction is pure SE with dy = dx/2.
    const unit = shadowOffsetScreen(1);
    expect(unit.dx).toBeGreaterThan(0);
    expect(unit.dy).toBeCloseTo(unit.dx / 2, 9);
  });

  it('SHADOW_MIN_LENGTH is 4 (length floor so low cubes still cast a visible shadow)', () => {
    expect(SHADOW_MIN_LENGTH).toBe(4);
  });

  // Fixture A: full-width synthetic, mainLift = 40, un-inset base half-spans X=32 Y=16 at center y=0
  const facesA = {
    top:   [{x:0,y:-56},{x:32,y:-40},{x:0,y:-24},{x:-32,y:-40}],
    left:  [{x:0,y:-24},{x:-32,y:-40},{x:-32,y:0},{x:0,y:16}],
    right: [{x:32,y:-40},{x:0,y:-24},{x:0,y:16},{x:32,y:0}],
  };

  // Fixture B: commercial-style inset=0.125 (integer-friendly stand-in for live commercial 0.12), mainLift = 40
  const facesB = {
    top:   [{x:0,y:-52},{x:24,y:-40},{x:0,y:-28},{x:-24,y:-40}],
    left:  [{x:0,y:-28},{x:-24,y:-40},{x:-24,y:0},{x:0,y:12}],
    right: [{x:24,y:-40},{x:0,y:-28},{x:0,y:12},{x:24,y:0}],
  };

  const has = (out: { x: number; y: number }[], x: number, y: number) =>
    out.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6);

  it.each([['A', facesA, 32, 16], ['B', facesB, 24, 12]] as const)(
    'fixture %s: joins the base to the base moved south-east by 0.22 of its height',
    (_name, faces, halfW, halfH) => {
      const out = cubeShadowPolygon(faces);
      const [ox, oy] = [40 * 0.22, 20 * 0.22];
      // Back and left corners stay on the base; front and right corners move.
      for (const [x, y] of [[0, -halfH], [-halfW, 0], [ox + halfW, oy], [ox, oy + halfH]]) {
        expect(has(out, x, y)).toBe(true);
      }
    },
  );

  it('low-lift clamp: a very low body still gets SHADOW_MIN_LENGTH', () => {
    // mainLift = 5: the natural length is about 1.2 px.
    const out = cubeShadowPolygon(massingBoxFaces({ x0: 0, y0: 0, x1: 1, y1: 1 }, 0, 5));
    const { ox, oy } = expectedOffset(5);
    // East corner of the tile, moved.
    expect(has(out, 32 + ox, 16 + oy)).toBe(true);
  });

  it('the shadows of a tower that steps in are cut so that no ground is dark twice', () => {
    const shadows = [0, 0.1, 0.2, 0.3].map((step) => (
      cubeShadowPolygon(massingBoxFaces({ x0: step, y0: step, x1: 1 - step, y1: 1 - step }, 0, 60 + 400 * step))));
    /** How many of them cover a point: all are convex. */
    const covering = (polygons: Point[][], x: number, y: number) => polygons.filter((points) => {
      const sides = points.map((a, i) => { const b = points[(i + 1) % points.length]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); });
      return sides.every((side) => side > 0) || sides.every((side) => side < 0);
    }).length;
    const pieces = apart(shadows);
    for (let x = -34.3; x < 90; x += 1.7) for (let y = -1.3; y < 70; y += 1.7) {
      expect(covering(pieces, x, y)).toBe(Math.min(1, covering(shadows, x, y)));
    }
  });

  it('a skyscraper casts no longer shadow than a building of 170 px', () => {
    const [lower, limit, skyscraper] = [150, 170, 300].map((top) => shadowPolygons([{ rect: { x0: 0, y0: 0, x1: 1, y1: 1 }, top }]));
    expect(skyscraper).toEqual(limit);
    expect(lower).not.toEqual(limit);
  });

  it('the shadow of a tall slim tower reaches back to its foot', () => {
    const faces = massingBoxFaces({ x0: 0.3, y0: 0.3, x1: 0.5, y1: 0.5 }, 0, 136);
    const xs = cubeShadowPolygon(faces).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(faces.top[3].x, 6);
    expect(Math.max(...xs)).toBeCloseTo(faces.top[1].x + expectedOffset(136).ox, 6);
  });
});
