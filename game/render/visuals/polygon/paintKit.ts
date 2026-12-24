import { GraphicsContext, type Graphics } from 'pixi.js';
import { OUTLINE_ALPHA, SHADOW_COLOR, SHADOW_LAYERS, ink } from '../style/tone';
import { shadowPolygons } from './cubeDropShadow';
import type { Point } from './massingGeometry';
import type { BuildingKit, Mass, Shape } from './buildingKit';
import { boxed, boxesMeet, type Boxed } from './streetFront';
import { MITER_LIMIT, OUTLINE_PX } from '@/game/render/buildingPick';
import { greyOf } from '@/game/render/dataViewColors';

/** Shadows lie on the ground, below every building in the same container. */
export const SHADOW_Z = -1_000_000;

const flat = (points: ReadonlyArray<Point>) => points.flatMap(({ x, y }) => [x, y]);

/** So many fills back a shape looks for one of its look: a wall with its windows. */
const LOOK_BACK = 12;
/** How much farther than its width a line reaches at a pointed corner. */
const MITER = 2.5;

const isAlike = (a: Shape, b: Shape): boolean =>
  !a.outline && !b.outline && a.color === b.color && a.line === b.line && (a.alpha ?? 1) === (b.alpha ?? 1);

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

/** `light`: what it makes of the colours without a light of their own; none is needed by day. */
export function paintFaces(kit: Pick<BuildingKit, 'shapes'>, light?: (color: number) => number): GraphicsContext {
  const ctx = new GraphicsContext();
  // Pixi stops batching a context at 200 vertices, and most buildings have more.
  ctx.batchMode = 'batch';
  const inLight = light ? kit.shapes.map((shape) => (shape.lit ? shape : { ...shape, color: light(shape.color) })) : kit.shapes;
  for (const shapes of fillsOf(inLight)) {
    const [{ color, line, outline, alpha = 1 }] = shapes;
    for (const { points } of shapes) ctx.poly(flat(points), line === undefined);
    if (line !== undefined) {
      ctx.stroke({ color, width: line, alpha, miterLimit: MITER_LIMIT });
      continue;
    }
    ctx.fill({ color, alpha });
    if (outline) ctx.stroke({ color: ink(color), width: OUTLINE_PX, alpha: OUTLINE_ALPHA, miterLimit: MITER_LIMIT });
  }
  return ctx;
}

/** `destroy` alone leaves Pixi's listeners on the shared context, which then keeps the Graphics in memory. */
export function destroySharing(graphics: Graphics): void {
  graphics.context = new GraphicsContext();
  graphics.destroy();
}

/** The same drawing in other colours. */
export function recolored(context: GraphicsContext, change: (color: number) => number): GraphicsContext {
  const copy = context.clone();
  for (const [i, instruction] of copy.instructions.entries()) {
    if (instruction.action === 'texture') continue;
    const { data } = instruction;
    // The clone shares the styles with the original.
    copy.instructions[i] = { ...instruction, data: { ...data, style: { ...data.style, color: change(data.style.color) } } } as typeof instruction;
  }
  return copy;
}

/** Without its colours, for a data view to tint. */
export const greyContext = (context: GraphicsContext): GraphicsContext => recolored(context, greyOf);

export function paintShadow(masses: ReadonlyArray<Mass>): GraphicsContext {
  const ctx = new GraphicsContext();
  ctx.batchMode = 'batch';
  if (masses.length === 0) return ctx;
  for (const { grow, alpha } of SHADOW_LAYERS) {
    for (const polygon of shadowPolygons(masses, grow)) ctx.poly(flat(polygon));
    ctx.fill({ color: SHADOW_COLOR, alpha });
  }
  return ctx;
}
