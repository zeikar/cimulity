import { ELEVATION_HEIGHT } from '@/game/core';
import { shadowOffsetScreen } from '../lighting';
import type { Mass } from './buildingKit';
import { fracToLocal, massingBoxFaces, type Point } from './massingGeometry';

type CubeFaces = { top: Point[]; left: Point[]; right: Point[] };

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

/** The part of a convex polygon on one side of the line through a and b: `side` 1 is the inner side of a polygon with that edge, -1 the outer one. */
function clip(points: Point[], a: Point, b: Point, side: 1 | -1): Point[] {
  const distance = (p: Point) => {
    const d = side * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    // On the line, whatever the sums that led there left over.
    return Math.abs(d) < 1e-6 ? 0 : d;
  };
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length];
    const [dp, dq] = [distance(p), distance(q)];
    const crossing = dp * dq < 0 ? [{ x: p.x + ((q.x - p.x) * dp) / (dp - dq), y: p.y + ((q.y - p.y) * dp) / (dp - dq) }] : [];
    return dp >= 0 ? [p, ...crossing] : crossing;
  });
}

/** The part of a convex polygon inside another one, both clockwise on the screen. */
export const clipToConvex = (points: Point[], convex: readonly Point[]): Point[] =>
  convex.reduce((rest, a, i) => clip(rest, a, convex[(i + 1) % convex.length], 1), points);

/** The shadows as pieces that do not overlap: a tower that steps in has one per step, and where two lay on each other the ground would be black. */
export function apart(polygons: ReadonlyArray<Point[]>): Point[][] {
  return polygons.flatMap((polygon, i) => polygons.slice(0, i).reduce<Point[][]>((parts, other) => parts.flatMap((part) => {
    // Beside each other: every cut would only make more pieces.
    if (other.some((a, j) => clip(part, a, other[(j + 1) % other.length], 1).length < 3)) return [part];
    const pieces: Point[][] = [];
    let rest = part;
    other.forEach((a, j) => {
      const b = other[(j + 1) % other.length];
      pieces.push(clip(rest, a, b, -1));
      rest = clip(rest, a, b, 1);
    });
    return pieces.filter((piece) => piece.length > 2);
  }), [polygon]));
}

/** A building higher than this casts no longer shadow, so that a skyscraper does not darken the street behind the next one. */
const TALLEST_SHADOW_PX = 130;

/** A convex polygon made `px` wider all round. Pointed corners: round ones were most of the points of all shadows, and nobody sees them. */
function grown(points: Point[], px: number): Point[] {
  const ring = [{ x: px, y: 0 }, { x: 0, y: px / 2 }, { x: -px, y: 0 }, { x: 0, y: -px / 2 }];
  return convexHull(points.flatMap((p) => ring.map((d) => ({ x: p.x + d.x, y: p.y + d.y }))));
}

/** What a mass covers at a height. The corners of the rect round a silo or a round tower would stick out on its sunny side. Twelve points for a circle, one each at its left and right end: with more, those of a tower that steps in are cut into slivers. */
function outline({ rect, round }: Mass, z: number): Point[] {
  if (!round) return massingBoxFaces(rect, 0, z).top;
  const corners = [[rect.x1, rect.y1, -1, -1], [rect.x0, rect.y1, 1, -1], [rect.x0, rect.y0, 1, 1], [rect.x1, rect.y0, -1, 1]];
  return corners.flatMap(([x, y, inX, inY], corner) => [1, 3, 5].map((i) => {
    const angle = ((corner * 6 + i) * Math.PI) / 12;
    return fracToLocal(x + (inX + Math.cos(angle)) * round, y + (inY + Math.sin(angle)) * round, z);
  }));
}

export function shadowPolygons(masses: ReadonlyArray<Mass>, grow = 0): Point[][] {
  return apart(masses.map((mass) => {
    const top = Math.min(mass.top, TALLEST_SHADOW_PX);
    const shadow = cubeShadowPolygon({ ...massingBoxFaces(mass.rect, 0, top), top: outline(mass, top) });
    return grow > 0 ? grown(shadow, grow) : shadow;
  }));
}

/** The ground below the masses that stand on it and `grow` px round it, as pieces that do not overlap. */
export const footprints = (masses: ReadonlyArray<Mass>, grow: number): Point[][] =>
  apart(masses.filter(({ hangs }) => !hangs).map((mass) => grown(outline(mass, 0), grow)));

/** Is the ground at `spot` in the shadow of one of the masses? */
export function isShaded(masses: ReadonlyArray<Mass>, spot: Point): boolean {
  return masses.some((mass) => shadowPolygons([mass])[0].every((a, i, all) => {
    const b = all[(i + 1) % all.length];
    return (b.x - a.x) * (spot.y - a.y) - (b.y - a.y) * (spot.x - a.x) >= 0;
  }));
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
