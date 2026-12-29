/**
 * Wet streets, in two meshes over the ground, below all that stands or drives. By day they have puddles with the sky in them. Once
 * the lamps are on, every lit front, sign and street lamp lies in the asphalt below it as a soft, broken streak that points at the
 * viewer; it trembles while rain falls into it. In dry weather neither is worked out or drawn.
 */

import { Buffer, BufferImageSource, BufferUsage, Geometry, GlProgram, Mesh, Shader, UniformGroup, type BufferSourceOptions, type Container } from 'pixi.js';
import { TileType } from '../core/Tile';
import type { ScreenCoord } from '../types/coordinates';
import { coreOf, surfaceOf, turnOf, type CityView } from './cityView';
import { tileToScreenWithHeight } from './IsoTransform';
import type { Quad } from './quadMesh';
import { roadAutoTile, type RoadDescriptor } from './roadAutoTile';
import { roadSurface, type TilePoint } from './roadSurface';
import { streetFurniture } from './streetFurniture';
import { hash01 } from './visuals/polygon/buildingKit';
import { HALF } from './visuals/polygon/roadDrawing';
import { SIGNS } from './visuals/style/buildingColors';
import { times } from './visuals/style/daylight';
import { litCity } from './WaterLight';

/** The light of a front or a lamp in the street. */
export interface Mirror {
  /** On the ground: the upper end from its left to its right, then the lower one from right to left. What of it is not street is dry and shows nothing. */
  quad: Quad;
  /** The same corners in tiles of the picture. */
  points: readonly TilePoint[];
  /** How far down its picture the lower end is, 0..1. */
  down: number;
  look: number;
  color: number;
}

/** Of a front, one half tile after the other has its streak; this share has none, or a street would be a curtain. */
const [WIDE, GAPS] = [0.5, 0.3];
/** Tiles from a wall, or from the foot of a lamp, to the asphalt in which it is still seen. */
const GAP = { front: 1.75, lamp: 0.45 } as const;
/** Tiles from there to the end of a streak: of a low house and of a high one, and of a lamp. */
const REACH = { least: 0.45, most: 2.4, lamp: 1.7 } as const;
const LAMP_HALF = 0.14;
/** Less asphalt than this, on both sides together, shows a speck. */
const SHORTEST = 0.4;
const STREET_LAMP = 0xffb84e;
/** The large signs, as they are drawn in `shopTrades.ts`. */
const TRADE_SIGN = { cinema: SIGNS[0], store: SIGNS[1], bank: SIGNS[2], hotel: SIGNS[3] } as const;

/** Strips of lawn and hedges lie so far into the pavement. */
const VERGE = 0.1;
/** A tile is so many by so many cells. */
const CELLS = 16;
/** What a cell is, as the share of the light, of 255, that it gives back: paving is rougher than asphalt. */
export const [DRY, PAVING, ASPHALT] = [0, 110, 255];

/** The streets as a picture of cells. */
export interface Streets {
  width: number;
  height: number;
  cells: Uint8Array;
  /** Where street lamps with power stand, in tiles of the picture. */
  lamps: ScreenCoord[];
}

const isInside = (shape: readonly TilePoint[], u: number, v: number): boolean => {
  const sides = shape.map(([ax, ay], i) => { const [bx, by] = shape[(i + 1) % shape.length]; return (bx - ax) * (v - ay) - (by - ay) * (u - ax); });
  return sides.every((side) => side >= 0) || sides.every((side) => side <= 0);
};
/** Those of a tile, row after row; one picture for each way in which roads can meet. */
const tiles = new Map<string, Uint8Array>();
function tileCells(road: RoadDescriptor, isPaved: boolean): Uint8Array {
  const key = `${road.kind} ${road.mask} ${isPaved}`;
  let cells = tiles.get(key);
  if (!cells) {
    const shapes = roadSurface(road, HALF);
    const [n, e, s, w] = (['N', 'E', 'S', 'W'] as const).map((side) => (road.arms.includes(side) ? 0 : VERGE));
    tiles.set(key, (cells = Uint8Array.from({ length: CELLS ** 2 }, (_, i) => {
      const [u, v] = [((i % CELLS) + 0.5) / CELLS, (Math.floor(i / CELLS) + 0.5) / CELLS];
      return shapes.some((shape) => isInside(shape, u, v)) ? ASPHALT : isPaved && u > w && u < 1 - e && v > n && v < 1 - s ? PAVING : DRY;
    })));
  }
  return cells;
}

const isRoad = (city: CityView, x: number, y: number): boolean => city.getMap().getTile(x, y)?.type === TileType.ROAD;

/** Pure. */
export function streetsOf(city: CityView): Streets {
  const [core, turn] = [coreOf(city), turnOf(city)];
  const [w, h] = [city.getMap().getWidth(), city.getMap().getHeight()];
  const width = w * CELLS;
  const cells = new Uint8Array(width * h * CELLS);
  const lamps: ScreenCoord[] = [];
  const furniture = streetFurniture(core);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!isRoad(city, x, y)) continue;
    const own = turn.coreTile({ x, y });
    const things = furniture(own.x, own.y);
    if (core.getPowerMap().isPowered(own.x, own.y)) for (const { kind, u, v } of things ?? []) if (kind === 'lamp') lamps.push(turn.point({ x: own.x + u, y: own.y + v }));
    const tile = tileCells(roadAutoTile((dx, dy) => isRoad(city, x + dx, y + dy)), things !== null);
    for (let i = 0; i < CELLS; i++) cells.set(tile.subarray(i * CELLS, (i + 1) * CELLS), (y * CELLS + i) * width + x * CELLS);
  }
  return { width, height: h * CELLS, cells, lamps };
}

/** `low`: buildings are blocks without windows, and only the street lamps are left. Pure. */
export function mirrorsOf(city: CityView, { width, height, cells, lamps }: Streets, low = false): Mirror[] {
  const surface = surfaceOf(city);
  /** On a slope or a deck too. */
  const heightAt = (x: number, y: number): number => {
    const [tx, ty] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - tx, y - ty];
    const { topH, rightH, bottomH, leftH } = surface.getTileCornerHeights(tx, ty);
    return (topH * (1 - u) + rightH * u) * (1 - v) + (leftH * (1 - u) + bottomH * u) * v;
  };
  /** Straight down the picture from a point, in cells: where the street begins, and where it ends behind the first asphalt; and how much of that there is. */
  const wayFrom = (x: number, y: number, gap: number, reach: number): readonly [from: number, to: number, asphalt: number] | null => {
    const [column, row] = [Math.floor(x * CELLS), Math.floor(y * CELLS)];
    const steps = Math.min(width - column, height - row);
    const cellAt = (step: number) => (step < steps ? cells[(row + step) * width + column + step] : DRY);
    let from = 0;
    let first = 0;
    while (cellAt(first) !== ASPHALT) {
      if (cellAt(first++) === DRY) from = first;
      if (first > gap * CELLS) return null;
    }
    let [to, asphalt] = [first, 0];
    for (let cell; to < first + reach * CELLS && (cell = cellAt(to)) !== DRY; to++) if (cell === ASPHALT) asphalt++;
    return [from, to, asphalt];
  };

  const { began } = turnOf(city);
  const found: Mirror[] = [];
  /** Below the line from `a` on its left to `b`. */
  const add = (a: ScreenCoord, b: ScreenCoord, gap: number, reach: number, look: number, color: number) => {
    // Not on the very line between two tiles, which belongs to one of them only.
    const ends = [0.02, 0.98].map((t) => ({ x: a.x + (b.x - a.x) * t + 1e-3, y: a.y + (b.y - a.y) * t + 1e-3 }));
    const [left, right] = ends.map(({ x, y }) => wayFrom(x, y, gap, reach));
    if (!left || !right || left[2] + right[2] < SHORTEST * CELLS) return;
    const [from, to] = [Math.min(left[0], right[0]), Math.max(left[1], right[1])];
    const corners = ([[0, from], [1, from], [1, to], [0, to]] as const).map(([end, step]) => {
      const { x, y } = ends[end];
      // As high as its own part of the street, also where the other side goes on: beside a bridge lies the water.
      const [first, last] = [left, right][end];
      const near = Math.min(last - 0.5, Math.max(first + 0.5, step)) / CELLS;
      const point = { x: x + step / CELLS, y: y + step / CELLS };
      return { at: tileToScreenWithHeight(point, heightAt(x + near, y + near)), point: [point.x, point.y] as const };
    });
    found.push({ quad: corners.map(({ at }) => at) as unknown as Quad, points: corners.map(({ point }) => point), down: (to - from) / (gap * CELLS + reach * CELLS), look, color });
  };

  // Both walls that are seen.
  if (!low) for (const { rect: { x, y, w, h }, top, color, look } of litCity(city)) {
    const reach = Math.min(REACH.most, REACH.least + top / 45);
    for (const side of [1, 2]) for (let i = 0; i < (side === 1 ? h : w) / WIDE; i++) {
      const roll = (salt: number) => hash01(x - began.x + i, y - began.y, side, salt);
      if (roll(8) < GAPS) continue;
      const tone = look?.trade ? (roll(3) < 0.55 ? TRADE_SIGN[look.trade] : color) : look?.type === 'commercial' && look.density < 2 && roll(4) < 0.18 ? SIGNS[(look.variant >> 2) % 4] : color;
      const [a, b] = side === 1 ? [{ x: x + w, y: y + (i + 1) * WIDE }, { x: x + w, y: y + i * WIDE }] : [{ x: x + i * WIDE, y: y + h }, { x: x + (i + 1) * WIDE, y: y + h }];
      add(a, b, GAP.front, reach, Math.floor(roll(5) * LOOKS), tone);
    }
  }
  for (const { x, y } of lamps) add({ x: x - LAMP_HALF, y: y + LAMP_HALF }, { x: x + LAMP_HALF, y: y - LAMP_HALF }, GAP.lamp, REACH.lamp, LOOKS + Math.floor(hash01(x - began.x, y - began.y, 6) * LOOKS), STREET_LAMP);
  return found;
}

/** Every tile of a street, for the puddles on it. Pure. */
export function roadTiles(city: CityView): Patch[] {
  const surface = surfaceOf(city);
  const { began } = turnOf(city);
  const found: Patch[] = [];
  for (let y = 0; y < city.getMap().getHeight(); y++) for (let x = 0; x < city.getMap().getWidth(); x++) {
    if (!isRoad(city, x, y)) continue;
    const { topH, rightH, bottomH, leftH } = surface.getTileCornerHeights(x, y);
    const corners = [[x, y, topH], [x + 1, y, rightH], [x + 1, y + 1, bottomH], [x, y + 1, leftH]] as const;
    found.push({
      quad: corners.map(([px, py, height]) => tileToScreenWithHeight({ x: px, y: py }, height)) as unknown as Quad,
      points: corners.map(([px, py]) => [px, py]), uvs: corners.map(([px, py]) => [(px - began.x) / POOLS.tiles, (py - began.y) / POOLS.tiles]),
    });
  }
  return found;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Even hills of 0..1 along a line. */
const ripple = (at: number, look: number, salt: number): number => {
  const i = Math.floor(at);
  const t = smooth(at - i);
  return hash01(i, look, salt) * (1 - t) + hash01(i + 1, look, salt) * t;
};

/** Pictures of a front, and as many of a lamp. */
export const LOOKS = 6;
const CELL = { w: 32, h: 96 } as const;

/** 0..1 at each pixel: below a front one bar for each of its windows, bright or faint; below a lamp one, brightest where its head is seen. */
export function mirrorPicture(look: number): Float32Array {
  const isLamp = look >= LOOKS;
  const roll = (i: number, salt: number) => hash01(look, i, salt);
  const bars = isLamp ? [{ x: 0, w: 0.34, light: 1 }]
    : [0, 1, 2].map((i) => ({ x: -0.55 + i * 0.55 + (roll(i, 1) - 0.5) * 0.3, w: 0.15 + 0.12 * roll(i, 2), light: [0.2, 0.55, 0.95][Math.floor(roll(i, 3) * 3)] + 0.2 * roll(i, 4) }));
  const picture = new Float32Array(CELL.w * CELL.h);
  for (let row = 0; row < CELL.h; row++) {
    const y = (row + 0.5) / CELL.h;
    const fade = isLamp ? 0.3 * (1 - y) + 1.1 * Math.exp(-(((y - 0.3) / 0.28) ** 2)) : 1.05 * (1 - y) ** 1.2;
    // The farther down, the wider they sway and the more they are broken.
    const parts = bars.map(({ x, w, light }, i) => ({
      x: x + (ripple(y * 11, look, 10 + i) - 0.5) * (0.12 + 0.35 * y),
      w: w * (1 + 0.8 * y) * (0.7 + 0.6 * ripple(y * 13, look, 20 + i)),
      light: light * fade * (0.25 + 0.75 * smooth(ripple(y * 15, look, 30 + i))),
    }));
    for (let column = 0; column < CELL.w; column++) {
      const x = ((column + 0.5) / CELL.w) * 2 - 1;
      const light = parts.reduce((sum, part) => sum + part.light * Math.exp(-(((x - part.x) / part.w) ** 2)), 0);
      // Nothing at the edges, or they would be seen as those of a card.
      picture[row * CELL.w + column] = Math.min(1, light) * Math.min(1, (1 - Math.abs(x)) / 0.25) * Math.min(1, (1 - y) / 0.15);
    }
  }
  return picture;
}

/** Tiles after which the puddles begin again, and px of their picture. */
const POOLS = { tiles: 6, size: 128 } as const;
/** The hollows of a street, 0..1: the higher, the sooner water stands there. */
export function hollows(): Float32Array {
  const { size } = POOLS;
  const hills = (x: number, y: number, n: number): number => {
    const [i, j] = [Math.floor(x * n), Math.floor(y * n)];
    const [u, v] = [smooth(x * n - i), smooth(y * n - j)];
    const roll = (a: number, b: number) => hash01(a % n, b % n, n);
    return (roll(i, j) * (1 - u) + roll(i + 1, j) * u) * (1 - v) + (roll(i, j + 1) * (1 - u) + roll(i + 1, j + 1) * u) * v;
  };
  return Float32Array.from({ length: size * size }, (_, i) => {
    const [x, y] = [((i % size) + 0.5) / size, (Math.floor(i / size) + 0.5) / size];
    return 0.85 * hills(x, y, 16) + 0.15 * hills(x, y, 40);
  });
}

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
in vec2 aGround;
in vec3 aLight;
out vec2 vAt;
out vec2 vUV;
out vec2 vGround;
out vec3 vLight;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vAt = aPosition;
  vUV = aUV;
  vGround = aGround;
  vLight = aLight;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
/** `uRain`: seconds, how hard it rains, and how wet it is. */
const HEAD = `precision highp float;
in vec2 vAt;
in vec2 vUV;
in vec2 vGround;
in vec3 vLight;
out vec4 finalColor;
uniform sampler2D uPicture;
uniform sampler2D uStreets;
uniform vec4 uColor;
uniform vec3 uRain;
`;
/** Light covers less than it shines, so it brightens without a blend mode of its own. */
const STREAKS = `${HEAD}
void main() {
  float waves = sin(vAt.y * 0.9 - uRain.x * 9.0) + sin(vAt.y * 1.7 + vAt.x * 0.4 + uRain.x * 13.0);
  float light = texture(uPicture, vUV + vec2(uRain.y * waves * 0.03 / ${LOOKS * 2}.0, 0.0)).r * (1.0 - uRain.y * 0.12 * (1.0 + waves * 0.5));
  finalColor = vec4(vLight, 0.55) * light * texture(uStreets, vGround).r * uColor.a;
}`;
/** They grow out of the hollows, and dry back into them. A soft shore, light along the far one and bands of it across make them a surface: in one colour they would be patches in the asphalt. */
const PUDDLES = `${HEAD}
void main() {
  float shore = mix(0.84, 0.6, uRain.z);
  float deep = texture(uPicture, vUV).r - shore;
  float water = smoothstep(0.0, 0.05, deep) * min(1.0, texture(uStreets, vGround).r * 2.5);
  float far = smoothstep(0.015, 0.05, deep) * (1.0 - smoothstep(0.0, 0.04, texture(uPicture, vUV - 0.012).r - shore));
  float band = smoothstep(0.6, 0.85, sin(vAt.x * 0.12 + vAt.y * 0.26)) * smoothstep(0.05, 0.09, deep);
  float shine = max(far, 0.75 * band);
  finalColor = vec4(mix(uColor.rgb, vec3(uColor.a), 0.7 * shine), uColor.a) * water * (0.75 + 0.25 * shine);
}`;

interface Patch {
  quad: Quad;
  uvs: readonly TilePoint[];
  points: readonly TilePoint[];
  color?: number;
}
/** `w` and `h` of the map in tiles. */
function geometryOf(patches: readonly Patch[], [w, h]: readonly [number, number]): Geometry {
  const data = new Float32Array(patches.flatMap(({ quad, uvs, points, color = 0 }) => quad.flatMap(({ x, y }, i) =>
    [x, y, ...uvs[i], points[i][0] / w, points[i][1] / h, ...[16, 8, 0].map((shift) => ((color >> shift) & 255) / 255)])));
  const buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  const [stride, format] = [36, 'float32x2'] as const;
  return new Geometry({
    attributes: {
      aPosition: { buffer, format, stride, offset: 0 }, aUV: { buffer, format, stride, offset: 8 }, aGround: { buffer, format, stride, offset: 16 }, aLight: { buffer, format: 'float32x3', stride, offset: 24 },
    },
    indexBuffer: new Uint32Array(patches.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner))),
  });
}

const greyPicture = (resource: Uint8Array, width: number, more: Partial<BufferSourceOptions> = {}) =>
  new BufferImageSource({ resource, width, height: resource.length / width, format: 'r8unorm', alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', autoGarbageCollect: false, ...more });

/** One mesh with a shader and a picture of its own, all made when it is first seen. */
class Layer {
  private mesh: Mesh<Geometry, Shader> | null = null;
  private picture: BufferImageSource | null = null;
  private drawnFor = '';

  constructor(private readonly container: Container, private readonly name: string, private readonly fragment: string, private readonly paint: () => { light: Float32Array; width: number }) {}

  render(strength: number, tint: number, drawnFor: string, geometry: () => Geometry, resources: Record<string, unknown>): void {
    if (this.mesh) this.mesh.visible = strength > 0;
    if (strength === 0) return;
    if (drawnFor !== this.drawnFor) {
      this.drawnFor = drawnFor;
      const old = this.mesh?.geometry;
      if (this.mesh) this.mesh.geometry = geometry();
      else this.mesh = this.container.addChild(new Mesh({ geometry: geometry(), shader: this.shader(resources) }));
      old?.destroy(true);
    }
    this.mesh!.alpha = strength;
    this.mesh!.tint = tint;
  }

  private shader(resources: Record<string, unknown>): Shader {
    const { light, width } = this.paint();
    this.picture = greyPicture(Uint8Array.from(light, (l) => 255 * l), width, { addressMode: 'repeat', autoGenerateMipmaps: true });
    return new Shader({ glProgram: GlProgram.from({ name: this.name, vertex: VERTEX, fragment: this.fragment }), resources: { uPicture: this.picture, ...resources } });
  }

  destroy(): void {
    this.mesh?.geometry.destroy(true);
    this.mesh?.shader?.destroy();
    this.mesh?.destroy();
    this.picture?.destroy();
  }
}

export interface Wetness {
  /** 0..1 each: the water on the streets, the rain that falls now, and the light of the street lamps. */
  wet: number;
  falling: number;
  street: number;
  /** What puddles show. */
  sky: number;
  low: boolean;
  zoom: number;
}

export class WetStreets {
  private readonly rain = new UniformGroup({ uRain: { value: new Float32Array(3), type: 'vec3<f32>' } });
  private streets: Streets | null = null;
  private ground: BufferImageSource | null = null;
  private drawnFor = '';
  private readonly puddles: Layer;
  private readonly streaks: Layer;

  constructor(container: Container) {
    this.puddles = new Layer(container, 'puddles', PUDDLES, () => ({ light: hollows(), width: POOLS.size }));
    this.streaks = new Layer(container, 'streaks', STREAKS, () => {
      const width = CELL.w * LOOKS * 2;
      const light = new Float32Array(width * CELL.h);
      for (let look = 0; look < LOOKS * 2; look++) mirrorPicture(look).forEach((l, i) => { light[Math.floor(i / CELL.w) * width + look * CELL.w + (i % CELL.w)] = l; });
      return { light, width };
    });
  }

  /** `revision` of the city. `seconds` since the last frame, 0 while nothing may move. */
  render(city: CityView, revision: number, { wet, falling, street, sky, low, zoom }: Wetness, seconds: number): void {
    const core = coreOf(city);
    // Under a track, at a bus stop and at a subway entrance stands no lamp.
    const drawnFor = [revision, city.getTerrainRevision(), core.getRails().revision, core.getBusStops().revision, core.getEntrances().revision].join();
    if (wet > 0 && drawnFor !== this.drawnFor) {
      this.drawnFor = drawnFor;
      this.streets = streetsOf(city);
      const { cells, width, height } = this.streets;
      if (this.ground) {
        this.ground.resource = cells;
        // Seen from the next side, a map that is longer than it is wide changes places.
        this.ground.resize(width, height);
        this.ground.update();
      } else this.ground = greyPicture(cells, width);
    }
    const { uRain } = this.rain.uniforms;
    // Not so long that the card would run out of digits.
    uRain.set([(uRain[0] + seconds) % 600, falling, wet]);
    const size = [city.getMap().getWidth(), city.getMap().getHeight()] as const;
    const resources = { uStreets: this.ground, rain: this.rain };
    // From afar they would be noise, and the dark asphalt says enough.
    const near = Math.min(1, Math.max(0, (zoom - 0.55) / 0.25));
    this.puddles.render(near * Math.min(1, wet * 3) * (0.7 - 0.25 * street), sky, drawnFor, () => geometryOf(roadTiles(city), size), resources);
    this.streaks.render(wet * street, 0xffffff, `${drawnFor} ${low}`, () => geometryOf(mirrorsOf(city, this.streets!, low).map(({ quad, points, down, look, color }) => {
      const [u0, u1] = [look, look + 1].map((i) => i / (LOOKS * 2));
      // Deeper than the lamp itself: over dark violet a pale yellow is grey.
      return { quad, points, uvs: [[u0, 0], [u1, 0], [u1, down], [u0, down]], color: times(times(color, color), 0xfff0e8) };
    }), size), resources);
  }

  destroy(): void {
    this.puddles.destroy();
    this.streaks.destroy();
    this.ground?.destroy();
  }
}
