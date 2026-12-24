/**
 * Draws the scaffolding round what is being built, for every lift one drawing behind the building and one in front of it,
 * and in it what stood there before, until all of it is up.
 *
 * Lifts of one size share their drawings. A frame only moves and fades them, because hiding, adding or removing an object
 * makes Pixi collect the whole stage again.
 */

import { Graphics, type Container, type GraphicsContext } from 'pixi.js';
import type { DepthOrder } from '../depthOrder';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { destroySharing, paintFaces } from '../visuals/polygon/paintKit';
import { BUILT_LIGHT } from '../visuals/style/evening';
import type { Construction, Work } from './construction';
import { LIFT_PX, SCAFFOLD_UP, liftShapes, liftStands, type Lift } from './scaffold';

/** The ranks of buildings are whole numbers. The outline of one lies a quarter behind it, its dust a half in front. */
const BEHIND = -0.3;
const OLD = 0.1;
const IN_FRONT = 0.3;

/** A lift comes down on its place from so many px above it. */
const DROP_PX = 7;

interface Drawn {
  lifts: { lift: Lift; y: number; back: Graphics; front: Graphics }[];
  old: Graphics[];
  /** Height of all of it, in px. */
  top: number;
}

export class ScaffoldRenderer {
  /** By size. */
  private readonly drawings = new Map<string, { back: GraphicsContext; front: GraphicsContext }>();
  private readonly drawn = new Map<Work, Drawn>();

  constructor(private readonly buildingContainer: Container) {}

  /** Call it in every frame, once the buildings of the frame are known. */
  render(construction: Construction, depth: DepthOrder, evening = false): void {
    const works = new Set(construction.underWay());
    for (const [work, drawn] of this.drawn) if (!works.has(work)) this.remove(work, drawn);
    for (const work of works) {
      const { lifts, old, top } = this.drawn.get(work) ?? this.mount(work, evening ? BUILT_LIGHT : 0xffffff);
      const { x, y } = work.site.rect;
      const z = depth.zIndexAt(x, y);
      const t = construction.progress(work);
      for (const { lift, y: foot, back, front } of lifts) {
        const stands = liftStands(lift, top, t);
        back.y = front.y = foot - DROP_PX * (1 - stands);
        back.alpha = front.alpha = Math.min(1, 2 * stands);
        back.zIndex = z + BEHIND;
        front.zIndex = z + (lift.inside ? BEHIND : IN_FRONT);
      }
      for (const building of old) {
        building.alpha = t < SCAFFOLD_UP ? 1 : 0;
        building.zIndex = z + OLD;
      }
    }
  }

  /** The light does not change before all works are over. */
  private mount(work: Work, tint: number): Drawn {
    const { site: { at }, before } = work;
    const lifts = work.lifts.map((lift) => {
      const { x0, y0, x1, y1 } = lift.rect;
      const foot = fracToLocal(x0, y0, lift.z);
      const [x, y] = [at.x + foot.x, at.y + foot.y];
      const { back, front } = this.drawing(x1 - x0, y1 - y0);
      return { lift, y, back: new Graphics({ context: back, x, tint }), front: new Graphics({ context: front, x, tint }) };
    });
    // Back to front, because they share a place in the draw order.
    const old = [...before].sort(({ rect: a }, { rect: b }) => a.x + a.y - b.x - b.y)
      .flatMap(({ drawings, at: place }) => drawings.map((context) => new Graphics({ context, ...place })));
    for (const graphics of [...old, ...lifts.flatMap(({ back, front }) => [back, front])]) this.buildingContainer.addChild(graphics);
    const drawn = { lifts, old, top: LIFT_PX + Math.max(...work.lifts.map(({ z }) => z)) };
    this.drawn.set(work, drawn);
    return drawn;
  }

  private drawing(w: number, d: number): { back: GraphicsContext; front: GraphicsContext } {
    const key = `${w.toFixed(2)}x${d.toFixed(2)}`;
    let drawing = this.drawings.get(key);
    if (drawing === undefined) {
      const { back, front } = liftShapes(w, d);
      drawing = { back: paintFaces({ shapes: back }), front: paintFaces({ shapes: front }) };
      this.drawings.set(key, drawing);
    }
    return drawing;
  }

  private remove(work: Work, { lifts, old }: Drawn): void {
    for (const building of old) building.destroy({ context: true });
    for (const graphics of lifts.flatMap(({ back, front }) => [back, front])) destroySharing(graphics);
    this.drawn.delete(work);
  }

  destroy(): void {
    for (const [work, drawn] of this.drawn) this.remove(work, drawn);
    for (const { back, front } of this.drawings.values()) {
      back.destroy();
      front.destroy();
    }
    this.drawings.clear();
  }
}
