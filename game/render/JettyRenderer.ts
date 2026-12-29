/** Draws the jetties of homes at the water, see jetties.ts, among the buildings. All of one look share a drawing. */

import { Graphics, type Container, type GraphicsContext } from 'pixi.js';
import { SEA_LEVEL } from '../core/Terrain';
import { coreOf, turnOf, type CityView } from './cityView';
import type { DepthOrder } from './depthOrder';
import { tileToScreenWithHeight } from './IsoTransform';
import { beforeIce } from './life/boatTrips';
import { jettiesOf, jettyShapes, landingsOf, type Jetty } from './jetties';
import { destroySharing, paintFaces } from './visuals/polygon/paintKit';

export class JettyRenderer {
  private drawn: Graphics[] = [];
  /** Those of `drawn` that are ashore in winter. */
  private boats: Graphics[] = [];
  private landings: Jetty[] = [];
  private terrainRevision = -1;
  private readonly looks = new Map<string, { contexts: [pier: GraphicsContext, boat: GraphicsContext]; isBehind: boolean }>();
  /** Everything that the drawings depend on. */
  private key = '';

  constructor(private readonly buildingContainer: Container) {}

  /** Call it once the draw order of the frame is known. `hidden`: a data view is on. `snow`: how much of the winter is there. */
  render(city: CityView, depth: DepthOrder, hidden: boolean, snow: number): void {
    this.place(city, depth, hidden);
    for (const boat of this.boats) {
      boat.alpha = beforeIce(snow);
      boat.visible = boat.alpha > 0;
    }
  }

  private place(city: CityView, depth: DepthOrder, hidden: boolean): void {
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
      const { contexts, isBehind } = this.lookOf(turn.way(way), boat);
      const [pier, rowing] = contexts.map((context) => new Graphics(context));
      const both = isBehind ? [rowing, pier] : [pier, rowing];
      for (const graphics of both) {
        this.buildingContainer.addChild(graphics);
        graphics.position.copyFrom(tileToScreenWithHeight(tile, SEA_LEVEL));
        graphics.zIndex = depth.zIndexAt(tile.x, tile.y);
      }
      this.drawn.push(...both);
      this.boats.push(rowing);
    }
  }

  private lookOf(way: { x: number; y: number }, boat: number) {
    const key = [way.x, way.y, boat].join();
    let look = this.looks.get(key);
    if (!look) {
      const { pier, rowing, isBehind } = jettyShapes(way, boat);
      this.looks.set(key, (look = { contexts: [paintFaces({ shapes: pier }), paintFaces({ shapes: rowing })], isBehind }));
    }
    return look;
  }

  private clear(): void {
    for (const graphics of this.drawn) destroySharing(graphics);
    this.drawn = [];
    this.boats = [];
  }

  destroy(): void {
    this.clear();
    for (const look of this.looks.values()) for (const context of look.contexts) context.destroy();
    this.looks.clear();
    // buildingContainer is owned by PixiApp.
  }
}
