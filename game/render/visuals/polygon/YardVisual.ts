import { Container, Graphics } from 'pixi.js';
import { projectTileCornerScreen } from '@/game/render/IsoTransform';
import { computeTerrainZIndex } from '@/game/render/terrain/terrainZIndex';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from '../style/yardColors';
import type { BuildingType } from '@/game/core/Building';
import type { TerrainView } from '@/game/render/cityView';
import type { TileCoord } from '@/game/types/coordinates';
import { fillTextured, terrainCornerUv } from './DiamondTileVisual';
import { getYardTexture } from './faceTexture';

/** What shows without a texture. */
const PLAIN: Record<BuildingType, number> = { residential: HOME_YARD.base, commercial: SHOP_YARD.base, industrial: PLANT_YARD.base };

/**
 * Half a step above its own tile, below the next one. With equal keys the later mount would win,
 * and culling can mount a tile again while its yard stays.
 */
function yardZIndex({ x, y }: { x: number; y: number }, terrain: TerrainView): number {
  return computeTerrainZIndex(terrain.getRenderHeight(x, y), x, y) + 0.5;
}

/**
 * Yard polygon: flat diamond at the cell's render height, no height. Lives in the
 * terrainContainer so the building (in buildingContainer) sits on top. `began`: of the turn.
 */
export function mountYardCell(
  parent: Container,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  began: TileCoord,
): Graphics {
  const gfx = new Graphics();
  drawYardDiamond(gfx, cell, type, terrain, began);
  gfx.zIndex = yardZIndex(cell, terrain);
  parent.addChild(gfx);
  return gfx;
}

export function updateYardCell(
  gfx: Graphics,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  began: TileCoord,
): void {
  gfx.clear();
  drawYardDiamond(gfx, cell, type, terrain, began);
  gfx.zIndex = yardZIndex(cell, terrain);
}

/** In one piece: every tile of a lot is level. */
function drawYardDiamond(
  gfx: Graphics,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  began: TileCoord,
): void {
  const { x, y } = cell;
  const height = terrain.getRenderHeight(x, y);
  const [top, right, bottom, left] = (['top', 'right', 'bottom', 'left'] as const).map((side) => projectTileCornerScreen(cell, side, height));
  const texture = getYardTexture(type);
  const shape = [top, right, bottom, left];
  if (texture === null) {
    gfx.poly(shape.flatMap((p) => [p.x, p.y])).fill({ color: PLAIN[type] });
  } else {
    // The same corners of the texture as the ground of the tiles, so that it goes on from yard to yard.
    const [u, v] = [x - began.x, y - began.y];
    const corners = [{ p: top, uv: terrainCornerUv(u, v) }, { p: right, uv: terrainCornerUv(u + 1, v) }, { p: left, uv: terrainCornerUv(u, v + 1) }];
    fillTextured(gfx, corners, texture, 0xffffff, shape);
  }
}
