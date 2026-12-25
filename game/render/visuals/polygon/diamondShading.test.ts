import { describe, it, expect } from 'vitest';
import { planDiamondShading } from './diamondShading';
import type { CornerHeights } from '../../terrain/tileCornerHeights';
import { faceBrightness, upwardTriangleNormal, LIGHTING_Z_SCALE } from '../lighting';
import { shadeColor } from './cubePalette';
import { SLOPE } from '../style/groundColors';
import { LOOKS } from '../style/seasons';
import { channels, GROUND, groundOf, over, ZONED } from '../../groundTestColors';

const ch = (topH: number, rightH: number, bottomH: number, leftH: number): CornerHeights => ({
  topH, rightH, bottomH, leftH,
});

type Vec3 = [number, number, number];

const corner = (x: number, y: number, h: number): Vec3 =>
  [x, y, h * LIGHTING_Z_SCALE];

const brightnessOf = (a: Vec3, b: Vec3, c: Vec3): number =>
  faceBrightness(upwardTriangleNormal(a, b, c));

// Draw-time winding (matches DiamondTileVisual.ts):
//   TB West:   fillTri(bottom, left, top)   → corner(1,1,bH), corner(0,1,lH), corner(0,0,tH)
//   TB East:   fillTri(bottom, right, top)  → corner(1,1,bH), corner(1,0,rH), corner(0,0,tH)
//   LR North:  fillTri(left, top, right)    → corner(0,1,lH), corner(0,0,tH), corner(1,0,rH)
//   LR South:  fillTri(left, bottom, right) → corner(0,1,lH), corner(1,1,bH), corner(1,0,rH)

describe('planDiamondShading', () => {
  describe('flat tile (all corners equal)', () => {
    it('h=0 — no shading', () => {
      const plan = planDiamondShading(ch(0, 0, 0, 0));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('h=5 — no shading', () => {
      const plan = planDiamondShading(ch(5, 5, 5, 5));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
  });

  // Planar cardinal slopes — both halves shade equally.
  // tbDiff = lrDiff = 1 → tie → TB split.
  describe('cardinal slopes (planar)', () => {
    it('slope_e — high W, low E', () => {
      // topH=2, rightH=1, bottomH=1, leftH=2 → tbDiff=1=lrDiff → TB
      // planar: 2+1 === 2+1
      const plan = planDiamondShading(ch(2, 1, 1, 2));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,2), corner(0,0,2)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,1), corner(0,0,2)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('slope_w — high E, low W', () => {
      const plan = planDiamondShading(ch(1, 2, 2, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,2), corner(0,1,1), corner(0,0,1)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,2), corner(1,0,2), corner(0,0,1)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('slope_n — high S, low N', () => {
      const plan = planDiamondShading(ch(1, 1, 2, 2));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,2), corner(0,1,2), corner(0,0,1)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,2), corner(1,0,1), corner(0,0,1)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('slope_s — high N, low S', () => {
      const plan = planDiamondShading(ch(2, 2, 1, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,1), corner(0,0,2)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,2), corner(0,0,2)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
  });

  // Diagonal-drop slopes — one corner dropped via a diagonal neighbor.
  // Non-planar. Adaptive split puts the dropped corner in ONE triangle
  // so only that triangle shades; the other stays at maxH.
  describe('diagonal-drop slopes (non-planar)', () => {
    it('slope_ne — rightH dropped → TB split, east shades', () => {
      // tbDiff=|2-2|=0, lrDiff=|2-1|=1 → TB
      const plan = planDiamondShading(ch(2, 1, 2, 2));
      expect(plan.diagonal).toBe('tb');
      // West triangle: bottom=(1,1,2), left=(0,1,2), top=(0,0,2) — all at max, brightness 1.0
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,2), corner(1,0,1), corner(0,0,2)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('slope_nw — topH dropped → LR split, north shades', () => {
      // tbDiff=|1-2|=1, lrDiff=|2-2|=0 → LR
      const plan = planDiamondShading(ch(1, 2, 2, 2));
      expect(plan.diagonal).toBe('lr');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBeCloseTo(brightnessOf(corner(0,1,2), corner(0,0,1), corner(1,0,2)), 9);
      // South triangle: left=(0,1,2), bottom=(1,1,2), right=(1,0,2) — all at max, brightness 1.0
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('slope_se — bottomH dropped → LR split, south shades', () => {
      const plan = planDiamondShading(ch(2, 2, 1, 2));
      expect(plan.diagonal).toBe('lr');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      // North triangle: left=(0,1,2), top=(0,0,2), right=(1,0,2) — all at max, brightness 1.0
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBeCloseTo(brightnessOf(corner(0,1,2), corner(1,1,1), corner(1,0,2)), 9);
    });
    it('slope_sw — leftH dropped → TB split, west shades', () => {
      const plan = planDiamondShading(ch(2, 2, 2, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,2), corner(0,1,1), corner(0,0,2)), 9);
      // East triangle: bottom=(1,1,2), right=(1,0,2), top=(0,0,2) — all at max, brightness 1.0
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
  });

  // Tents — one corner high, three corners low. Non-planar, both halves shade.
  // Adaptive split puts the fold PERPENDICULAR to the peak corner so the
  // peak ends up in one triangle (the other has 3 low corners).
  describe('tents (one-corner-high, non-planar)', () => {
    it('top-high (peak N) → LR split, both shade, fold perpendicular to peak', () => {
      // tbDiff=|2-1|=1, lrDiff=|1-1|=0 → LR (fold runs L-R, peak above the line)
      const plan = planDiamondShading(ch(2, 1, 1, 1));
      expect(plan.diagonal).toBe('lr');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBeCloseTo(brightnessOf(corner(0,1,1), corner(0,0,2), corner(1,0,1)), 9);
      expect(plan.brightnessSouth).toBeCloseTo(brightnessOf(corner(0,1,1), corner(1,1,1), corner(1,0,1)), 9);
    });
    it('bottom-high (peak S) → LR split, both shade', () => {
      const plan = planDiamondShading(ch(1, 1, 2, 1));
      expect(plan.diagonal).toBe('lr');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBeCloseTo(brightnessOf(corner(0,1,1), corner(0,0,1), corner(1,0,1)), 9);
      expect(plan.brightnessSouth).toBeCloseTo(brightnessOf(corner(0,1,1), corner(1,1,2), corner(1,0,1)), 9);
    });
    it('left-high (peak W) → TB split, both shade', () => {
      // tbDiff=|1-1|=0, lrDiff=|2-1|=1 → TB
      const plan = planDiamondShading(ch(1, 1, 1, 2));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,2), corner(0,0,1)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,1), corner(0,0,1)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('right-high (peak E) → TB split, both shade', () => {
      const plan = planDiamondShading(ch(1, 2, 1, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,1), corner(0,0,1)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,2), corner(0,0,1)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
  });

  // Planar axis-aligned cliffs — 2-step drop along one cardinal direction.
  // Both halves shade strongly but the quad is still PLANAR.
  describe('cliffs (planar 2-step drops)', () => {
    it('south-facing cliff (3,3,1,1) — TB tie, both shade', () => {
      const plan = planDiamondShading(ch(3, 3, 1, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,1), corner(0,0,3)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,3), corner(0,0,3)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('north-facing cliff (1,1,3,3) — TB tie, both shade', () => {
      const plan = planDiamondShading(ch(1, 1, 3, 3));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,3), corner(0,1,3), corner(0,0,1)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,3), corner(1,0,1), corner(0,0,1)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('east-facing cliff (3,1,1,3) — TB tie, both shade', () => {
      const plan = planDiamondShading(ch(3, 1, 1, 3));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,3), corner(0,0,3)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,1), corner(0,0,3)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('west-facing cliff (1,3,3,1) — TB tie, both shade', () => {
      const plan = planDiamondShading(ch(1, 3, 3, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,3), corner(0,1,1), corner(0,0,1)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,3), corner(1,0,3), corner(0,0,1)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
  });

  // Multi-drop rough cases — corner heights with mixed drops in several directions.
  // Non-planar. Per-triangle shading falls out of the brightness calculation.
  describe('rough / multi-drop tiles', () => {
    it('saddle (2,1,3,2) — TB tie picks TB, both halves shade', () => {
      // tbDiff=|2-3|=1, lrDiff=|2-1|=1 → tie → TB
      // non-planar: 2+3=5 ≠ 2+1=3
      const plan = planDiamondShading(ch(2, 1, 3, 2));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,3), corner(0,1,2), corner(0,0,2)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,3), corner(1,0,1), corner(0,0,2)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('two adjacent corners high (2,2,1,1) — same as slope_s (planar)', () => {
      const plan = planDiamondShading(ch(2, 2, 1, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,1), corner(0,1,1), corner(0,0,2)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,1), corner(1,0,2), corner(0,0,2)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('two opposite corners high (2,1,2,1) — saddle, both shade', () => {
      // tbDiff=0, lrDiff=0 → TB
      // topH+bottomH = 2+2 = 4; leftH+rightH = 1+1 = 2. NOT planar.
      const plan = planDiamondShading(ch(2, 1, 2, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,2), corner(0,1,1), corner(0,0,2)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,2), corner(1,0,1), corner(0,0,2)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('three-corner ridge (2,2,2,1) — TB split, west shades only', () => {
      // Same as slope_sw. tbDiff=0, lrDiff=1 → TB.
      const plan = planDiamondShading(ch(2, 2, 2, 1));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,2), corner(0,1,1), corner(0,0,2)), 9);
      // East triangle: bottom=(1,1,2), right=(1,0,2), top=(0,0,2) — all at max, brightness 1.0
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
  });

  // Concave projection cases. The MIN-of-4 corner rule lets a vertex sink so
  // far below its neighbors that the projected polygon goes non-convex. For
  // those cases the smaller-diff diagonal can land OUTSIDE the polygon body —
  // shading would paint into neighbor tiles. The helper detects concavity and
  // overrides the diagonal to the one through the concave vertex.
  //
  // Iso-projection asymmetry: among single-corner-drop fixtures with the
  // others at MAX_ELEVATION, only topH/leftH/rightH drops yield concavity
  // (always at the bottom vertex — bottom is the iso-projection's natural
  // "interior" point when its peers lift while it stays at base offset).
  // bottomH=0 stays convex because bottom is already the southernmost vertex
  // and dropping it further can't create an inward dent.
  describe('concave projected quads (override smaller-diff)', () => {
    it('topH=0, others=8 (verified fixture from IsoTransform.test:307) → concave at bottom → TB override', () => {
      // smaller-diff would say LR (lrDiff=0 vs tbDiff=8) but LR lies outside.
      const plan = planDiamondShading(ch(0, 8, 8, 8));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,8), corner(0,1,8), corner(0,0,0)), 9);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,8), corner(1,0,8), corner(0,0,0)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('leftH=0, others=8 → concave at bottom → TB override, only west shades', () => {
      // smaller-diff would say TB anyway (tbDiff=0). Concavity confirms TB.
      // westMean has leftH=0; eastMean has all at 8 → east brightness = 1.0
      const plan = planDiamondShading(ch(8, 8, 8, 0));
      expect(plan.diagonal).toBe('tb');
      expect(plan.brightnessWest).toBeCloseTo(brightnessOf(corner(1,1,8), corner(0,1,0), corner(0,0,8)), 9);
      // East triangle: bottom=(1,1,8), right=(1,0,8), top=(0,0,8) — all at max, brightness 1.0
      expect(plan.brightnessEast).toBe(1.0);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('rightH=0, others=8 → concave at bottom → TB override, only east shades', () => {
      // Mirror of leftH=0 case.
      const plan = planDiamondShading(ch(8, 0, 8, 8));
      expect(plan.diagonal).toBe('tb');
      // West triangle: bottom=(1,1,8), left=(0,1,8), top=(0,0,8) — all at max, brightness 1.0
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBeCloseTo(brightnessOf(corner(1,1,8), corner(1,0,0), corner(0,0,8)), 9);
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBe(1.0);
    });
    it('bottomH=0, others=8 → CONVEX (no override) → smaller-diff picks LR, only south shades', () => {
      // bottom is the southernmost vertex; dropping it further keeps polygon
      // convex (arrowhead shape). Falls through to smaller-diff: lrDiff=0,
      // tbDiff=8 → LR.
      const plan = planDiamondShading(ch(8, 8, 0, 8));
      expect(plan.diagonal).toBe('lr');
      expect(plan.brightnessWest).toBe(1.0);
      expect(plan.brightnessEast).toBe(1.0);
      // North triangle: left=(0,1,8), top=(0,0,8), right=(1,0,8) — all at max, brightness 1.0
      expect(plan.brightnessNorth).toBe(1.0);
      expect(plan.brightnessSouth).toBeCloseTo(brightnessOf(corner(0,1,8), corner(1,1,0), corner(1,0,8)), 9);
    });
  });

  // Determinism: tie-break is TB (matches the documented contract).
  describe('split tie-break', () => {
    it('all-equal corners → TB (degenerate flat case)', () => {
      const plan = planDiamondShading(ch(2, 2, 2, 2));
      expect(plan.diagonal).toBe('tb');
    });
    it('tbDiff === lrDiff (cardinal slope) → TB', () => {
      const plan = planDiamondShading(ch(2, 1, 1, 2));
      expect(plan.diagonal).toBe('tb');
    });
  });

  // What a player must see without the grid: that the ground is not flat, whichever way it falls.
  describe('one-step slopes and corners on every ground', () => {
    const shapes: [string, CornerHeights][] = [
      ['west', ch(1, 2, 2, 1)], ['south', ch(2, 2, 1, 1)], ['north', ch(1, 1, 2, 2)], ['east', ch(2, 1, 1, 2)],
      ['top corner up', ch(2, 1, 1, 1)], ['right corner up', ch(1, 2, 1, 1)], ['bottom corner up', ch(1, 1, 2, 1)], ['left corner up', ch(1, 1, 1, 2)],
      ['top corner down', ch(1, 2, 2, 2)], ['right corner down', ch(2, 1, 2, 2)], ['bottom corner down', ch(2, 2, 1, 2)], ['left corner down', ch(2, 2, 2, 1)],
    ];
    const { grass, sand, rock, dirt, road, water } = GROUND;
    const natural = { grass, sand, rock, dirt, road, ...ZONED };
    const luma = (color: number) => channels(color).reduce((sum, c, i) => sum + c * [0.299, 0.587, 0.114][i], 0);
    /** Of the triangle that says most about the shape. */
    const brightness = (c: CornerHeights) => {
      const plan = planDiamondShading(c);
      return [plan.brightnessWest, plan.brightnessEast, plan.brightnessNorth, plan.brightnessSouth]
        .reduce((most, b) => (Math.abs(b - 1) > Math.abs(most - 1) ? b : most));
    };

    it.each(shapes)('%s: at least 6 percent lighter or darker than flat', (_, corners) => {
      for (const [name, color] of Object.entries(natural)) {
        const ratio = luma(shadeColor(color, brightness(corners))) / luma(color);
        expect(Math.max(ratio, 1 / ratio), name).toBeGreaterThanOrEqual(1.06);
      }
    });

    it.each(['autumn', 'winter'] as const)('shades them in %s in colours of its own, which are not those of water', (season) => {
      const { grass } = groundOf(season);
      const { shade, sun } = LOOKS[season].slope;
      const [dark, bright] = SLOPE.grass.strength;
      const far = (a: number, b: number) => Math.hypot(...channels(a).map((c, i) => c - channels(b)[i]));
      for (const [name, corners] of shapes) {
        const light = brightness(corners);
        const drawn = light < 1 ? over(shade, (1 - light) * dark, grass) : over(sun, (light - 1) * bright, grass);
        if (light < 1) expect(luma(grass) / luma(drawn), name).toBeGreaterThanOrEqual(1.06);
        // Snow in the sun cannot be much lighter than snow: it is cream instead.
        expect(far(drawn, grass), name).toBeGreaterThan(15);
        expect(far(drawn, water), name).toBeGreaterThan(60);
      }
    });

    it('lights the west and south slopes and shades the north and east ones, each by its own amount', () => {
      const [west, south, north, east] = shapes.map(([, corners]) => brightness(corners));
      expect(west / south).toBeGreaterThan(1.01);
      expect(south).toBeGreaterThan(1.06);
      expect(north).toBeLessThan(1 / 1.06);
      expect(north / east).toBeGreaterThan(1.05);
    });

    it('shades a corner that falls away from the viewer, a strip too thin to read as a lit slope', () => {
      expect(planDiamondShading(ch(1, 2, 2, 2)).brightnessNorth).toBeLessThan(1 / 1.06);
      expect(planDiamondShading(ch(1, 1, 2, 1)).brightnessSouth).toBeLessThan(1 / 1.06);
    });

    it.each(shapes)('%s: keeps the hue of its ground, so that it cannot pass for water or a zone', (_, corners) => {
      const hue = (color: number) => channels(color).map((c, _, all) => c / (all[0] + all[1] + all[2]));
      const apart = (a: number, b: number) => Math.hypot(...hue(a).map((c, i) => c - hue(b)[i]));
      for (const [name, color] of Object.entries(natural)) {
        const shaded = shadeColor(color, brightness(corners));
        for (const [other, flat] of Object.entries({ ...natural, water })) {
          if (other !== name) expect(apart(shaded, color), `${name} and ${other}`).toBeLessThan(apart(shaded, flat));
        }
      }
    });
  });
});
