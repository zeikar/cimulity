/**
 * Hover and selection highlight renderer
 */

import { Container, Graphics } from 'pixi.js';
import { tileToScreenWithHeight, ISO_CONFIG, projectTileCornerScreen } from './IsoTransform';
import type { TileCoord, ScreenCoord } from '../types/coordinates';
import type { CornerHeights } from './terrain/tileCornerHeights';
import { outlineLoops } from './areaOutline';

const REJECT_COLOR = 0xff3b30;
const MARK_COLOR = 0xffd23f;
const MUTED_COLOR = 0x6a6a6a;
const STANDARD_ALPHA = 0.4;
const MUTED_ALPHA = 0.2;
const REJECT_ALPHA = 0.5;
/** Of the tiles that refuse a whole road: on bright grass half a red is an orange. */
const BLOCKING_ALPHA = 0.8;
// Dark edge under the hover and selection lines: they cross pale walls as well as dark roofs.
const OUTLINE_EDGE = { color: 0x24323a, width: 4, alpha: 0.5 } as const;
/**
 * Bottom one first. The same for a refused preview: only the fill says so, because no red line stands
 * out from grass. The edge is stronger than that of the hover: on grass and sand it is what shows.
 */
export const PREVIEW_OUTLINE = [
  { ...OUTLINE_EDGE, alpha: 0.85 },
  { color: 0xffffff, width: 2, alpha: 1 },
] as const;

export interface DragPreviewInput {
  standardTiles: TileCoord[];
  rejectedTiles: TileCoord[];
  /** Cells belonging to buildings whose entire footprint will be removed by
   *  this action (bulldoze, or a zone of another type). Merged with rejectedTiles into a single
   *  deduped reject-tinted layer at render time. */
  affectedFootprintTiles: TileCoord[];
  muted: boolean;
  standardColor: number;
}

export class SelectionRenderer {
  private container: Container;
  private hoverGraphics: Graphics;
  private selectedGraphics: Graphics;
  private markedGraphics: Graphics;
  private dragPreviewGraphics: Graphics;
  private currentHover: TileCoord | null = null;
  private currentHoverFootprint: ReadonlyArray<TileCoord> | undefined = undefined;
  private lastHoverFootprintSig: string | null = null;
  private currentSelected: ReadonlyArray<TileCoord> = [];
  private currentMarked: ReadonlyArray<TileCoord> = [];
  private currentDragPreview: DragPreviewInput = {
    standardTiles: [],
    rejectedTiles: [],
    affectedFootprintTiles: [],
    muted: false,
    standardColor: 0x4a4a4a,
  };
  /** Latest height callback injected by refreshIfDirty. Null until first call — falls back to height=0. */
  private cachedGetHeight: ((x: number, y: number) => number) | null = null;
  /** Latest corner-heights callback injected by refreshIfDirty. Null until first call — falls back to flat-diamond outline. */
  private cachedGetCorners: ((x: number, y: number) => CornerHeights) | null = null;
  /** Last terrain revision seen; -1 means never synced. */
  private lastRev: number = -1;
  /** Factor on the outline widths that keeps the lines from thinning out on a zoomed-out map. */
  private lineScale: number = 1;

  constructor(container: Container) {
    this.container = container;

    this.hoverGraphics = new Graphics();
    this.selectedGraphics = new Graphics();
    this.markedGraphics = new Graphics();
    this.dragPreviewGraphics = new Graphics();

    this.container.addChild(this.markedGraphics);
    this.container.addChild(this.selectedGraphics);
    this.container.addChild(this.dragPreviewGraphics); // Drag preview below hover
    this.container.addChild(this.hoverGraphics); // Hover on top
  }

  /**
   * Update hover highlight. When footprintCells is provided and non-empty,
   * outlines the footprint as a whole (same style). Falls back to the
   * single-cell outline when undefined or empty.
   */
  setHover(tile: TileCoord | null, footprintCells?: ReadonlyArray<TileCoord>): void {
    const sig = footprintCells && footprintCells.length > 0
      ? [...footprintCells].sort((a, b) => a.y - b.y || a.x - b.x).map((c) => `${c.x},${c.y}`).join(';')
      : null;
    const tileUnchanged = this.coordsEqual(this.currentHover, tile);
    const sigUnchanged = sig === this.lastHoverFootprintSig;
    if (tileUnchanged && sigUnchanged) return;

    this.currentHover = tile;
    this.currentHoverFootprint = footprintCells;
    this.lastHoverFootprintSig = sig;
    this.renderHover();
  }

  /**
   * Update selection highlight: one line round all of `cells`, none when empty.
   */
  setSelected(cells: ReadonlyArray<TileCoord>): void {
    if (cells.length === this.currentSelected.length && cells.every((cell, i) => this.coordsEqual(cell, this.currentSelected[i]))) return;

    this.currentSelected = cells;
    this.renderSelected();
  }

  /** Mark the place that `Show` went to, none when empty: drawn like everything here above trees and buildings, which can hide it. */
  setMarked(cells: ReadonlyArray<TileCoord>): void {
    this.currentMarked = cells;
    this.renderMarked();
  }

  /**
   * Update drag preview (show tiles that will be affected). The input
   * partitions tiles into standard vs. rejected; muted=true means the
   * whole batch will be rejected at commit (all-or-nothing tools), so
   * the standard tiles render in a desaturated tint to telegraph that.
   */
  setDragPreview(input: DragPreviewInput): void {
    this.currentDragPreview = input;
    this.renderDragPreview();
  }

  /**
   * Clear drag preview
   */
  clearDragPreview(): void {
    this.currentDragPreview = {
      standardTiles: [],
      rejectedTiles: [],
      affectedFootprintTiles: [],
      muted: false,
      standardColor: 0x4a4a4a,
    };
    this.renderDragPreview();
  }

  /**
   * Unconditionally re-renders all highlight layers.
   * Bypasses equality guards — for what refreshIfDirty watches.
   */
  forceRedraw(): void {
    this.renderMarked();
    this.renderSelected();
    this.renderDragPreview();
    this.renderHover();
  }

  /**
   * Update the cached height callback on every call; redraw only when the revision or the line scale changes.
   * Keeps selection highlights aligned with terrain elevation each frame.
   */
  refreshIfDirty(
    rev: number,
    zoom: number,
    getHeight: (x: number, y: number) => number,
    getCorners?: (x: number, y: number) => CornerHeights,
  ): void {
    this.cachedGetHeight = getHeight;
    this.cachedGetCorners = getCorners ?? null;
    const lineScale = 1 / Math.min(1, zoom);
    if (rev !== this.lastRev || lineScale !== this.lineScale) {
      this.lastRev = rev;
      this.lineScale = lineScale;
      this.forceRedraw();
    }
  }

  private cornerPointsFor(tile: TileCoord): ScreenCoord[] {
    const c = this.cachedGetCorners?.(tile.x, tile.y);
    if (c) {
      return [
        projectTileCornerScreen(tile, 'top',    c.topH),
        projectTileCornerScreen(tile, 'right',  c.rightH),
        projectTileCornerScreen(tile, 'bottom', c.bottomH),
        projectTileCornerScreen(tile, 'left',   c.leftH),
      ];
    }
    // Flat fallback: use cachedGetHeight at uniform height.
    const h = this.cachedGetHeight?.(tile.x, tile.y) ?? 0;
    const screen = tileToScreenWithHeight(tile, h);
    const hw = ISO_CONFIG.TILE_WIDTH / 2;
    const hh = ISO_CONFIG.TILE_HEIGHT / 2;
    return [
      { x: screen.x,      y: screen.y },
      { x: screen.x + hw, y: screen.y + hh },
      { x: screen.x,      y: screen.y + ISO_CONFIG.TILE_HEIGHT },
      { x: screen.x - hw, y: screen.y + hh },
    ];
  }

  private renderHover(): void {
    this.hoverGraphics.clear();
    if (!this.currentHover) return;
    const cells =
      this.currentHoverFootprint && this.currentHoverFootprint.length > 0
        ? this.currentHoverFootprint
        : [this.currentHover];
    this.drawOutline(this.hoverGraphics, cells, [OUTLINE_EDGE, { color: 0xffffff, width: 2, alpha: 0.7 }]);
  }

  private renderSelected(): void {
    this.selectedGraphics.clear();
    this.drawOutline(this.selectedGraphics, this.currentSelected, [OUTLINE_EDGE, { color: 0xffff00, width: 2, alpha: 0.7 }]);
  }

  private renderMarked(): void {
    this.markedGraphics.clear();
    for (const tile of this.currentMarked) this.markedGraphics.poly(this.cornerPointsFor(tile)).fill({ color: MARK_COLOR, alpha: 0.6 });
    this.drawOutline(this.markedGraphics, this.currentMarked, [{ color: OUTLINE_EDGE.color, width: 8, alpha: 0.85 }, { color: MARK_COLOR, width: 4, alpha: 1 }]);
  }

  private renderDragPreview(): void {
    this.dragPreviewGraphics.clear();
    const { standardTiles, rejectedTiles, affectedFootprintTiles, muted, standardColor } = this.currentDragPreview;
    const empty = standardTiles.length === 0 && rejectedTiles.length === 0 && affectedFootprintTiles.length === 0;
    // The preview already says where the pointer is; a second outline inside it would only divide it.
    this.hoverGraphics.visible = empty;
    if (empty) return;

    // Pass 2: build deduped reject union (rejectedTiles ∪ affectedFootprintTiles).
    const rejectUnionMap = new Map<string, TileCoord>();
    for (const t of rejectedTiles) rejectUnionMap.set(`${t.x},${t.y}`, t);
    for (const t of affectedFootprintTiles) rejectUnionMap.set(`${t.x},${t.y}`, t);
    const rejectUnionKeys = new Set(rejectUnionMap.keys());

    // Pass 1: standard tiles, excluding any cell in the reject union.
    const stdColor = muted ? MUTED_COLOR : standardColor;
    const stdAlpha = muted ? MUTED_ALPHA : STANDARD_ALPHA;
    const filteredStandard = standardTiles.filter((t) => !rejectUnionKeys.has(`${t.x},${t.y}`));
    this.drawDragTiles(filteredStandard, stdColor, stdAlpha);

    // Pass 2: reject union drawn exactly once.
    this.drawDragTiles([...rejectUnionMap.values()], REJECT_COLOR, muted ? BLOCKING_ALPHA : REJECT_ALPHA);

    this.drawOutline(this.dragPreviewGraphics, [...filteredStandard, ...rejectUnionMap.values()], PREVIEW_OUTLINE);
  }

  private drawDragTiles(tiles: TileCoord[], color: number, alpha: number): void {
    for (const tile of tiles) {
      const pts = this.cornerPointsFor(tile);
      this.dragPreviewGraphics.beginPath();
      this.dragPreviewGraphics.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        this.dragPreviewGraphics.lineTo(pts[i].x, pts[i].y);
      }
      this.dragPreviewGraphics.closePath();
      this.dragPreviewGraphics.fill({ color, alpha });
    }
  }

  /** One line round all of `cells` together, drawn once in each of `styles`. */
  private drawOutline(graphics: Graphics, cells: ReadonlyArray<TileCoord>, styles: ReadonlyArray<{ color: number; width: number; alpha: number }>): void {
    const loops = outlineLoops(cells).map((loop) => loop.map(({ tile, corner }) => this.cornerPointsFor(tile)[corner]));
    for (const style of styles) {
      for (const loop of loops) graphics.poly(loop).stroke({ ...style, width: style.width * this.lineScale });
    }
  }

  private coordsEqual(a: TileCoord | null, b: TileCoord | null): boolean {
    if (a === null && b === null) return true;
    if (a === null || b === null) return false;
    return a.x === b.x && a.y === b.y;
  }

  destroy(): void {
    this.hoverGraphics.destroy();
    this.selectedGraphics.destroy();
    this.markedGraphics.destroy();
    this.dragPreviewGraphics.destroy();
  }
}
