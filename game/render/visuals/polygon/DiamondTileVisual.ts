/**
 * TerrainTileVisual that draws the standard 64×32 isometric diamond.
 * Each tile owns its own Graphics object — no shared batch.
 */

import { Graphics, GraphicsContext, Container, Matrix } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { projectTileCornerScreen, tileToScreen } from '@/game/render/IsoTransform';
import type { ScreenCoord } from '@/game/types/coordinates';
import { tileFillColor, WATER_COLOR, cornersRenderAsWater, TILE_COLORS } from '../palette';
import { computeTerrainZIndex } from '../../terrain/terrainZIndex';
import { DEPTH_FILL } from '../../waterDepth';
import { waterPiece } from '../../life/waterFrames';
import { MEADOW_TEXTURE, meadowUv } from '../../meadows';
import { roadAutoTile } from '../../roadAutoTile';
import type { TilePoint } from '../../roadSurface';
import { TileType } from '@/game/core/Tile';
import type { BuildingType } from '@/game/core/Building';
import type { TerrainTileVisual, TileVisualInput } from '../TileVisual';
import { planDiamondShading } from './diamondShading';
import { ELEVATION_HEIGHT, SEA_LEVEL, roadHeight } from '@/game/core/Terrain';
import { LIGHT, SHADOW_ALPHA, SHADOW_COLOR, inShade } from '../style/tone';
import { NEUTRAL_SHADE, SAND_SHADE, slopeTint } from '../lighting';
import { terrainTriFillMatrix, type Uv } from './terrainTriFillMatrix';
import { isStructureType } from '@/game/core/StructureMap';
import { getGrassTexture, getWaterTexture, getParkTexture, getDirtTexture, getSandTexture, getRockTexture, getYardTexture, getPlotTexture, getShadeTexture, shadeAt, drawYardProp, SHADE } from './faceTexture';
import { BRIDGE, FOAM, LEDGE, LONG_BRIDGE, PAVEMENT, PLANT_PAVEMENT, ROCK, SAND, TEXTURE_PX_PER_TILE, ZONE_MARK } from '../style/groundColors';
import { LAWN } from '../style/sharedColors';
import { YARD_GROUND } from '../style/yardColors';
import { SLOPE_MARK, ZONE_SIGNS, zoneBorder, type ZoneTileType } from './zoneMarks';
import { NOT_TURNED } from '../../turn';
import { groundPaint } from './lightPicture';
import { bridgeSides, bridges, isSquare, pavementShapes, roadShapes, streetGreen, type BridgeSide, type PlaceAt } from './roadDrawing';
import { cornerShade, type CornerShade } from './slopeShade';
import { heightsAround, isShore, ledgesOf, shoreParts } from './shoreLine';

// UV of a corner from its shared integer grid-vertex coord. Neighbouring tiles
// of land feed identical coords for a shared corner, so the texture is seamless
// across tile boundaries.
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
  const zone = input.type === 'zone_residential' || input.type === 'zone_commercial' || input.type === 'zone_industrial';
  // Zoomed out, the buildings and their yards can come seconds after the ground. Until then a lot looks as its yard will.
  const lotOf = zone && !input.sameZone ? input.type.replace('zone_', '') as BuildingType : null;
  const fillColor = isRoad ? TILE_COLORS.grass : lotOf ? YARD_GROUND[lotOf] : color;
  // Without the land round it a tile looks as if that went on level from its corners.
  const landAt = input.vertexHeight ?? ((dx: number, dy: number) => (dy < 1 ? (dx < 1 ? c.topH : c.rightH) : dx < 1 ? c.leftH : c.bottomH));
  // A bridge hides all of the water below it but what shows under its arches.
  const heightAt = heightsAround(isRoad ? (dx, dy) => roadHeight(landAt(dx, dy)) : landAt);

  // Geometry from tileCornerHeights via projectTileCornerScreen. In-bounds
  // adjacencies are continuous — no wall renderer. Light and shade flow from corner to
  // corner. Corner UVs come from the shared integer grid-vertex coords so textures are
  // seamless across tiles; those of water are moved to a piece of the picture that is plain at its edges.
  const { x, y, turn = NOT_TURNED } = input;
  const light: CornerShade | null = cornerShade(heightAt);
  // All 4 corners submerged ⟹ both triangles are water. Then the base is water too, so that the
  // sub-pixel seam between the two triangles doesn't leak the land colour.
  const isWater = cornersRenderAsWater(input.type, [c.topH, c.rightH, c.bottomH, c.leftH]);
  const isNatural = input.type === 'grass' || isRoad;
  const shore = isNatural && isShore(heightAt);
  // Its place in the picture of the water, from its own place there.
  const piece = isWater || shore ? waterPiece(turn.place(turn.coreTile({ x, y }))) : { x, y };
  const [aside, along] = [piece.x - x, piece.y - y];
  // Any other picture begins where the first map did.
  const [du, dv] = isWater && !shore ? [aside, along] : [-turn.began.x, -turn.began.y];
  const corner = (i: number, side: 'top' | 'right' | 'bottom' | 'left', height: number, vx: number, vy: number): Corner =>
    ({ p: projectTileCornerScreen({ x, y }, side, height), uv: terrainCornerUv(vx + du, vy + dv), light: light?.[i] ?? 1 });
  const top    = corner(0, 'top',    c.topH,    x,     y);
  const right  = corner(1, 'right',  c.rightH,  x + 1, y);
  const bottom = corner(2, 'bottom', c.bottomH, x + 1, y + 1);
  const left   = corner(3, 'left',   c.leftH,   x,     y + 1);
  /** Between the deformed corners, so that what is painted follows ramps and never leaves its tile. */
  const onTile = ([u, v]: TilePoint): ScreenCoord => lerpPoint(lerpPoint(top.p, right.p, u), lerpPoint(left.p, bottom.p, u), v);

  // Undeveloped zone tiles get a near-white plot texture tinted by the zone hue (level-aware, like
  // the flat colour); every other texture carries its own colour. Placed buildings stand on the
  // same paving as shop lots; the park has its own lawn.
  const landFill: Texture | null =
    input.type === 'grass' || isRoad ? getGrassTexture()
    : input.type === 'park' ? getParkTexture()
    : input.type === 'dirt' ? getDirtTexture()
    : isStructureType(input.type) ? getYardTexture('commercial')
    : lotOf ? getYardTexture(lotOf)
    : zone ? getPlotTexture()
    : null;
  const landTint = zone && !lotOf ? fillColor : 0xffffff;

  const around = [top.p, right.p, bottom.p, left.p];
  const isRoadAt = input.roadNeighbors ?? (() => false);
  const road = isRoad ? roadAutoTile(isRoadAt) : null;
  const isBridgeAt = bridges(isRoadAt, landAt);
  const isBridge = isRoad && isBridgeAt(0, 0);
  const pavement = road ? pavementShapes(road, isRoadAt, input.developedNeighbors, isBridgeAt, input.amongPlants ? PLANT_PAVEMENT : PAVEMENT) : [];
  // Without a round corner it covers the tile, and nobody sees the grass below.
  const isCovered = isBridge || pavement[0]?.points.length === 4;
  // Beside a half of a tile one sees down to the water.
  if (isBridge && road?.kind === 'diagonal') {
    const [topH, rightH, bottomH, leftH] = [landAt(0, 0), landAt(1, 0), landAt(1, 1), landAt(0, 1)];
    drawDiamond(gfx, { ...input, type: TileType.GRASS, cornerHeights: { topH, rightH, bottomH, leftH } });
  }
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
  const isShaded = strip !== null && !isWater && !isStructureType(input.type) && !lotOf;
  const meanLight = light ? (light[0] + light[1] + light[2] + light[3]) / 4 : 1;

  // At a shore the picture of the meadows is empty.
  const isOpen = input.type === 'grass' && !isWater && !shore;
  if (isWater && !shore) gfx.poly(around.flatMap(({ x, y }) => [x, y])).fill(DEPTH_FILL);
  const fillMeadow = (corners: Tri, shape?: ScreenCoord[]) =>
    fillTextured(gfx, corners.map(({ p, uv }) => ({ p, uv: meadowUv(uv.u / TEXTURE_PX_PER_TILE - du, uv.v / TEXTURE_PX_PER_TILE - dv) })), MEADOW_TEXTURE, 0xffffff, shape);
  if (isOpen && isWhole) fillMeadow([top, right, left], around);

  if (!isCovered) for (const tri of halves) {
    if (groundTexture && !isWhole) fillTextured(gfx, tri, groundTexture, landTint);
    if (isOpen && !isWhole) fillMeadow(tri);
    if (isShaded) shadeTri(gfx, tri, strip);
  }

  const began = tileToScreen(turn.began);
  const level = began.x === 0 && began.y === 0 ? LEVEL : LEVEL.clone().translate(began.x, began.y);
  const fill = (loops: TilePoint[][], texture: Texture | null, plain: number, tint = 0xffffff, matrix = level) => {
    for (const loop of loops) {
      gfx.poly(loop.flatMap((point) => { const p = onTile(point); return [p.x, p.y]; }))
        .fill(texture ? { texture, matrix, color: tint, textureSpace: 'global' } : { color: plain });
    }
  };
  if (isNatural && !isWater && !isCovered) for (const { shadow, line, side, sunny, lip, top } of ledgesOf(heightAt)) {
    for (const loop of shadow) gfx.poly(loop.map(onTile).flatMap(({ x, y }) => [x, y])).fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA });
    for (const [loops, paint] of [[line, LEDGE.line], [side, LEDGE.shade], [sunny, LEDGE.sun], [lip, LEDGE.lip]] as const) for (const loop of loops) fillPoly(gfx, loop.map(onTile), paint);
    fill(top, getRockTexture(), ROCK.base);
  }

  if (shore) {
    const { sand, foam, water } = shoreParts(x, y, heightAt, turn);
    fill(sand, getSandTexture(), SAND.base, slopeTint(0xffffff, meanLight, SAND_SHADE));
    for (const loop of foam) fillPoly(gfx, loop.map(onTile), FOAM);
    fill(water, getWaterTexture(), WATER_COLOR, 0xffffff, LEVEL.clone().translate((along - aside) * 32, (-aside - along) * 16));
    for (const loop of water) gfx.poly(loop.map(onTile).flatMap(({ x, y }) => [x, y])).fill(DEPTH_FILL);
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
    const placeAt: PlaceAt = (dx, dy) => turn.place(turn.coreTile({ x: x + dx, y: y + dy }));
    const { lawn, things } = pavement.length > 0 && input.fronts ? streetGreen(placeAt, road, isRoadAt, input.fronts) : { lawn: [], things: [] };
    const square = input.fronts !== undefined && isSquare(road, input.fronts);
    const painted = roadShapes(placeAt, road, pavement.length > 0, isRoadAt, square);
    const draw = (on: GraphicsContext) => {
      fillAll(on, [
        ...pavement.map(paved),
        ...lawn.map((strip) => ({ points: strip.map(onTile), color: LAWN })),
        ...painted.map(paved),
      ]);
      for (const { prop, u, v } of things) drawYardProp(on, prop, onTile([u, v]));
    };
    if (!isCovered || light !== null || isBridge) {
      draw(gfx.context);
      if (isBridge) drawBridgeSides(gfx, bridgeSides(road, isRoadAt, landAt), landAt(0, 0) <= SEA_LEVEL && isRoadAt(-1, 0) && isRoadAt(0, -1) && !isRoadAt(-1, -1), onTile, input.slimDeck);
      return;
    }
    // The number of marks and the ends of their row tell where there are crossings.
    const look = [road.kind, road.mask, input.amongPlants, square, painted.length, painted[2]?.points[0], painted.at(-1)!.points[0], ...lawn.flatMap(([from, , to]) => [from, to]), ...things.flatMap(({ prop, u, v }) => [prop, u, v])].join();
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

/** Px of a wall above the road. */
const PARAPET = 3;
/** Tiles from the outer edge of the light stones on it to the inner one. */
const CAP = 0.07;
/** Px between a wall and the shadow on the water below it. */
const WET = 1.6;
/** From where to where along a tile an arch opens, how high in px above the water, and the px of the stones round it. */
const ARCH = { from: 0.2, to: 0.8, height: 8, stones: 1.3 } as const;

/** Px of the deck of a long bridge, below the road. */
const SLIM = 4;

/** The water that one sees below a bridge, in its shade: with its depth, and so with the ice of a lake. */
function fillBelow(gfx: Graphics, points: readonly ScreenCoord[]): void {
  fillPoly(gfx, points, WATER_COLOR);
  const flat = points.flatMap(({ x, y }) => [x, y]);
  gfx.poly(flat).fill(DEPTH_FILL);
  gfx.poly(flat).fill({ ...groundPaint(BRIDGE.under.color), alpha: BRIDGE.under.cover });
}

/** The walls of a bridge of stone, or the edges of a slim deck. Where a side faces the viewer one sees its arches or the water below, and else only the parapet from within. */
function drawBridgeSides(gfx: Graphics, sides: readonly BridgeSide[], hasPost: boolean, onTile: (point: TilePoint) => ScreenCoord, slim = false): void {
  const colors = slim ? LONG_BRIDGE : BRIDGE;
  for (const { towards: [dx, dy], ends: [a, b], wet } of sides) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    /** `t` from 0 to 1 along the side, px above the road, and tiles from the edge. */
    const at = (t: number, up: number, inwards = 0): ScreenCoord => {
      const { x, y } = onTile([a[0] + (b[0] - a[0]) * t - (dx / long) * inwards, a[1] + (b[1] - a[1]) * t - (dy / long) * inwards]);
      return { x, y: y - up };
    };
    // Of the wall down to the ground, which at a dry end is as high as the road.
    const deep = wet.map((isWet) => (isWet ? ELEVATION_HEIGHT * roadHeight(0) : 0));
    /** Of the wall one sees, from -1 where it faces left to 1 where it faces right. */
    const facing = dx + dy > 0 ? dx - dy : dy - dx;
    const light = facing === 0 ? (LIGHT.left + LIGHT.right) / 2 : facing < 0 ? LIGHT.left : LIGHT.right;
    const [wall, joint] = [inShade(colors.wall, light), inShade(colors.joint, light)];
    if (dx + dy > 0) {
      if (wet[0] && wet[1]) {
        const shadow = [at(0, -deep[0]), at(1, -deep[1]), at(1, -deep[1] - WET), at(0, -deep[0] - WET)];
        gfx.poly(shadow.flatMap(({ x, y }) => [x, y])).fill({ color: BRIDGE.under.color, alpha: 0.35 });
      }
      // On the bank the deck lies on stone.
      const side = [at(0, 0), at(1, 0), at(1, -deep[1]), at(0, -deep[0])];
      if (slim && wet[0] && wet[1]) fillBelow(gfx, side);
      else if (slim) fillPoly(gfx, side, inShade(BRIDGE.wall, light));
      const foot = (end: 0 | 1) => (slim ? -Math.min(SLIM, deep[end]) : -deep[end]);
      fillPoly(gfx, [at(0, PARAPET), at(1, PARAPET), at(1, foot(1)), at(0, foot(0))], wall);
      fillPoly(gfx, [at(0, 0.4), at(1, 0.4), at(1, -0.4), at(0, -0.4)], joint);
      // Across the tile there is room for two.
      const arches = long > 1 ? 2 : 1;
      if (wet[0] && wet[1] && !slim) for (let i = 0; i < arches; i++) {
        const [from, to] = [(i + ARCH.from) / arches, (i + ARCH.to) / arches];
        const arch = (grow: number): ScreenCoord[] => Array.from({ length: 13 }, (_, k) => {
          const angle = (Math.PI * k) / 12;
          return at((from + to) / 2 - ((to - from) / 2 + grow / 32 / arches) * Math.cos(angle), -deep[0] + (ARCH.height + grow) * Math.sin(angle));
        });
        fillPoly(gfx, arch(ARCH.stones), joint);
        fillBelow(gfx, arch(0));
      }
    }
    // One across the tile stands beside the road and not on it, where the corners of the next tiles would show before it.
    const isBeside = long > 1 && dx + dy < 0;
    const [outer, inner] = isBeside ? [-CAP, 0] : [0, CAP];
    // It reaches the end of the next one there too.
    const [from, to] = isBeside ? [-CAP / 2, 1 + CAP / 2] : [0, 1];
    if (dx + dy <= 0) fillPoly(gfx, [at(from, PARAPET, inner), at(to, PARAPET, inner), at(to, 0, inner), at(from, 0, inner)], wall);
    fillPoly(gfx, [at(from, PARAPET, outer), at(to, PARAPET, outer), at(to, PARAPET, inner), at(from, PARAPET, inner)], colors.cap);
  }
  // Where two parapets meet at the far corner of this tile, one would see the water between their ends.
  if (hasPost) {
    const up = ([u, v]: TilePoint): ScreenCoord => { const { x, y } = onTile([u, v]); return { x, y: y - PARAPET }; };
    fillPoly(gfx, [up([0, 0]), up([CAP, 0]), onTile([CAP, 0]), onTile([CAP, CAP]), onTile([0, CAP]), up([0, CAP])], colors.wall);
    fillPoly(gfx, ([[0, 0], [CAP, 0], [CAP, CAP], [0, CAP]] as TilePoint[]).map(up), colors.cap);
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
