/** Draws who is on the beaches in summer, and snowmen there in winter, see beach.ts, among the buildings. All of one look share a drawing. */

import { Graphics, type Container, type GraphicsContext } from 'pixi.js';
import { SEA_LEVEL } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import { beachOpacity, beachPlaces, beachesOf, type BeachPlace, type BeachTime } from './beach';
import { beachShapes } from './beachShapes';
import { coreOf, turnOf, type CityView } from './cityView';
import type { DepthOrder } from './depthOrder';
import { tileToScreenWithHeight } from './IsoTransform';
import { destroySharing, paintFaces } from './visuals/polygon/paintKit';

export class BeachRenderer {
  private drawn: { scene: BeachPlace; graphics: Graphics }[] = [];
  private places: BeachPlace[] = [];
  private terrainRevision = -1;
  private readonly looks = new Map<string, GraphicsContext>();
  /** Everything that the drawings depend on. */
  private key = '';

  constructor(private readonly buildingContainer: Container) {}

  /** Call it once the draw order of the frame is known. `hidden`: a data view is on. `planned`: tiles of core under the preview of a tool, which nobody stands on. */
  render(city: CityView, depth: DepthOrder, hidden: boolean, now: BeachTime, planned: readonly TileCoord[]): void {
    this.place(city, depth, hidden || now.summer + now.winter === 0);
    for (const { scene, graphics } of this.drawn) {
      // Also on the tile ahead, where somebody may be in the water.
      const inTheWay = planned.some(({ x, y }) => (x === scene.x && y === scene.y) || (x === scene.x + scene.way.x && y === scene.y + scene.way.y));
      // Never by `visible`: Pixi would collect the whole stage again for each of them.
      graphics.alpha = inTheWay ? 0 : beachOpacity(scene, now);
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
      this.places = beachPlaces(core);
      this.terrainRevision = terrainRevision;
    }
    for (const scene of beachesOf(core, this.places)) {
      const tile = turn.tile(scene);
      const graphics = this.buildingContainer.addChild(new Graphics(this.lookOf(scene, turn.way(scene.way))));
      graphics.position.copyFrom(tileToScreenWithHeight(tile, SEA_LEVEL));
      graphics.zIndex = depth.zIndexAt(tile.x, tile.y);
      this.drawn.push({ scene, graphics });
    }
  }

  private lookOf({ kind, rise, paint }: BeachPlace, way: TileCoord): GraphicsContext {
    const key = [kind, rise, paint, way.x, way.y].join();
    let look = this.looks.get(key);
    // In the light of the ground, as the people in the streets.
    if (!look) this.looks.set(key, (look = paintFaces({ shapes: beachShapes(kind, way, rise, paint) }, 'park')));
    return look;
  }

  private clear(): void {
    for (const { graphics } of this.drawn) destroySharing(graphics);
    this.drawn = [];
  }

  destroy(): void {
    this.clear();
    for (const look of this.looks.values()) look.destroy();
    this.looks.clear();
    // buildingContainer is owned by PixiApp.
  }
}
