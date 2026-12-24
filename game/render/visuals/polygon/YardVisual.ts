import { Container, Graphics } from 'pixi.js';
import { projectTileCornerScreen } from '@/game/render/IsoTransform';
import { computeTerrainZIndex } from '@/game/render/terrain/terrainZIndex';
import { TEXTURE_PX_PER_TILE } from '../style/groundColors';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from '../style/yardColors';
import type { BuildingType } from '@/game/core/Building';
import type { TerrainView } from '@/game/render/cityView';
import { tileCornerHeights } from '@/game/render/terrain/tileCornerHeights';
import { getYardTexture } from './faceTexture';
import { terrainTriFillMatrix } from './terrainTriFillMatrix';
import { planDiamondShading } from './diamondShading';
import type { Turn } from '@/game/render/turn';
import { drawYardDetails } from './yardDetails';

/** What shows until the texture is loaded, and in the seam between its two triangles. */
const PLAIN: Record<BuildingType, number> = { residential: HOME_YARD.base, commercial: SHOP_YARD.base, industrial: PLANT_YARD.base };

function terrainCornerUv(vx: number, vy: number) {
  return { u: vx * TEXTURE_PX_PER_TILE, v: vy * TEXTURE_PX_PER_TILE };
}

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
 * `open`: no building stands on this tile of the lot.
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

function drawYardDiamond(
  gfx: Graphics,
  cell: { x: number; y: number },
  type: BuildingType,
  terrain: TerrainView,
  turn: Turn,
  open: boolean,
): void {
  // Pixi v8 reliable predicate: cells exist in Terrain — but for yards we
  // always inherit the cell's render height; cornerHeights via tileCornerHeights
  // for shape consistency with DiamondTileVisual.
  const isWater = (x: number, y: number) => x < 0 || y < 0; // yards are never water (lot is flat zone)
  const c = tileCornerHeights(terrain, cell.x, cell.y);
  const top    = projectTileCornerScreen(cell, 'top',    c.topH);
  const right  = projectTileCornerScreen(cell, 'right',  c.rightH);
  const bottom = projectTileCornerScreen(cell, 'bottom', c.bottomH);
  const left   = projectTileCornerScreen(cell, 'left',   c.leftH);

  const tex = getYardTexture(type);

  if (tex !== null) {
    // Seam-safety bleed: fill the full diamond with the fallback colour first so
    // any subpixel gap between the two textured triangles doesn't expose the
    // background — mirrors DiamondTileVisual's base-fill pattern.
    const bleedColor = PLAIN[type];
    gfx.beginPath();
    gfx.moveTo(top.x, top.y);
    gfx.lineTo(right.x, right.y);
    gfx.lineTo(bottom.x, bottom.y);
    gfx.lineTo(left.x, left.y);
    gfx.closePath();
    gfx.fill({ color: bleedColor });

    // Corner UVs from the shared integer grid-vertex coords — same scheme as
    // DiamondTileVisual so yard tiles are seamless with terrain neighbours.
    const uvTop    = terrainCornerUv(cell.x,     cell.y);
    const uvRight  = terrainCornerUv(cell.x + 1, cell.y);
    const uvBottom = terrainCornerUv(cell.x + 1, cell.y + 1);
    const uvLeft   = terrainCornerUv(cell.x,     cell.y + 1);

    // Split on the same diagonal terrain uses so the yard tile boundary aligns
    // with adjacent terrain tiles and neither triangle draws outside a
    // deformed/concave diamond. Mirrored from DiamondTileVisual's shadeTri
    // call sites exactly (tb: bottom/left/top + bottom/right/top;
    // lr: left/top/right + left/bottom/right).
    const plan = planDiamondShading(c);
    if (plan.diagonal === 'tb') {
      gfx.beginPath();
      gfx.moveTo(bottom.x, bottom.y);
      gfx.lineTo(left.x, left.y);
      gfx.lineTo(top.x, top.y);
      gfx.closePath();
      gfx.fill({ texture: tex, matrix: terrainTriFillMatrix(bottom, left, top, uvBottom, uvLeft, uvTop), color: 0xffffff, textureSpace: 'global' });

      gfx.beginPath();
      gfx.moveTo(bottom.x, bottom.y);
      gfx.lineTo(right.x, right.y);
      gfx.lineTo(top.x, top.y);
      gfx.closePath();
      gfx.fill({ texture: tex, matrix: terrainTriFillMatrix(bottom, right, top, uvBottom, uvRight, uvTop), color: 0xffffff, textureSpace: 'global' });
    } else {
      gfx.beginPath();
      gfx.moveTo(left.x, left.y);
      gfx.lineTo(top.x, top.y);
      gfx.lineTo(right.x, right.y);
      gfx.closePath();
      gfx.fill({ texture: tex, matrix: terrainTriFillMatrix(left, top, right, uvLeft, uvTop, uvRight), color: 0xffffff, textureSpace: 'global' });

      gfx.beginPath();
      gfx.moveTo(left.x, left.y);
      gfx.lineTo(bottom.x, bottom.y);
      gfx.lineTo(right.x, right.y);
      gfx.closePath();
      gfx.fill({ texture: tex, matrix: terrainTriFillMatrix(left, bottom, right, uvLeft, uvBottom, uvRight), color: 0xffffff, textureSpace: 'global' });
    }
  } else {
    // Headless, or the texture failed to load.
    const color = PLAIN[type];
    gfx.beginPath();
    gfx.moveTo(top.x, top.y);
    gfx.lineTo(right.x, right.y);
    gfx.lineTo(bottom.x, bottom.y);
    gfx.lineTo(left.x, left.y);
    gfx.closePath();
    gfx.fill({ color });
  }

  if (open) drawYardDetails(gfx, { top, right, left }, type, turn.coreTile(cell), turn.direction);

  // Suppress unused-param lint for isWater (kept for parity with DiamondTileVisual idiom):
  void isWater;
}
