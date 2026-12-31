/**
 * What a data view paints on the ground: the asphalt of the roads (Traffic), the land (Land value) or
 * a pale lot under each building it has a colour for, and in every view a letter on each empty zoned
 * tile, whose own colour is gone. Its container lies above the ground and below everything built.
 *
 * getTrafficMap(), getLaborMarket() and recomputeLandValueIfDirty() compute only what is out of date,
 * so calling them every frame is safe. Never mutates core otherwise.
 */

import { Graphics, GraphicsContext, type Container } from 'pixi.js';
import { padAt, surfaceOf, type BuildingView, type CityView, type TerrainView } from '../cityView';
import { TileType } from '@/game/core/Tile';
import { ISO_CONFIG, projectTileCornerScreen } from '../IsoTransform';
import { tileCornerHeights } from '../terrain/tileCornerHeights';
import { computeTerrainZIndex } from '../terrain/terrainZIndex';
import type { VisibleTileBounds } from '../viewportCulling';
import { isBuildingVisible, iterateVisibleTiles } from '../viewportCulling';
import type { DataView } from '../dataView';
import { TRAFFIC_STEPS, ZONE_LETTER_COLORS, emptyZoneLetter, landColor } from '../dataViewColors';
import { roadAutoTile } from '../roadAutoTile';
import { roadSurface, type TilePoint } from '../roadSurface';
import { planDiamondShading } from '../visuals/polygon/diamondShading';
import { shadeColor } from '../visuals/polygon/cubePalette';

/** The lot is paler than its building, and its yard shows through. */
export const LOT_ALPHA = 0.5;
/** The texture of the ground shows through. */
export const LAND_ALPHA = 0.85;
/** Part of the light on slopes that a colour of the data takes: with all of it, a slope would look like another value. */
const LIGHT_PART = 0.72;

const [TOP, RIGHT, BOTTOM, LEFT]: TilePoint[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const WHOLE_TILE = [[TOP, RIGHT, BOTTOM, LEFT]];

/**
 * Upright on the screen, in overlapping parts, in pixels from the middle of a flat tile. In its lower
 * half, because the icon that says why nothing grows there covers the upper one.
 */
const ZONE_LETTERS = {
  R: letter([[-5, 0], [-2, 0], [-2, 12], [-5, 12]], [[-3, 0], [3, 0], [5, 2], [5, 6], [3, 8], [2, 8], [2, 3], [-3, 3]], [[-3, 5], [3, 5], [3, 8], [-3, 8]], [[-1, 7], [2.5, 7], [5.5, 12], [2, 12]]),
  C: letter([[-5, 2], [-3, 0], [-2, 0], [-2, 12], [-3, 12], [-5, 10]], [[-3, 0], [3, 0], [5, 2], [5, 4], [2, 4], [2, 3], [-3, 3]], [[-3, 9], [2, 9], [2, 8], [5, 8], [5, 10], [3, 12], [-3, 12]]),
  I: letter([[-1.5, 0], [1.5, 0], [1.5, 12], [-1.5, 12]], [[-4, 0], [4, 0], [4, 3], [-4, 3]], [[-4, 9], [4, 9], [4, 12], [-4, 12]]),
};
function letter(...parts: [x: number, y: number][][]): TilePoint[][] {
  const { TILE_WIDTH, TILE_HEIGHT } = ISO_CONFIG;
  return parts.map((points) => points.map(([x, y]): TilePoint => [0.5 + y / TILE_HEIGHT + x / TILE_WIDTH, 0.5 + y / TILE_HEIGHT - x / TILE_WIDTH]));
}

/** One tile, drawn in white and tinted, so that a new colour costs no new drawing. */
interface Patch {
  /** Two for a tile folded along a diagonal, each with the brightness of its slope. */
  parts: { gfx: Graphics; brightness: number }[];
  /** What its shape follows: which of the eight tiles round a road are roads, or the type of an empty zone. */
  variant: number | keyof typeof ZONE_LETTERS;
  color: number;
}

export class DataViewOverlay {
  private view: DataView = 'none';
  /** By tile index y * width + x; the letters of empty zones follow after the last tile. */
  private readonly patches = new Map<number, Patch>();
  /** Shared by all patches of one shape: a big city has thousands of patches and a few dozen shapes. */
  private readonly contexts = new Map<string, GraphicsContext>();
  private lastTerrainRev = -1;

  constructor(private readonly container: Container) {}

  /** `colorOf`: what the view says about each building. */
  render(world: CityView, view: DataView, colorOf: (building: BuildingView) => number | null, visibleBounds: VisibleTileBounds): void {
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
        if (patch?.variant !== neighbors) {
          const shape = roadSurface(roadAutoTile((dx, dy) => isRoad(x + dx, y + dy)));
          patch = this.add(key, neighbors, x, y, surfaceOf(world), shape, 1);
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
        this.paint(this.onLot(key, x, y, world, LAND_ALPHA), color);
      }
    } else {
      for (const building of map.getBuildings().iterBuildings()) {
        const color = colorOf(building);
        if (color === null || !isBuildingVisible(building.footprint, visibleBounds.buildings)) continue;
        for (const { x, y } of building.footprint) {
          const key = y * width + x;
          needed.add(key);
          this.paint(this.onLot(key, x, y, world, LOT_ALPHA), color);
        }
      }
    }

    for (const { x, y } of iterateVisibleTiles(visibleBounds.terrain)) {
      const zone = emptyZoneLetter(map, x, y);
      if (zone === null) continue;
      const key = (map.getHeight() + y) * width + x;
      needed.add(key);
      if (this.patches.get(key)?.variant !== zone) this.add(key, zone, x, y, world.getTerrain(), ZONE_LETTERS[zone], 1);
    }

    for (const [key, patch] of this.patches) if (!needed.has(key)) this.remove(key, patch);
  }

  /** All of a tile, again where a lot came to lie or went. */
  private onLot(key: number, x: number, y: number, world: CityView, alpha: number): Patch {
    const pad = padAt(world, x, y) ?? 0;
    const patch = this.patches.get(key);
    return patch?.variant === pad ? patch : this.add(key, pad, x, y, surfaceOf(world), WHOLE_TILE, alpha);
  }

  /** Takes the place of the patch that `key` had. */
  private add(key: number, variant: Patch['variant'], x: number, y: number, terrain: TerrainView, shape: TilePoint[][], alpha: number): Patch {
    const old = this.patches.get(key);
    if (old) this.remove(key, old);
    const corners = tileCornerHeights(terrain, x, y);
    const { topH, rightH, bottomH, leftH } = corners;
    const plan = planDiamondShading(corners);
    const halves: { shape: TilePoint[][]; brightness: number }[] = plan.diagonal === 'tb'
      ? [{ shape: [[TOP, BOTTOM, LEFT]], brightness: plan.brightnessWest }, { shape: [[TOP, RIGHT, BOTTOM]], brightness: plan.brightnessEast }]
      : [{ shape: [[TOP, RIGHT, LEFT]], brightness: plan.brightnessNorth }, { shape: [[RIGHT, BOTTOM, LEFT]], brightness: plan.brightnessSouth }];
    const isLetter = typeof variant === 'string';
    // Only open land can be folded: roads, lots and zones lie on one plane.
    const parts = isLetter || topH + bottomH === leftH + rightH ? [{ shape, brightness: halves[0].brightness }] : halves;

    const at = projectTileCornerScreen({ x, y }, 'top', topH);
    const patch: Patch = {
      variant,
      color: 0xffffff,
      parts: parts.map(({ shape, brightness }, half) => {
        const id = [variant, parts.length, half, plan.diagonal, rightH - topH, bottomH - topH, leftH - topH].join();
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
          // Under the letter, which must also show on pale land. Round joins would take it past the 200
          // vertices up to which Pixi batches a drawing.
          if (isLetter) context.stroke({ color: ZONE_LETTER_COLORS.edge, width: 3, join: 'miter' });
          context.fill({ color: isLetter ? ZONE_LETTER_COLORS.fill : 0xffffff, alpha });
          this.contexts.set(id, context);
        }
        const gfx = new Graphics(context);
        gfx.position.set(at.x, at.y);
        // A letter just above the land of its own tile.
        gfx.zIndex = computeTerrainZIndex(terrain.getRenderHeight(x, y), x, y) + (isLetter ? 0.5 : 0);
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
    for (const { gfx, brightness } of patch.parts) gfx.tint = shadeColor(color, 1 + (brightness - 1) * LIGHT_PART);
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
