/**
 * Mouse and touch on the map: hover, click, drawing with a build tool, and moving or zooming the map.
 */

import type { Camera } from '../render/Camera';
import type { TileCoord, ScreenCoord } from '../types/coordinates';

export interface PointerCallbacks {
  /** Null also when a gesture ends without building: nothing is under the pointer any more, hover or footprint. */
  onTileHover: (tile: TileCoord | null) => void;
  /**
   * `screen` is the viewport-relative click position, for opening the inspector panel away from it.
   * True if something was built that no hover may cover until the pointer goes to another tile.
   */
  onTileClick: (tile: TileCoord, screen: ScreenCoord) => boolean | void;
  /** `screen` is where the drag ended, like that of a click, and so is the result. */
  onTileDrag?: (start: TileCoord, end: TileCoord, screen: ScreenCoord) => boolean | void;
  /** On every press (`start` equals `end`) and while drawing. */
  onDragPreview?: (start: TileCoord, end: TileCoord) => void;
  /** Fired once a click or drag of a tool begins, right after `pick` was asked for its place. */
  onPress?: () => void;
  /** True while the tool in hand does not build by dragging, so that a drag moves the map. */
  dragPans?: () => boolean;
  /** The tile that a pointer at `point` in world px means, or null beyond the edge of the map. */
  pick: (point: ScreenCoord) => TileCoord | null;
  /** The camera was moved by a drag or a pinch. */
  onCameraMove?: () => void;
}

type Gesture =
  /**
   * `from` is where the press was, in canvas coordinates; `moved` once the hand has left it, whatever tile it is over.
   * `mapMoved` once the map did under a still hand: that place shows another tile by now.
   */
  | { kind: 'draw'; start: TileCoord; end: TileCoord; from: ScreenCoord; moved: boolean; mapMoved: boolean }
  /** `tile` was pressed and is clicked on release; null once this moves the map, or if the press missed the map. */
  | { kind: 'pan'; last: ScreenCoord; moved: boolean; tile: TileCoord | null }
  | { kind: 'pinch'; ids: [number, number] };

/** A press that travels less than this many pixels is a click. */
const CLICK_SLOP = 8;

export class PointerHandler {
  private canvas: HTMLCanvasElement;
  private camera: Camera;
  private callbacks: PointerCallbacks;
  private lastHoverTile: TileCoord | null = null;
  /** Where the pointer was last seen, in canvas coordinates; null once it left, and for a finger, which rests nowhere. */
  private restingAt: ScreenCoord | null = null;
  /** Every finger or button that is down, and where, in canvas coordinates. */
  private pointers = new Map<number, ScreenCoord>();
  private gesture: Gesture | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    callbacks: PointerCallbacks
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.callbacks = callbacks;

    this.attachListeners();
  }

  private attachListeners(): void {
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('touchend', this.handleTouchEnd);
  }

  /** True from the press on, so that edge panning does not start under a drag that moves the map. */
  isPanning(): boolean {
    return this.gesture?.kind === 'pan' || this.gesture?.kind === 'pinch';
  }

  private canvasToTile(canvasX: number, canvasY: number): TileCoord | null {
    return this.callbacks.pick(this.camera.screenToWorld({ x: canvasX, y: canvasY }));
  }

  private toCanvas(event: PointerEvent): ScreenCoord {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  /** Nothing is hovered or about to be built; the next hover reports its tile again. */
  private clearHover(): void {
    this.lastHoverTile = null;
    this.callbacks.onTileHover(null);
  }

  /**
   * Pick again where the pointer rests and always report it: another tool picks by another rule, and a
   * building can grow or merge under a still pointer. Does nothing while a finger or button is down.
   */
  refreshHover(): void {
    if (this.pointers.size > 0 || this.restingAt === null) return;
    this.lastHoverTile = this.canvasToTile(this.restingAt.x, this.restingAt.y);
    this.callbacks.onTileHover(this.lastHoverTile);
  }

  /**
   * Pick again for a press with a still hand: the tower it was on lets one see through now, and the release must do what
   * the player sees by then. Touch has no hover, so there the press itself is what makes the tower fade.
   */
  refreshPress(): void {
    const gesture = this.gesture;
    if (gesture?.kind !== 'draw' || gesture.moved || gesture.mapMoved) return;
    const tile = this.canvasToTile(gesture.from.x, gesture.from.y);
    if (!tile || this.tilesEqual(tile, gesture.start)) return;
    gesture.start = gesture.end = tile;
    this.callbacks.onDragPreview?.(tile, tile);
  }

  /** The map moved, or was drawn anew, under a resting pointer, which is now on another tile, as if it had moved there itself. */
  followMap(): void {
    if (this.gesture?.kind === 'draw' && !this.gesture.moved) {
      // A press with a still hand is a click on its tile, however far the map scrolls before the release.
      this.gesture.mapMoved = true;
      return;
    }
    if (this.restingAt === null) return;
    if (this.gesture?.kind === 'draw') {
      this.drawTo(this.restingAt);
    } else if (this.pointers.size === 0) {
      this.hoverAt(this.restingAt);
    }
  }

  /** What was pressed or drawn was meant for another tool: the release builds and clicks nothing, so no outline stays until then. */
  dropAction(): void {
    if (this.gesture === null) return;
    if (this.gesture.kind === 'draw') this.gesture = null;
    else if (this.gesture.kind === 'pan') this.gesture.tile = null;
    this.clearHover();
  }

  private handlePointerDown = (event: PointerEvent): void => {
    // Only handle left mouse button
    if (event.button !== 0) return;

    const point = this.toCanvas(event);
    this.restingAt = event.pointerType === 'touch' ? null : point;
    this.pointers.set(event.pointerId, point);
    // Capture so pointerup fires even if the pointer leaves the canvas.
    this.canvas.setPointerCapture(event.pointerId);

    if (this.pointers.size > 1) {
      // A second finger means that the first was never meant to build.
      this.clearHover();
      this.moveMapWithRemaining();
      return;
    }

    const tile = this.canvasToTile(point.x, point.y);
    if (this.callbacks.dragPans?.()) {
      this.gesture = { kind: 'pan', last: point, moved: false, tile };
    } else if (tile) {
      this.gesture = { kind: 'draw', start: tile, end: tile, from: point, moved: false, mapMoved: false };
      this.callbacks.onPress?.();
    }
    // Touch has no hover, so this is its only look at the footprint before paying.
    if (tile) this.callbacks.onDragPreview?.(tile, tile);
  };

  /** The fingers still down go on moving the map; they build nothing until all are up. */
  private moveMapWithRemaining(): void {
    const [first, second] = this.pointers;
    if (second) this.gesture = { kind: 'pinch', ids: [first[0], second[0]] };
    else if (first) this.gesture = { kind: 'pan', last: first[1], moved: true, tile: null };
    else this.gesture = null;
  }

  private handlePointerMove = (event: PointerEvent): void => {
    const point = this.toCanvas(event);
    this.restingAt = event.pointerType === 'touch' ? null : point;
    if (this.pointers.has(event.pointerId)) {
      // The release never came, as after a context menu: without this the map would stick to the mouse.
      if (event.pointerType === 'mouse' && event.buttons === 0) this.handlePointerCancel(event);
      else this.moveGesture(event.pointerId, point);
      return;
    }
    if (!this.gesture) this.hoverAt(point);
  };

  private hoverAt(point: ScreenCoord): void {
    const tile = this.canvasToTile(point.x, point.y);
    if (this.tilesEqual(tile, this.lastHoverTile)) return;
    this.lastHoverTile = tile;
    this.callbacks.onTileHover(tile);
  }

  private drawTo(point: ScreenCoord): void {
    if (this.gesture?.kind !== 'draw') return;
    const tile = this.canvasToTile(point.x, point.y);
    if (!tile || this.tilesEqual(tile, this.gesture.end)) return;
    this.gesture.end = tile;
    // Emit raw drag endpoints; path resolution lives in the dispatcher
    this.callbacks.onDragPreview?.(this.gesture.start, tile);
  }

  private moveGesture(pointerId: number, point: ScreenCoord): void {
    const gesture = this.gesture;
    if (gesture?.kind === 'pinch') {
      const [a, b] = gesture.ids.map((id) => this.pointers.get(id)!);
      this.pointers.set(pointerId, point);
      const [a2, b2] = gesture.ids.map((id) => this.pointers.get(id)!);
      const middle = { x: (a2.x + b2.x) / 2, y: (a2.y + b2.y) / 2 };
      const ratio = Math.hypot(a2.x - b2.x, a2.y - b2.y) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      this.camera.pan(middle.x - (a.x + b.x) / 2, middle.y - (a.y + b.y) / 2);
      this.camera.zoomAround(this.camera.getZoom() * (ratio - 1), middle);
      this.callbacks.onCameraMove?.();
      return;
    }

    this.pointers.set(pointerId, point);
    if (gesture?.kind === 'pan') {
      const dx = point.x - gesture.last.x;
      const dy = point.y - gesture.last.y;
      if (!gesture.moved) {
        if (Math.hypot(dx, dy) < CLICK_SLOP) return;
        gesture.moved = true;
        gesture.tile = null;
        this.clearHover();
      }
      gesture.last = point;
      this.camera.pan(dx, dy);
      this.callbacks.onCameraMove?.();
    } else if (gesture) {
      // The map can scroll under a press, so a hand that only trembles is over another tile too.
      gesture.moved ||= Math.hypot(point.x - gesture.from.x, point.y - gesture.from.y) >= CLICK_SLOP;
      if (gesture.moved) this.drawTo(point);
    }
  }

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    const gesture = this.gesture;
    this.moveMapWithRemaining();
    if (gesture?.kind === 'pinch') return;

    const start = gesture?.kind === 'draw' ? gesture.start : gesture?.tile ?? null;
    if (start === null) {
      this.refreshHover();
      return;
    }
    const end = gesture?.kind === 'draw' ? gesture.end : start;
    const screen = { x: event.clientX, y: event.clientY };
    // The callbacks outline the end, so the next hover is the next other tile.
    this.lastHoverTile = end;
    const restsOnEnd = this.restingAt !== null && this.tilesEqual(this.canvasToTile(this.restingAt.x, this.restingAt.y), end);
    const built = this.tilesEqual(start, end) ? this.callbacks.onTileClick(start, screen) : this.callbacks.onTileDrag?.(start, end, screen);
    // A lifted finger rests nowhere. A mouse can rest on another tile than the one it clicked, and the next press acts there.
    if (event.pointerType === 'touch') this.clearHover();
    else if (this.restingAt) {
      // What was built can have moved the ground under a mouse that did not move: the tile it is on by now is no new one.
      if (built === true && restsOnEnd) this.lastHoverTile = this.canvasToTile(this.restingAt.x, this.restingAt.y);
      else this.hoverAt(this.restingAt);
    }
  };

  /** An interrupted gesture (e.g. a system gesture) builds nothing. */
  private handlePointerCancel = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    this.moveMapWithRemaining();
    this.clearHover();
  };

  private handlePointerLeave = (): void => {
    this.restingAt = null;
    // A captured drag owns the preview layer; its end clears it.
    if (this.gesture === null && this.lastHoverTile !== null) this.clearHover();
  };

  /** After a tap the browser clicks what is at its place by then: a button, if the sheet that the tap opened has just moved one there. */
  private handleTouchEnd = (event: TouchEvent): void => {
    // Once the finger has moved, Chrome lets nobody prevent this, and no click comes.
    if (event.cancelable) event.preventDefault();
  };

  private tilesEqual(a: TileCoord | null, b: TileCoord | null): boolean {
    if (a === null && b === null) return true;
    if (a === null || b === null) return false;
    return a.x === b.x && a.y === b.y;
  }

  detach(): void {
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('touchend', this.handleTouchEnd);
  }
}
