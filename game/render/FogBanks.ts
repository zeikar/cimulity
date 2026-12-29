/**
 * Fog between the houses: soft banks on all open ground, in a few meshes among the buildings, so that a bank lies before the feet of
 * the houses behind its street and behind those in front, and towers rise out of it. The card lets them drift: their points are
 * written again only when the city or the part of it in view changes.
 */

import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader, UniformGroup, type Container } from 'pixi.js';
import { ELEVATION_HEIGHT, SEA_LEVEL } from '../core/Terrain';
import { TileType, type Tile } from '../core/Tile';
import { surfaceOf, turnOf, type CityView } from './cityView';
import type { DepthOrder } from './depthOrder';
import { ISO_CONFIG, tileToScreen } from './IsoTransform';
import { boundsKey, iterateVisibleTiles, type TileBounds } from './viewportCulling';
import { hash01 } from './visuals/polygon/buildingKit';

/** Meshes at most. Each breaks the run of buildings that the card draws at once, so there are never more. */
const SLICES = 8;
/** Of a bank, world px: half its width and height, and how high its middle lies above the ground. */
const [WIDE, HIGH, LIFT] = [88, 38, 20];
/** The share of the open tiles that have one. */
const DENSE = 0.62;
/** None may lie on an empty zone, whose colour has to be seen in every weather: so near one, in sizes of its own, a bank is gone, and so far away it is whole. */
const CLEARING = { from: 0.85, to: 1.3 } as const;
/** Tiles on each side in which a zone can be that near. */
const NEAR = 6;

export interface Bank {
  /** Its middle in world px. */
  x: number;
  y: number;
  size: number;
  /** Its place in core, so that the drift is that of the land, from whatever side it is seen. */
  at: { x: number; y: number };
  /** 0..1: less on hills, on water and round empty zones, and at the edge of the map, or it would lie on the sky. */
  strength: number;
  layer: number;
}

const isZone = (tile: Pick<Tile, 'type'> | null): boolean => tile?.type === TileType.ZONE_RESIDENTIAL || tile?.type === TileType.ZONE_COMMERCIAL || tile?.type === TileType.ZONE_INDUSTRIAL;

/** So many world px from the middle of a bank in sizes of the bank: at 1 nothing is left of it. */
export const awayFrom = ({ size }: Pick<Bank, 'size'>, across: number, down: number): number => Math.sqrt((across / (WIDE * size)) ** 2 + (down / (HIGH * size)) ** 2);

/** Of all open tiles in `bounds`, and two columns beside it, from which a wide one still reaches into the window. Pure. */
export function banksOf(city: CityView, depth: Pick<DepthOrder, 'layerAt'>, { minX, maxX, minY, maxY, minColumn = -Infinity, maxColumn = Infinity, ...rows }: TileBounds): Bank[] {
  const surface = surfaceOf(city);
  const turn = turnOf(city);
  const map = city.getMap();
  const [w, h] = [map.getWidth(), map.getHeight()];
  const isOpen = (x: number, y: number): boolean => {
    const structure = city.getStructureMap().getStructureAt(x, y);
    return map.getBuildings().getBuildingAt(x, y) === null && (structure === null || structure.type === 'park');
  };
  /** How high the middle of each empty zone lies, world px. Of the whole map, or a bank would change when a zone comes into view. */
  const zones = Float32Array.from({ length: w * h }, (_, i) => {
    const [x, y] = [i % w, Math.floor(i / w)];
    return isZone(map.getTile(x, y)) && isOpen(x, y) ? tileToScreen({ x: x + 0.5, y: y + 0.5 }).y - surface.getRenderHeight(x, y) * ELEVATION_HEIGHT : NaN;
  });
  /** 0..1: how much of a bank the zones round its tile leave. */
  const besideZones = (bank: Pick<Bank, 'x' | 'y' | 'size'>, x: number, y: number): number => {
    let away: number = CLEARING.to;
    for (let zy = Math.max(0, y - NEAR); zy <= Math.min(h - 1, y + NEAR); zy++) for (let zx = Math.max(0, x - NEAR); zx <= Math.min(w - 1, x + NEAR); zx++) {
      const middle = zones[zy * w + zx];
      if (Number.isNaN(middle)) continue;
      // To the box round the tile, so never too far.
      const down = Math.max(0, Math.abs(middle - bank.y) - ISO_CONFIG.TILE_HEIGHT / 2);
      const across = Math.max(0, Math.abs(((zx - zy) * ISO_CONFIG.TILE_WIDTH) / 2 - bank.x) - ISO_CONFIG.TILE_WIDTH / 2);
      away = Math.min(away, awayFrom(bank, across, down));
    }
    return Math.max(0, (away - CLEARING.from) / (CLEARING.to - CLEARING.from));
  };
  const banks: Bank[] = [];
  const wider = { minX: Math.max(0, minX - 1), maxX: Math.min(w, maxX + 1), minY: Math.max(0, minY - 1), maxY: Math.min(h, maxY + 1), minColumn: minColumn - 2, maxColumn: maxColumn + 2, ...rows };
  for (const { x, y } of iterateVisibleTiles(wider)) {
    if (!isOpen(x, y)) continue;
    const at = turn.place(turn.coreTile({ x, y }));
    if (hash01(at.x, at.y, 61) > (map.getTile(x, y)?.type === TileType.ROAD ? 0.85 : DENSE)) continue;
    const height = surface.getRenderHeight(x, y);
    // Over the open sea thick ones would be clouds.
    const thick = height <= SEA_LEVEL ? 0.4 : 1 / (1 + 0.5 * Math.max(0, height - SEA_LEVEL - 1));
    const edge = Math.min(x + 1, y + 1, w - x, h - y);
    const middle = tileToScreen({ x: x + 0.2 + 0.6 * hash01(at.x, at.y, 62), y: y + 0.2 + 0.6 * hash01(at.x, at.y, 63) });
    const place = { x: middle.x, y: middle.y - height * ELEVATION_HEIGHT - LIFT, size: 0.8 + 0.5 * hash01(at.x, at.y, 64) };
    const strength = thick * Math.min(1, (edge - 1) / 3) * besideZones(place, x, y);
    if (strength > 0) banks.push({ ...place, at, strength, layer: depth.layerAt(x, y) });
  }
  return banks;
}

/**
 * The layer with which a bank of `layer` is drawn, of `count` in the whole map: so many together that few meshes are left. It is the
 * first of them: a house between them then stands before a bank that should lie at its feet, and never the other way round. What is in
 * view does not count, or banks would jump before and behind houses while the map is dragged.
 */
export const sliceOf = (layer: number, count: number): number => layer - (layer % Math.ceil(count / SLICES));

const VERTEX = `
in vec2 aPosition;
in vec2 aCorner;
in vec3 aPlace;
out vec2 vCorner;
out float vThick;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uDrift;
void main() {
  vCorner = aCorner;
  // Two swells that cross each other: banks thicken and thin out as they pass.
  float swell = sin(dot(aPlace.xy, vec2(0.55, 0.31)) - uDrift.x * 0.16) + sin(dot(aPlace.xy, vec2(-0.23, 0.47)) - uDrift.x * 0.11 + 1.7) + 0.5 * sin(dot(aPlace.xy, vec2(1.3, -1.1)) - uDrift.x * 0.2);
  vThick = aPlace.z * smoothstep(-1.5, 1.6, swell) * uDrift.y;
  vec2 at = aPosition + vec2(10.0 * sin(uDrift.x * 0.12 + aPlace.x * 1.7 + aPlace.y), 0.0);
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(at, 1.0)).xy, 0.0, 1.0);
}`;
const FRAGMENT = `precision mediump float;
in vec2 vCorner;
in float vThick;
out vec4 finalColor;
uniform vec4 uColor;
void main() {
  float soft = max(0.0, 1.0 - dot(vCorner, vCorner));
  float alpha = vThick * soft * soft;
  finalColor = uColor * alpha;
}`;

/** How much a bank covers in its middle. Several lie over each other. */
export const COVER = 0.46;
const POINT = 7;

export class FogBanks {
  private readonly look = new UniformGroup({
    /** Seconds, and how thick. */
    uDrift: { value: new Float32Array(2), type: 'vec2<f32>' },
  });
  private shader: Shader | null = null;
  private meshes: Mesh<Geometry, Shader>[] = [];
  private drawnFor = '';

  constructor(private readonly container: Container) {}

  /** `strength` 0..1. While there is no fog there is no mesh. */
  render(city: CityView, depth: DepthOrder, bounds: TileBounds, strength: number, seconds: number, color: number): void {
    if (strength === 0) return this.clear();
    const drawnFor = `${depth.revision} ${city.getTerrainRevision()} ${boundsKey(bounds)}`;
    if (drawnFor !== this.drawnFor) {
      this.drawnFor = drawnFor;
      // Layers only grow towards the viewer, so the last tile is in the last one.
      this.lay(banksOf(city, depth, bounds), depth, depth.layerAt(city.getMap().getWidth() - 1, city.getMap().getHeight() - 1) + 1);
    }
    const { uDrift } = this.look.uniforms;
    uDrift.set([uDrift[0] + seconds, COVER * strength]);
    for (const mesh of this.meshes) mesh.tint = color;
  }

  private lay(banks: readonly Bank[], depth: DepthOrder, layers: number): void {
    this.shader ??= new Shader({ glProgram: GlProgram.from({ name: 'fog', vertex: VERTEX, fragment: FRAGMENT }), resources: { fog: this.look } });
    const bySlice = new Map<number, Bank[]>();
    for (const bank of banks) {
      const slice = sliceOf(bank.layer, layers);
      if (!bySlice.has(slice)) bySlice.set(slice, []);
      bySlice.get(slice)!.push(bank);
    }
    const used = [...bySlice.keys()];
    for (const mesh of this.meshes.splice(used.length)) this.drop(mesh);
    used.forEach((slice, n) => {
      const own = bySlice.get(slice)!;
      const points = new Float32Array(own.length * 4 * POINT);
      let i = 0;
      for (const { x, y, size, at, strength } of own) {
        for (let corner = 0; corner < 4; corner++) {
          const [right, down] = [corner === 1 || corner === 2 ? 1 : -1, corner < 2 ? -1 : 1];
          points[i++] = x + right * WIDE * size;
          points[i++] = y + down * HIGH * size;
          points[i++] = right;
          points[i++] = down;
          points[i++] = at.x;
          points[i++] = at.y;
          points[i++] = strength;
        }
      }
      const indices = new Uint32Array(own.length * 6);
      for (let n = 0; n < own.length; n++) indices.set([n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3], n * 6);
      const mesh = this.meshes[n];
      if (mesh) {
        mesh.geometry.getBuffer('aPosition').data = points;
        mesh.geometry.indexBuffer.data = indices;
      } else {
        const buffer = new Buffer({ data: points, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
        const [stride, format] = [POINT * 4, 'float32x2'] as const;
        const geometry = new Geometry({
          attributes: { aPosition: { buffer, format, stride, offset: 0 }, aCorner: { buffer, format, stride, offset: 8 }, aPlace: { buffer, format: 'float32x3', stride, offset: 16 } },
          indexBuffer: indices,
        });
        this.meshes[n] = this.container.addChild(new Mesh({ geometry, shader: this.shader! }));
      }
      // After the cars, the trains and the people on its road.
      this.meshes[n].zIndex = depth.roadZIndex(slice) + 0.3;
    });
  }

  private drop(mesh: Mesh<Geometry, Shader>): void {
    mesh.geometry.destroy(true);
    mesh.destroy();
  }

  private clear(): void {
    if (this.meshes.length === 0) return;
    for (const mesh of this.meshes.splice(0)) this.drop(mesh);
    this.drawnFor = '';
  }

  destroy(): void {
    this.clear();
    this.shader?.destroy();
  }
}
