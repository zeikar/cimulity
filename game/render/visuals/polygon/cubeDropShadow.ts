import { ELEVATION_HEIGHT } from '@/game/core';
import { shadowOffsetScreen } from '../lighting';
import type { Point } from './massingGeometry';

type CubeFaces = { top: Point[]; left: Point[]; right: Point[] };

export const SHADOW_COLOR = 0x000000;

// Grounding cue — visible against light terrain but stays a soft drop shadow, not a hard black blob.
export const SHADOW_ALPHA = 0.35;

// Minimum on-screen shadow length (in screen-pixel magnitude along the light's projected
// direction) so even very low cubes still ground visually. Applied as a post-clamp on the
// height-derived offset from shadowOffsetScreen() — clamping the FULL VECTOR magnitude,
// not the X component alone, so the floor stays well-defined for any light direction
// (including a future pure-N/S world light whose screen-x projection would be zero).
export const SHADOW_MIN_LENGTH = 4;

/**
 * The ground the shadow sweeps: hull of the base and the base moved away from the light, so a
 * tall slim body stays joined to it.
 */
export function cubeShadowPolygon(faces: CubeFaces): Point[] {
  // left[1] = west top, left[2] = west base — lift = base.y − top.y.
  const mainLift = faces.left[2].y - faces.left[1].y;
  // Recover world-height from pixel lift. The shadow geometry is linear in z, so we
  // probe the light direction with z=1 once and scale by magnitude (not by dx alone)
  // so the MIN clamp stays correct even if a future light makes unit.dx zero.
  const z = mainLift / ELEVATION_HEIGHT;
  const unit = shadowOffsetScreen(1);
  const unitLen = Math.hypot(unit.dx, unit.dy);
  // unitLen is 0 only without a horizontal light: then there is no offset.
  const scale = unitLen === 0 ? 0 : Math.max(SHADOW_MIN_LENGTH, unitLen * z) / unitLen;
  const base = faces.top.map((p) => ({ x: p.x, y: p.y + mainLift }));
  const moved = base.map((p) => ({ x: p.x + unit.dx * scale, y: p.y + unit.dy * scale }));
  return convexHull([...base, ...moved]);
}

/** Andrew's monotone chain; collinear points are dropped. */
function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (ordered: Point[]): Point[] => {
    const chain: Point[] = [];
    for (const p of ordered) {
      while (chain.length >= 2) {
        const a = chain[chain.length - 2];
        const b = chain[chain.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 1e-9) break;
        chain.pop();
      }
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
