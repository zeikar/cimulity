/**
 * Camera control from user input
 */

import type { Camera } from '../render/Camera';
import type { ScreenCoord } from '../types/coordinates';
import { isPageZoomed } from './pageZoom';

export interface CameraControlCallbacks {
  onCameraUpdate: (x: number, y: number, zoom: number) => void;
  /** True while a drag or two fingers move the map themselves. */
  isPanning: () => boolean;
}

/** Where each key pushes the map: the view goes the way of the arrow, so the map goes the other way. */
const ARROWS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: 1, y: 0 },
  ArrowRight: { x: -1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
};

/** Plus also without Shift, and what Shift makes of minus. The number pad types the same signs. */
const ZOOM_KEYS: Record<string, 1 | -1> = { '+': 1, '=': 1, '-': -1, '_': -1 };
/** A press zooms as one notch of the wheel does; a held key repeats some 30 times a second. */
const ZOOM_PRESS = 0.18;
const ZOOM_REPEAT = 0.05;

/** The side panels, the goal card and the tier message. */
const PANELS = 'aside, [data-panel]';

/** How close to an edge of the window the mouse scrolls the map, in px. */
const EDGE_MARGIN = 32;
/** Over the top bar, whose numbers lie within 32 px of the edge: reading them must not move the map, a push against the edge still does. */
const BAR_MARGIN = 8;

export class CameraController {
  private canvas: HTMLCanvasElement;
  private camera: Camera;
  private callbacks: CameraControlCallbacks;
  private isEdgePanning: boolean = false;
  private rafId: number | null = null;
  private lastFrameTime: number = 0;
  private pointerX: number = 0;
  private pointerY: number = 0;
  /** Arrow keys that are down. Kept apart from edge panning, which ends whenever the mouse leaves the edge. */
  private heldArrows = new Set<string>();
  /** Pixels a second, at the very edge or with an arrow key. */
  private panSpeed: number = 600;
  private edgePanMargin: number = EDGE_MARGIN;

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    callbacks: CameraControlCallbacks
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.callbacks = callbacks;

    this.attachListeners();
  }

  private attachListeners(): void {
    // On the window, not the canvas: the bar and the toolbar lie along the edges, and a pinch over a panel would zoom the page.
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.releaseArrows);
    document.documentElement.addEventListener('pointerleave', this.handlePointerLeave);
  }

  private handlePointerMove = (event: PointerEvent): void => {
    // Pointing at a control means using it, not moving the map, and a finger has no way past the edge.
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(`button, a, [role=toolbar], ${PANELS}`) || event.pointerType === 'touch' || this.callbacks.isPanning()) {
      this.stopEdgePan();
      return;
    }
    this.edgePanMargin = target?.closest('header') ? BAR_MARGIN : EDGE_MARGIN;
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = event.clientX - rect.left;
    this.pointerY = event.clientY - rect.top;
    this.startEdgePanIfNeeded(rect.width, rect.height);
  };

  private handlePointerLeave = (): void => {
    this.stopEdgePan();
  };

  private handleWheel = (event: WheelEvent): void => {
    // Browsers report a pinch on a touchpad as a wheel turned with Ctrl; a zoomed page needs it first. Without Ctrl, a wheel over a panel scrolls the panel.
    if (event.ctrlKey ? isPageZoomed() : event.target !== this.canvas) return;
    event.preventDefault();

    // A factor, not a step: one notch looks the same at every zoom, 16 to 20%.
    let steps = -event.deltaY * 0.0015;
    // A pinch by the factor f sends -100 * ln(f). It comes in many small parts, so the limit only holds back Ctrl with a mouse wheel.
    if (event.ctrlKey) steps = Math.max(-0.18, Math.min(0.18, -event.deltaY / 100));

    // Get cursor position relative to canvas
    const rect = this.canvas.getBoundingClientRect();
    const pivotX = event.clientX - rect.left;
    const pivotY = event.clientY - rect.top;

    this.zoom(steps, { x: pivotX, y: pivotY });
  };

  private zoom(steps: number, pivot: ScreenCoord): void {
    this.camera.zoomAround(this.camera.getZoom() * (Math.exp(steps) - 1), pivot);
    this.notifyCameraUpdate();
  }

  private notifyCameraUpdate(): void {
    const pos = this.camera.getPosition();
    this.callbacks.onCameraUpdate(pos.x, pos.y, this.camera.getZoom());
  }

  private startEdgePanIfNeeded(width: number, height: number): void {
    const inEdge =
      this.pointerX < this.edgePanMargin ||
      this.pointerX > width - this.edgePanMargin ||
      this.pointerY < this.edgePanMargin ||
      this.pointerY > height - this.edgePanMargin;

    if (inEdge && !this.isEdgePanning) {
      this.isEdgePanning = true;
      this.canvas.style.cursor = 'move';
      this.startPanning();
    } else if (!inEdge && this.isEdgePanning) {
      this.stopEdgePan();
    }
  }

  private startPanning(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.panStep);
  }

  private panStep = (time: number): void => {
    this.rafId = null;
    if (!this.isEdgePanning && this.heldArrows.size === 0) return;

    const distance = (this.panSpeed * Math.max(0, time - this.lastFrameTime)) / 1000;
    this.lastFrameTime = time;

    let panX = 0;
    let panY = 0;
    if (this.isEdgePanning) {
      const { width, height } = this.canvas.getBoundingClientRect();
      panX = this.edgePull(this.pointerX, width);
      panY = this.edgePull(this.pointerY, height);
    }
    for (const key of this.heldArrows) {
      panX += ARROWS[key].x;
      panY += ARROWS[key].y;
    }

    if (panX !== 0 || panY !== 0) {
      this.camera.pan(panX * distance, panY * distance);
      this.notifyCameraUpdate();
    }

    this.rafId = requestAnimationFrame(this.panStep);
  };

  /** 1 at the near edge, -1 at the far one, falling to 0 at the margin. */
  private edgePull(at: number, size: number): number {
    if (at < this.edgePanMargin) return 1 - at / this.edgePanMargin;
    if (at > size - this.edgePanMargin) return (size - at) / this.edgePanMargin - 1;
    return 0;
  }

  private stopEdgePan(): void {
    this.isEdgePanning = false;
    this.canvas.style.cursor = 'default';
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    // With a modifier the keys belong to the browser, and macOS reports no release of a key while Cmd is down.
    if (event.ctrlKey || event.metaKey || event.altKey) return this.releaseArrows();
    const zoom = ZOOM_KEYS[event.key];
    if (zoom !== undefined) {
      if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
      event.preventDefault();
      const { width, height } = this.canvas.getBoundingClientRect();
      return this.zoom(zoom * (event.repeat ? ZOOM_REPEAT : ZOOM_PRESS), { x: width / 2, y: height / 2 });
    }
    if (!(event.key in ARROWS)) return;
    // Fields and sliders use these keys themselves, and a panel scrolls with them.
    if (event.target instanceof Element && event.target.closest(`input, textarea, select, ${PANELS}`)) return;
    event.preventDefault();
    this.heldArrows.add(event.key);
    this.startPanning();
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.heldArrows.delete(event.key);
  };

  /** Also when the window loses the focus: the release then goes to another one. */
  private releaseArrows = (): void => {
    this.heldArrows.clear();
  };

  detach(): void {
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.releaseArrows);
    document.documentElement.removeEventListener('pointerleave', this.handlePointerLeave);
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
  }
}
