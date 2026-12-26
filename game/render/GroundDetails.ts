/**
 * Tufts of grass on slopes. They lie over the finished ground, because they reach from one tile into the next, and are gone where
 * the map is small. One Graphics for all in view.
 */

import { Graphics, type Container } from 'pixi.js';
import { TileType } from '../core/Tile';
import type { ScreenCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { endlessHeights } from './terrain/tileCornerHeights';
import { tileToScreenWithHeight } from './IsoTransform';
import { clamp01 } from './life/quadWriter';
import { boundsKey, iterateVisibleTiles, type VisibleTileBounds } from './viewportCulling';
import type { TilePoint } from './roadSurface';
import { groundPaint } from './visuals/polygon/lightPicture';
import { isShore, rockParts, type VertexHeight } from './visuals/polygon/shoreLine';
import { slopeTufts } from './visuals/polygon/slopeShade';
import { TUFT } from './visuals/style/groundColors';

/** Tufts in rows on a small map look like contour lines. */
const TUFT_FADE = [0.6, 0.75] as const;

export class GroundDetails {
  private readonly tufts = new Graphics();
  private last = '';

  constructor(ground: Container) {
    // Above every tile; nothing else that stands on the ground lies where they are.
    this.tufts.zIndex = Number.MAX_SAFE_INTEGER;
    ground.addChild(this.tufts);
  }

  /** `revision` counts the changes of roads, structures and terrain. */
  render(world: CityView, revision: number, bounds: VisibleTileBounds['terrain'], zoom: number): void {
    const tuftAlpha = clamp01((zoom - TUFT_FADE[0]) / (TUFT_FADE[1] - TUFT_FADE[0]));
    this.tufts.alpha = tuftAlpha;
    this.tufts.visible = tuftAlpha > 0;
    const now = [revision, world.getTerrainRevision(), boundsKey(bounds), tuftAlpha > 0].join();
    if (now === this.last) return;
    this.last = now;
    this.tufts.clear();
    // Pixi stops batching a context at 200 points.
    this.tufts.context.batchMode = 'batch';
    if (tuftAlpha === 0) return;

    const map = world.getMap();
    const turn = turnOf(world);
    const heightAt = endlessHeights(world.getTerrain());
    const coreHeightAt = endlessHeights(coreOf(world).getTerrain());
    for (const { x, y } of iterateVisibleTiles(bounds)) {
      if (map.getTile(x, y)?.type !== TileType.GRASS) continue;
      const height: VertexHeight = (dx, dy) => heightAt(x + dx, y + dy);
      const onTile = ([u, v]: TilePoint): ScreenCoord =>
        tileToScreenWithHeight({ x: x + u, y: y + v }, (height(0, 0) * (1 - u) + height(1, 0) * u) * (1 - v) + (height(0, 1) * (1 - u) + height(1, 1) * u) * v);
      const core = turn.coreTile({ x, y });
      const tufts = slopeTufts(core.x, core.y, (dx, dy) => coreHeightAt(core.x + dx, core.y + dy));
      if (tufts.length === 0 || world.getStructureMap().getStructureAt(x, y) !== null || isShore(height) || rockParts(height).length > 0) continue;
      for (const [u, v] of tufts) {
        const place = turn.point({ x: core.x + u, y: core.y + v });
        const at = onTile([place.x - x, place.y - y]);
        this.tufts.poly(TUFT.shape.flatMap(([dx, dy]) => [at.x + dx, at.y + dy])).fill(groundPaint(TUFT.color));
      }
    }
  }

  destroy(): void {
    this.tufts.destroy();
  }
}
