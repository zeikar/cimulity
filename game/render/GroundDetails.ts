/**
 * What lies over the finished ground, because it reaches from one tile into the next: the walls below roads along the water, and
 * tufts of grass on slopes, which are gone where the map is small. One Graphics each for all in view.
 */

import { Graphics, type Container } from 'pixi.js';
import { TileType } from '../core/Tile';
import type { ScreenCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { endlessHeights } from './terrain/tileCornerHeights';
import { tileToScreen, tileToScreenWithHeight } from './IsoTransform';
import { clamp01 } from './life/quadWriter';
import { boundsKey, iterateVisibleTiles, type VisibleTileBounds } from './viewportCulling';
import type { TilePoint } from './roadSurface';
import { groundPaint } from './visuals/polygon/lightPicture';
import { openWater, quaySides } from './visuals/polygon/roadDrawing';
import { isShore, rockParts, type VertexHeight } from './visuals/polygon/shoreLine';
import { slopeTufts } from './visuals/polygon/slopeShade';
import { QUAY, TUFT } from './visuals/style/groundColors';
import { LIGHT, inShade } from './visuals/style/tone';

/** Tufts in rows on a small map look like contour lines. */
const TUFT_FADE = [0.6, 0.75] as const;
/** Of the light stones on a wall, in tiles: about 2 px. */
const CAP = 0.065;
/** Where a wall meets the land it sinks into it over this part of the tile. */
const SINK = 0.24;
/** Px between a wall and the shadow on the water below it. */
const WET = 1.6;

export class GroundDetails {
  private readonly walls = new Graphics();
  private readonly tufts = new Graphics();
  private last = '';

  constructor(ground: Container) {
    // Above every tile; nothing else that stands on the ground lies where they are.
    this.walls.zIndex = this.tufts.zIndex = Number.MAX_SAFE_INTEGER;
    ground.addChild(this.walls, this.tufts);
  }

  /** `revision` counts the changes of roads, structures and terrain. */
  render(world: CityView, revision: number, bounds: VisibleTileBounds['terrain'], zoom: number): void {
    const tuftAlpha = clamp01((zoom - TUFT_FADE[0]) / (TUFT_FADE[1] - TUFT_FADE[0]));
    this.tufts.alpha = tuftAlpha;
    this.tufts.visible = tuftAlpha > 0;
    const now = [revision, world.getTerrainRevision(), boundsKey(bounds), tuftAlpha > 0].join();
    if (now === this.last) return;
    this.last = now;
    this.walls.clear();
    this.tufts.clear();
    // Pixi stops batching a context at 200 points.
    this.walls.context.batchMode = this.tufts.context.batchMode = 'batch';

    const map = world.getMap();
    const turn = turnOf(world);
    const heightAt = endlessHeights(world.getTerrain());
    const coreHeightAt = endlessHeights(coreOf(world).getTerrain());
    for (const { x, y } of iterateVisibleTiles(bounds)) {
      const type = map.getTile(x, y)?.type;
      if (type !== TileType.ROAD && (type !== TileType.GRASS || tuftAlpha === 0)) continue;
      const height: VertexHeight = (dx, dy) => heightAt(x + dx, y + dy);
      const onTile = ([u, v]: TilePoint): ScreenCoord =>
        tileToScreenWithHeight({ x: x + u, y: y + v }, (height(0, 0) * (1 - u) + height(1, 0) * u) * (1 - v) + (height(0, 1) * (1 - u) + height(1, 1) * u) * v);
      if (type === TileType.ROAD) this.drawWalls((dx, dy) => map.getTile(x + dx, y + dy)?.type === TileType.ROAD, height, onTile);
      else {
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
  }

  private drawWalls(isRoad: (dx: number, dy: number) => boolean, height: VertexHeight, onTile: (point: TilePoint) => ScreenCoord): void {
    const { walls } = this;
    for (const { towards: [dx, dy], ends, goesOn } of quaySides(isRoad, openWater(isRoad, height))) {
      const [a, b] = ends;
      const along = (t: number, inwards = 0): ScreenCoord => onTile([a[0] + (b[0] - a[0]) * t - dx * inwards, a[1] + (b[1] - a[1]) * t - dy * inwards]);
      const fill = (points: ScreenCoord[], color: number, alpha = 1) => walls.poly(points.flatMap(({ x, y }) => [x, y])).fill({ ...groundPaint(color), alpha });
      const below = ({ x, y }: ScreenCoord, px: number): ScreenCoord => ({ x, y: y + px });
      // Of the four sides one sees the walls of those two that face the viewer.
      if (tileToScreen({ x: dx, y: dy }).y > 0) {
        const light = tileToScreen({ x: dx, y: dy }).x < 0 ? LIGHT.left : LIGHT.right;
        const face = (px: number, sink = SINK) => {
          const [t0, t1] = [goesOn[0] ? 0 : sink, goesOn[1] ? 1 : 1 - sink];
          return [along(0), along(1), below(along(t1), px), below(along(t0), px)];
        };
        fill(face(QUAY.height + WET, SINK * 1.2), 0x2f6f90, 0.35);
        fill(face(QUAY.height), inShade(QUAY.wall, light));
        const joint = inShade(QUAY.joint, light);
        for (const t of [0.25, 0.5, 0.75, 1]) {
          if (t === 1 && !goesOn[1]) continue;
          const p = along(t);
          walls.rect(p.x - 0.5, p.y, 1, QUAY.height - 0.3).fill({ color: joint });
        }
      }
      fill([along(0), along(1), along(1, CAP), along(0, CAP)], QUAY.cap);
    }
  }

  destroy(): void {
    this.walls.destroy();
    this.tufts.destroy();
  }
}
