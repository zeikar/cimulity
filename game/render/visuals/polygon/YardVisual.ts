import { Container, Graphics } from 'pixi.js';
import { projectTileCornerScreen } from '@/game/render/IsoTransform';
import { computeTerrainZIndex } from '@/game/render/terrain/terrainZIndex';
import { YARD_GROUND } from '../style/yardColors';
import type { BuildingType } from '@/game/core/Building';
import type { TerrainView } from '@/game/render/cityView';
import type { ScreenCoord, TileCoord } from '@/game/types/coordinates';
import { fillTextured, terrainCornerUv } from './DiamondTileVisual';
import { getYardTexture } from './faceTexture';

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

function drawYardDiamond(
  gfx: Graphics,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  began: TileCoord,
): void {
  fillYard(gfx, cell, type, terrain.getRenderHeight(cell.x, cell.y), began);
}

/** In one piece: every lot is level. `shape`: the part of the tile that is seen, all of it by default. */
export function fillYard(gfx: Graphics, cell: TileCoord, type: BuildingType, height: number, began: TileCoord, shape?: readonly ScreenCoord[]): void {
  const { x, y } = cell;
  const [top, right, bottom, left] = (['top', 'right', 'bottom', 'left'] as const).map((side) => projectTileCornerScreen(cell, side, height));
  shape ??= [top, right, bottom, left];
  const texture = getYardTexture(type);
  if (texture === null) {
    gfx.poly(shape.flatMap((p) => [p.x, p.y])).fill({ color: YARD_GROUND[type] });
  } else {
    // The same corners of the texture as the ground of the tiles, so that it goes on from yard to yard.
    const [u, v] = [x - began.x, y - began.y];
    const corners = [{ p: top, uv: terrainCornerUv(u, v) }, { p: right, uv: terrainCornerUv(u + 1, v) }, { p: left, uv: terrainCornerUv(u, v + 1) }];
    fillTextured(gfx, corners, texture, 0xffffff, shape);
  }
}
