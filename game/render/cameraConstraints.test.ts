import { describe, it, expect } from 'vitest';
import { keepOnMap, centerOffset } from './cameraConstraints';
import { screenToTileRaw, tileToScreen } from './IsoTransform';

const MAP = 64;
const VIEWPORTS = [[1440, 900], [390, 844]] as const;
const ZOOMS = [0.25, 1, 2];

describe('keepOnMap', () => {
  /** Tile in the middle of the window, with fractions, for a camera put on `tile` and then kept on the map. */
  const middleFor = (tile: { x: number; y: number }, vpW: number, vpH: number, zoom: number) => {
    const at = keepOnMap(centerOffset(tileToScreen(tile), vpW, vpH, zoom), zoom, MAP, MAP, vpW, vpH);
    return screenToTileRaw((vpW / 2 - at.x) / zoom, (vpH / 2 - at.y) / zoom);
  };

  it.each(ZOOMS)('leaves every view alone whose middle is on the map, at zoom %d', (zoom) => {
    for (const [vpW, vpH] of VIEWPORTS) {
      for (const tile of [{ x: 0, y: 0 }, { x: 63, y: 0 }, { x: 0, y: 63 }, { x: 63, y: 63 }, { x: 20.3, y: 41.7 }]) {
        const at = centerOffset(tileToScreen(tile), vpW, vpH, zoom);
        const kept = keepOnMap(at, zoom, MAP, MAP, vpW, vpH);
        expect(kept.x).toBeCloseTo(at.x, 6);
        expect(kept.y).toBeCloseTo(at.y, 6);
      }
    }
  });

  it.each(ZOOMS)('brings the middle back to the nearest side or corner, at zoom %d', (zoom) => {
    for (const [vpW, vpH] of VIEWPORTS) {
      for (const [from, to] of [
        [{ x: -500, y: 30 }, { x: 0, y: 30 }],
        [{ x: 70, y: 30 }, { x: 64, y: 30 }],
        [{ x: 30, y: -1 }, { x: 30, y: 0 }],
        // The empty space beside the west corner, which a box around the map would allow.
        [{ x: -30, y: 34 }, { x: 0, y: 34 }],
        [{ x: 90, y: 90 }, { x: 64, y: 64 }],
        [{ x: 90, y: -90 }, { x: 64, y: 0 }],
      ]) {
        const middle = middleFor(from, vpW, vpH, zoom);
        expect(middle.x).toBeCloseTo(to.x, 6);
        expect(middle.y).toBeCloseTo(to.y, 6);
      }
    }
  });

  it('meets the limit without a jump and slides along the side', () => {
    const zoom = 1;
    const [vpW, vpH] = VIEWPORTS[0];
    let at = centerOffset(tileToScreen({ x: 32, y: 2 }), vpW, vpH, zoom);
    let slid = 0;
    // To the right, over the north-east side, down along it to the east corner.
    for (let i = 0; i < 400; i++) {
      const next = keepOnMap({ x: at.x - 10, y: at.y }, zoom, MAP, MAP, vpW, vpH);
      expect(Math.hypot(next.x - at.x, next.y - at.y)).toBeLessThanOrEqual(10 + 1e-9);
      if (next.y < at.y - 1) slid++;
      at = next;
    }
    expect(slid).toBeGreaterThan(100);
    const corner = centerOffset(tileToScreen({ x: 64, y: 0 }), vpW, vpH, zoom);
    expect(at.x).toBeCloseTo(corner.x, 6);
    expect(at.y).toBeCloseTo(corner.y, 6);
  });

  it('knows a map that is not square', () => {
    const at = keepOnMap(centerOffset(tileToScreen({ x: 40, y: 20 }), 800, 600, 1), 1, 32, 16, 800, 600);
    expect(at).toEqual(centerOffset(tileToScreen({ x: 32, y: 16 }), 800, 600, 1));
  });
});

describe('centerOffset', () => {
  it('puts the point in the middle of the viewport at every zoom', () => {
    // x = 640 - 0, y = 360 - 1024 * zoom
    expect(centerOffset({ x: 0, y: 1024 }, 1280, 720, 1)).toEqual({ x: 640, y: -664 });
    expect(centerOffset({ x: 0, y: 1024 }, 1280, 720, 0.25)).toEqual({ x: 640, y: 104 });
    expect(centerOffset({ x: 256, y: 384 }, 1280, 720, 1)).toEqual({ x: 384, y: -24 });
  });
});
