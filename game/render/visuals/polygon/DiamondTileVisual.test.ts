/**
 * DiamondTileVisual integration tests.
 *
 * Uses vi.mock (hoisted before imports) to spy on tileFillColor so we can
 * confirm that DiamondTileVisual.mount() passes input.tileElevation — not
 * input.renderHeight — into the palette helper.
 */

import { vi } from 'vitest';

// Hoist the mock BEFORE any import that transitively depends on palette.ts so
// the spy is installed before DiamondTileVisual's static binding resolves.
vi.mock('@/game/render/visuals/palette', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/game/render/visuals/palette')>();
  return {
    ...actual,
    tileFillColor: vi.fn(actual.tileFillColor),
  };
});

// No texture loads without a browser.
vi.mock('./faceTexture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./faceTexture')>();
  return { ...actual, getGrassTexture: vi.fn(actual.getGrassTexture), getShadeTexture: vi.fn(actual.getShadeTexture), getYardTexture: vi.fn(actual.getYardTexture), getPlotTexture: vi.fn(actual.getPlotTexture) };
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Container, Graphics, GraphicsContext, Texture, type Matrix } from 'pixi.js';
import { roadAutoTile } from '@/game/render/roadAutoTile';
import { decoHash } from './decorationPlacement';
import { isSquare, roadShapes, streetGreen } from './roadDrawing';
import { TILE_COLORS, tileFillColor } from '@/game/render/visuals/palette';
import { MEADOW_TEXTURE, meadowUv } from '../../meadows';
import { projectTileCornerScreen } from '../../IsoTransform';
import { DiamondTileVisual } from './DiamondTileVisual';
import { groundPaint } from './lightPicture';
import { getGrassTexture, getPlotTexture, getShadeTexture, getYardTexture, lightAt, shadeAt, SHADE } from './faceTexture';
import { BRIGHTEST, DARKEST } from '../lighting';
import { TileType } from '@/game/core/Tile';
import type { TileVisualInput } from '../TileVisual';
import { ZONE_MARK } from '../style/groundColors';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from '../style/yardColors';
import { SEA_LEVEL } from '@/game/core/Terrain';

const baseInput = {
  type: TileType.GRASS,
  tileElevation: SEA_LEVEL + 1, // land tile — one step above sea level
  renderHeight: 0,
  x: 0,
  y: 0,
  cornerHeights: { topH: 0, rightH: 0, bottomH: 0, leftH: 0 },
};

describe('DiamondTileVisual integration — tileFillColor receives tileElevation', () => {
  beforeEach(() => {
    vi.mocked(tileFillColor).mockClear();
  });

  it('passes tileElevation to tileFillColor when renderHeight is 0 (values diverge)', () => {
    const input = { ...baseInput, tileElevation: SEA_LEVEL + 1, renderHeight: 0 };
    DiamondTileVisual.mount(input, new Container());

    expect(tileFillColor).toHaveBeenCalled();
    const calls = vi.mocked(tileFillColor).mock.calls;
    // Every call must use tileElevation, not renderHeight
    for (const [type, elevation] of calls) {
      expect(type).toBe(TileType.GRASS);
      expect(elevation).toBe(SEA_LEVEL + 1);
    }
  });

  it('passes tileElevation (not renderHeight) to tileFillColor when renderHeight differs', () => {
    // renderHeight=5 is purely a render-projected value; palette must still see tileElevation.
    const input = { ...baseInput, tileElevation: SEA_LEVEL + 1, renderHeight: 5 };
    DiamondTileVisual.mount(input, new Container());

    expect(tileFillColor).toHaveBeenCalled();
    const calls = vi.mocked(tileFillColor).mock.calls;
    for (const [type, elevation] of calls) {
      expect(type).toBe(TileType.GRASS);
      // Must be tileElevation, NOT renderHeight (5)
      expect(elevation).toBe(SEA_LEVEL + 1);
      expect(elevation).not.toBe(5);
    }
  });
});

describe('DiamondTileVisual of streets in town', () => {
  type Offset = readonly [number, number];
  const FRONTS = [null, 'home', 'door', 'open', 'shop'] as const;
  /** A road tile on level ground with a street net and fronts that follow from its place and `seed`. */
  const street = (x: number, y: number, seed: number) => {
    const n = (dx: number, dy: number) => decoHash(x + dx, y + dy, seed);
    const isRoad = (dx: number, dy: number) => (dx === 0 && dy === 0) || n(dx, dy) % 5 < 2;
    return {
      ...baseInput, x, y, type: TileType.ROAD, renderHeight: 1, vertexHeight: () => 1, cornerHeights: { topH: 1, rightH: 1, bottomH: 1, leftH: 1 },
      roadNeighbors: isRoad, developedNeighbors: () => true, fronts: (dx: number, dy: number) => (isRoad(dx, dy) ? null : FRONTS[n(dx, dy) % FRONTS.length]),
    };
  };
  const at = (x: number, y: number) => ([dx, dy]: Offset) => ({ x: x + dx, y: y + dy });

  it('share a drawing exactly if they look the same', () => {
    const drawings = new Map<GraphicsContext, string>();
    const looks = new Set<string>();
    const parent = new Container();
    for (let seed = 0; seed < 12; seed++) for (let i = 0; i < 400; i++) {
      const input = { ...street(i % 20, Math.floor(i / 20), seed), amongPlants: seed % 3 === 0 };
      const coreAt = (dx: number, dy: number) => at(input.x, input.y)([dx, dy]);
      const road = roadAutoTile(input.roadNeighbors);
      const look = JSON.stringify([input.amongPlants, roadShapes(coreAt, road, true, input.roadNeighbors, isSquare(road, input.fronts)), streetGreen(coreAt, road, input.roadNeighbors, input.fronts)]);
      const { context } = DiamondTileVisual.mount(input, parent) as Graphics;
      expect(drawings.get(context) ?? look).toBe(look);
      drawings.set(context, look);
      looks.add(look);
    }
    expect(looks.size).toBeGreaterThan(200);
    expect(drawings.size).toBe(looks.size);
  });

  it('are darker on a slope in the shade, all of pavement and road alike', () => {
    const input = { ...street(3, 4, 0), roadNeighbors: (dx: number) => dx === 0, fronts: () => null };
    const colors = (rise: number) => {
      const vertexHeight = (_: number, dy: number) => 2 + rise * dy;
      const cornerHeights = { topH: 2, rightH: 2, bottomH: 2 + rise, leftH: 2 + rise };
      const { context } = DiamondTileVisual.mount({ ...input, vertexHeight, cornerHeights }, new Container()) as Graphics;
      return context.instructions.map(({ data }) => (data as { style: { color: number } }).style.color);
    };
    const level = colors(0);
    expect(new Set(level)).toEqual(new Set([0xffffff]));
    const shaded = [colors(1), colors(-1)].find((all) => all.some((color) => color !== 0xffffff))!;
    expect(shaded).toHaveLength(level.length);
    expect(new Set(shaded).size).toBe(1);
  });

  it('stand where they are, and leave the drawing to the others', () => {
    const parent = new Container();
    const input = { ...street(3, 4, 0), roadNeighbors: (dx: number) => dx === 0, fronts: () => null };
    const [first, second] = [input, { ...input, x: 9, y: 4 }].map((place) => DiamondTileVisual.mount(place, parent) as Graphics);
    expect(second.context).toBe(first.context);
    expect(second.x - first.x).toBeGreaterThan(100);
    const shared = first.context;
    const users = shared.listenerCount('update');
    // The land rises beside the second one.
    DiamondTileVisual.update({ ...input, x: 9, y: 4, vertexHeight: (dx) => (dx > 1 ? 2 : 1) }, second);
    expect(second.context).not.toBe(shared);
    expect([second.x, second.y]).toEqual([0, 0]);
    DiamondTileVisual.unmount(second);
    DiamondTileVisual.unmount(first);
    expect(shared.listenerCount('update')).toBe(users - 2);
    expect(shared.destroyed).toBe(false);
  });
});

describe('DiamondTileVisual on a slope', () => {
  it('takes no light from the other end of the strip where it is darkest or brightest', () => {
    for (const light of [DARKEST, 1, BRIGHTEST]) {
      expect(lightAt(shadeAt(light))).toBeCloseTo(light);
      // A pixel at the edge of a steep triangle reads some pixels beyond it.
      expect(shadeAt(light)).toBeGreaterThan(8);
      expect(shadeAt(light)).toBeLessThan(SHADE.length - 8);
    }
    expect([lightAt(0), lightAt(SHADE.length)]).toEqual([DARKEST, BRIGHTEST]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['west', [1, 2, 2, 1]], ['east', [2, 1, 1, 2]],
    ['top corner', [1, 2, 2, 2]], ['right corner', [2, 1, 2, 2]], ['bottom corner', [2, 2, 1, 2]], ['left corner', [2, 2, 2, 1]],
  ])('falling to the %s: lays the greens of the meadow and the strip of light and shade over both halves of the grass', (_, [topH, rightH, bottomH, leftH]) => {
    const [grass, strip] = [new Texture(), new Texture()];
    vi.mocked(getGrassTexture).mockReturnValue(grass);
    vi.mocked(getShadeTexture).mockReturnValue(strip);
    const fill = vi.spyOn(Graphics.prototype, 'fill');
    DiamondTileVisual.mount({ ...baseInput, cornerHeights: { topH, rightH, bottomH, leftH } }, new Container());
    const textures = fill.mock.calls.map(([style]) => (style as { texture?: Texture }).texture);
    // The first fill is the flat colour below both halves; behind them come tufts of grass.
    expect(textures.slice(0, 7)).toEqual([undefined, grass, MEADOW_TEXTURE, strip, grass, MEADOW_TEXTURE, strip]);
    expect(textures.slice(7).every((texture) => texture === undefined)).toBe(true);
    for (const [style] of fill.mock.calls.slice(1, 7)) {
      const { a, b, c, d } = (style as unknown as { matrix: Matrix }).matrix;
      expect([a, b, c, d].every(Number.isFinite)).toBe(true);
    }
  });

  it.each([['level ground', [1, 1, 1, 1]], ['a slope', [2, 1, 1, 2]]])('takes its own part of the picture of the meadows on %s', (_, [topH, rightH, bottomH, leftH]) => {
    vi.mocked(getGrassTexture).mockReturnValue(new Texture());
    vi.mocked(getShadeTexture).mockReturnValue(new Texture());
    const fill = vi.spyOn(Graphics.prototype, 'fill');
    const [x, y] = [7, 4];
    DiamondTileVisual.mount({ ...baseInput, x, y, cornerHeights: { topH, rightH, bottomH, leftH } }, new Container());
    const fills = fill.mock.calls.map(([style]) => style as unknown as { texture?: Texture; matrix: Matrix }).filter(({ texture }) => texture === MEADOW_TEXTURE);
    expect(fills.length).toBeGreaterThan(0);
    for (const { matrix } of fills) for (const [side, height, vx, vy] of [['top', topH, x, y], ['right', rightH, x + 1, y], ['bottom', bottomH, x + 1, y + 1], ['left', leftH, x, y + 1]] as const) {
      const { u, v } = meadowUv(vx, vy);
      const [seen, corner] = [matrix.apply({ x: u, y: v }), projectTileCornerScreen({ x, y }, side, height)];
      expect(seen.x).toBeCloseTo(corner.x);
      expect(seen.y).toBeCloseTo(corner.y);
    }
  });
});

describe('DiamondTileVisual of a road on a slope', () => {
  it('has dashes, but none where one sees only a streak of it', () => {
    /** Straight along x, `near` steps high where it is nearest to the viewer and 3 at the other end. */
    const marks = (near: number) => {
      const parent = new Container();
      const poly = vi.spyOn(GraphicsContext.prototype, 'poly');
      DiamondTileVisual.mount({ ...baseInput, type: TileType.ROAD, roadNeighbors: (_, dy) => dy === 0, developedNeighbors: () => false, cornerHeights: { topH: 3, leftH: 3, rightH: near, bottomH: near } }, parent);
      const count = poly.mock.calls.length;
      poly.mockRestore();
      return count;
    };
    // Kerb, asphalt and two dashes on whatever lies below.
    expect([marks(1), marks(4), marks(5), marks(6)].map((count) => count - marks(5))).toEqual([2, 2, 0, 0]);
  });
});

describe('DiamondTileVisual of a zone', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const fills = (input: Partial<TileVisualInput>) => {
    const fill = vi.spyOn(Graphics.prototype, 'fill').mockClear();
    DiamondTileVisual.mount({ ...baseInput, cornerHeights: { topH: 1, rightH: 1, bottomH: 1, leftH: 1 }, ...input }, new Container());
    return fill.mock.calls.map(([style]) => style as unknown as { texture?: Texture; color: number });
  };
  const USES = [
    [TileType.ZONE_RESIDENTIAL, 'residential', HOME_YARD.base], [TileType.ZONE_COMMERCIAL, 'commercial', SHOP_YARD.base], [TileType.ZONE_INDUSTRIAL, 'industrial', PLANT_YARD.base],
  ] as const;

  it.each(USES)('%s: lies as the yard of its building until that is drawn', (type, use) => {
    const yard = new Texture();
    vi.mocked(getYardTexture).mockImplementation((asked) => (asked === use ? yard : null));
    vi.mocked(getShadeTexture).mockReturnValue(new Texture());
    expect(fills({ type })).toEqual([expect.objectContaining({ texture: yard, color: 0xffffff })]);
    // Nor does the slope next to a lot shade it, as it does not shade the yard.
    const besideSlope = fills({ type, vertexHeight: (dx, dy) => (dx > 1 || dy > 1 ? 2 : 1) });
    expect(besideSlope).toEqual([expect.objectContaining({ texture: yard, color: 0xffffff })]);
  });

  it.each(USES)('%s: has the plain colour of the yard without a texture', (type, _, plain) => {
    vi.mocked(getYardTexture).mockReturnValue(null);
    expect(fills({ type })).toEqual([groundPaint(plain)]);
  });

  it.each(USES)('%s: keeps colour, border and sign while it is empty', (type) => {
    const plot = new Texture();
    vi.mocked(getPlotTexture).mockReturnValue(plot);
    vi.mocked(getYardTexture).mockReturnValue(new Texture());
    const [ground, ...marks] = fills({ type, sameZone: (dx, dy) => dx === 0 && dy === 0 });
    expect(ground).toMatchObject({ texture: plot, color: TILE_COLORS[type] });
    expect(marks.length).toBeGreaterThan(4);
    expect(new Set(marks.map(({ color }) => color))).toEqual(new Set([ZONE_MARK.color]));
  });

  it('has its sign on land that rises gently away from the viewer or falls, and none where one sees only a streak of it', () => {
    vi.mocked(getPlotTexture).mockReturnValue(new Texture());
    vi.mocked(getShadeTexture).mockReturnValue(new Texture());
    /** `near`: height of the side towards the viewer; the far one is at 3. */
    const marks = (near: number) => fills({ type: TileType.ZONE_RESIDENTIAL, sameZone: () => true, cornerHeights: { topH: 3, leftH: 3, rightH: near, bottomH: near } }).filter(({ color }) => color === ZONE_MARK.color).length;
    expect([1, 3, 4].map((near) => marks(near) > 0)).toEqual([true, true, true]);
    expect([5, 6].map(marks)).toEqual([0, 0]);
  });
});
