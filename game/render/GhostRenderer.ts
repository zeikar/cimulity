/**
 * The buildings that a click would put up, half clear on the previewed area: in the look they will have, or in red where nothing would
 * be built. They are only a picture: nothing can point at them, and nothing makes way for them.
 */

import { AlphaFilter, Graphics, type Container, type Sprite } from 'pixi.js';
import { tileVertices } from '../core/Terrain';
import { coreOf, turnOf, type CityView } from './cityView';
import type { DecorationRenderer } from './DecorationRenderer';
import { tileToScreenWithHeight } from './IsoTransform';
import { REJECT_COLOR, type DragPreviewInput } from './SelectionRenderer';
import { baseOf, ghostsOf } from './structureLook';
import type { StructureRenderer } from './StructureRenderer';
import { destroySharing } from './visuals/polygon/paintKit';
import { times } from './visuals/style/daylight';

/** Clear enough for the ground, the outline of the area and the stripes of a refusal to show, and no more, or a pale building is lost on snow and at night. */
const CLEARNESS = 0.7;

export class GhostRenderer {
  /** On all of them together: with an opacity of its own every wall would show the ones behind it. PixiApp sets its antialiasing. */
  readonly filter = new AlphaFilter({ alpha: CLEARNESS, resolution: 'inherit' });
  private bodies: Graphics[] = [];
  private trees: Sprite[] = [];
  /** Everything that the drawing depends on. */
  private drawnFor: readonly unknown[] = [];

  /** `container`: that of SelectionRenderer, which also destroys it. */
  constructor(
    private readonly container: Container,
    private readonly structures: StructureRenderer,
    private readonly decorations: DecorationRenderer,
  ) {
    container.filters = [this.filter];
  }

  /** `revision`: of the city, whose roads and parks the look depends on. `light`: that of the ground. */
  render(world: CityView, preview: DragPreviewInput, revision: number, low: boolean, light: number): void {
    const drawnFor = [world, preview, revision, world.getTerrainRevision(), low, light];
    if (drawnFor.every((value, i) => value === this.drawnFor[i])) return;
    this.drawnFor = drawnFor;
    this.clear();
    if (preview.buildings === null) return;
    const { refused } = preview.buildings;
    const turn = turnOf(world);
    const terrain = coreOf(world).getTerrain();
    const planned = new Map(preview.ground.map(({ vx, vy, height }) => [`${vx},${vy}`, height]));
    for (const ghost of ghostsOf(world, preview.buildings)) {
      const { x, y } = turn.coreTile(ghost.anchor);
      const corners = tileVertices(x, y).map(([vx, vy]) => planned.get(`${vx},${vy}`) ?? terrain.getVertexHeight(vx, vy));
      // The highest one, as in Terrain.getRenderHeight.
      const at = tileToScreenWithHeight(ghost.anchor, baseOf(ghost.type, Math.max(...corners)));
      const body = new Graphics(this.structures.ghostFaces(ghost, low, refused));
      body.position.copyFrom(at);
      this.bodies.push(body);
      if (!ghost.park) continue;
      for (const tree of this.decorations.parkSprites(ghost.id, ghost.park, turn, refused ? times(REJECT_COLOR, light) : null)) {
        tree.position.set(at.x + tree.x, at.y + tree.y);
        this.trees.push(tree);
      }
    }
    // What is farther down the screen stands in front.
    this.trees.sort((a, b) => a.y - b.y);
    if (this.bodies.length > 0) this.container.addChild(...this.bodies, ...this.trees);
  }

  private clear(): void {
    for (const body of this.bodies) destroySharing(body);
    for (const tree of this.trees) tree.destroy();
    this.bodies = [];
    this.trees = [];
  }

  destroy(): void {
    this.clear();
  }
}
