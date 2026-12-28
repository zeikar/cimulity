/**
 * Marks on the ground: the hovered and the selected tile, the place that `Show` went to, the bus stops and what they can join while one is in hand, and what a tool would do.
 * It is given tiles of core and turns them when it draws, so a mark stays on its ground whatever side the city is seen from.
 * A building is marked by BuildingOutline instead.
 */

import { Container, Graphics } from 'pixi.js';
import { projectTileCornerScreen, tileToScreenWithHeight } from './IsoTransform';
import { ELEVATION_HEIGHT, roadHeight, tilesTouching, tileVertices } from '../core/Terrain';
import type { VertexWrite } from '../core/Terrain';
import type { Rect } from '../core/buildingFootprint';
import { footprintCells } from '../core/zoneGrowth';
import type { TileLayer } from '../core/TileLayer';
import type { TileCoord, ScreenCoord } from '../types/coordinates';
import type { PlannedBuildings } from './structureLook';
import type { CornerHeights } from './terrain/tileCornerHeights';
import { outlineLoops } from './areaOutline';
import { hatching } from './hatching';
import { NOT_TURNED, type Turn } from './turn';
import { WATER_COLOR } from './visuals/palette';
import { planDiamondShading } from './visuals/polygon/diamondShading';
import { shadeColor } from './visuals/polygon/cubePalette';
import { BUS_STOP, SUBWAY } from './visuals/style/buildingColors';

export const REJECT_COLOR = 0xff3b30;
const MARK_COLOR = 0xffd23f;
export const HOVER_COLOR = 0xffffff;
export const SELECTED_COLOR = 0xffff00;
const MUTED_COLOR = 0x6a6a6a;
const STANDARD_ALPHA = 0.4;
const MUTED_ALPHA = 0.2;
const REJECT_ALPHA = 0.5;
/** Of the tiles that refuse a whole road: on bright grass half a red is an orange. */
const BLOCKING_ALPHA = 0.8;
/** Of the marks on bus stops and what they can join. */
const STOP_ALPHA = 0.7;
const STATION_ALPHA = 0.2;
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
/** Bare earth: a tile beside the action that tilts with it, and land that comes out of the water. `relief`: power of the light on its slope, stronger than on ground, because it shows through. */
const EARTH = { color: 0xd9a55b, alpha: 0.7, relief: 1.5 } as const;
/** Of toWater and toLand: nearly opaque, or blue over grass would look like the tint of the tool. */
const SHORE_ALPHA = 0.9;
/** A corner that moves, from its old to its new height: a flat colour cannot show height. White goes up, amber down. */
export const ARROW = { edge: 0x24323a, up: 0xffffff, down: 0xffc861, stem: 2.5, head: 5, rim: 1.25 } as const;

export interface DragPreviewInput {
  /** The corners of core that will move: the preview lies on the ground as it will be. */
  ground: readonly VertexWrite[];
  standardTiles: TileCoord[];
  rejectedTiles: TileCoord[];
  /** Cells belonging to buildings whose entire footprint will be removed by
   *  this action (bulldoze, or a zone of another type): red like rejectedTiles, but without their stripes. */
  affectedFootprintTiles: TileCoord[];
  /** Those of the standard tiles that turn from land to water, or that a road would cross on a bridge, and from water to land: in the colour of water and of earth. */
  toWater: readonly TileCoord[];
  toLand: readonly TileCoord[];
  /** The tiles become a road, which lies on a bridge where there is water. */
  isRoad: boolean;
  muted: boolean;
  standardColor: number;
  /** What GhostRenderer draws on the tiles; null for a tool that builds none. */
  buildings: PlannedBuildings | null;
}

const NO_PREVIEW: DragPreviewInput = {
  ground: [], standardTiles: [], rejectedTiles: [], affectedFootprintTiles: [], toWater: [], toLand: [], isRoad: false, muted: false, standardColor: 0x4a4a4a, buildings: null,
};

export class SelectionRenderer {
  private container: Container;
  private hoverGraphics: Graphics;
  private selectedGraphics: Graphics;
  private markedGraphics: Graphics;
  private readonly stopGraphics = new Graphics();
  private readonly placeGraphics = new Graphics();
  private dragPreviewGraphics: Graphics;
  /** Between the previewed area and the arrows, which must not lie behind a wall. */
  readonly ghostLayer = new Container();
  private arrowGraphics: Graphics;
  private currentHover: TileCoord | null = null;
  private currentSelected: TileCoord | null = null;
  private currentMarked: ReadonlyArray<TileCoord> = [];
  private stops: TileLayer | null = null;
  private stopRevision = -1;
  private places: readonly Rect[] = [];
  private currentDragPreview = NO_PREVIEW;
  /** Latest corner-heights callback injected by refreshIfDirty. Until the first call all ground is at height 0. */
  private getCorners: (x: number, y: number) => CornerHeights = () => ({ topH: 0, rightH: 0, bottomH: 0, leftH: 0 });
  /** New heights of the corners of the picture (see cornerKey), only while the preview is drawn: hover and selection lie on the real ground. */
  private planned: ReadonlyMap<number, number> = new Map();
  /** What is drawn lies on a road that does not stand yet. */
  private onRoad = false;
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
    this.arrowGraphics = new Graphics();

    this.container.addChild(this.placeGraphics, this.stopGraphics, this.markedGraphics);
    this.container.addChild(this.selectedGraphics);
    this.container.addChild(this.dragPreviewGraphics, this.ghostLayer, this.arrowGraphics); // Drag preview below hover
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

  /** Mark every bus stop, none for null: in a dense city most of them stand behind buildings. Call it in every frame. */
  setStops(stops: TileLayer | null): void {
    if (stops === this.stops && stops?.revision === this.stopRevision) return;
    this.stops = stops;
    this.renderStops();
  }

  /** Mark the entrances and stations that a bus stop beside them would join. Call it in every frame, with the same list while nothing changed. */
  setChangePlaces(places: readonly Rect[]): void {
    if (places === this.places) return;
    this.places = places;
    this.renderPlaces();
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
    this.currentDragPreview = NO_PREVIEW;
    this.renderDragPreview();
  }

  getDragPreview(): DragPreviewInput {
    return this.currentDragPreview;
  }

  /**
   * Unconditionally re-renders all highlight layers.
   * Bypasses equality guards — for what refreshIfDirty watches.
   */
  forceRedraw(): void {
    this.renderPlaces();
    this.renderStops();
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
    const c = this.cornersFor(tile);
    return [
      projectTileCornerScreen(tile, 'top',    c.topH),
      projectTileCornerScreen(tile, 'right',  c.rightH),
      projectTileCornerScreen(tile, 'bottom', c.bottomH),
      projectTileCornerScreen(tile, 'left',   c.leftH),
    ];
  }

  private cornersFor(tile: TileCoord): CornerHeights {
    const { topH, rightH, bottomH, leftH } = this.getCorners(tile.x, tile.y);
    const [top, right, bottom, left] = tileVertices(tile.x, tile.y).map(([x, y]) => this.planned.get(this.cornerKey(x, y)));
    const lies = this.onRoad ? roadHeight : (height: number) => height;
    return { topH: lies(top ?? topH), rightH: lies(right ?? rightH), bottomH: lies(bottom ?? bottomH), leftH: lies(left ?? leftH) };
  }

  private cornerKey(x: number, y: number): number {
    return y * (this.turn.width + 1) + x;
  }

  /** The real height of a corner of the picture. */
  private heightAt(x: number, y: number): number {
    const tile = { x: Math.min(x, this.turn.width - 1), y: Math.min(y, this.turn.height - 1) };
    const { topH, rightH, bottomH, leftH } = this.getCorners(tile.x, tile.y);
    if (x === tile.x) return y === tile.y ? topH : leftH;
    return y === tile.y ? rightH : bottomH;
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

  private renderStops(): void {
    this.stopGraphics.clear();
    if (this.stops === null) return;
    this.stopRevision = this.stops.revision;
    const { width } = this.stops;
    this.drawStops(this.stopGraphics, this.stops.cells().map((cell) => ({ x: cell % width, y: Math.floor(cell / width) })), BUS_STOP.sign);
  }

  private renderPlaces(): void {
    this.placeGraphics.clear();
    // One by one, or a station and the entrance beside it would run into one odd shape; and clear, or nobody would know the building below for a station.
    for (const place of this.places) this.drawStops(this.placeGraphics, footprintCells(place), SUBWAY.line, place.w > 1 ? STATION_ALPHA : STOP_ALPHA);
  }

  private drawStops(graphics: Graphics, cells: ReadonlyArray<TileCoord>, color: number, alpha = STOP_ALPHA): void {
    const tiles = this.shown(cells);
    for (const tile of tiles) graphics.poly(this.cornerPointsFor(tile)).fill({ color, alpha });
    this.drawOutline(graphics, tiles, [{ ...OUTLINE_EDGE, width: 6, alpha: 0.85 }, { color, width: 3, alpha: 1 }]);
  }

  private renderDragPreview(): void {
    this.dragPreviewGraphics.clear();
    this.arrowGraphics.clear();
    const { muted, standardColor } = this.currentDragPreview;
    const [standardTiles, rejectedTiles, affectedFootprintTiles] =
      [this.currentDragPreview.standardTiles, this.currentDragPreview.rejectedTiles, this.currentDragPreview.affectedFootprintTiles].map((tiles) => this.shown(tiles));
    if (!this.isPreviewing()) return;

    const ground = this.currentDragPreview.ground.map(({ vx, vy, height }): VertexWrite => {
      const { x, y } = this.turn.point({ x: vx, y: vy });
      return { vx: x, vy: y, height };
    });
    this.planned = new Map(ground.map(({ vx, vy, height }) => [this.cornerKey(vx, vy), height]));
    this.drawEarth(ground, [...standardTiles, ...rejectedTiles]);
    this.onRoad = this.currentDragPreview.isRoad;

    // Pass 2: build deduped reject union (rejectedTiles ∪ affectedFootprintTiles).
    const rejectUnionMap = new Map<string, TileCoord>();
    for (const t of rejectedTiles) rejectUnionMap.set(`${t.x},${t.y}`, t);
    for (const t of affectedFootprintTiles) rejectUnionMap.set(`${t.x},${t.y}`, t);
    const rejectUnionKeys = new Set(rejectUnionMap.keys());

    // Pass 1: standard tiles, excluding any cell in the reject union.
    const stdColor = muted ? MUTED_COLOR : standardColor;
    const stdAlpha = muted ? MUTED_ALPHA : STANDARD_ALPHA;
    const filteredStandard = standardTiles.filter((t) => !rejectUnionKeys.has(`${t.x},${t.y}`));
    const [toWater, toLand] = [this.currentDragPreview.toWater, this.currentDragPreview.toLand].map((tiles) => this.shown(tiles));
    const shoreKeys = new Set([...toWater, ...toLand].map((t) => `${t.x},${t.y}`));
    this.drawDragTiles(filteredStandard.filter((t) => !shoreKeys.has(`${t.x},${t.y}`)), stdColor, stdAlpha);
    this.drawDragTiles(toWater, WATER_COLOR, SHORE_ALPHA);
    // On open water the blue alone would not show.
    if (this.onRoad) this.drawDragTiles(toWater, stdColor, stdAlpha);
    this.drawDragTiles(toLand, EARTH.color, SHORE_ALPHA);

    // Pass 2: reject union drawn exactly once.
    this.drawDragTiles([...rejectUnionMap.values()], REJECT_COLOR, muted ? BLOCKING_ALPHA : REJECT_ALPHA);

    for (const tile of rejectedTiles) {
      for (const stripe of hatching(this.cornerPointsFor(tile), HATCHING.pitch * this.lineScale, HATCHING.width * this.lineScale)) {
        this.dragPreviewGraphics.poly(stripe).fill({ color: HATCHING.color, alpha: HATCHING.alpha });
      }
    }

    this.drawOutline(this.dragPreviewGraphics, [...filteredStandard, ...rejectUnionMap.values()], PREVIEW_OUTLINE);
    this.drawOutline(this.dragPreviewGraphics, [...rejectUnionMap.values()], REJECT_OUTLINE);
    this.planned = new Map();
    this.onRoad = false;
    this.drawArrows(ground);
  }

  private drawEarth(ground: readonly VertexWrite[], action: readonly TileCoord[]): void {
    const own = new Set(action.map(({ x, y }) => `${x},${y}`));
    for (const tile of tilesTouching(ground, this.turn.width, this.turn.height)) {
      if (own.has(`${tile.x},${tile.y}`)) continue;
      const { brightnessNorth, brightnessEast, brightnessSouth, brightnessWest } = planDiamondShading(this.cornersFor(tile));
      // The mean of its two halves: the other two of the four are always 1.
      const brightness = (brightnessNorth + brightnessEast + brightnessSouth + brightnessWest) / 2 - 1;
      this.dragPreviewGraphics.poly(this.cornerPointsFor(tile))
        .fill({ color: shadeColor(EARTH.color, brightness ** EARTH.relief), alpha: EARTH.alpha })
        .stroke({ ...OUTLINE_EDGE, width: this.lineScale });
    }
  }

  /**
   * Fills and no strokes, all of a colour in one: a drag over the whole map moves thousands of corners, and Pixi needs 50 ms and
   * more to work out that many round line ends.
   */
  private drawArrows(ground: readonly VertexWrite[]): void {
    const graphics = this.arrowGraphics;
    const head = ARROW.head * this.lineScale;
    const half = (ARROW.stem * this.lineScale) / 2;
    // Below zoom 0.5 the arrows would grow into one another, so the longest of a few neighbours stands for all that go its way.
    const every = Math.ceil(this.lineScale / 2);
    const longest = new Map<string, { corner: VertexWrite; steps: number }>();
    for (const corner of ground) {
      const steps = corner.height - this.heightAt(corner.vx, corner.vy);
      const key = `${Math.floor(corner.vx / every)},${Math.floor(corner.vy / every)},${steps > 0}`;
      if (Math.abs(steps) > Math.abs(longest.get(key)?.steps ?? 0)) longest.set(key, { corner, steps });
    }
    const arrows = [...longest.values()].map(({ corner, steps }) => {
      const { x, y: tip } = tileToScreenWithHeight({ x: corner.vx, y: corner.vy }, corner.height);
      const way = steps > 0 ? -1 : 1;
      // Zoomed out, a step is shorter than the head: the arrow then starts beyond the old height.
      const length = Math.max(Math.abs(steps) * ELEVATION_HEIGHT, head * 2);
      return { x, tip, way, neck: tip - way * head * 1.3, foot: tip - way * length };
    });
    const paint = (some: typeof arrows, color: number, rim: number) => {
      if (some.length === 0) return;
      const wide = head + rim * 1.6;
      for (const { x, tip, way, neck, foot } of some) {
        graphics.rect(x - half - rim, Math.min(neck, foot - way * rim), 2 * (half + rim), Math.abs(foot - neck) + rim);
        graphics.poly([{ x, y: tip + way * rim * 1.6 }, { x: x + wide, y: neck - way * rim }, { x: x - wide, y: neck - way * rim }]);
      }
      graphics.fill({ color });
    };
    paint(arrows, ARROW.edge, ARROW.rim * this.lineScale);
    paint(arrows.filter(({ way }) => way < 0), ARROW.up, 0);
    paint(arrows.filter(({ way }) => way > 0), ARROW.down, 0);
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
    this.stopGraphics.destroy();
    this.dragPreviewGraphics.destroy();
    this.ghostLayer.destroy();
    this.arrowGraphics.destroy();
  }
}
