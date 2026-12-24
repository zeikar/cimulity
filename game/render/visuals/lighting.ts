/**
 * World-space lighting primitives for terrain shading.
 *
 * Axes convention: +x east, +y south, +z up.
 * All vectors are immutable readonly tuples.
 * Pure math — zero Pixi dependencies.
 */

export type Vec3 = readonly [number, number, number];

// ---------------------------------------------------------------------------
// Vector math
// ---------------------------------------------------------------------------

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/**
 * Normalize v to unit length. Returns [0, 0, 1] for zero-length input
 * (lenient fallback for degenerate runtime normals, e.g. a colinear triangle).
 */
export function normalize(v: Vec3): Vec3 {
  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  if (len === 0) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Strict normalizer used only for module-level constants. Throws if v is the
 * zero vector so that a future contributor accidentally passing [0,0,0] fails
 * loudly rather than silently becoming a fake flat-up light.
 */
function normalizeStrict(v: Vec3, label: string): Vec3 {
  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  if (len === 0) throw new Error(`${label} cannot be the zero vector`);
  return [v[0] / len, v[1] / len, v[2] / len];
}

// ---------------------------------------------------------------------------
// Normal helpers
// ---------------------------------------------------------------------------

/**
 * Returns the unit normal of a triangle defined by three world-space points,
 * ALWAYS pointing in the +z half-space (the z-flip handles either winding
 * order).
 *
 * Scope: terrain TOP triangles whose surface normal is known to face up.
 * NOT suitable for vertical walls (whose true normal has z = 0 —
 * this helper would arbitrarily orient them).
 */
export function upwardTriangleNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const result = normalize(cross(sub(b, a), sub(c, a)));
  // normalize returns [0,0,1] for zero-length cross (degenerate triangle) —
  // that already satisfies z >= 0, so only negate when z is strictly negative.
  if (result[2] < 0) return [-result[0], -result[1], -result[2]];
  return result;
}

// ---------------------------------------------------------------------------
// Lighting constants
// ---------------------------------------------------------------------------

/**
 * World-space direction FROM the surface TOWARD the light source.
 *
 * Currently `(-1, 0, 1.0)` normalized: world **pure-west and above** — which iso-projects
 * to **screen ~10 o'clock** (visually "upper-left / NW on screen"). The deliberate `y = 0`
 * choice was a design decision: the screen-NW look matched user intuition better than the
 * earlier `[-1, -1, 1.5]` (true world-NW, projected to screen 12 o'clock).
 *
 * Drop-shadow direction derives from it via `shadowOffsetScreen()`. Slopes are lit from
 * SLOPE_LIGHT, close to it. Building walls use fixed factors (0.74 left, 1.0 right in
 * `buildingKit.ts`), so the brighter wall and the shadow both point right on screen.
 */
export const LIGHT_DIR_WORLD: Vec3 = normalizeStrict([-1, 0, 1.0], 'LIGHT_DIR_WORLD');

/**
 * World-Z-per-elevation-unit. Controls how steep slopes appear to the lighting model.
 *
 * Iso projection: a 1-tile horizontal span = `TILE_WIDTH = 64` screen px;
 * 1 elevation unit = `ELEVATION_HEIGHT = 12` screen px. Pure screen-aspect would be
 * `12 / 64 = 0.1875`, but that made shading too subtle to read as terrain depth.
 * Sweet spot tuned for "visible-but-soft slope shading": `0.4` treats a 1-unit
 * cardinal slope as ~22° to the lighting model (vs. ~10° true projected angle and
 * the original 45° that came from `LIGHTING_Z_SCALE = 1.0`).
 */
export const LIGHTING_Z_SCALE = 0.4;

/**
 * Where the light on slopes comes from on the map, as a unit vector [east, south]: an eighth of a
 * half turn to the south of LIGHT_DIR_WORLD. From exactly west it would leave the north and south
 * slopes as bright as flat ground; from here none of the eight directions a slope or a corner can
 * face is square to it.
 */
export const SLOPE_LIGHT: readonly [number, number] = [-Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)];

/** Brightness that a slope of 45 degrees (in the lighting model) towards the light gains, or loses away from it. */
export const SLOPE_CONTRAST = 0.55;

/** No darker than this, however steep: a hill is a soft swell in the meadow, not folded paper. */
export const DARKEST = 0.84;

/** No brighter than this: more would wash out the light colours of the ground, sand first. */
export const BRIGHTEST = 1.1;

/**
 * Stylized shadow-length scale, applied as a multiplier on the physically-derived
 * screen-space shadow vector. A physically-correct shadow under the current 45°-altitude
 * light would extend `~ z * TILE_WIDTH/2` pixels horizontally — too long for the
 * city-builder aesthetic. The default value (0.0825) gives a building of
 * height `h` px a shadow `h * 0.22` px wide (with `ELEVATION_HEIGHT=12`).
 */
export const SHADOW_LENGTH_SCALE = 0.0825;

// ---------------------------------------------------------------------------
// Shading
// ---------------------------------------------------------------------------

/**
 * Brightness of a terrain top triangle with this normal: 1 on flat ground, more on a slope that
 * faces the light and less on one that faces away, by its steepness.
 */
export function faceBrightness([nx, ny, nz]: Vec3): number {
  const towardsLight = (nx * SLOPE_LIGHT[0] + ny * SLOPE_LIGHT[1]) / nz;
  // Ground that falls to the north-west, away from the viewer, is a strip a few pixels high on the
  // screen: lit it would look like a scratch, dark it looks like the crease behind a ridge.
  const lit = nx < 0 && ny < 0 ? -Math.abs(towardsLight) : towardsLight;
  return Math.min(BRIGHTEST, Math.max(DARKEST, 1 + SLOPE_CONTRAST * lit));
}

/** How much of the darkness of a slope each of red, green and blue takes, as powers of its brightness. */
export type ShadeHue = readonly [number, number, number];
export const NEUTRAL_SHADE: ShadeHue = [0.95, 1, 0.9];
export const SAND_SHADE: ShadeHue = [0.62, 0.9, 1.1];

/** The colour of ground on a slope in the shade. Brightness above 1 leaves it as it is. */
export function slopeTint(color: number, brightness: number, hue: ShadeHue): number {
  if (brightness >= 1) return color;
  return [16, 8, 0].reduce((sum, shift, i) => sum | (Math.round(((color >> shift) & 255) * brightness ** hue[i]) << shift), 0);
}

// ---------------------------------------------------------------------------
// Shadow projection
// ---------------------------------------------------------------------------

// Iso projection constants — duplicated here (vs imported from IsoTransform) so this
// module stays import-free. These two values are part of the iso convention and won't
// change without a renderer-wide redesign.
const ISO_HALF_W = 32; // TILE_WIDTH / 2
const ISO_HALF_H = 16; // TILE_HEIGHT / 2

/**
 * Screen-space shadow offset for a point at world height `z`, projected onto the
 * `z = 0` ground plane along the LIGHT_DIR_WORLD direction. Direction is physically
 * derived from the light vector; length is stylized via SHADOW_LENGTH_SCALE so the
 * shadow stays visually subtle (a 45°-altitude light would otherwise produce shadows
 * roughly 12× longer than the city-builder aesthetic calls for).
 *
 * For the current light (-1, 0, 1)/√2 this returns `(z·32, z·16) · 0.0825 ≈ (2.64z, 1.32z)`
 * pixels south-east.
 *
 * Returns `{dx: 0, dy: 0}` for non-positive z (a ground-level point casts no offset).
 */
export function shadowOffsetScreen(z: number): { dx: number; dy: number } {
  if (z <= 0) return { dx: 0, dy: 0 };
  const wx = (-LIGHT_DIR_WORLD[0] * z) / LIGHT_DIR_WORLD[2];
  const wy = (-LIGHT_DIR_WORLD[1] * z) / LIGHT_DIR_WORLD[2];
  return {
    dx: (wx - wy) * ISO_HALF_W * SHADOW_LENGTH_SCALE,
    dy: (wx + wy) * ISO_HALF_H * SHADOW_LENGTH_SCALE,
  };
}
