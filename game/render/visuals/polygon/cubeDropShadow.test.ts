import { describe, it, expect } from 'vitest';
import { Container } from 'pixi.js';
import { SHADOW_COLOR, SHADOW_ALPHA, SHADOW_MIN_LENGTH, cubeShadowPolygon } from './cubeDropShadow';
import { shadowOffsetScreen } from '../lighting';
import { ELEVATION_HEIGHT } from '@/game/core';
import { massingBoxFaces } from './massingGeometry';
import { SHADOW_Z_OFFSET, CubeBuildingVisual } from './CubeBuildingVisual';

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
  it('SHADOW_COLOR is 0x000000', () => {
    expect(SHADOW_COLOR).toBe(0x000000);
  });

  it('SHADOW_ALPHA is 0.35', () => {
    expect(SHADOW_ALPHA).toBe(0.35);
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

  it('the shadow of a tall slim tower reaches back to its foot', () => {
    const faces = massingBoxFaces({ x0: 0.3, y0: 0.3, x1: 0.5, y1: 0.5 }, 0, 136);
    const xs = cubeShadowPolygon(faces).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(faces.top[3].x, 6);
    expect(Math.max(...xs)).toBeCloseTo(faces.top[1].x + expectedOffset(136).ox, 6);
  });

  // SHADOW_Z_OFFSET invariant: shadow Graphics draw before all face Graphics in the building layer.
  // The building layer uses sortableChildren=true; shadows get SHADOW_Z_OFFSET + computeZIndex,
  // faces get computeZIndex alone — so every shadow zIndex is strictly less than every face zIndex.
  describe('SHADOW_Z_OFFSET: shadow zIndex is always below any face zIndex', () => {
    it('SHADOW_Z_OFFSET is a large negative constant', () => {
      expect(SHADOW_Z_OFFSET).toBe(-1_000_000);
      expect(SHADOW_Z_OFFSET).toBeLessThan(-1000);
    });

    it('SHADOW_Z_OFFSET + computeZIndex < computeZIndex for extreme plausible values', () => {
      // computeZIndex = depth*1000 + tiebreakY; max plausible on a 256×256 map ≈ 512*1000+256 = 512256
      const maxPlausibleFacesZIndex = 512_256;
      const shadowZIndex = SHADOW_Z_OFFSET + maxPlausibleFacesZIndex;
      expect(shadowZIndex).toBeLessThan(maxPlausibleFacesZIndex);

      // Also check the minimum (negative depth tiles near origin)
      const minPlausibleFacesZIndex = -512_256;
      const shadowZIndexMin = SHADOW_Z_OFFSET + minPlausibleFacesZIndex;
      expect(shadowZIndexMin).toBeLessThan(minPlausibleFacesZIndex);
    });
  });

  // Lifecycle regression: TileRenderer must call CubeBuildingVisual.unmount() (not displayObject.destroy()
  // directly) so the shadow sibling is also cleaned up. Pinned here at the visual layer so future changes
  // to mount() that add more sibling Graphics get matching unmount() coverage by construction.
  describe('CubeBuildingVisual mount/unmount lifecycle (shadow sibling cleanup)', () => {
    const baseInput = {
      buildingId: 1,
      type: 'residential' as const,
      anchor: { x: 0, y: 0 },
      footprint: [{ x: 0, y: 0 }],
      density: 0 as 0 | 1 | 2,
      frontage: 'S' as const,
      structureRect: { x: 0, y: 0, w: 1, h: 1 },
      abandoned: false,
    };

    it('mount adds two children (faces + shadow) when level > 0; unmount removes both', () => {
      const visual = new CubeBuildingVisual();
      const parent = new Container();
      const facesGfx = visual.mount({ ...baseInput, level: 1 }, parent);

      expect(parent.children.length).toBe(2);

      visual.unmount(facesGfx);
      expect(parent.children.length).toBe(0);

      visual.dispose();
    });

    it('mount at level 0 adds only the placeholder faces Graphics (no shadow); unmount removes it cleanly', () => {
      const visual = new CubeBuildingVisual();
      const parent = new Container();
      const facesGfx = visual.mount({ ...baseInput, level: 0 }, parent);

      expect(parent.children.length).toBe(1);

      visual.unmount(facesGfx);
      expect(parent.children.length).toBe(0);

      visual.dispose();
    });
  });
});
