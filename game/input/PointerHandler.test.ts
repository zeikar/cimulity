/**
 * PointerHandler integration test — pins the canvas → world → tile picking path
 * through the elevation-aware inverse, and which gesture clicks, draws, or moves the map.
 *
 * PointerHandler is intentionally NOT in the coverage gate; this test catches
 * wiring regressions between camera.screenToWorld, screenToTileWithTerrain, and
 * the World/Terrain accessors that PointerHandler wires together.
 *
 * DOM is not available in the node test environment, so we stub the canvas with
 * a minimal event-target mock rather than using jsdom (jsdom is not installed).
 */

import { describe, it, expect, vi } from 'vitest';
import { PointerHandler } from './PointerHandler';
import { groundAt } from '../render/cityView';
import { getWorld } from '../core/worldStore';
import { tileToScreenWithHeight, ISO_CONFIG } from '../render/IsoTransform';
import type { Camera } from '../render/Camera';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { World } from '../core/World';

type EventCallback = (e: Event) => void;

/** Minimal event-target stub sufficient for PointerHandler's attach/detach and gestures. */
function makeStubCanvas(left = 0, top = 0): HTMLCanvasElement {
  const listeners: Map<string, EventCallback[]> = new Map();
  return {
    addEventListener(type: string, cb: EventCallback) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type)!.push(cb);
    },
    removeEventListener(type: string, cb: EventCallback) {
      const arr = listeners.get(type) ?? [];
      const idx = arr.indexOf(cb);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getBoundingClientRect() {
      return { left, top, right: left + 2000, bottom: top + 2000, width: 2000, height: 2000, x: left, y: top };
    },
    setPointerCapture: vi.fn(),
    dispatchEvent(event: Event) {
      const arr = listeners.get(event.type) ?? [];
      for (const cb of arr) cb(event);
      return true;
    },
  } as unknown as HTMLCanvasElement;
}

function send(canvas: HTMLCanvasElement, type: string, x: number, y: number, over: Partial<PointerEvent> = {}): void {
  canvas.dispatchEvent({ type, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', ...over } as PointerEvent);
}

/** Identity camera: world coords == canvas coords (no pan/zoom). */
function makeIdentityCamera(): Camera {
  return {
    screenToWorld: (s: ScreenCoord) => ({ x: s.x, y: s.y }),
  } as unknown as Camera;
}

function setTileCorners(world: World, x: number, y: number, h: number): void {
  const terrain = world.getTerrain();
  terrain.unsafeSetVertexHeight(x, y, h);
  terrain.unsafeSetVertexHeight(x + 1, y, h);
  terrain.unsafeSetVertexHeight(x + 1, y + 1, h);
  terrain.unsafeSetVertexHeight(x, y + 1, h);
}

describe('PointerHandler — elevation-aware picking', () => {
  it('cursor at lifted center of elevated tile (5,5,h=2) picks (5,5)', () => {
    const world = getWorld();
    // Raise (5,5) and all 8 neighbors to h=2 so that tileCornerHeights gives all corners
    // at 2 (Math.min(H, neighbors...) = 2), placing the deformed polygon top at
    // tileToScreenWithHeight({5,5}, 2) deterministically — independent of world state.
    for (let ny = 4; ny <= 6; ny++) {
      for (let nx = 4; nx <= 6; nx++) {
        setTileCorners(world, nx, ny, 2);
      }
    }

    // Not at the corner of the window, so that window and canvas coordinates differ.
    const canvas = makeStubCanvas(300, 40);
    const camera = makeIdentityCamera();

    let clickedTile: { x: number; y: number } | null = null;
    const handler = new PointerHandler(canvas, camera, {
      pick: (point) => groundAt(point, world),
      onTileHover: () => {},
      onTileClick: (tile) => { clickedTile = tile; },
    });

    // Compute world-space coords for the lifted center of tile (5,5) at h=2.
    // With identity camera, canvas coords == world coords.
    const liftedTop = tileToScreenWithHeight({ x: 5, y: 5 }, 2);
    const cursorX = liftedTop.x;
    const cursorY = liftedTop.y + ISO_CONFIG.TILE_HEIGHT / 2;

    send(canvas, 'pointerdown', cursorX + 300, cursorY + 40);
    send(canvas, 'pointerup', cursorX + 300, cursorY + 40);

    expect(clickedTile).not.toBeNull();
    expect(clickedTile!.x).toBe(5);
    expect(clickedTile!.y).toBe(5);

    handler.detach();
    for (let ny = 4; ny <= 6; ny++) {
      for (let nx = 4; nx <= 6; nx++) {
        setTileCorners(world, nx, ny, 0);
      }
    }
  });
});

describe('PointerHandler — gestures', () => {
  /** Flat ground and an identity camera, so tile (x, y) lies at a fixed place on the canvas. */
  function setup(tool: 'draws' | 'pans', pickDrawn?: (point: ScreenCoord) => TileCoord | null) {
    const world = new World(20, 20, { regenerate: false });
    const canvas = makeStubCanvas();
    /** How far the map was scrolled. */
    const scroll = { x: 0, y: 0 };
    const camera = { screenToWorld: (s: ScreenCoord) => ({ x: s.x + scroll.x, y: s.y + scroll.y }), pan: vi.fn(), zoomAround: vi.fn(), getZoom: () => 2 };
    const calls = { onTileHover: vi.fn(), onTileClick: vi.fn(), onTileDrag: vi.fn(), onDragPreview: vi.fn(), onCameraMove: vi.fn() };
    const handler = new PointerHandler(canvas, camera as unknown as Camera, { ...calls, pick: (point) => pickDrawn?.(point) ?? groundAt(point, world), dragPans: () => tool === 'pans' });
    const at = (x: number, y: number): [number, number] => {
      const top = tileToScreenWithHeight({ x, y }, world.getTerrain().getRenderHeight(x, y));
      return [top.x, top.y + ISO_CONFIG.TILE_HEIGHT / 2];
    };
    const mouse = (type: string, [x, y]: [number, number], over: Partial<PointerEvent> = {}) => send(canvas, type, x, y, over);
    const touch = (type: string, id: number, [x, y]: [number, number]) => send(canvas, type, x, y, { pointerId: id, pointerType: 'touch' });
    const builtNothing = () => {
      expect(calls.onTileClick).not.toHaveBeenCalled();
      expect(calls.onTileDrag).not.toHaveBeenCalled();
    };
    return { handler, canvas, camera, scroll, calls, at, mouse, touch, builtNothing };
  }

  it('a tap clicks its tile once and leaves no hover behind', () => {
    const { calls, at, touch } = setup('draws');
    touch('pointerdown', 7, at(5, 5));
    touch('pointerup', 7, at(5, 5));
    expect(calls.onTileClick.mock.calls).toEqual([[{ x: 5, y: 5 }, { x: at(5, 5)[0], y: at(5, 5)[1] }]]);
    expect(calls.onTileDrag).not.toHaveBeenCalled();
    expect(calls.onTileHover.mock.lastCall).toEqual([null]);
  });

  it('keeps the browser from clicking whatever a tap has brought to its place, until it is detached', () => {
    const { handler, canvas } = setup('pans');
    const touchEnd = (cancelable: boolean) => {
      const event = { type: 'touchend', cancelable, preventDefault: vi.fn() };
      canvas.dispatchEvent(event as unknown as Event);
      return event.preventDefault.mock.calls.length;
    };
    expect([true, false].map(touchEnd)).toEqual([1, 0]);
    handler.detach();
    expect(touchEnd(true)).toBe(0);
  });

  it('hovers and clicks what is drawn under the pointer, and the ground where nothing is', () => {
    // A tower on (5, 5) covers everything left of tile (7, 5).
    const { calls, at, mouse, touch } = setup('pans', ({ x }) => (x < at(7, 5)[0] ? { x: 5, y: 5 } : null));
    mouse('pointermove', at(3, 5), { buttons: 0 });
    mouse('pointermove', at(4, 5), { buttons: 0 });
    mouse('pointermove', at(8, 5), { buttons: 0 });
    expect(calls.onTileHover.mock.calls).toEqual([[{ x: 5, y: 5 }], [{ x: 8, y: 5 }]]);
    touch('pointerdown', 7, at(3, 5));
    touch('pointerup', 7, at(3, 5));
    expect(calls.onTileClick.mock.lastCall?.[0]).toEqual({ x: 5, y: 5 });
  });

  it('picks again under a still mouse when told to, but not once it left or while a finger or button is down', () => {
    let tower: { x: number; y: number } | null = { x: 5, y: 5 };
    const { handler, calls, at, mouse, touch } = setup('pans', () => tower);
    handler.refreshHover();
    expect(calls.onTileHover).not.toHaveBeenCalled();

    mouse('pointermove', at(3, 5), { buttons: 0 });
    handler.refreshHover();
    tower = null;
    handler.refreshHover();
    expect(calls.onTileHover.mock.calls).toEqual([[{ x: 5, y: 5 }], [{ x: 5, y: 5 }], [{ x: 3, y: 5 }]]);
    mouse('pointermove', at(3, 5), { buttons: 0 });
    mouse('pointerdown', at(3, 5));
    handler.refreshHover();
    expect(calls.onTileHover).toHaveBeenCalledTimes(3);
    mouse('pointerup', at(3, 5));

    mouse('pointerleave', at(3, 5));
    touch('pointerdown', 7, at(8, 5));
    touch('pointerup', 7, at(8, 5));
    calls.onTileHover.mockClear();
    handler.refreshHover();
    expect(calls.onTileHover).not.toHaveBeenCalled();
  });

  it('follows the map that scrolls under a still mouse, and reports only other tiles', () => {
    const { handler, scroll, calls, at, mouse } = setup('draws');
    const scrollTo = (x: number, y: number) => {
      scroll.x = at(x, y)[0] - at(5, 5)[0];
      scroll.y = at(x, y)[1] - at(5, 5)[1];
      handler.followMap();
    };
    scrollTo(6, 5);
    expect(calls.onTileHover).not.toHaveBeenCalled();
    scrollTo(5, 5);
    mouse('pointermove', at(5, 5), { buttons: 0 });
    for (const x of [5, 7, 7]) scrollTo(x, 5);
    expect(calls.onTileHover.mock.calls).toEqual([[{ x: 5, y: 5 }], [{ x: 7, y: 5 }]]);

    mouse('pointerdown', at(5, 5));
    mouse('pointermove', at(6, 5));
    for (const x of [7, 9, 9]) scrollTo(x, 5);
    expect(calls.onDragPreview.mock.calls.slice(1)).toEqual([[{ x: 7, y: 5 }, { x: 8, y: 5 }], [{ x: 7, y: 5 }, { x: 10, y: 5 }]]);
    mouse('pointerup', at(6, 5));
    expect(calls.onTileDrag.mock.lastCall?.slice(0, 2)).toEqual([{ x: 7, y: 5 }, { x: 10, y: 5 }]);
    expect(calls.onTileHover).toHaveBeenCalledTimes(2);

    // Pressed and released with a still hand while the map scrolls: a click, not a drawing.
    mouse('pointerdown', at(5, 5));
    scrollTo(12, 5);
    mouse('pointerup', at(5, 5));
    expect(calls.onTileClick.mock.lastCall?.[0]).toEqual({ x: 9, y: 5 });
  });

  it('a drawing keeps its first tile and takes its end anew when the same places mean other tiles', () => {
    let shift = 0;
    const seen = ({ x, y }: TileCoord) => ({ x: x + shift, y });
    const { handler, calls, at, mouse } = setup('draws', (point) => seen({ x: point.x < at(6, 5)[0] ? 5 : 8, y: 5 }));
    mouse('pointerdown', at(5, 5));
    mouse('pointermove', at(8, 5));
    shift = 3;
    handler.followMap();
    expect(calls.onDragPreview.mock.lastCall).toEqual([{ x: 5, y: 5 }, { x: 11, y: 5 }]);
    mouse('pointerup', at(8, 5));
    expect(calls.onTileDrag.mock.lastCall?.slice(0, 2)).toEqual([{ x: 5, y: 5 }, { x: 11, y: 5 }]);
  });

  it('a press while the map scrolls stays a click on its tile, with any tool and a hand that trembles', () => {
    for (const tool of ['draws', 'pans'] as const) {
      const { handler, scroll, calls, at, mouse } = setup(tool);
      const [x, y] = at(5, 5);
      const scrollOn = () => {
        scroll.x += at(7, 5)[0] - x;
        scroll.y += at(7, 5)[1] - y;
        handler.followMap();
      };
      mouse('pointermove', [x, y], { buttons: 0 });
      mouse('pointerdown', [x, y]);
      scrollOn();
      mouse('pointermove', [x + 7, y]);
      scrollOn();
      mouse('pointerup', [x + 7, y]);
      expect(calls.onTileClick.mock.calls.map(([tile]) => tile)).toEqual([{ x: 5, y: 5 }]);
      expect(calls.onTileDrag).not.toHaveBeenCalled();
      expect(calls.onDragPreview).toHaveBeenCalledTimes(1);
      // The next press would act on the tile that is under the mouse by now, so that one is outlined.
      expect(calls.onTileHover.mock.calls).toEqual([[{ x: 5, y: 5 }], [{ x: 9, y: 5 }]]);
    }
  });

  it('a finger that rests clicks what it sees once a tower lets it look through, and a drag starts there', () => {
    const [behind, deck] = [{ x: 4, y: 4 }, { x: 5, y: 5 }];
    let seen = behind;
    const { handler, calls, at, touch } = setup('draws', ({ x }) => (x < at(7, 5)[0] ? seen : null));
    const [x, y] = at(5, 5);
    touch('pointerdown', 7, [x, y]);
    touch('pointermove', 7, [x + 7, y]);
    seen = deck;
    handler.refreshPress();
    handler.refreshPress();
    expect(calls.onDragPreview.mock.calls).toEqual([[behind, behind], [deck, deck]]);
    touch('pointerup', 7, [x + 7, y]);
    expect(calls.onTileClick.mock.calls.map(([tile]) => tile)).toEqual([deck]);

    seen = behind;
    touch('pointerdown', 7, [x, y]);
    seen = deck;
    handler.refreshPress();
    touch('pointermove', 7, at(8, 5));
    touch('pointerup', 7, at(8, 5));
    expect(calls.onTileDrag.mock.lastCall?.slice(0, 2)).toEqual([deck, { x: 8, y: 5 }]);
  });

  it('a press keeps its tile when a tower fades after the hand or the map has moved', () => {
    const [behind, deck] = [{ x: 4, y: 4 }, { x: 5, y: 5 }];
    let seen = behind;
    const { handler, calls, at, touch } = setup('draws', ({ x }) => (x < at(7, 5)[0] ? seen : null));
    touch('pointerdown', 7, at(5, 5));
    touch('pointermove', 7, at(8, 5));
    seen = deck;
    handler.refreshPress();
    touch('pointerup', 7, at(8, 5));
    expect(calls.onTileDrag.mock.lastCall?.slice(0, 2)).toEqual([behind, { x: 8, y: 5 }]);

    // Turned or scrolled, the place under the finger is another one.
    seen = behind;
    touch('pointerdown', 7, at(5, 5));
    handler.followMap();
    seen = deck;
    handler.refreshPress();
    touch('pointerup', 7, at(5, 5));
    expect(calls.onTileClick.mock.calls.map(([tile]) => tile)).toEqual([behind]);
  });

  it('a drawing follows the map also from its start tile, once the hand has moved', () => {
    const { handler, scroll, calls, at, mouse } = setup('draws');
    const [x, y] = at(5, 5);
    const scrollTo = (tileX: number) => {
      scroll.x = at(tileX, 5)[0] - x;
      scroll.y = at(tileX, 5)[1] - y;
      handler.followMap();
    };
    mouse('pointerdown', [x, y]);
    mouse('pointermove', [x + 9, y]);
    expect(calls.onDragPreview).toHaveBeenCalledTimes(1);
    for (const tileX of [7, 5, 3]) scrollTo(tileX);
    expect(calls.onDragPreview.mock.calls.slice(1).map(([, end]) => end.x)).toEqual([7, 5, 3]);
    mouse('pointerup', [x + 9, y]);
    expect(calls.onTileDrag.mock.lastCall?.slice(0, 2)).toEqual([{ x: 5, y: 5 }, { x: 3, y: 5 }]);
  });

  it('a mouse click does not report its own tile as a new hover', () => {
    const { calls, at, mouse } = setup('draws');
    mouse('pointermove', at(5, 5), { buttons: 0 });
    mouse('pointerdown', at(5, 5));
    mouse('pointerup', at(5, 5));
    mouse('pointermove', at(5, 5), { buttons: 0 });
    expect(calls.onTileHover.mock.calls).toEqual([[{ x: 5, y: 5 }]]);
    mouse('pointermove', at(6, 5), { buttons: 0 });
    expect(calls.onTileHover.mock.lastCall).toEqual([{ x: 6, y: 5 }]);
    mouse('pointerleave', at(6, 5));
    expect(calls.onTileHover.mock.lastCall).toEqual([null]);
  });

  it('what is built moves the ground under a still mouse, and only another tile than the one it is on by then is hovered', () => {
    for (const tool of ['draws', 'pans'] as const) {
      let shift = 0;
      const { calls, at, mouse } = setup(tool, ({ x }) => ({ x: (x < at(6, 5)[0] ? 5 : 8) + shift, y: 5 }));
      const act = (built: boolean) => () => {
        shift++;
        return built;
      };
      calls.onTileClick.mockImplementation(act(true));
      calls.onTileDrag.mockImplementation(act(true));
      mouse('pointermove', at(5, 5), { buttons: 0 });
      calls.onTileHover.mockClear();
      mouse('pointerdown', at(5, 5));
      mouse('pointerup', at(5, 5));
      mouse('pointermove', at(5, 5), { buttons: 0 });
      expect(calls.onTileHover).not.toHaveBeenCalled();
      mouse('pointermove', at(8, 5), { buttons: 0 });
      expect(calls.onTileHover.mock.calls).toEqual([[{ x: 9, y: 5 }]]);
      if (tool === 'draws') {
        mouse('pointerdown', at(5, 5));
        mouse('pointermove', at(8, 5));
        mouse('pointerup', at(8, 5));
        expect(calls.onTileDrag).toHaveBeenCalledTimes(1);
        expect(calls.onTileHover).toHaveBeenCalledTimes(1);
      }

      // The next click of a terrain tool acts on the tile that its first one brought under the mouse.
      calls.onTileClick.mockImplementation(act(false));
      mouse('pointerdown', at(5, 5));
      const pressed = calls.onDragPreview.mock.lastCall![0];
      mouse('pointerup', at(5, 5));
      expect(calls.onTileHover.mock.lastCall).toEqual([{ ...pressed, x: pressed.x + 1 }]);
    }
  });

  it('a hand that trembles onto the next tile while it builds hovers that tile, where the next press acts', () => {
    for (const tool of ['draws', 'pans'] as const) {
      const { calls, at, mouse } = setup(tool);
      calls.onTileClick.mockReturnValue(true);
      const [[x, y], [nextX, nextY]] = [at(5, 5), at(6, 5)];
      const [edgeX, edgeY] = [(x + nextX) / 2, (y + nextY) / 2];
      mouse('pointermove', [edgeX - 3, edgeY], { buttons: 0 });
      mouse('pointerdown', [edgeX - 3, edgeY]);
      mouse('pointermove', [edgeX + 3, edgeY]);
      mouse('pointerup', [edgeX + 3, edgeY]);
      expect(calls.onTileClick.mock.calls.map(([tile]) => tile)).toEqual([{ x: 5, y: 5 }]);
      expect(calls.onTileHover.mock.calls).toEqual([[{ x: 5, y: 5 }], [{ x: 6, y: 5 }]]);
    }
  });

  it('a drag with a drawing tool previews, then builds on release and does not move the map', () => {
    const { handler, canvas, camera, calls, at, mouse } = setup('draws');
    mouse('pointerdown', at(5, 5));
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(1);
    mouse('pointermove', at(8, 5));
    expect(handler.isPanning()).toBe(false);
    expect(calls.onDragPreview.mock.calls).toEqual([[{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 5, y: 5 }, { x: 8, y: 5 }]]);
    expect(calls.onTileDrag).not.toHaveBeenCalled();
    mouse('pointerup', at(8, 5));
    expect(calls.onTileDrag.mock.calls).toEqual([[{ x: 5, y: 5 }, { x: 8, y: 5 }, { x: at(8, 5)[0], y: at(8, 5)[1] }]]);
    expect(calls.onTileClick).not.toHaveBeenCalled();
    expect(camera.pan).not.toHaveBeenCalled();
  });

  it('a second finger cancels the drawing, and both then move and zoom the map', () => {
    const { handler, camera, calls, at, touch, builtNothing } = setup('draws');
    touch('pointerdown', 1, at(5, 5));
    touch('pointermove', 1, [100, 200]);
    touch('pointerdown', 2, [200, 200]);
    expect(calls.onTileHover.mock.lastCall).toEqual([null]);
    expect(handler.isPanning()).toBe(true);
    const previews = calls.onDragPreview.mock.calls.length;
    touch('pointermove', 2, [250, 220]);
    expect(camera.pan).toHaveBeenLastCalledWith(25, 10);
    const ratio = Math.hypot(150, 20) / 100;
    expect(camera.zoomAround).toHaveBeenLastCalledWith(2 * (ratio - 1), { x: 175, y: 210 });
    expect(calls.onCameraMove).toHaveBeenCalledTimes(1);
    touch('pointerup', 1, [100, 200]);
    touch('pointerup', 2, [250, 220]);
    expect(calls.onDragPreview.mock.calls).toHaveLength(previews);
    expect(handler.isPanning()).toBe(false);
    builtNothing();
  });

  it('the finger that stays after a pinch moves the map and builds nothing', () => {
    const { camera, at, touch, builtNothing } = setup('draws');
    touch('pointerdown', 1, at(5, 5));
    touch('pointerdown', 2, at(9, 5));
    touch('pointerup', 1, at(5, 5));
    const [x, y] = at(9, 5);
    touch('pointermove', 2, [x + 3, y + 1]);
    expect(camera.pan).toHaveBeenLastCalledWith(3, 1);
    touch('pointerup', 2, [x + 3, y + 1]);
    builtNothing();
  });

  it('two of three fingers go on pinching when the third lifts', () => {
    const { camera, touch, builtNothing } = setup('draws');
    touch('pointerdown', 1, [100, 200]);
    touch('pointerdown', 2, [200, 200]);
    touch('pointerdown', 3, [300, 200]);
    touch('pointerup', 1, [100, 200]);
    touch('pointermove', 3, [400, 200]);
    expect(camera.zoomAround).toHaveBeenLastCalledWith(2, { x: 300, y: 200 });
    touch('pointerup', 2, [200, 200]);
    touch('pointerup', 3, [400, 200]);
    builtNothing();
  });

  it('with Select, 7 px still clicks and 9 px moves the map instead', () => {
    const { camera, calls, at, mouse } = setup('pans');
    const [x, y] = at(5, 5);
    mouse('pointerdown', [x, y]);
    mouse('pointermove', [x + 7, y]);
    mouse('pointerup', [x + 7, y]);
    expect(calls.onTileClick).toHaveBeenCalledTimes(1);
    expect(camera.pan).not.toHaveBeenCalled();
    mouse('pointerdown', [x, y]);
    mouse('pointermove', [x + 9, y]);
    mouse('pointermove', [x + 14, y]);
    mouse('pointerup', [x + 14, y]);
    // Each move adds its own distance, not the whole way from the press.
    expect(camera.pan.mock.calls).toEqual([[9, 0], [5, 0]]);
    expect(calls.onTileClick).toHaveBeenCalledTimes(1);
    expect(calls.onTileDrag).not.toHaveBeenCalled();
  });

  it('a press with a placed building shows its footprint; sliding away or a second finger clears it and builds nothing', () => {
    const { calls, at, touch, builtNothing } = setup('pans');
    const [x, y] = at(5, 5);
    touch('pointerdown', 1, [x, y]);
    expect(calls.onDragPreview.mock.calls).toEqual([[{ x: 5, y: 5 }, { x: 5, y: 5 }]]);
    touch('pointermove', 1, [x, y + 7]);
    expect(calls.onTileHover).not.toHaveBeenCalled();
    touch('pointermove', 1, [x, y + 8]);
    expect(calls.onTileHover.mock.calls).toEqual([[null]]);
    touch('pointerup', 1, [x, y + 8]);

    touch('pointerdown', 1, [x, y]);
    touch('pointerdown', 2, [x + 40, y]);
    expect(calls.onTileHover).toHaveBeenCalledTimes(2);
    touch('pointerup', 2, [x + 40, y]);
    touch('pointerup', 1, [x, y]);
    builtNothing();
  });

  it('a cancelled gesture, or one whose release was lost, builds nothing', () => {
    const { handler, calls, at, mouse, touch, builtNothing } = setup('draws');
    touch('pointerdown', 1, at(5, 5));
    touch('pointermove', 1, at(8, 5));
    touch('pointercancel', 1, at(8, 5));
    expect(calls.onTileHover.mock.lastCall).toEqual([null]);
    touch('pointerup', 1, at(8, 5));

    mouse('pointerdown', at(5, 5));
    mouse('pointermove', at(8, 5), { buttons: 0 });
    mouse('pointerup', at(8, 5));
    builtNothing();
    handler.detach();
  });

  it('a press or drawing that is dropped leaves no outline, builds nothing on release, and the pointer hovers again after it', () => {
    for (const tool of ['draws', 'pans'] as const) {
      const { handler, camera, calls, at, mouse, builtNothing } = setup(tool);
      const end = at(tool === 'draws' ? 8 : 5, 5);
      mouse('pointerdown', at(5, 5));
      mouse('pointermove', end);
      const previews = calls.onDragPreview.mock.calls.length;
      handler.dropAction();
      handler.refreshHover();
      mouse('pointermove', [end[0] + 2, end[1]]);
      expect(calls.onTileHover.mock.calls).toEqual([[null]]);
      expect(calls.onDragPreview).toHaveBeenCalledTimes(previews);
      mouse('pointerup', end);
      builtNothing();
      expect(calls.onTileHover.mock.calls).toEqual([[null], [{ x: tool === 'draws' ? 8 : 5, y: 5 }]]);
      mouse('pointerdown', at(5, 5));
      mouse('pointerup', at(5, 5));
      expect(calls.onTileClick).toHaveBeenCalledTimes(1);

      // The map still follows a mouse that was moving it.
      mouse('pointerdown', at(5, 5));
      handler.dropAction();
      mouse('pointermove', [at(5, 5)[0] + 9, at(5, 5)[1]]);
      expect(camera.pan.mock.calls).toEqual(tool === 'pans' ? [[9, 0]] : []);
    }
  });

  it('ignores the right button and presses beside the map', () => {
    const { at, mouse, builtNothing } = setup('draws');
    mouse('pointerdown', at(5, 5), { button: 2 });
    mouse('pointerup', at(5, 5), { button: 2 });
    mouse('pointerdown', [1900, 10]);
    mouse('pointermove', at(5, 5));
    mouse('pointerup', at(5, 5));
    builtNothing();
  });
});
