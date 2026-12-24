/**
 * A line round the silhouette of one building, for the one that is selected or under the pointer.
 *
 * It is the drawing of the building again, a little thicker and just behind it, so only the rim shows. Being among the
 * buildings, it is covered by those in front, as its own building is.
 */

import { Graphics, type Container } from 'pixi.js';
import { OUTLINE_PX, type Silhouette } from './buildingPick';

/** A building as it is drawn now. */
export interface Drawn {
  body: Container;
  silhouette: Silhouette;
  /** What is seen there at full height while one can see through `body`, which then hides no line behind it. */
  standIn: Silhouette | null;
}

/** Bottom one first: how far each line reaches beyond the building, in px. The dark one separates it from pale walls and bright grass. */
const EDGE = { color: 0x24323a, reach: 3.75 } as const;
const LINE_REACH = 2.5;

export class BuildingOutline {
  private readonly graphics = new Graphics({ label: 'outline' });
  private silhouette: Silhouette | null = null;
  private lineScale = 1;

  constructor(private readonly buildingContainer: Container, private readonly color: number) {}

  /** Call it in every frame, after the buildings: it follows growth, merging and the draw order. `lineScale` widens the line on a map zoomed out. */
  render(drawn: Drawn | null, lineScale: number): void {
    const { graphics } = this;
    // A tower that lets one see through does not hide the lines of all its faces, which would fill it with their colour.
    if (drawn === null || (drawn.standIn === null && drawn.body.alpha < 1)) {
      graphics.removeFromParent();
      return;
    }
    const { body, standIn } = drawn;
    const silhouette = standIn ?? drawn.silhouette;
    if (silhouette !== this.silhouette || lineScale !== this.lineScale) {
      this.silhouette = silhouette;
      this.lineScale = lineScale;
      graphics.clear();
      for (const { color, reach } of [EDGE, { color: this.color, reach: LINE_REACH }]) {
        for (const { points, line, outline } of silhouette.shapes) {
          const width = (line ?? (outline ? OUTLINE_PX : 0)) + 2 * reach * lineScale;
          graphics.poly([...points], line === undefined).stroke({ color, width, join: 'round', cap: 'round' });
        }
      }
    }
    graphics.position.copyFrom(body.position);
    graphics.origin.copyFrom(body.origin);
    if (standIn === null) graphics.scale.copyFrom(body.scale);
    else graphics.scale.set(1);
    // Ranks are whole numbers, and dust lies half a step in front of its building.
    graphics.zIndex = body.zIndex - 0.25;
    if (graphics.parent === null) this.buildingContainer.addChild(graphics);
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
