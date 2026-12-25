/**
 * TerrainTileVisual that draws the standard 64×32 isometric diamond.
 * Each tile owns its own Graphics object — no shared batch.
 */

import { Graphics, GraphicsContext, Container, Matrix } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { projectTileCornerScreen } from '@/game/render/IsoTransform';
import type { ScreenCoord } from '@/game/types/coordinates';
import { tileFillColor, WATER_COLOR, cornersRenderAsWater, TILE_COLORS } from '../palette';
import { computeTerrainZIndex } from '../../terrain/terrainZIndex';
import { roadAutoTile } from '../../roadAutoTile';
import type { TilePoint } from '../../roadSurface';
import { TileType } from '@/game/core/Tile';
import type { TerrainTileVisual, TileVisualInput } from '../TileVisual';
import { planDiamondShading } from './diamondShading';
import { NEUTRAL_SHADE, SAND_SHADE, slopeTint } from '../lighting';
import { terrainTriFillMatrix, type Uv } from './terrainTriFillMatrix';
import { isStructureType } from '@/game/core/StructureMap';
import { getGrassTexture, getWaterTexture, getParkTexture, getDirtTexture, getSandTexture, getRockTexture, getYardTexture, getPlotTexture, getShadeTexture, shadeAt, drawYardProp, SHADE } from './faceTexture';
import { FOAM, ROCK, SAND, TEXTURE_PX_PER_TILE, ZONE_MARK } from '../style/groundColors';
import { LAWN } from '../style/sharedColors';
import { SLOPE_MARK, ZONE_SIGNS, zoneBorder, type ZoneTileType } from './zoneMarks';
import { NOT_TURNED } from '../../turn';
import { groundPaint } from './lightPicture';
import { openWater, pavementShapes, roadShapes, streetGreen, type CoreAt } from './roadDrawing';
import { cornerShade, type CornerShade } from './slopeShade';
import { heightsAround, isShore, rockParts, shoreParts } from './shoreLine';

// UV of a corner from its shared integer grid-vertex coord. Neighbouring tiles
// feed identical coords for a shared corner, so the texture is seamless across
// tile boundaries.
export function terrainCornerUv(vx: number, vy: number): Uv {
  return { u: vx * TEXTURE_PX_PER_TILE, v: vy * TEXTURE_PX_PER_TILE };
}

function fillPoly(gfx: Graphics, points: readonly ScreenCoord[], color: number): void {
  gfx.poly(points.flatMap(({ x, y }) => [x, y])).fill(groundPaint(color));
}

/** `tint`: that of a slope. */
type Paint = { points: ScreenCoord[]; color: number; tint?: number };

/** Painter's order. Shapes of one colour that follow each other share a fill: every fill keeps more than a kilobyte in memory. */
function fillAll(gfx: GraphicsContext, shapes: readonly Paint[]): void {
  shapes.forEach(({ points, color, tint }, i) => {
    gfx.poly(points.flatMap(({ x, y }) => [x, y]));
    if (shapes[i + 1]?.color !== color || shapes[i + 1].tint !== tint) gfx.fill(groundPaint(color, tint));
  });
}

/** One corner of a triangle of the ground: on the screen, in the texture, and the light there. */
interface Corner {
  p: ScreenCoord;
  uv: Uv;
  light: number;
}
type Tri = readonly [Corner, Corner, Corner];

// A triangle filled with a texture skewed onto it (textureSpace 'global', so the matrix maps
// texture-px -> local-px) and tinted with `color` (white for art that carries its own colour).
// `shape`: more than the triangle, in the same plane.
export function fillTextured(gfx: Graphics, [a, b, c]: readonly Pick<Corner, 'p' | 'uv'>[], texture: Texture, color: number, shape: readonly ScreenCoord[] = [a.p, b.p, c.p]): void {
  gfx.poly(shape.flatMap(({ x, y }) => [x, y])).fill({
    texture,
    matrix: terrainTriFillMatrix(a.p, b.p, c.p, a.uv, b.uv, c.uv),
    color,
    textureSpace: 'global',
  });
}

/** Lays light and shade over a triangle: from corner to corner in one smooth run of the strip that `getShadeTexture` gives. */
function shadeTri(gfx: Graphics, [a, b, c]: Tri, strip: Texture): void {
  const u = [a, b, c].map(({ light }) => shadeAt(light));
  // The strip has the same light all along v, so v only has to keep the three points off one line, and to use all of its grain.
  if (Math.abs(u[0] - u[1]) + Math.abs(u[0] - u[2]) < 0.01) u[1] += 0.01;
  const [v0, v1] = [1, SHADE.width - 1];
  const v = Math.abs(u[1] - u[0]) > Math.abs(u[2] - u[0]) ? [v0, v0, v1] : [v0, v1, v0];
  fillTextured(gfx, [a, b, c].map(({ p }, i) => ({ p, uv: { u: u[i], v: v[i] } })), strip, 0xffffff);
}

/** Lays a ground texture on level ground in one piece, for shapes that have no regard for the two halves of a tile. */
const LEVEL = new Matrix(32 / TEXTURE_PX_PER_TILE, 16 / TEXTURE_PX_PER_TILE, -32 / TEXTURE_PX_PER_TILE, 16 / TEXTURE_PX_PER_TILE);
/** Asphalt and pavement differ less on slopes than grass: a dark ramp would look like a patch. */
const ROAD_LIGHT = 0.55;

const lerpPoint = (a: ScreenCoord, b: ScreenCoord, t: number): ScreenCoord => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function drawDiamond(gfx: Graphics, input: TileVisualInput): void {
  const h = input.renderHeight ?? 0;
  const c = input.cornerHeights ?? { topH: h, rightH: h, bottomH: h, leftH: h };
  const color = tileFillColor(input.type, input.level, input.tileElevation);
  // A road tile's ground is ordinary grass, or pavement in town; the road is painted on it.
  const isRoad = input.type === TileType.ROAD;
  const fillColor = isRoad ? TILE_COLORS.grass : color;
  // Without the land round it a tile looks as if that went on level from its corners.
  const heightAt = heightsAround(input.vertexHeight
    ?? ((dx, dy) => (dy < 1 ? (dx < 1 ? c.topH : c.rightH) : dx < 1 ? c.leftH : c.bottomH)));

  // Geometry from tileCornerHeights via projectTileCornerScreen. In-bounds
  // adjacencies are continuous — no wall renderer. Light and shade flow from corner to
  // corner. Corner UVs come from the shared integer grid-vertex coords so textures are
  // seamless across tiles.
  const { x, y, turn = NOT_TURNED } = input;
  const light: CornerShade | null = cornerShade(heightAt);
  const corner = (i: number, side: 'top' | 'right' | 'bottom' | 'left', height: number, vx: number, vy: number): Corner =>
    ({ p: projectTileCornerScreen({ x, y }, side, height), uv: terrainCornerUv(vx, vy), light: light?.[i] ?? 1 });
  const top    = corner(0, 'top',    c.topH,    x,     y);
  const right  = corner(1, 'right',  c.rightH,  x + 1, y);
  const bottom = corner(2, 'bottom', c.bottomH, x + 1, y + 1);
  const left   = corner(3, 'left',   c.leftH,   x,     y + 1);
  /** Between the deformed corners, so that what is painted follows ramps and never leaves its tile. */
  const onTile = ([u, v]: TilePoint): ScreenCoord => lerpPoint(lerpPoint(top.p, right.p, u), lerpPoint(left.p, bottom.p, u), v);

  // Undeveloped zone tiles get a near-white plot texture tinted by the zone hue (level-aware, like
  // the flat colour); every other texture carries its own colour. Placed buildings stand on the
  // same paving as shop lots; the park has its own lawn.
  const zone = input.type === 'zone_residential' || input.type === 'zone_commercial' || input.type === 'zone_industrial';
  const landFill: Texture | null =
    input.type === 'grass' || isRoad ? getGrassTexture()
    : input.type === 'park' ? getParkTexture()
    : input.type === 'dirt' ? getDirtTexture()
    : isStructureType(input.type) ? getYardTexture('commercial')
    : zone && input.sameZone ? getPlotTexture() // A yard covers that of a lot.
    : null;
  const landTint = zone ? fillColor : 0xffffff;
  const isNatural = input.type === 'grass' || isRoad;

  // All 4 corners submerged ⟹ both triangles are water. Then the base is water too, so that the
  // sub-pixel seam between the two triangles doesn't leak the land colour.
  const isWater = cornersRenderAsWater(input.type, [c.topH, c.rightH, c.bottomH, c.leftH]);
  const shore = isNatural && isShore(heightAt);
  const around = [top.p, right.p, bottom.p, left.p];
  const isRoadAt = input.roadNeighbors ?? (() => false);
  const road = isRoad ? roadAutoTile(isRoadAt) : null;
  const pavement = road ? pavementShapes(road, isRoadAt, input.developedNeighbors, openWater(isRoadAt, heightAt)) : [];
  // Without a round corner it covers the tile, and nobody sees the grass below.
  const isCovered = pavement[0]?.points.length === 4;
  // A water tile at the shore can have some of the beach.
  const groundTexture = isWater && !shore ? getWaterTexture() : landFill;
  // One texture lies on level ground without halves, and so without a colour below their seam.
  const isWhole = groundTexture !== null && c.topH === c.rightH && c.topH === c.bottomH && c.topH === c.leftH;
  if (!isCovered) {
    if (isWhole) fillTextured(gfx, [top, right, left], groundTexture, landTint, around);
    else fillPoly(gfx, around, isWater ? WATER_COLOR : fillColor);
  }

  const { diagonal } = planDiamondShading(c);
  const halves: Tri[] = diagonal === 'tb' ? [[bottom, left, top], [bottom, right, top]] : [[left, top, right], [left, bottom, right]];
  const strip = light ? getShadeTexture(isNatural || input.type === 'park' ? 'grass' : 'neutral') : null;
  // Beside level ground a lot keeps its own colour.
  const isShaded = strip !== null && !isWater && !isStructureType(input.type);
  const meanLight = light ? (light[0] + light[1] + light[2] + light[3]) / 4 : 1;

  if (!isCovered) for (const tri of halves) {
    if (groundTexture && !isWhole) fillTextured(gfx, tri, groundTexture, landTint);
    if (isShaded) shadeTri(gfx, tri, strip);
  }

  const fill = (loops: TilePoint[][], texture: Texture | null, plain: number, tint = 0xffffff) => {
    for (const loop of loops) {
      gfx.poly(loop.flatMap((point) => { const p = onTile(point); return [p.x, p.y]; }))
        .fill(texture ? { texture, matrix: LEVEL, color: tint, textureSpace: 'global' } : { color: plain });
    }
  };
  const rock = isNatural && !isWater && !isCovered ? rockParts(heightAt) : [];
  fill(rock, getRockTexture(), ROCK.base, slopeTint(0xffffff, meanLight, NEUTRAL_SHADE));

  if (shore) {
    const { sand, foam, water } = shoreParts(x, y, heightAt, turn);
    fill(sand, getSandTexture(), SAND.base, slopeTint(0xffffff, meanLight, SAND_SHADE));
    // The road of a causeway lies at the height of the water.
    if (!isRoad) {
      for (const loop of foam) fillPoly(gfx, loop.map(onTile), FOAM);
      fill(water, getWaterTexture(), WATER_COLOR);
    }
  }

  if (zone && input.sameZone) {
    const middle = onTile([0.5, 0.5]);
    for (const part of ZONE_SIGNS[input.type as ZoneTileType]) {
      gfx.poly(part.flatMap(([dx, dy]) => [middle.x + dx, middle.y + dy])).fill({ color: ZONE_MARK.color, alpha: ZONE_MARK.sign });
    }
    for (const part of zoneBorder(input.sameZone)) fillPoly(gfx, part.map(onTile), ZONE_MARK.color);
    if (input.slopeMark) for (const { points, color: paint } of SLOPE_MARK) fillPoly(gfx, points.map(onTile), paint);
  }

  if (road) {
    const brightness = 1 + (meanLight - 1) * ROAD_LIGHT;
    const tint = slopeTint(0xffffff, brightness, NEUTRAL_SHADE);
    const paved = ({ points, color: paint }: (typeof pavement)[number]): Paint => ({ points: points.map(onTile), color: paint, tint });
    const coreAt: CoreAt = (dx, dy) => turn.coreTile({ x: x + dx, y: y + dy });
    const { lawn, things } = pavement.length > 0 && input.fronts ? streetGreen(coreAt, road, isRoadAt, input.fronts) : { lawn: [], things: [] };
    const painted = roadShapes(coreAt, road, pavement.length > 0, isRoadAt);
    const draw = (on: GraphicsContext) => {
      fillAll(on, [
        ...pavement.map(paved),
        ...lawn.map((strip) => ({ points: strip.map(onTile), color: LAWN })),
        ...painted.map(paved),
      ]);
      for (const { prop, u, v } of things) drawYardProp(on, prop, onTile([u, v]));
    };
    if (!isCovered || light !== null) {
      draw(gfx.context);
      return;
    }
    // The number of marks and the ends of their row tell where there are crossings.
    const look = [road.kind, road.mask, painted.length, painted[2]?.points[0], painted.at(-1)!.points[0], ...lawn.flatMap(([from, , to]) => [from, to]), ...things.flatMap(({ prop, u, v }) => [prop, u, v])].join();
    let street = STREETS.get(look);
    if (street === undefined) {
      street = new GraphicsContext();
      street.batchMode = 'batch';
      street.translate(-top.p.x, -top.p.y);
      draw(street);
      STREETS.set(look, street);
    }
    gfx.context = street;
    gfx.position.set(top.p.x, top.p.y);
  }
}

/** Streets in town on level ground, by their look: some hundred drawings serve all of them, in every city and from every side. */
const STREETS = new Map<string, GraphicsContext>();
/** What a tile draws into if its look is its own. */
const OWN = new WeakMap<Container, GraphicsContext>();

function takeOwn(gfx: Graphics): void {
  gfx.context = OWN.get(gfx)!;
  gfx.position.set(0, 0);
}

export const DiamondTileVisual: TerrainTileVisual = {
  layer: 'terrain',

  mount(input: TileVisualInput, parent: Container): Container {
    const gfx = new Graphics();
    // Pixi stops batching a context at 200 points, and a shore or a street can have more.
    gfx.context.batchMode = 'batch';
    OWN.set(gfx, gfx.context);
    drawDiamond(gfx, input);
    // Geometry lemma: deformed polygon's lower bound is the flat-unlifted-at-elevation-0
    // diamond at this tile (every cornerH ≥ 0, so projected Y ≤ gridCornerY). NOT
    // sufficient for z-order globally — same-height non-adjacent tiles CAN area-overlap
    // when one tile's drops extend through another's lifted polygon. computeTerrainZIndex's
    // secondary keys (x+y) then y resolve those cases; see slopeOcclusion.test.ts.
    gfx.zIndex = computeTerrainZIndex(input.renderHeight ?? 0, input.x, input.y);
    parent.addChild(gfx);
    return gfx;
  },

  update(input: TileVisualInput, displayObject: Container): void {
    const gfx = displayObject as Graphics;
    takeOwn(gfx);
    gfx.clear();
    drawDiamond(gfx, input);
    gfx.zIndex = computeTerrainZIndex(input.renderHeight ?? 0, input.x, input.y);
  },

  unmount(displayObject: Container): void {
    // Or the shared drawing would hold on to it.
    takeOwn(displayObject as Graphics);
    displayObject.destroy();
  },
};
