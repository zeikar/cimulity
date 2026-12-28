import { describe, it, expect } from 'vitest';
import { SHADOW_MIN_LENGTH, apart, cubeShadowPolygon, footprints, shadowPolygons } from './cubeDropShadow';
import { SUN_DIR_WORLD, shadowOffsetScreen } from '../lighting';
import { WHITE } from '../style/sharedColors';
import { BuildingKit, CIRCLE_X, CIRCLE_Y, type Wall } from './buildingKit';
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

/** How many of these convex polygons cover a point. */
const covering = (polygons: Point[][], x: number, y: number) => polygons.filter((points) => {
  const sides = points.map((a, i) => { const b = points[(i + 1) % points.length]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); });
  return sides.every((side) => side > 0) || sides.every((side) => side < 0);
}).length;

describe('cubeDropShadow', () => {
  it('a soft rim goes round the whole shadow', () => {
    const masses = [{ rect: { x0: 0, y0: 0, x1: 1, y1: 1 }, top: 60 }];
    const width = (grow: number) => {
      const xs = shadowPolygons(masses, grow).flat().map(({ x }) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(width(3)).toBeCloseTo(width(0) + 6, 6);
  });

  it('the shadow lies beside the dark wall and not before the bright one, on low and high buildings', () => {
    for (const top of [12, 40, 90, 300]) {
      const kit = new BuildingKit('normal', 1);
      const { sw, se } = kit.box({ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9 }, 0, top, WHITE, WHITE);
      const [dark, bright] = sw.shade < se.shade ? [sw, se] : [se, sw];
      const shadow = shadowPolygons(kit.masses);
      const isDark = (wall: Wall) => covering(shadow, wall.at(0.5, 0, 0.03).x, wall.at(0.5, 0, 0.03).y) > 0;
      expect([isDark(dark), isDark(bright)], `${top} px`).toEqual([true, false]);
    }
  });

  it('the foot of a building is dark all round, once also where two of its parts meet', () => {
    const masses = [{ x0: 0.1, x1: 0.5 }, { x0: 0.4, x1: 0.9 }].map((along) => ({ rect: { ...along, y0: 0.1, y1: 0.9 }, top: 60 }));
    const pieces = footprints(masses, 2.5);
    for (const { rect } of masses) for (const wall of Object.values(new BuildingKit('normal', 1).walls(rect, 0, 60)) as Wall[]) {
      const foot = wall.at(0.3, 0, 0.02);
      expect(covering(pieces, foot.x, foot.y)).toBe(1);
      const away = wall.at(0.3, 0, 0.15);
      if (wall.side === 'SW') expect(covering(pieces, away.x, away.y)).toBe(0);
    }
  });

  it('a round body darkens no corner on its sunny side, and one that hangs has no foot', () => {
    const kit = new BuildingKit('normal', 1);
    kit.round(0.5, 0.5, [[0, 0.3, WHITE], [40, 0.3, 0]], WHITE);
    const { se } = kit.walls({ x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 }, 0, 40);
    const [corner, foot] = [se.at(0.96, 0), { x: 0, y: 16 + 0.29 * CIRCLE_Y }];
    for (const pieces of [shadowPolygons(kit.masses), footprints(kit.masses, 1)]) {
      expect(covering(pieces, corner.x, corner.y)).toBe(0);
      expect(covering(pieces, foot.x, foot.y)).toBe(1);
    }
    const tank = kit.masses.map((mass) => ({ ...mass, hangs: true as const }));
    expect(footprints(tank, 1)).toEqual([]);
    expect(shadowPolygons(tank)).toEqual(shadowPolygons(kit.masses));
  });

  it('the foot of a round tower is as wide as the tower, and one with round corners has none beside them', () => {
    const [drum, tower] = [new BuildingKit('normal', 1), new BuildingKit('normal', 1)];
    drum.roundBody(0.5, 0.5, [[2, 0.3, WHITE], [40, 0.3, 0]], WHITE);
    tower.mass({ x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 }, 40, 0.1);
    const right = ({ masses }: BuildingKit) => Math.max(...footprints(masses, 1).flat().map(({ x }) => x));
    expect(right(drum)).toBeCloseTo(0.3 * CIRCLE_X + 1, 1);
    expect(right(tower)).toBeCloseTo(0.2 * 2 * 32 + 0.1 * CIRCLE_X + 1, 0);
  });

  it('shadow direction tracks SUN_DIR_WORLD via shadowOffsetScreen', () => {
    // The sun stands to the right and a little behind, so shadows fall to the left and a little towards the viewer.
    const unit = shadowOffsetScreen(1);
    const [east, south] = SUN_DIR_WORLD;
    expect(unit.dx).toBeLessThan(0);
    expect(unit.dy).toBeGreaterThan(0);
    expect(unit.dy / unit.dx).toBeCloseTo((east + south) / (2 * (east - south)), 9);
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
    'fixture %s: joins the base to the base moved to the left by 0.43 of its height',
    (_name, faces, halfW, halfH) => {
      const out = cubeShadowPolygon(faces);
      const [ox, oy] = [-40 * 0.432, 40 * 0.12];
      // Back and right corners stay on the base; the left one moves, the others are on both.
      for (const [x, y] of [[0, -halfH], [halfW, 0], [0, halfH], [ox, oy - halfH], [ox - halfW, oy], [ox, oy + halfH]]) {
        expect(has(out, x, y)).toBe(true);
      }
    },
  );

  it('low-lift clamp: a very low body still gets SHADOW_MIN_LENGTH', () => {
    // mainLift = 5: the natural length is about 2.2 px.
    const out = cubeShadowPolygon(massingBoxFaces({ x0: 0, y0: 0, x1: 1, y1: 1 }, 0, 5));
    const { ox, oy } = expectedOffset(5);
    // West corner of the tile, moved.
    expect(has(out, -32 + ox, 16 + oy)).toBe(true);
  });

  it('the shadows of a tower that steps in are cut so that no ground is dark twice', () => {
    const shadows = [0, 0.1, 0.2, 0.3].map((step) => (
      cubeShadowPolygon(massingBoxFaces({ x0: step, y0: step, x1: 1 - step, y1: 1 - step }, 0, 60 + 400 * step))));
    const pieces = apart(shadows);
    for (let x = -120.3; x < 36; x += 1.7) for (let y = -1.3; y < 70; y += 1.7) {
      expect(covering(pieces, x, y)).toBe(Math.min(1, covering(shadows, x, y)));
    }
  });

  it('shadows beside each other stay whole, for every cut would be more to draw', () => {
    const shadows = [0, 1.2].map((x0) => cubeShadowPolygon(massingBoxFaces({ x0, y0: x0, x1: x0 + 0.5, y1: x0 + 0.5 }, 0, 40)));
    expect(apart(shadows)).toEqual(shadows);
  });

  it('a skyscraper casts no longer shadow than a building of 130 px', () => {
    const [lower, limit, skyscraper] = [110, 130, 300].map((top) => shadowPolygons([{ rect: { x0: 0, y0: 0, x1: 1, y1: 1 }, top }]));
    expect(skyscraper).toEqual(limit);
    expect(lower).not.toEqual(limit);
  });

  it('the shadow of a tall slim tower reaches back to its foot', () => {
    const faces = massingBoxFaces({ x0: 0.3, y0: 0.3, x1: 0.5, y1: 0.5 }, 0, 136);
    const xs = cubeShadowPolygon(faces).map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(faces.top[1].x, 6);
    expect(Math.min(...xs)).toBeCloseTo(faces.top[3].x + expectedOffset(136).ox, 6);
  });
});
