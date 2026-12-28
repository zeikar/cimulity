import { describe, it, expect } from 'vitest';
import { shadowPolygons } from './visuals/polygon/cubeDropShadow';
import { tileToScreen } from './IsoTransform';
import {
  BELOW_PX,
  BESIDE_PX,
  MAX_BUILDING_LIFT_PX,
  MAX_TERRAIN_LIFT_PX,
  boundsKey,
  farFromMiddle,
  isBuildingVisible,
  isInWindow,
  isTileVisible,
  iterateVisibleTiles,
  stepPx,
  visibleTileBounds,
  type TileBounds,
} from './viewportCulling';

const MAP = { mapWidth: 64, mapHeight: 64 };
const WINDOW = { viewportW: 1440, viewportH: 900 };
const keysOf = (bounds: TileBounds) => new Set(Array.from(iterateVisibleTiles(bounds), ({ x, y }) => `${x},${y}`));

/** All tiles of which something may be seen, when they reach up by `lift`. */
function seenTiles(cameraX: number, cameraY: number, zoom: number, lift: number, { viewportW, viewportH } = WINDOW): string[] {
  const seen: string[] = [];
  for (let y = 0; y < MAP.mapHeight; y++) for (let x = 0; x < MAP.mapWidth; x++) {
    const top = tileToScreen({ x, y });
    const inWindow = (top.x + 32 + BESIDE_PX) * zoom + cameraX > 0 && (top.x - 32 - BESIDE_PX) * zoom + cameraX < viewportW
      && (top.y + 32 + BELOW_PX) * zoom + cameraY > 0 && (top.y - lift) * zoom + cameraY < viewportH;
    if (inWindow) seen.push(`${x},${y}`);
  }
  return seen;
}

describe('visibleTileBounds', () => {
  const CAMERAS = [[720, -574, 1], [1430, -13, 1], [-300, -1100, 1], [700, 20, 0.8], [900, -400, 0.5], [723.4, -1711.8, 2], [3000, 500, 1], [-2000, -900, 1.3]];

  it.each(CAMERAS)('has every tile of which something is seen, camera %d,%d at zoom %d', (cameraX, cameraY, zoom) => {
    for (let shift = 0; shift < 200; shift += 23) {
      const bounds = visibleTileBounds({ cameraX: cameraX + shift, cameraY: cameraY - shift / 2, zoom, ...WINDOW, ...MAP });
      const [terrain, buildings] = [keysOf(bounds.terrain), keysOf(bounds.buildings)];
      expect(seenTiles(cameraX + shift, cameraY - shift / 2, zoom, MAX_TERRAIN_LIFT_PX).filter((tile) => !terrain.has(tile))).toEqual([]);
      expect(seenTiles(cameraX + shift, cameraY - shift / 2, zoom, MAX_TERRAIN_LIFT_PX + MAX_BUILDING_LIFT_PX).filter((tile) => !buildings.has(tile))).toEqual([]);
    }
  });

  it('leaves out what lies beside the window: not much more ground than it shows', () => {
    const { terrain } = visibleTileBounds({ cameraX: 720, cameraY: -574, zoom: 1, ...WINDOW, ...MAP });
    // 1440 x 900 px are 1,266 tiles. The rectangle of tiles round the window has 3,249.
    expect(keysOf(terrain).size).toBeLessThan(2000);
  });

  it('changes once in a step of the camera, not with every tile', () => {
    const keys = (axis: 'x' | 'y', px: number) => {
      const { terrain, buildings } = visibleTileBounds({ cameraX: 720 + (axis === 'x' ? px : 0), cameraY: -574 + (axis === 'y' ? px : 0), zoom: 1, ...WINDOW, ...MAP });
      return `${boundsKey(terrain)}|${boundsKey(buildings)}`;
    };
    for (const axis of ['x', 'y'] as const) {
      let changes = 0;
      for (let px = 1; px <= stepPx(1)[axis] * 3; px++) if (keys(axis, px) !== keys(axis, px - 1)) changes++;
      expect(changes, axis).toBe(3);
    }
  });

  it('is the whole map, wherever the window is, when most of the map is in it', () => {
    for (const zoom of [0.25, 0.75]) for (const cameraX of [720, -900]) {
      const { terrain, buildings } = visibleTileBounds({ cameraX, cameraY: 200, zoom, ...WINDOW, ...MAP });
      expect(keysOf(terrain).size).toBe(64 * 64);
      expect(keysOf(buildings).size).toBe(64 * 64);
    }
  });

  it('is empty when the map is far away', () => {
    const { terrain, buildings } = visibleTileBounds({ cameraX: -1e6, cameraY: -1e6, zoom: 1, ...WINDOW, ...MAP });
    expect([...iterateVisibleTiles(terrain), ...iterateVisibleTiles(buildings)]).toEqual([]);
  });

  it('reaches as far as the shadow of the highest building', () => {
    const points = shadowPolygons([{ rect: { x0: 0, y0: 0, x1: 1, y1: 1 }, top: MAX_BUILDING_LIFT_PX }], 4).flat();
    expect(Math.max(...points.map(({ x }) => Math.abs(x)))).toBeLessThanOrEqual(32 + BESIDE_PX);
    expect(Math.max(...points.map(({ y }) => y))).toBeLessThanOrEqual(32 + BELOW_PX);
  });
});

describe('iterateVisibleTiles', () => {
  it('empty bounds yield nothing', () => {
    expect([...iterateVisibleTiles({ minX: 0, maxX: 0, minY: 0, maxY: 0 })]).toEqual([]);
  });

  it('goes through a rectangle row by row, without its far edges', () => {
    expect([...iterateVisibleTiles({ minX: 2, maxX: 4, minY: 3, maxY: 5 })]).toEqual([{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }]);
  });

  it('gives just the tiles that isTileVisible accepts', () => {
    const bounds = { minX: 1, maxX: 9, minY: 0, maxY: 8, minColumn: -2, maxColumn: 3, minRow: 4, maxRow: 11 };
    const accepted: string[] = [];
    for (let y = -2; y < 12; y++) for (let x = -2; x < 12; x++) if (isTileVisible({ x, y }, bounds)) accepted.push(`${x},${y}`);
    expect([...keysOf(bounds)]).toEqual(accepted);
    expect(accepted.length).toBeGreaterThan(10);
  });
});

describe('isBuildingVisible', () => {
  const bounds = { minX: 4, maxX: 10, minY: 4, maxY: 10 };

  it('needs one of its cells in the bounds, whose far edges are outside', () => {
    expect(isBuildingVisible([{ x: 0, y: 0 }, { x: 5, y: 5 }], bounds)).toBe(true);
    expect(isBuildingVisible([{ x: 10, y: 5 }, { x: 3, y: 5 }], bounds)).toBe(false);
    expect(isBuildingVisible([], bounds)).toBe(false);
  });
});

describe('the window of a phone', () => {
  const at = tileToScreen({ x: 32, y: 32 });
  const [w, h] = [780, 1688];
  const window = { left: at.x - w / 2, right: at.x + w / 2, top: at.y - h / 2, bottom: at.y + h / 2, zoom: 0.5 };

  it('has every tile of which some ground is seen, however high it lies', () => {
    const tiles = seenTiles(-window.left * 0.5, -window.top * 0.5, 0.5, MAX_TERRAIN_LIFT_PX, { viewportW: w / 2, viewportH: h / 2 });
    const all = [...iterateVisibleTiles({ minX: 0, maxX: MAP.mapWidth, minY: 0, maxY: MAP.mapHeight })];
    expect(all.filter((tile) => isInWindow(tile, window)).map(({ x, y }) => `${x},${y}`)).toEqual(tiles);
    expect(tiles.length).toBeGreaterThan(100);
    expect(tiles.length).toBeLessThan(all.length / 2);
  });

  it('is left at each of its edges as far from the middle', () => {
    // 12 tiles to the side are 384 px, and 26 down are 832.
    expect(farFromMiddle({ x: 32, y: 32 }, window)).toBe(0);
    expect(farFromMiddle({ x: 38, y: 26 }, window)).toBeCloseTo(384 / w);
    expect(farFromMiddle({ x: 58, y: 58 }, window)).toBeCloseTo(832 / h);
  });
});
