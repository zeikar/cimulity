/** Draws the jetties of homes at the water, see jetties.ts, among the buildings. All of one look share a drawing. */

import { Graphics, type Container, type GraphicsContext } from 'pixi.js';
import { SEA_LEVEL } from '../core/Terrain';
import { coreOf, turnOf, type CityView } from './cityView';
import type { DepthOrder } from './depthOrder';
import { tileToScreenWithHeight } from './IsoTransform';
import { jettiesOf, jettyShapes, landingsOf, type Jetty } from './jetties';
import { destroySharing, paintFaces } from './visuals/polygon/paintKit';

export class JettyRenderer {
  private drawn: Graphics[] = [];
  private landings: Jetty[] = [];
  private terrainRevision = -1;
  private readonly looks = new Map<string, GraphicsContext>();
  /** Everything that the drawings depend on. */
  private key = '';

  constructor(private readonly buildingContainer: Container) {}

  /** Call it once the draw order of the frame is known. `hidden`: a data view is on. */
  render(city: CityView, depth: DepthOrder, hidden: boolean): void {
    const turn = turnOf(city);
    const core = coreOf(city);
    const terrainRevision = core.getTerrainRevision();
    const key = hidden ? 'hidden' : [turn.direction, depth.revision, terrainRevision, core.getRails().revision].join();
    if (key === this.key) return;
    this.key = key;
    this.clear();
    if (hidden) return;
    if (terrainRevision !== this.terrainRevision) {
      this.landings = landingsOf(core);
      this.terrainRevision = terrainRevision;
    }
    for (const { x, y, way, boat } of jettiesOf(core, this.landings)) {
      const tile = turn.tile({ x, y });
      const graphics = this.buildingContainer.addChild(new Graphics(this.lookOf(turn.way(way), boat)));
      graphics.position.copyFrom(tileToScreenWithHeight(tile, SEA_LEVEL));
      graphics.zIndex = depth.zIndexAt(tile.x, tile.y);
      this.drawn.push(graphics);
    }
  }

  private lookOf(way: { x: number; y: number }, boat: number): GraphicsContext {
    const key = [way.x, way.y, boat].join();
    let look = this.looks.get(key);
    if (!look) this.looks.set(key, (look = paintFaces({ shapes: jettyShapes(way, boat) })));
    return look;
  }

  private clear(): void {
    for (const graphics of this.drawn) destroySharing(graphics);
    this.drawn = [];
  }

  destroy(): void {
    this.clear();
    for (const look of this.looks.values()) look.destroy();
    this.looks.clear();
    // buildingContainer is owned by PixiApp.
  }
}
