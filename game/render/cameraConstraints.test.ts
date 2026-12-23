import { describe, it, expect } from 'vitest';
import { mapWorldExtent, cameraBounds, centerOffset } from './cameraConstraints';
import { tileToScreen } from './IsoTransform';

describe('mapWorldExtent', () => {
  it('returns correct bounds for a 64×64 map', () => {
    expect(mapWorldExtent(64, 64)).toEqual({
      minX: -2048,
      maxX: 2048,
      minY: 0,
      maxY: 2048,
    });
  });

  it('returns correct bounds for a rectangular 32×16 map', () => {
    expect(mapWorldExtent(32, 16)).toEqual({
      minX: -512,
      maxX: 1024,
      minY: 0,
      maxY: 768,
    });
  });
});

describe('cameraBounds', () => {
  const extent64 = { minX: -2048, maxX: 2048, minY: 0, maxY: 2048 };

  it('64×64 map at z=0.25, 1280×720 viewport', () => {
    expect(cameraBounds(extent64, 1280, 720, 0.25)).toEqual({
      minX: -512,
      maxX: 1792,
      minY: -512,
      maxY: 720,
    });
  });

  it('64×64 map at z=1, 1280×720 viewport', () => {
    expect(cameraBounds(extent64, 1280, 720, 1)).toEqual({
      minX: -2048,
      maxX: 3328,
      minY: -2048,
      maxY: 720,
    });
  });

  it('64×64 map at z=2, 1280×720 viewport', () => {
    expect(cameraBounds(extent64, 1280, 720, 2)).toEqual({
      minX: -4096,
      maxX: 5376,
      minY: -4096,
      maxY: 720,
    });
  });

  it('32×16 map at z=1, 1280×720 viewport', () => {
    // minX = -1024*1 = -1024, maxX = 1280 - (-512)*1 = 1792
    // minY = -768*1 = -768,   maxY = 720 - 0*1 = 720
    const extent32x16 = { minX: -512, maxX: 1024, minY: 0, maxY: 768 };
    expect(cameraBounds(extent32x16, 1280, 720, 1)).toEqual({
      minX: -1024,
      maxX: 1792,
      minY: -768,
      maxY: 720,
    });
  });
});

describe('centerOffset', () => {
  it('puts the point in the middle of the viewport at every zoom', () => {
    // x = 640 - 0, y = 360 - 1024 * zoom
    expect(centerOffset({ x: 0, y: 1024 }, 1280, 720, 1)).toEqual({ x: 640, y: -664 });
    expect(centerOffset({ x: 0, y: 1024 }, 1280, 720, 0.25)).toEqual({ x: 640, y: 104 });
    expect(centerOffset({ x: 256, y: 384 }, 1280, 720, 1)).toEqual({ x: 384, y: -24 });
  });

  it('stays inside cameraBounds for every corner tile of the map', () => {
    const extent = mapWorldExtent(64, 64);
    for (const zoom of [0.25, 1, 2]) {
      const bounds = cameraBounds(extent, 1280, 720, zoom);
      for (const tile of [{ x: 0, y: 0 }, { x: 63, y: 0 }, { x: 0, y: 63 }, { x: 63, y: 63 }]) {
        const offset = centerOffset(tileToScreen(tile), 1280, 720, zoom);
        expect(offset.x).toBeGreaterThanOrEqual(bounds.minX);
        expect(offset.x).toBeLessThanOrEqual(bounds.maxX);
        expect(offset.y).toBeGreaterThanOrEqual(bounds.minY);
        expect(offset.y).toBeLessThanOrEqual(bounds.maxY);
      }
    }
  });
});
