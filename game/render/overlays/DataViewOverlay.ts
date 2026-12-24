/**
 * What a data view paints on the ground: the asphalt of the roads (Traffic) or a pale lot under
 * each building (Jobs). Its container lies above the ground and below everything built.
 *
 * getTrafficMap() and getLaborMarket() compute only what is out of date, so reading them every
 * frame is safe. Never mutates core.
 */

import { Graphics, type Container } from 'pixi.js';
import type { Building } from '@/game/core/Building';
import type { World } from '@/game/core/World';
import type { Terrain } from '@/game/core/Terrain';
import { TileType } from '@/game/core/Tile';
import { projectTileCornerScreen } from '../IsoTransform';
import { tileCornerHeights } from '../terrain/tileCornerHeights';
import type { VisibleTileBounds } from '../viewportCulling';
import { isBuildingVisible, iterateVisibleTiles } from '../viewportCulling';
import type { DataView } from '../dataView';
import { TRAFFIC_RAMP, rampColor } from '../dataViewColors';
import { roadAutoTile } from '../roadAutoTile';
import { roadSurface, type TilePoint } from '../roadSurface';
import { planDiamondShading } from '../visuals/polygon/diamondShading';
import { shadeColor } from '../visuals/polygon/cubePalette';

/** The lot is paler than its building, and its yard shows through. */
export const LOT_ALPHA = 0.5;
const LOT: TilePoint[][] = [[[0, 0], [1, 0], [1, 1], [0, 1]]];

/** By congestion. */
const TRAFFIC_COLORS = Array.from({ length: 256 }, (_, congestion) => rampColor(TRAFFIC_RAMP, congestion / 255));

/** One tile, drawn in white and tinted, so that a new colour costs no new drawing. */
interface Patch {
  gfx: Graphics;
  /** Of the slope. */
  brightness: number;
  /** Which of the eight tiles round a road are roads: its shape follows them. */
  neighbors: number;
  color: number;
}

export class DataViewOverlay {
  private view: DataView = 'none';
  /** By tile index y * width + x. */
  private readonly patches = new Map<number, Patch>();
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
          patch?.gfx.destroy();
          const shape = roadSurface(roadAutoTile((dx, dy) => isRoad(x + dx, y + dy)));
          patch = this.add(key, neighbors, x, y, world.getTerrain(), shape, 1);
        }
        this.paint(patch, TRAFFIC_COLORS[congestion]);
      }
    } else {
      for (const building of map.getBuildings().iterBuildings()) {
        const color = colorOf(building);
        if (color === null || !isBuildingVisible(building.footprint, visibleBounds.buildings)) continue;
        for (const { x, y } of building.footprint) {
          const key = y * width + x;
          needed.add(key);
          const patch = this.patches.get(key) ?? this.add(key, 0, x, y, world.getTerrain(), LOT, LOT_ALPHA);
          this.paint(patch, color);
        }
      }
    }

    for (const [key, { gfx }] of this.patches) {
      if (needed.has(key)) continue;
      gfx.destroy();
      this.patches.delete(key);
    }
  }

  private add(key: number, neighbors: number, x: number, y: number, terrain: Terrain, shape: TilePoint[][], alpha: number): Patch {
    const corners = tileCornerHeights(terrain, x, y);
    const top = projectTileCornerScreen({ x, y }, 'top', corners.topH);
    const right = projectTileCornerScreen({ x, y }, 'right', corners.rightH);
    const left = projectTileCornerScreen({ x, y }, 'left', corners.leftH);
    const gfx = new Graphics();
    // Roads and lots lie on one plane, so three corners give every point.
    for (const part of shape) {
      gfx.poly(part.map(([u, v]) => ({
        x: top.x + (right.x - top.x) * u + (left.x - top.x) * v,
        y: top.y + (right.y - top.y) * u + (left.y - top.y) * v,
      })));
    }
    gfx.fill({ color: 0xffffff, alpha });
    const plan = planDiamondShading(corners);
    const patch: Patch = { gfx, neighbors, color: 0xffffff, brightness: plan.diagonal === 'tb' ? plan.brightnessWest : plan.brightnessNorth };
    this.patches.set(key, patch);
    this.container.addChild(gfx);
    return patch;
  }

  private paint(patch: Patch, color: number): void {
    if (patch.color === color) return;
    patch.color = color;
    patch.gfx.tint = shadeColor(color, patch.brightness);
  }

  clear(): void {
    for (const { gfx } of this.patches.values()) gfx.destroy();
    this.patches.clear();
  }
}
