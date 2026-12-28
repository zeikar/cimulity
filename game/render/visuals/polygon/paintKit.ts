import { GraphicsContext, Texture, type ConvertedFillStyle, type Graphics } from 'pixi.js';
import { CONTACT, OUTLINE_ALPHA, SHADOW_COLOR, SHADOW_LAYERS, ink } from '../style/tone';
import { times } from '../style/daylight';
import { footprints, shadowPolygons } from './cubeDropShadow';
import type { Point } from './massingGeometry';
import type { BuildingKit, Mass, Shape } from './buildingKit';
import { boxed, boxesMeet, type Boxed } from './streetFront';
import { MITER_LIMIT, OUTLINE_PX } from '@/game/render/buildingPick';
import { greyOf } from '@/game/render/dataViewColors';
import { byLamp, inDaylight, inSnow, isOverlay, summerFill, unlit } from './lightPicture';

/** Shadows lie on the ground, below every building in the same container. */
export const SHADOW_Z = -1_000_000;

const flat = (points: ReadonlyArray<Point>) => points.flatMap(({ x, y }) => [x, y]);

/** So many fills back a shape looks for one of its look: a wall with its windows. */
const LOOK_BACK = 12;
/** How much farther than its width a line reaches at a pointed corner. */
const MITER = 2.5;

const isAlike = (a: Shape, b: Shape): boolean =>
  !a.outline && !b.outline && a.color === b.color && a.line === b.line && a.lit === b.lit && a.lamp === b.lamp && a.snow === b.snow && (a.alpha ?? 1) === (b.alpha ?? 1);

/**
 * Shapes of one look share a fill or a stroke, because every one keeps more than a kilobyte in memory. One moves back to those
 * before it, like the lit windows of a wall, if it lies on nothing in between.
 */
function fillsOf(shapes: ReadonlyArray<Shape>): Shape[][] {
  const fills: Boxed[][] = [];
  for (const shape of shapes) {
    const own = boxed(shape);
    let found: Boxed[] | undefined;
    for (let i = fills.length - 1; i >= Math.max(0, fills.length - LOOK_BACK); i--) {
      if (isAlike(fills[i][0].shape, shape)) {
        found = fills[i];
        break;
      }
      if (fills[i].some((other) => boxesMeet(own, other, (own.reach + other.reach) * MITER))) break;
    }
    if (found) found.push(own);
    else fills.push([own]);
  }
  return fills.map((fill) => fill.map(({ shape }) => shape));
}

/** `onGround`: a park, all in the light of the ground. */
export function paintFaces(kit: Pick<BuildingKit, 'shapes'>, onGround = false): GraphicsContext {
  const ctx = new GraphicsContext();
  // Pixi stops batching a context at 200 vertices, and most buildings have more.
  ctx.batchMode = 'batch';
  for (const shapes of fillsOf(kit.shapes)) {
    const [{ color, line, outline, alpha = 1, lit, lamp, snow }] = shapes;
    const light = (of: number) => (lit ? { color: of } : lamp !== undefined ? byLamp(of, lamp) : snow !== undefined ? inSnow(of, snow) : inDaylight(of, onGround));
    for (const { points } of shapes) ctx.poly(flat(points), line === undefined);
    if (line !== undefined) {
      ctx.stroke({ ...light(color), width: line, alpha, miterLimit: MITER_LIMIT });
      continue;
    }
    ctx.fill({ ...light(color), alpha });
    if (outline) ctx.stroke({ ...light(ink(color)), width: OUTLINE_PX, alpha: OUTLINE_ALPHA, miterLimit: MITER_LIMIT });
  }
  return ctx;
}

/** `destroy` alone leaves Pixi's listeners on the shared context, which then keeps the Graphics in memory. */
export function destroySharing(graphics: Graphics): void {
  graphics.context = new GraphicsContext();
  graphics.destroy();
}

/** A copy with other fills and strokes, and without those for which `restyle` gives null. */
function restyled(context: GraphicsContext, restyle: (style: ConvertedFillStyle) => ConvertedFillStyle | null): GraphicsContext {
  // It shares the styles with the original, so none may be changed in place.
  const copy = context.clone();
  copy.instructions = copy.instructions.flatMap((instruction): GraphicsContext['instructions'] => {
    if (instruction.action === 'texture') return [instruction];
    const style = restyle(instruction.data.style);
    return style ? [{ ...instruction, data: { ...instruction.data, style } } as typeof instruction] : [];
  });
  return copy;
}

/** Without its colours, for a tint, and by day; with a `color`, in that one and still in the light of the day. */
export function greyContext(context: GraphicsContext, color?: number): GraphicsContext {
  const look = (of: number) => (color === undefined ? { color: greyOf(of), texture: Texture.WHITE, matrix: null } : { color: times(greyOf(of), color) });
  return restyled(context, (style) => {
    if (isOverlay(style)) return null;
    const summer = summerFill(style);
    return { ...summer, ...look(summer.color) };
  });
}

/** Without lamps, beacons and shining signs, but with snow in winter. */
export const unlitContext = (context: GraphicsContext): GraphicsContext => restyled(context, unlit);

export function paintShadow(masses: ReadonlyArray<Mass>): GraphicsContext {
  const ctx = new GraphicsContext();
  ctx.batchMode = 'batch';
  if (masses.length === 0) return ctx;
  for (const { grow, alpha } of SHADOW_LAYERS) {
    for (const polygon of shadowPolygons(masses, grow)) ctx.poly(flat(polygon));
    ctx.fill({ color: SHADOW_COLOR, alpha });
  }
  for (const polygon of footprints(masses, CONTACT.grow)) ctx.poly(flat(polygon));
  ctx.fill({ color: SHADOW_COLOR, alpha: CONTACT.alpha });
  return ctx;
}
