import { Container, Graphics } from 'pixi.js';
import { projectTileCornerScreen } from '@/game/render/IsoTransform';
import { computeTerrainZIndex } from '@/game/render/terrain/terrainZIndex';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from '../style/yardColors';
import type { BuildingType } from '@/game/core/Building';
import type { TerrainView } from '@/game/render/cityView';
import { fillTextured, terrainCornerUv } from './DiamondTileVisual';
import { getYardTexture } from './faceTexture';
import type { Turn } from '@/game/render/turn';
import { drawYardDetails } from './yardDetails';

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
 * terrainContainer so the building (in buildingContainer) sits on top.
 * `open`: no building stands on this tile of the lot, and its things are to be seen.
 */
export function mountYardCell(
  parent: Container,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  turn: Turn,
  open: boolean,
): Graphics {
  const gfx = new Graphics();
  drawYardDiamond(gfx, cell, type, terrain, turn, open);
  gfx.zIndex = yardZIndex(cell, terrain);
  parent.addChild(gfx);
  return gfx;
}

export function updateYardCell(
  gfx: Graphics,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  turn: Turn,
  open: boolean,
): void {
  gfx.clear();
  drawYardDiamond(gfx, cell, type, terrain, turn, open);
  gfx.zIndex = yardZIndex(cell, terrain);
}

/** In one piece: every tile of a lot is level. */
function drawYardDiamond(
  gfx: Graphics,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  turn: Turn,
  open: boolean,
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
    const corners = [{ p: top, uv: terrainCornerUv(x, y) }, { p: right, uv: terrainCornerUv(x + 1, y) }, { p: left, uv: terrainCornerUv(x, y + 1) }];
    fillTextured(gfx, corners, texture, 0xffffff, shape);
  }
  if (open) drawYardDetails(gfx, { top, right, left }, type, turn.coreTile(cell), turn.direction);
}
