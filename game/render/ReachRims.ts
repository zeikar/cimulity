/**
 * A line round every building that gains or suffers from the one in hand. A tint alone does not tell: the glass of offices has
 * nearly the same blue. Like BuildingOutline it lies just behind its building, but thinner, and buildings of one look share it.
 */

import { Graphics, GraphicsContext, type Container } from 'pixi.js';
import type { Drawn } from './BuildingOutline';
import { OUTLINE_PX, type DrawnShape, type Silhouette } from './buildingPick';
import { destroySharing } from './visuals/polygon/paintKit';

/** Bottom one first: how far each line reaches beyond the building, in px. */
const EDGE = { color: 0xffffff, reach: 3.4 } as const;
const LINE_REACH = 2.3;
/** The width follows the zoom in steps, because every step draws all of them again. */
const SCALE_STEP = 0.5;

/** Windows and other small parts lie inside the silhouette. */
function isOuter({ points, line, outline, alpha = 1 }: DrawnShape): boolean {
  if (outline) return true;
  if (line !== undefined) return alpha > 0.5;
  const size = (of: (p: { x: number; y: number }) => number) => Math.max(...points.map(of)) - Math.min(...points.map(of));
  return size((p) => p.x) >= 9 && size((p) => p.y) >= 6;
}

export class ReachRims {
  private readonly shown = new Map<number, Graphics>();
  private readonly contexts = new Map<Silhouette, GraphicsContext>();
  private style = '';

  constructor(private readonly buildingContainer: Container) {}

  /** Call it in every frame, after the buildings. `drawn` is null for a building out of view. */
  render(ids: ReadonlySet<number>, color: number, drawn: (id: number) => Drawn | null, lineScale: number): void {
    const scale = Math.round(lineScale / SCALE_STEP) * SCALE_STEP;
    if (`${color} ${scale}` !== this.style) {
      this.clear();
      this.style = `${color} ${scale}`;
    }
    for (const [id, gfx] of this.shown) {
      if (ids.has(id)) continue;
      destroySharing(gfx);
      this.shown.delete(id);
    }
    for (const id of ids) {
      const look = drawn(id);
      let gfx = this.shown.get(id);
      // Behind a building that one can see through, the lines of all its faces would show.
      if (look === null || look.standIn !== null || look.body.alpha < 1) {
        if (gfx) gfx.visible = false;
        continue;
      }
      const context = this.contextOf(look.silhouette, color, scale);
      if (gfx === undefined) {
        gfx = this.buildingContainer.addChild(new Graphics(context));
        this.shown.set(id, gfx);
      }
      if (gfx.context !== context) gfx.context = context;
      gfx.visible = true;
      gfx.position.copyFrom(look.body.position);
      gfx.origin.copyFrom(look.body.origin);
      gfx.scale.copyFrom(look.body.scale);
      // The outline of the selected building, at a quarter step, lies over it.
      gfx.zIndex = look.body.zIndex - 0.3;
    }
  }

  private contextOf(silhouette: Silhouette, color: number, scale: number): GraphicsContext {
    let context = this.contexts.get(silhouette);
    if (context === undefined) {
      context = new GraphicsContext();
      context.batchMode = 'batch';
      const shapes = silhouette.shapes.filter(isOuter);
      for (const { color: paint, reach } of [EDGE, { color, reach: LINE_REACH }]) {
        for (const { points, line, outline } of shapes) {
          context.poly([...points], line === undefined).stroke({ color: paint, width: (line ?? (outline ? OUTLINE_PX : 0)) + 2 * reach * scale, join: 'round', cap: 'round' });
        }
      }
      this.contexts.set(silhouette, context);
    }
    return context;
  }

  clear(): void {
    for (const gfx of this.shown.values()) destroySharing(gfx);
    this.shown.clear();
    for (const context of this.contexts.values()) context.destroy();
    this.contexts.clear();
  }
}
