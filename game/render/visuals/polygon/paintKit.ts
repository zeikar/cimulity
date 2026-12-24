import { GraphicsContext, type Graphics } from 'pixi.js';
import { SHADOW_ALPHA, SHADOW_COLOR, cubeShadowPolygon } from './cubeDropShadow';
import { massingBoxFaces, type Point } from './massingGeometry';
import type { BuildingKit, Mass } from './buildingKit';
import { OUTLINE_PX } from '@/game/render/buildingPick';
import { greyOf } from '@/game/render/dataViewColors';

/** Shadows lie on the ground, below every building in the same container. */
export const SHADOW_Z = -1_000_000;

const flat = (points: ReadonlyArray<Point>) => points.flatMap(({ x, y }) => [x, y]);

export function paintFaces(kit: Pick<BuildingKit, 'shapes'>): GraphicsContext {
  const ctx = new GraphicsContext();
  // Pixi stops batching a context at 200 vertices, and most buildings have more.
  ctx.batchMode = 'batch';
  for (const { points, color, line, outline, alpha = 1 } of kit.shapes) {
    if (line !== undefined) {
      ctx.poly(flat(points), false).stroke({ color, width: line });
      continue;
    }
    ctx.poly(flat(points)).fill({ color, alpha });
    if (outline) ctx.stroke({ color: 0x000000, width: OUTLINE_PX, alpha: 0.5 });
  }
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
  for (const { rect, top } of masses) ctx.poly(flat(cubeShadowPolygon(massingBoxFaces(rect, 0, top))));
  return ctx.fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA });
}
