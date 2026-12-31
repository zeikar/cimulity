import { GraphicsContext, Texture, type ConvertedFillStyle, type Graphics } from 'pixi.js';
import { CONTACT, OUTLINE_ALPHA, SHADOW_COLOR, SHADOW_LAYERS, ink } from '../style/tone';
import { times } from '../style/daylight';
import { footprints, shadowPolygons } from './cubeDropShadow';
import type { Point } from './massingGeometry';
import type { BuildingKit, Mass, Shape } from './buildingKit';
import { boxed, boxesMeet, type Boxed } from './streetFront';
import { MITER_LIMIT, OUTLINE_PX } from '@/game/render/buildingPick';
import { greyOf } from '@/game/render/dataViewColors';
import { byLamp, inDaylight, inSnow, isOverlay, onLowBlock, onOpenWater, summerFill, unlit, type LowBlock } from './lightPicture';

/** Shadows lie on the ground, below every building in the same container. */
export const SHADOW_Z = -1_000_000;

const flat = (points: ReadonlyArray<Point>) => points.flatMap(({ x, y }) => [x, y]);

/** So many fills back a shape looks for one of its look: a wall with its windows. */
const LOOK_BACK = 12;
/** How much farther than its width a line reaches at a pointed corner. */
const MITER = 2.5;

const isAlike = (a: Shape, b: Shape): boolean =>
  !a.outline && !b.outline && a.color === b.color && a.line === b.line && a.lit === b.lit && a.lamp === b.lamp && a.snow === b.snow && a.afloat === b.afloat && a.glass === b.glass && (a.alpha ?? 1) === (b.alpha ?? 1) && isAway(a) === isAway(b);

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

/** Is it on a wall that faces away from the sun? The foot of those falls to the right on the screen, and only walls have two edges that are upright, or nearly so in a tower that tapers. */
export function isAway({ points, side }: { points: ReadonlyArray<Point>; side?: Shape['side'] }): boolean {
  if (side) return side === 'shade';
  let [upright, lowest, falls] = [0, -Infinity, 0];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const dx = q.x - p.x;
    if (Math.abs(dx) < 0.2 * Math.abs(q.y - p.y)) upright++;
    // The top of the end wall of a gable falls to both sides.
    else if (p.y + q.y > lowest) [lowest, falls] = [p.y + q.y, (q.y - p.y) / dx];
  });
  return upright >= 2 && falls > 0.05;
}

/** `whole`: what lies in one light on all sides, a park in that of the ground. */
export function paintFaces(kit: Pick<BuildingKit, 'shapes'>, whole?: 'park' | LowBlock): GraphicsContext {
  const ctx = new GraphicsContext();
  // Pixi stops batching a context at 200 vertices, and most buildings have more.
  ctx.batchMode = 'batch';
  for (const shapes of fillsOf(kit.shapes)) {
    const [{ color, line, outline, alpha = 1, lit, lamp, snow, afloat, glass, side }] = shapes;
    const light = (of: number) => (lit ? { color: of } : lamp !== undefined ? byLamp(of, lamp) : snow !== undefined ? inSnow(of, snow) : afloat ? onOpenWater(of) : whole === 'block' || whole === 'plate' ? onLowBlock(of, whole) : inDaylight(of, whole === 'park', isAway(shapes[0]), glass && side === 'sun'));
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

/** `seenOf`: the part of each piece that is seen, where higher ground lies before it. */
export function paintShadow(masses: ReadonlyArray<Mass>, seenOf: (piece: Point[]) => Point[] = (piece) => piece): GraphicsContext {
  const ctx = new GraphicsContext();
  ctx.batchMode = 'batch';
  if (masses.length === 0) return ctx;
  const lay = (pieces: Point[][], alpha: number) => {
    const seen = pieces.map(seenOf).filter((piece) => piece.length > 2);
    for (const piece of seen) ctx.poly(flat(piece));
    if (seen.length > 0) ctx.fill({ color: SHADOW_COLOR, alpha });
  };
  for (const { grow, alpha } of SHADOW_LAYERS) lay(shadowPolygons(masses, grow), alpha);
  lay(footprints(masses, CONTACT.grow), CONTACT.alpha);
  return ctx;
}
