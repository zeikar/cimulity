import { GraphicsContext, type Graphics } from 'pixi.js';
import { OUTLINE_ALPHA, SHADOW_COLOR, SHADOW_LAYERS, ink } from '../style/tone';
import { shadowPolygons } from './cubeDropShadow';
import type { Point } from './massingGeometry';
import type { BuildingKit, Mass } from './buildingKit';
import { MITER_LIMIT, OUTLINE_PX } from '@/game/render/buildingPick';
import { greyOf } from '@/game/render/dataViewColors';

/** Shadows lie on the ground, below every building in the same container. */
export const SHADOW_Z = -1_000_000;

const flat = (points: ReadonlyArray<Point>) => points.flatMap(({ x, y }) => [x, y]);

export function paintFaces(kit: Pick<BuildingKit, 'shapes'>): GraphicsContext {
  const ctx = new GraphicsContext();
  // Pixi stops batching a context at 200 vertices, and most buildings have more.
  ctx.batchMode = 'batch';
  kit.shapes.forEach(({ points, color, line, outline, alpha = 1 }, i) => {
    ctx.poly(flat(points), line === undefined);
    // Shapes of one look that follow each other share a fill or a stroke: every one keeps more than a kilobyte in memory.
    const next = kit.shapes[i + 1];
    if (next && !outline && !next.outline && next.color === color && next.line === line && (next.alpha ?? 1) === alpha) return;
    if (line !== undefined) {
      ctx.stroke({ color, width: line, alpha, miterLimit: MITER_LIMIT });
      return;
    }
    ctx.fill({ color, alpha });
    if (outline) ctx.stroke({ color: ink(color), width: OUTLINE_PX, alpha: OUTLINE_ALPHA, miterLimit: MITER_LIMIT });
  });
  return ctx;
}

/** `destroy` alone leaves Pixi's listeners on the shared context, which then keeps the Graphics in memory. */
export function destroySharing(graphics: Graphics): void {
  graphics.context = new GraphicsContext();
  graphics.destroy();
}

/** The same drawing without its colours, for a data view to tint. */
export function greyContext(context: GraphicsContext): GraphicsContext {
  const grey = context.clone();
  for (const [i, instruction] of grey.instructions.entries()) {
    if (instruction.action === 'texture') continue;
    const { data } = instruction;
    // The clone shares the styles with the original.
    grey.instructions[i] = { ...instruction, data: { ...data, style: { ...data.style, color: greyOf(data.style.color) } } } as typeof instruction;
  }
  return grey;
}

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
