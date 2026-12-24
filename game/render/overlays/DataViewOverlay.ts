/**
 * What a data view paints on the ground: the asphalt of the roads (Traffic), the land (Land value) or
 * a pale lot under each building it has a colour for. Its container lies above the ground and below
 * everything built.
 *
 * getTrafficMap(), getLaborMarket() and recomputeLandValueIfDirty() compute only what is out of date,
 * so calling them every frame is safe. Never mutates core otherwise.
 */

import { Graphics, GraphicsContext, type Container } from 'pixi.js';
import type { Building } from '@/game/core/Building';
import type { World } from '@/game/core/World';
import type { Terrain } from '@/game/core/Terrain';
import { TileType } from '@/game/core/Tile';
import { projectTileCornerScreen } from '../IsoTransform';
import { tileCornerHeights } from '../terrain/tileCornerHeights';
import { computeTerrainZIndex } from '../terrain/terrainZIndex';
import type { VisibleTileBounds } from '../viewportCulling';
import { isBuildingVisible, iterateVisibleTiles } from '../viewportCulling';
import type { DataView } from '../dataView';
import { TRAFFIC_STEPS, landColor } from '../dataViewColors';
import { roadAutoTile } from '../roadAutoTile';
import { roadSurface, type TilePoint } from '../roadSurface';
import { planDiamondShading } from '../visuals/polygon/diamondShading';
import { shadeColor } from '../visuals/polygon/cubePalette';

/** The lot is paler than its building, and its yard shows through. */
export const LOT_ALPHA = 0.5;
/** The texture of the ground shows through. */
const LAND_ALPHA = 0.85;

const [TOP, RIGHT, BOTTOM, LEFT]: TilePoint[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const WHOLE_TILE = [[TOP, RIGHT, BOTTOM, LEFT]];

/** One tile, drawn in white and tinted, so that a new colour costs no new drawing. */
interface Patch {
  /** Two for a tile folded along a diagonal, each with the brightness of its slope. */
  parts: { gfx: Graphics; brightness: number }[];
  /** Which of the eight tiles round a road are roads: its shape follows them. */
  neighbors: number;
  color: number;
}

export class DataViewOverlay {
  private view: DataView = 'none';
  /** By tile index y * width + x. */
  private readonly patches = new Map<number, Patch>();
  /** Shared by all patches of one shape: a big city has thousands of patches and a few dozen shapes. */
  private readonly contexts = new Map<string, GraphicsContext>();
  private lastTerrainRev = -1;

  constructor(private readonly container: Container) {}

  /** `colorOf`: what the view says about each building. */
  render(world: World, view: DataView, colorOf: (building: Building) => number | null, visibleBounds: VisibleTileBounds): void {
    const rev = world.getTerrainRevision();
    if (view !== this.view || rev !== this.lastTerrainRev) this.clear();
    this.view = view;
    this.lastTerrainRev = rev;

    const map = world.getMap();
    const width = map.getWidth();
    const needed = new Set<number>();

    if (view === 'traffic') {
      const isRoad = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD;
      const traffic = world.getTrafficMap();
      for (const { x, y } of iterateVisibleTiles(visibleBounds.terrain)) {
        const congestion = traffic.getCongestion(x, y);
        // A road that nobody uses stays grey.
        if (congestion === 0 || !isRoad(x, y)) continue;
        const key = y * width + x;
        needed.add(key);
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) neighbors = neighbors * 2 + Number(isRoad(x + dx, y + dy));
        let patch = this.patches.get(key);
        if (patch?.neighbors !== neighbors) {
          if (patch) this.remove(key, patch);
          const shape = roadSurface(roadAutoTile((dx, dy) => isRoad(x + dx, y + dy)));
          patch = this.add(key, neighbors, x, y, world.getTerrain(), shape, 1);
        }
        this.paint(patch, TRAFFIC_STEPS[congestion]);
      }
    } else if (view === 'land') {
      world.recomputeLandValueIfDirty();
      for (const { x, y } of iterateVisibleTiles(visibleBounds.terrain)) {
        const color = landColor(world, x, y);
        if (color === null) continue;
        const key = y * width + x;
        needed.add(key);
        this.paint(this.patches.get(key) ?? this.add(key, 0, x, y, world.getTerrain(), WHOLE_TILE, LAND_ALPHA), color);
      }
    } else {
      for (const building of map.getBuildings().iterBuildings()) {
        const color = colorOf(building);
        if (color === null || !isBuildingVisible(building.footprint, visibleBounds.buildings)) continue;
        for (const { x, y } of building.footprint) {
          const key = y * width + x;
          needed.add(key);
          this.paint(this.patches.get(key) ?? this.add(key, 0, x, y, world.getTerrain(), WHOLE_TILE, LOT_ALPHA), color);
        }
      }
    }

    for (const [key, patch] of this.patches) if (!needed.has(key)) this.remove(key, patch);
  }

  private add(key: number, neighbors: number, x: number, y: number, terrain: Terrain, shape: TilePoint[][], alpha: number): Patch {
    const corners = tileCornerHeights(terrain, x, y);
    const { topH, rightH, bottomH, leftH } = corners;
    const plan = planDiamondShading(corners);
    const halves: { shape: TilePoint[][]; brightness: number }[] = plan.diagonal === 'tb'
      ? [{ shape: [[TOP, BOTTOM, LEFT]], brightness: plan.brightnessWest }, { shape: [[TOP, RIGHT, BOTTOM]], brightness: plan.brightnessEast }]
      : [{ shape: [[TOP, RIGHT, LEFT]], brightness: plan.brightnessNorth }, { shape: [[RIGHT, BOTTOM, LEFT]], brightness: plan.brightnessSouth }];
    // Only open land can be folded: roads and lots lie on one plane.
    const parts = topH + bottomH === leftH + rightH ? [{ shape, brightness: halves[0].brightness }] : halves;

    const at = projectTileCornerScreen({ x, y }, 'top', topH);
    const patch: Patch = {
      neighbors,
      color: 0xffffff,
      parts: parts.map(({ shape, brightness }, half) => {
        const id = [neighbors, parts.length, half, plan.diagonal, rightH - topH, bottomH - topH, leftH - topH].join();
        let context = this.contexts.get(id);
        if (!context) {
          const [right, bottom, left] = ([['right', rightH], ['bottom', bottomH], ['left', leftH]] as const)
            .map(([corner, height]) => projectTileCornerScreen({ x: 0, y: 0 }, corner, height - topH));
          context = new GraphicsContext();
          for (const points of shape) {
            // On one plane the third term is 0; in a half only its corners are used.
            context.poly(points.map(([u, v]) => ({
              x: right.x * u + left.x * v + (bottom.x - right.x - left.x) * u * v,
              y: right.y * u + left.y * v + (bottom.y - right.y - left.y) * u * v,
            })));
          }
          context.fill({ color: 0xffffff, alpha });
          this.contexts.set(id, context);
        }
        const gfx = new Graphics(context);
        gfx.position.set(at.x, at.y);
        gfx.zIndex = computeTerrainZIndex(terrain.getRenderHeight(x, y), x, y);
        return { gfx, brightness };
      }),
    };
    this.patches.set(key, patch);
    this.container.addChild(...patch.parts.map(({ gfx }) => gfx));
    return patch;
  }

  private paint(patch: Patch, color: number): void {
    if (patch.color === color) return;
    patch.color = color;
    for (const { gfx, brightness } of patch.parts) gfx.tint = shadeColor(color, brightness);
  }

  private remove(key: number, patch: Patch): void {
    for (const { gfx } of patch.parts) gfx.destroy();
    this.patches.delete(key);
  }

  clear(): void {
    for (const [key, patch] of this.patches) this.remove(key, patch);
    // Not shared between views, whose shapes differ in their alpha.
    for (const context of this.contexts.values()) context.destroy();
    this.contexts.clear();
  }
}
