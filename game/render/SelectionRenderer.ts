/**
 * Marks on the ground: the hovered and the selected tile, the place that `Show` went to, and what a tool would do.
 * It is given tiles of core and turns them when it draws, so a mark stays on its ground whatever side the city is seen from.
 * A building is marked by BuildingOutline instead.
 */

import { Container, Graphics } from 'pixi.js';
import { projectTileCornerScreen } from './IsoTransform';
import type { TileCoord, ScreenCoord } from '../types/coordinates';
import type { CornerHeights } from './terrain/tileCornerHeights';
import { outlineLoops } from './areaOutline';
import { hatching } from './hatching';
import { NOT_TURNED, type Turn } from './turn';

const REJECT_COLOR = 0xff3b30;
const MARK_COLOR = 0xffd23f;
export const HOVER_COLOR = 0xffffff;
export const SELECTED_COLOR = 0xffff00;
const MUTED_COLOR = 0x6a6a6a;
const STANDARD_ALPHA = 0.4;
const MUTED_ALPHA = 0.2;
const REJECT_ALPHA = 0.5;
/** Of the tiles that refuse a whole road: on bright grass half a red is an orange. */
const BLOCKING_ALPHA = 0.8;
// Dark edge under the hover and selection lines: they cross pale walls as well as dark roofs.
const OUTLINE_EDGE = { color: 0x24323a, width: 4, alpha: 0.5 } as const;
/**
 * Bottom one first. Round all that a tool would touch. The edge is stronger than that of the hover: on grass and sand it is
 * what shows.
 */
export const PREVIEW_OUTLINE = [
  { ...OUTLINE_EDGE, alpha: 0.85 },
  { color: 0xffffff, width: 2, alpha: 1 },
] as const;
/** Stripes only over what is refused: they say `not here`, and what Bulldoze takes is no mistake. */
const HATCHING = { color: 0x8c1d18, alpha: 0.55, pitch: 9, width: 3 } as const;
/** Round what is refused or lost, for who cannot tell the red from the grass. */
const REJECT_OUTLINE = [
  { color: 0xffffff, width: 5, alpha: 1 },
  { color: HATCHING.color, width: 2.4, alpha: 1 },
] as const;

export interface DragPreviewInput {
  standardTiles: TileCoord[];
  rejectedTiles: TileCoord[];
  /** Cells belonging to buildings whose entire footprint will be removed by
   *  this action (bulldoze, or a zone of another type): red like rejectedTiles, but without their stripes. */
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
  private currentSelected: TileCoord | null = null;
  private currentMarked: ReadonlyArray<TileCoord> = [];
  private currentDragPreview: DragPreviewInput = {
    standardTiles: [],
    rejectedTiles: [],
    affectedFootprintTiles: [],
    muted: false,
    standardColor: 0x4a4a4a,
  };
  /** Latest corner-heights callback injected by refreshIfDirty. Until the first call all ground is at height 0. */
  private getCorners: (x: number, y: number) => CornerHeights = () => ({ topH: 0, rightH: 0, bottomH: 0, leftH: 0 });
  /** Last terrain revision seen; -1 means never synced. */
  private lastRev: number = -1;
  private turn: Turn = NOT_TURNED;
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

  setHover(tile: TileCoord | null): void {
    if (this.coordsEqual(this.currentHover, tile)) return;
    this.currentHover = tile;
    this.renderHover();
  }

  setSelected(tile: TileCoord | null): void {
    if (this.coordsEqual(this.currentSelected, tile)) return;
    this.currentSelected = tile;
    this.renderSelected();
  }

  isPreviewing(): boolean {
    const { standardTiles, rejectedTiles, affectedFootprintTiles } = this.currentDragPreview;
    return standardTiles.length > 0 || rejectedTiles.length > 0 || affectedFootprintTiles.length > 0;
  }

  /** Mark the place that `Show` went to, none when empty: drawn like everything here above trees and buildings, which can hide it. */
  setMarked(cells: ReadonlyArray<TileCoord>): void {
    this.currentMarked = cells;
    this.renderMarked();
  }

  getMarked(): ReadonlyArray<TileCoord> {
    return this.currentMarked;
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
   * Update the turn and the corner-heights callback on every call; redraw only when the revision or the line scale changes.
   * Keeps selection highlights aligned with terrain elevation each frame.
   */
  refreshIfDirty(
    rev: number,
    zoom: number,
    getCorners: (x: number, y: number) => CornerHeights,
    turn: Turn,
  ): void {
    this.turn = turn;
    this.getCorners = getCorners;
    const lineScale = 1 / Math.min(1, zoom);
    if (rev !== this.lastRev || lineScale !== this.lineScale) {
      this.lastRev = rev;
      this.lineScale = lineScale;
      this.forceRedraw();
    }
  }

  private cornerPointsFor(tile: TileCoord): ScreenCoord[] {
    const c = this.getCorners(tile.x, tile.y);
    return [
      projectTileCornerScreen(tile, 'top',    c.topH),
      projectTileCornerScreen(tile, 'right',  c.rightH),
      projectTileCornerScreen(tile, 'bottom', c.bottomH),
      projectTileCornerScreen(tile, 'left',   c.leftH),
    ];
  }

  /** Where the picture shows these tiles of core. */
  private shown(tiles: ReadonlyArray<TileCoord>): TileCoord[] {
    return tiles.map((tile) => this.turn.tile(tile));
  }

  private renderHover(): void {
    this.hoverGraphics.clear();
    if (this.currentHover) this.drawOutline(this.hoverGraphics, this.shown([this.currentHover]), [OUTLINE_EDGE, { color: HOVER_COLOR, width: 2, alpha: 0.7 }]);
  }

  private renderSelected(): void {
    this.selectedGraphics.clear();
    if (this.currentSelected) this.drawOutline(this.selectedGraphics, this.shown([this.currentSelected]), [OUTLINE_EDGE, { color: SELECTED_COLOR, width: 2, alpha: 0.7 }]);
  }

  private renderMarked(): void {
    this.markedGraphics.clear();
    const marked = this.shown(this.currentMarked);
    for (const tile of marked) this.markedGraphics.poly(this.cornerPointsFor(tile)).fill({ color: MARK_COLOR, alpha: 0.6 });
    this.drawOutline(this.markedGraphics, marked, [{ color: OUTLINE_EDGE.color, width: 8, alpha: 0.85 }, { color: MARK_COLOR, width: 4, alpha: 1 }]);
  }

  private renderDragPreview(): void {
    this.dragPreviewGraphics.clear();
    const { muted, standardColor } = this.currentDragPreview;
    const [standardTiles, rejectedTiles, affectedFootprintTiles] =
      [this.currentDragPreview.standardTiles, this.currentDragPreview.rejectedTiles, this.currentDragPreview.affectedFootprintTiles].map((tiles) => this.shown(tiles));
    if (!this.isPreviewing()) return;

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

    for (const tile of rejectedTiles) {
      for (const stripe of hatching(this.cornerPointsFor(tile), HATCHING.pitch * this.lineScale, HATCHING.width * this.lineScale)) {
        this.dragPreviewGraphics.poly(stripe).fill({ color: HATCHING.color, alpha: HATCHING.alpha });
      }
    }

    this.drawOutline(this.dragPreviewGraphics, [...filteredStandard, ...rejectUnionMap.values()], PREVIEW_OUTLINE);
    this.drawOutline(this.dragPreviewGraphics, [...rejectUnionMap.values()], REJECT_OUTLINE);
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
