/**
 * A line round every building that gains or suffers from the one in hand. A tint alone does not tell: the glass of offices has
 * nearly the same blue. Like BuildingOutline it lies just behind its building, but thinner, and buildings of one look share it.
 * A water tower can reach the whole city, so only what is in view has a line, and that goes once round the building.
 */

import { Graphics, GraphicsContext, type Container } from 'pixi.js';
import type { ScreenCoord } from '../types/coordinates';
import type { Drawn } from './BuildingOutline';
import { OUTLINE_PX, type DrawnShape, type Silhouette } from './buildingPick';
import { silhouetteContours } from './silhouetteContour';
import { destroySharing } from './visuals/polygon/paintKit';

/** Bottom one first: how far each line reaches beyond the building, in px. */
const EDGE = { color: 0xffffff, reach: 3.4 } as const;
const LINE_REACH = 2.3;
/** Far out this one alone: over a thousand buildings can be in view, and two lines round each cost time and hide small buildings behind. */
const FAR_EDGE = { color: 0xffffff, reach: 1.3 } as const;
const FAR_SCALE = 4;

interface Rim {
  readonly contours: ScreenCoord[][];
  readonly context: GraphicsContext;
}

/** Windows and other small parts lie inside the silhouette. */
function isOuter({ points, line, outline, alpha = 1 }: DrawnShape): boolean {
  if (outline) return true;
  if (line !== undefined) return alpha > 0.5;
  const size = (of: (p: ScreenCoord) => number) => Math.max(...points.map(of)) - Math.min(...points.map(of));
  return size((p) => p.x) >= 9 && size((p) => p.y) >= 6;
}

function draw(contours: ScreenCoord[][], color: number, scale: number): Rim {
  const context = new GraphicsContext();
  context.batchMode = 'batch';
  for (const { color: paint, reach } of scale >= FAR_SCALE ? [FAR_EDGE] : [EDGE, { color, reach: LINE_REACH }]) {
    for (const contour of contours) context.poly(contour);
    context.stroke({ color: paint, width: OUTLINE_PX + 2 * reach * scale, miterLimit: 2 });
  }
  return { contours, context };
}

export class ReachRims {
  private readonly shown = new Map<number, Graphics>();
  /** Of the looks that are shown. */
  private rims = new Map<Silhouette, Rim>();
  private style = '';

  constructor(private readonly buildingContainer: Container) {}

  /** Call it in every frame, after the buildings. `drawn` is null for a building out of view. */
  render(ids: ReadonlySet<number>, color: number, drawn: (id: number) => Drawn | null, lineScale: number): void {
    // The width follows the zoom in three steps, because every step draws all of them again.
    const scale = 2 ** Math.round(Math.log2(lineScale));
    const sameStyle = `${color} ${scale}` === this.style;
    this.style = `${color} ${scale}`;
    const old = this.rims;
    this.rims = new Map();
    for (const id of this.shown.keys()) if (!ids.has(id)) this.remove(id);
    for (const id of ids) {
      const look = drawn(id);
      if (look === null) {
        this.remove(id);
        continue;
      }
      const { silhouette, body, standIn } = look;
      let rim = this.rims.get(silhouette);
      if (rim === undefined) {
        const before = old.get(silhouette);
        rim = before && sameStyle ? before : draw(before?.contours ?? silhouetteContours(silhouette.shapes.filter(isOuter)), color, scale);
        this.rims.set(silhouette, rim);
      }
      let gfx = this.shown.get(id);
      if (gfx === undefined) {
        gfx = this.buildingContainer.addChild(new Graphics(rim.context));
        this.shown.set(id, gfx);
      }
      if (gfx.context !== rim.context) gfx.context = rim.context;
      // Behind a building that one can see through, it would lie over what is seen there.
      gfx.visible = standIn === null && body.alpha === 1;
      gfx.position.copyFrom(body.position);
      gfx.origin.copyFrom(body.origin);
      gfx.scale.copyFrom(body.scale);
      // The outline of the selected building, at a quarter step, lies over it.
      gfx.zIndex = body.zIndex - 0.3;
    }
    for (const [silhouette, rim] of old) if (this.rims.get(silhouette) !== rim) rim.context.destroy();
  }

  private remove(id: number): void {
    const gfx = this.shown.get(id);
    if (gfx === undefined) return;
    destroySharing(gfx);
    this.shown.delete(id);
  }

  clear(): void {
    for (const id of this.shown.keys()) this.remove(id);
    for (const { context } of this.rims.values()) context.destroy();
    this.rims.clear();
  }
}
